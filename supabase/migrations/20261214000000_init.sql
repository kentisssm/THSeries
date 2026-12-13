-- THSeries: complete schema, Row Level Security and storage setup.
-- Paste the whole file into Supabase > SQL Editor and run it once.
-- It runs in a single transaction: if anything fails, nothing is applied.

begin;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  username   text not null check (username ~ '^[A-Za-z0-9_]{3,24}$'),
  avatar_url text check (avatar_url ~* '^https?://'),
  bio        text check (char_length(bio) <= 500),
  created_at timestamptz not null default now()
);
-- Usernames are unique regardless of case.
create unique index profiles_username_key on public.profiles (lower(username));

create table public.posts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 1 and 200),
  type         text not null check (type in ('Movie', 'Series')),
  genres       text[] not null default '{}' check (cardinality(genres) <= 6),
  release_year integer not null check (release_year between 1870 and 2100),
  content      text not null check (char_length(btrim(content)) between 1 and 10000),
  poster_url   text check (poster_url ~* '^https?://'),
  created_at   timestamptz not null default now()
);
create index posts_created_at_idx on public.posts (created_at desc, id);
create index posts_user_id_idx on public.posts (user_id);
create index posts_genres_idx on public.posts using gin (genres);

create table public.ratings (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  score      smallint not null check (score between 1 and 5),
  created_at timestamptz not null default now(),
  unique (post_id, user_id)
);
create index ratings_user_id_idx on public.ratings (user_id);

create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index comments_post_id_idx on public.comments (post_id, created_at desc);
create index comments_user_id_idx on public.comments (user_id);

create table public.artists (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 120),
  role       text not null check (role in ('Actor', 'Director', 'Writer', 'Creator')),
  photo_url  text check (photo_url ~* '^https?://'),
  bio        text check (char_length(bio) <= 1000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
-- Keeps the shared directory free of accidental duplicates.
create unique index artists_name_role_key on public.artists (lower(btrim(name)), role);
create index artists_created_by_idx on public.artists (created_by);

create table public.post_artists (
  post_id   uuid not null references public.posts (id) on delete cascade,
  artist_id uuid not null references public.artists (id) on delete cascade,
  primary key (post_id, artist_id)
);
create index post_artists_artist_id_idx on public.post_artists (artist_id);

-- ---------------------------------------------------------------------------
-- Posts with their live community rating.
-- security_invoker makes the view obey the caller's RLS, not the owner's.
-- ---------------------------------------------------------------------------

create view public.posts_with_stats with (security_invoker = true) as
select
  p.id, p.user_id, p.title, p.type, p.genres, p.release_year,
  p.content, p.poster_url, p.created_at,
  (select round(avg(r.score), 2) from public.ratings r where r.post_id = p.id) as avg_rating,
  (select count(*) from public.ratings r where r.post_id = p.id) as rating_count,
  (select count(*) from public.comments c where c.post_id = p.id) as comment_count
from public.posts p;

-- ---------------------------------------------------------------------------
-- Create a profile whenever someone signs up (email/password or OAuth)
-- ---------------------------------------------------------------------------

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  base      text;
  candidate text;
begin
  -- The email address is deliberately not used: usernames are public.
  base := coalesce(
    new.raw_user_meta_data ->> 'username',
    new.raw_user_meta_data ->> 'user_name',
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    'user'
  );
  base := btrim(left(btrim(regexp_replace(base, '[^A-Za-z0-9_]+', '_', 'g'), '_'), 24), '_');
  if char_length(base) < 3 then
    base := 'user';
  end if;

  candidate := base;
  if candidate = 'user' then
    candidate := 'user_' || left(replace(gen_random_uuid()::text, '-', ''), 6);
  end if;

  loop
    begin
      insert into public.profiles (id, username, avatar_url)
      values (
        new.id,
        candidate,
        substring(new.raw_user_meta_data ->> 'avatar_url' from '^https?://.*$')
      );
      return new;
    exception when unique_violation then
      -- Name taken: try again with a short random suffix.
      candidate := left(base, 17) || '_' || left(replace(gen_random_uuid()::text, '-', ''), 6);
    end;
  end loop;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Profiles for any accounts that existed before this script ran.
insert into public.profiles (id, username)
select id, 'user_' || left(replace(id::text, '-', ''), 16) from auth.users;

-- ---------------------------------------------------------------------------
-- Create or update a post together with its artist links, atomically.
-- security invoker: every statement below is still subject to RLS.
-- ---------------------------------------------------------------------------

create function public.save_post(
  p_title        text,
  p_type         text,
  p_genres       text[],
  p_release_year integer,
  p_content      text,
  p_poster_url   text default null,
  p_artist_ids   uuid[] default '{}',
  p_id           uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_id is null then
    insert into public.posts (user_id, title, type, genres, release_year, content, poster_url)
    values ((select auth.uid()), btrim(p_title), p_type, p_genres, p_release_year, btrim(p_content), p_poster_url)
    returning id into v_id;
  else
    update public.posts
    set title = btrim(p_title), type = p_type, genres = p_genres,
        release_year = p_release_year, content = btrim(p_content), poster_url = p_poster_url
    where id = p_id and user_id = (select auth.uid())
    returning id into v_id;

    if v_id is null then
      raise exception 'Post not found, or you do not own it' using errcode = '42501';
    end if;

    delete from public.post_artists
    where post_id = v_id and not (artist_id = any (coalesce(p_artist_ids, '{}')));
  end if;

  insert into public.post_artists (post_id, artist_id)
  select v_id, a from unnest(coalesce(p_artist_ids, '{}')) as a
  on conflict do nothing;

  return v_id;
end;
$$;

revoke execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid) from public, anon;
grant execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges. RLS decides which rows; these decide which columns, so clients
-- cannot forge ids or timestamps.
-- ---------------------------------------------------------------------------

revoke all on public.profiles, public.posts, public.ratings, public.comments,
  public.artists, public.post_artists, public.posts_with_stats from anon, authenticated;

grant select on public.profiles, public.posts, public.ratings, public.comments,
  public.artists, public.post_artists, public.posts_with_stats to anon, authenticated;

grant all on public.profiles, public.posts, public.ratings, public.comments,
  public.artists, public.post_artists, public.posts_with_stats to service_role;

grant update (username, avatar_url, bio) on public.profiles to authenticated;

grant insert (user_id, title, type, genres, release_year, content, poster_url),
      update (title, type, genres, release_year, content, poster_url),
      delete on public.posts to authenticated;

-- post_id and user_id are updatable only because an upsert writes every column
-- it sends; the RLS policy still pins user_id to the caller.
grant insert (post_id, user_id, score), update (post_id, user_id, score), delete
  on public.ratings to authenticated;

grant insert (post_id, user_id, body), update (body), delete on public.comments to authenticated;

grant insert (name, role, photo_url, bio, created_by), update (name, role, photo_url, bio)
  on public.artists to authenticated;

grant insert, delete on public.post_artists to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security: everyone can read, people can only write what is theirs
-- ---------------------------------------------------------------------------

alter table public.profiles     enable row level security;
alter table public.posts        enable row level security;
alter table public.ratings      enable row level security;
alter table public.comments     enable row level security;
alter table public.artists      enable row level security;
alter table public.post_artists enable row level security;

-- profiles (rows are inserted by the sign-up trigger only)
create policy "Profiles are public" on public.profiles
  for select to anon, authenticated using (true);
create policy "Users update their own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- posts
create policy "Posts are public" on public.posts
  for select to anon, authenticated using (true);
create policy "Users create their own posts" on public.posts
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Users update their own posts" on public.posts
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Users delete their own posts" on public.posts
  for delete to authenticated using (user_id = (select auth.uid()));

-- ratings
create policy "Ratings are public" on public.ratings
  for select to anon, authenticated using (true);
create policy "Users create their own ratings" on public.ratings
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Users update their own ratings" on public.ratings
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Users delete their own ratings" on public.ratings
  for delete to authenticated using (user_id = (select auth.uid()));

-- comments
create policy "Comments are public" on public.comments
  for select to anon, authenticated using (true);
create policy "Users create their own comments" on public.comments
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Users update their own comments" on public.comments
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Users delete their own comments" on public.comments
  for delete to authenticated using (user_id = (select auth.uid()));

-- artists: a shared directory. The person who added an entry can correct it.
-- There is no delete policy, because deleting would strip the artist from other
-- people's posts; remove entries from the Supabase dashboard if needed.
create policy "Artists are public" on public.artists
  for select to anon, authenticated using (true);
create policy "Users add artists" on public.artists
  for insert to authenticated with check (created_by = (select auth.uid()));
create policy "Users update artists they added" on public.artists
  for update to authenticated
  using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));

-- post_artists: only the post's author can change its cast list
create policy "Post artists are public" on public.post_artists
  for select to anon, authenticated using (true);
create policy "Authors link artists to their posts" on public.post_artists
  for insert to authenticated
  with check (exists (
    select 1 from public.posts p where p.id = post_id and p.user_id = (select auth.uid())
  ));
create policy "Authors unlink artists from their posts" on public.post_artists
  for delete to authenticated
  using (exists (
    select 1 from public.posts p where p.id = post_id and p.user_id = (select auth.uid())
  ));

-- ---------------------------------------------------------------------------
-- Realtime comment threads
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.comments;

-- ---------------------------------------------------------------------------
-- Storage. Buckets are publicly readable by URL; uploads are limited to images
-- up to 5 MB inside a folder named after the uploader's user id.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('posters',       'posters',       true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('avatars',       'avatars',       true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('artist-photos', 'artist-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "THSeries: users see their own files" on storage.objects
  for select to authenticated
  using (bucket_id in ('posters', 'avatars', 'artist-photos')
         and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "THSeries: users upload to their own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('posters', 'avatars', 'artist-photos')
              and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "THSeries: users delete their own files" on storage.objects
  for delete to authenticated
  using (bucket_id in ('posters', 'avatars', 'artist-photos')
         and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
