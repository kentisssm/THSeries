-- SawadeeHub: the whole database in one file, for setting up a brand-new Supabase project.
-- Paste all of it into Supabase > SQL Editor and run it once, on an empty project.
-- The live site does NOT need this: its database already has it all. Changes for the live
-- database go in supabase/update.sql instead.
--
-- It is made of the steps below, in the order they were added. Each runs in its own
-- transaction, and comments in the site's code refer to them by name ("the watch_link step").
--
-- Steps:
--    1. init
--    2. admin
--    3. settings_chat
--    4. visits
--    5. edits_and_lists
--    6. release_month
--    7. artist_details
--    8. cast_parts
--    9. anyone_edits_artists
--   10. artist_socials
--   11. change_requests
--   12. release_status
--   13. release_day
--   14. characters
--   15. end_date
--   16. events
--   17. long_bio
--   18. event_country
--   19. mascots
--   20. approvals
--   21. actresses
--   22. admins_edit_posts
--   23. event_extras
--   24. event_map
--   25. cameo
--   26. weekly_schedule
--   27. all_genres
--   28. hidden_posts
--   29. watch_link
--   30. username_changes
--   31. keep_posts
--   32. multiple_roles
--   33. death_date
--   34. event_packages
--   35. feedback

-- Stop at once if this database is already set up: the live site needs supabase/update.sql.
do $$
begin
  if to_regclass('public.profiles') is not null then
    raise exception 'This database is already set up. Run supabase/update.sql instead of setup.sql.';
  end if;
end $$;

-- ============================================================================================
-- Step 1: init
-- ============================================================================================

-- THSeries: complete schema, Row Level Security and storage setup.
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

-- ============================================================================================
-- Step 2: admin
-- ============================================================================================

-- THSeries: admin accounts, member reports, locking and banning.
-- Run once in Supabase > SQL Editor, after 20261214000000_init.sql.
-- It only adds to the database; existing posts, ratings and accounts are untouched.
--
-- Afterwards, make your account the super admin (see "Admin accounts" in README.md).

begin;

-- Helpers live in a schema the Data API does not expose.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- The super admin adds and removes admins; admins ('co_admin') can do everything else.
create table public.app_admins (
  user_id  uuid primary key references public.profiles (id) on delete cascade,
  role     text not null default 'co_admin' check (role in ('super_admin', 'co_admin')),
  added_by uuid references public.profiles (id) on delete set null,
  added_at timestamptz not null default now()
);
create unique index app_admins_one_super_admin on public.app_admins (role) where role = 'super_admin';

-- Locked: can sign in and look around, but not change anything.
-- Banned: cannot sign in, and everything they posted is hidden.
create table public.account_moderation (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  locked     boolean not null default false,
  banned     boolean not null default false,
  reason     text not null default '' check (char_length(reason) <= 500),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

create table public.reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid references public.profiles (id) on delete set null,
  target_type      text not null check (target_type in ('post', 'comment', 'user')),
  post_id          uuid references public.posts (id) on delete set null,
  comment_id       uuid references public.comments (id) on delete set null,
  reported_user_id uuid references public.profiles (id) on delete set null,
  -- What was reported, as it read at the time. Survives later edits and deletion.
  excerpt          text not null,
  reason           text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'spoilers', 'false_info', 'other')),
  details          text not null default '' check (char_length(details) <= 1000),
  status           text not null default 'open' check (status in ('open', 'dismissed', 'content_removed', 'account_banned')),
  created_at       timestamptz not null default now(),
  resolved_at      timestamptz,
  resolved_by      uuid references public.profiles (id) on delete set null
);
create index reports_status_idx on public.reports (status, created_at desc);
create index reports_post_id_idx on public.reports (post_id);
create index reports_comment_id_idx on public.reports (comment_id);
create index reports_reported_user_id_idx on public.reports (reported_user_id);
create index reports_reporter_id_idx on public.reports (reporter_id);

-- No direct access, except that people can read their own lock or ban.
-- Everything else goes through the functions below.
alter table public.app_admins enable row level security;
alter table public.account_moderation enable row level security;
alter table public.reports enable row level security;
revoke all on public.app_admins, public.account_moderation, public.reports from anon, authenticated;
grant all on public.app_admins, public.account_moderation, public.reports to service_role;
grant select on public.account_moderation to authenticated;
create policy "Members see their own lock or ban" on public.account_moderation
  for select to authenticated using (user_id = (select auth.uid()));

-- Open pages hear about a lock or ban straight away.
alter publication supabase_realtime add table public.account_moderation;

-- ---------------------------------------------------------------------------
-- Who is asking?
-- ---------------------------------------------------------------------------

create function private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.app_admins where user_id = (select auth.uid())) $$;

create function private.banned_ids() returns uuid[]
language sql stable security definer set search_path = ''
as $$ select coalesce(array_agg(user_id), '{}') from public.account_moderation where banned $$;

create function private.is_restricted() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.account_moderation
    where user_id = (select auth.uid()) and (locked or banned)
  )
$$;

create function private.require_admin() returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins can do this.' using errcode = '42501';
  end if;
end;
$$;

-- Admins may act on members, never on each other or themselves.
create function private.require_manageable(p_user_id uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'That account no longer exists.';
  end if;
  if exists (select 1 from public.app_admins where user_id = p_user_id) then
    raise exception 'That account is an admin. The super admin has to remove their admin access first.';
  end if;
end;
$$;

-- 'super_admin', 'co_admin' or null. The app uses it to decide what to show;
-- every admin action checks again here in the database.
create function public.my_admin_role() returns text
language sql stable security definer set search_path = ''
as $$ select role from public.app_admins where user_id = (select auth.uid()) $$;

-- ---------------------------------------------------------------------------
-- Banned members' content is hidden (and comes back if they are unbanned)
-- ---------------------------------------------------------------------------

alter policy "Profiles are public" on public.profiles using (id <> all ((select private.banned_ids())::uuid[]));
alter policy "Posts are public"    on public.posts    using (user_id <> all ((select private.banned_ids())::uuid[]));
alter policy "Ratings are public"  on public.ratings  using (user_id <> all ((select private.banned_ids())::uuid[]));
alter policy "Comments are public" on public.comments using (user_id <> all ((select private.banned_ids())::uuid[]));

-- ---------------------------------------------------------------------------
-- Locked and banned members cannot change anything
-- ---------------------------------------------------------------------------

create function private.block_restricted_account() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if private.is_restricted() then
    raise exception 'Your account is locked, so you can''t do this.' using errcode = '42501';
  end if;
  return null;
end;
$$;

create trigger block_restricted_account before insert or update or delete on public.profiles
  for each statement execute function private.block_restricted_account();
create trigger block_restricted_account before insert or update or delete on public.posts
  for each statement execute function private.block_restricted_account();
create trigger block_restricted_account before insert or update or delete on public.ratings
  for each statement execute function private.block_restricted_account();
create trigger block_restricted_account before insert or update or delete on public.comments
  for each statement execute function private.block_restricted_account();
create trigger block_restricted_account before insert or update or delete on public.artists
  for each statement execute function private.block_restricted_account();
create trigger block_restricted_account before insert or update or delete on public.post_artists
  for each statement execute function private.block_restricted_account();
create trigger block_restricted_account before insert on public.reports
  for each statement execute function private.block_restricted_account();

create policy "THSeries: locked accounts cannot upload" on storage.objects
  as restrictive for insert to authenticated with check (not (select private.is_restricted()));
create policy "THSeries: locked accounts cannot delete files" on storage.objects
  as restrictive for delete to authenticated using (not (select private.is_restricted()));

-- ---------------------------------------------------------------------------
-- Admins can remove any post or comment, and correct or remove any artist
-- ---------------------------------------------------------------------------

create policy "Admins delete any post" on public.posts
  for delete to authenticated using ((select private.is_admin()));
create policy "Admins delete any comment" on public.comments
  for delete to authenticated using ((select private.is_admin()));
create policy "Admins update any artist" on public.artists
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Admins delete any artist" on public.artists
  for delete to authenticated using ((select private.is_admin()));
grant delete on public.artists to authenticated; -- the policy above is the only one that allows it

create policy "THSeries: admins see uploaded files" on storage.objects
  for select to authenticated
  using (bucket_id in ('posters', 'avatars', 'artist-photos') and (select private.is_admin()));
create policy "THSeries: admins delete uploaded files" on storage.objects
  for delete to authenticated
  using (bucket_id in ('posters', 'avatars', 'artist-photos') and (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Reporting
-- ---------------------------------------------------------------------------

create function public.submit_report(p_target_type text, p_target_id uuid, p_reason text, p_details text default '')
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_post    uuid;
  v_comment uuid;
  v_owner   uuid;
  v_excerpt text;
begin
  if v_me is null then
    raise exception 'Log in to send a report.' using errcode = '42501';
  end if;

  -- The excerpt and owner are looked up here so a report can't misquote anyone.
  if p_target_type = 'post' then
    select id, user_id, title into v_post, v_owner, v_excerpt from public.posts where id = p_target_id;
  elsif p_target_type = 'comment' then
    select id, post_id, user_id, body into v_comment, v_post, v_owner, v_excerpt from public.comments where id = p_target_id;
  elsif p_target_type = 'user' then
    select id, username into v_owner, v_excerpt from public.profiles where id = p_target_id;
  end if;

  if v_owner is null then
    raise exception 'That is no longer here.';
  end if;
  if v_owner = v_me then
    raise exception 'You can''t report yourself.';
  end if;
  if exists (
    select 1 from public.reports r
    where r.reporter_id = v_me and r.status = 'open' and r.target_type = p_target_type
      and case p_target_type when 'post' then r.post_id when 'comment' then r.comment_id else r.reported_user_id end = p_target_id
  ) then
    raise exception 'You already reported this. An admin will review it.';
  end if;

  insert into public.reports (reporter_id, target_type, post_id, comment_id, reported_user_id, excerpt, reason, details)
  values (v_me, p_target_type, v_post, v_comment, v_owner, v_excerpt, p_reason, btrim(coalesce(p_details, '')));
end;
$$;

-- ---------------------------------------------------------------------------
-- Dashboard
-- ---------------------------------------------------------------------------

create function public.admin_list_reports(p_open boolean, p_limit integer default 20, p_offset integer default 0)
returns table (
  id uuid, target_type text, post_id uuid, comment_id uuid, excerpt text, reason text, details text,
  status text, created_at timestamptz, resolved_at timestamptz, resolved_by_name text,
  reporter_name text, reported_user_id uuid, reported_name text, reported_is_admin boolean, poster_url text
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
  select r.id, r.target_type, r.post_id, r.comment_id, r.excerpt, r.reason, r.details,
         r.status, r.created_at, r.resolved_at, resolver.username,
         reporter.username, r.reported_user_id, reported.username, a.user_id is not null, p.poster_url
  from public.reports r
  left join public.profiles reporter on reporter.id = r.reporter_id
  left join public.profiles reported on reported.id = r.reported_user_id
  left join public.profiles resolver on resolver.id = r.resolved_by
  left join public.app_admins a on a.user_id = r.reported_user_id
  left join public.posts p on p.id = r.post_id
  where (r.status = 'open') = p_open
  order by coalesce(r.resolved_at, r.created_at) desc, r.id
  limit least(p_limit, 100) offset p_offset;
end;
$$;

create function public.admin_list_accounts(
  p_search text default '', p_filter text default 'all', p_limit integer default 20, p_offset integer default 0
)
returns table (
  id uuid, username text, avatar_url text, email text, created_at timestamptz, last_sign_in_at timestamptz,
  admin_role text, locked boolean, banned boolean, reason text, post_count bigint, comment_count bigint
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
  select p.id, p.username, p.avatar_url, u.email::text, p.created_at, u.last_sign_in_at,
         a.role, coalesce(m.locked, false), coalesce(m.banned, false), coalesce(m.reason, ''),
         (select count(*) from public.posts x where x.user_id = p.id),
         (select count(*) from public.comments x where x.user_id = p.id)
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.app_admins a on a.user_id = p.id
  left join public.account_moderation m on m.user_id = p.id
  where (coalesce(p_search, '') = ''
         or strpos(lower(p.username), lower(p_search)) > 0
         or strpos(lower(u.email::text), lower(p_search)) > 0)
    and case p_filter
          when 'admins' then a.user_id is not null
          when 'locked' then coalesce(m.locked, false)
          when 'banned' then coalesce(m.banned, false)
          else true
        end
  order by p.created_at desc, p.id
  limit least(p_limit, 100) offset p_offset;
end;
$$;

create function public.admin_moderate_account(p_user_id uuid, p_action text, p_reason text default '')
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_banned boolean;
begin
  perform private.require_manageable(p_user_id);
  if p_action is null or p_action not in ('lock', 'unlock', 'ban', 'unban') then
    raise exception 'Choose lock, unlock, ban or unban.';
  end if;

  insert into public.account_moderation (user_id) values (p_user_id) on conflict (user_id) do nothing;
  update public.account_moderation
  set locked = case p_action when 'lock' then true when 'unlock' then false else locked end,
      banned = case p_action when 'ban' then true when 'unban' then false else banned end,
      reason = case when p_action in ('lock', 'ban') then left(btrim(coalesce(p_reason, '')), 500) else reason end,
      updated_at = now(),
      updated_by = (select auth.uid())
  where user_id = p_user_id
  returning banned into v_banned;

  -- Supabase Auth refuses sign-ins and token refreshes until this date.
  update auth.users
  set banned_until = case when v_banned then timestamptz '2999-12-31' end
  where id = p_user_id;
  if v_banned then
    delete from auth.sessions where user_id = p_user_id;
  end if;
end;
$$;

create function public.admin_set_admin(p_user_id uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if public.my_admin_role() is distinct from 'super_admin' then
    raise exception 'Only the super admin can add or remove admins.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'That account no longer exists.';
  end if;
  if p_on then
    if exists (select 1 from public.account_moderation where user_id = p_user_id and (locked or banned)) then
      raise exception 'Unlock or unban this account before making it an admin.';
    end if;
    insert into public.app_admins (user_id, added_by) values (p_user_id, (select auth.uid()))
    on conflict (user_id) do nothing;
  else
    delete from public.app_admins where user_id = p_user_id and role = 'co_admin';
  end if;
end;
$$;

-- Deletes the login, the profile, and every post, rating and comment they made.
create function public.admin_delete_account(p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_manageable(p_user_id);
  delete from auth.users where id = p_user_id;
end;
$$;

create function public.admin_resolve_report(p_report_id uuid, p_action text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r public.reports%rowtype;
begin
  perform private.require_admin();
  select * into r from public.reports where id = p_report_id for update;
  if r.id is null or r.status <> 'open' then
    raise exception 'Someone already handled this report.';
  end if;

  if p_action = 'dismissed' then
    update public.reports
    set status = 'dismissed', resolved_at = now(), resolved_by = (select auth.uid())
    where id = r.id;

  elsif p_action = 'content_removed' and r.target_type in ('post', 'comment') then
    -- Close every open report about the same thing before it goes.
    update public.reports
    set status = 'content_removed', resolved_at = now(), resolved_by = (select auth.uid())
    where id = r.id
       or (status = 'open' and r.target_type = 'comment' and comment_id = r.comment_id)
       or (status = 'open' and r.target_type = 'post' and post_id = r.post_id);
    if r.target_type = 'comment' then
      delete from public.comments where id = r.comment_id;
    else
      delete from public.posts where id = r.post_id;
    end if;

  elsif p_action = 'account_banned' then
    if r.reported_user_id is null then
      raise exception 'That account no longer exists.';
    end if;
    perform public.admin_moderate_account(r.reported_user_id, 'ban', 'Reported by another member');
    update public.reports
    set status = 'account_banned', resolved_at = now(), resolved_by = (select auth.uid())
    where status = 'open' and reported_user_id = r.reported_user_id;

  else
    raise exception 'That action does not apply to this report.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;
-- These three are used inside row level security policies.
grant execute on function private.is_admin(), private.banned_ids(), private.is_restricted() to anon, authenticated;

revoke execute on function
  public.my_admin_role(),
  public.submit_report(text, uuid, text, text),
  public.admin_list_reports(boolean, integer, integer),
  public.admin_list_accounts(text, text, integer, integer),
  public.admin_moderate_account(uuid, text, text),
  public.admin_set_admin(uuid, boolean),
  public.admin_delete_account(uuid),
  public.admin_resolve_report(uuid, text)
from public, anon;
grant execute on function
  public.my_admin_role(),
  public.submit_report(text, uuid, text, text),
  public.admin_list_reports(boolean, integer, integer),
  public.admin_list_accounts(text, text, integer, integer),
  public.admin_moderate_account(uuid, text, text),
  public.admin_set_admin(uuid, boolean),
  public.admin_delete_account(uuid),
  public.admin_resolve_report(uuid, text)
to authenticated;

commit;

-- ============================================================================================
-- Step 3: settings_chat
-- ============================================================================================

-- THSeries: account settings, in-app notifications and private chats.
-- Run once in Supabase > SQL Editor, after 20261215000000_admin.sql.
-- It only adds to the database; existing posts, ratings and accounts are untouched.

begin;

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Settings: personal details, extra emails, notification switches
-- ---------------------------------------------------------------------------

-- Real names are private. Posts, comments and chats show the username.
create table public.account_details (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  first_name  text not null default '' check (char_length(first_name) <= 60),
  middle_name text not null default '' check (char_length(middle_name) <= 60),
  last_name   text not null default '' check (char_length(last_name) <= 60)
);

-- A missing row means everything is on.
create table public.notification_preferences (
  user_id  uuid primary key references public.profiles (id) on delete cascade,
  comments boolean not null default true,
  ratings  boolean not null default true,
  messages boolean not null default true
);

-- Confirmed addresses other than the login email, which stays in auth.users.
create table public.account_emails (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  email    text not null,
  added_at timestamptz not null default now(),
  primary key (user_id, email)
);

alter table public.account_details enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.account_emails enable row level security;
revoke all on public.account_details, public.notification_preferences, public.account_emails from anon, authenticated;
grant all on public.account_details, public.notification_preferences, public.account_emails to service_role;

-- user_id is updatable only because an upsert writes every column it sends.
grant select, insert, update on public.account_details, public.notification_preferences to authenticated;
grant select, delete on public.account_emails to authenticated;

create policy "Members manage their own details" on public.account_details
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Members manage their own notification switches" on public.notification_preferences
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Members see their own emails" on public.account_emails
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Members delete their own emails" on public.account_emails
  for delete to authenticated using (user_id = (select auth.uid()));

-- Supabase Auth switches the login email once the new address is confirmed.
-- The old one, already confirmed, stays on the account until its owner deletes it.
create function private.keep_previous_email() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.account_emails where user_id = new.id and lower(email) = lower(new.email);
  if coalesce(old.email, '') <> '' and old.email_confirmed_at is not null then
    insert into public.account_emails (user_id, email)
    select p.id, old.email from public.profiles p where p.id = new.id
    on conflict do nothing;
  end if;
  return null;
end;
$$;
create trigger keep_previous_email after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.keep_previous_email();

-- ---------------------------------------------------------------------------
-- Actions that ask for the password again. They return false when it is wrong
-- (an exception would undo the count of failed attempts).
-- ---------------------------------------------------------------------------

create table private.password_attempts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  tries   integer not null default 1,
  since   timestamptz not null default now()
);

create function private.check_password(p_password text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_me    uuid := (select auth.uid());
  v_hash  text;
  v_tries integer;
begin
  if v_me is null then
    raise exception 'Log in first.' using errcode = '42501';
  end if;
  if private.is_restricted() then
    raise exception 'Your account is locked, so you can''t do this.' using errcode = '42501';
  end if;
  select encrypted_password into v_hash from auth.users where id = v_me;
  if coalesce(v_hash, '') = '' then
    raise exception 'Your account has no password yet. Use "Forgot your password?" on the login page to set one.';
  end if;

  insert into private.password_attempts as a (user_id) values (v_me)
  on conflict (user_id) do update
  set tries = case when a.since < now() - interval '15 minutes' then 1 else a.tries + 1 end,
      since = case when a.since < now() - interval '15 minutes' then now() else a.since end
  returning tries into v_tries;
  if v_tries > 5 then
    raise exception 'Too many wrong passwords. Try again in 15 minutes.';
  end if;

  if extensions.crypt(p_password, v_hash) is distinct from v_hash then
    return false;
  end if;
  delete from private.password_attempts where user_id = v_me;
  return true;
end;
$$;

create function public.set_login_email(p_email text, p_password text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if not exists (select 1 from public.account_emails where user_id = v_me and email = p_email) then
    raise exception 'That email is not on your account.';
  end if;
  if not private.check_password(p_password) then
    return false;
  end if;
  begin
    update auth.users set email = p_email, updated_at = now() where id = v_me;
  exception when unique_violation then
    raise exception 'That email is now used by another account.';
  end;
  update auth.identities
  set identity_data = identity_data || jsonb_build_object('email', p_email), updated_at = now()
  where user_id = v_me and provider = 'email';
  return true;
end;
$$;

-- Deletes the login, the profile, and everything tied to it.
create function public.delete_my_account(p_password text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if public.my_admin_role() = 'super_admin' then
    raise exception 'You are the super admin. Hand that role to another account before deleting this one.';
  end if;
  if not private.check_password(p_password) then
    return false;
  end if;
  delete from auth.users where id = (select auth.uid());
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Chats between two members
-- ---------------------------------------------------------------------------

create table public.conversations (
  id              uuid primary key default gen_random_uuid(),
  user_a          uuid not null references public.profiles (id) on delete cascade,
  user_b          uuid not null references public.profiles (id) on delete cascade,
  last_message    text not null default '',
  last_sender_id  uuid,
  last_message_at timestamptz,
  created_at      timestamptz not null default now(),
  check (user_a < user_b),
  unique (user_a, user_b)
);
create index conversations_user_b_idx on public.conversations (user_b);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid not null references public.profiles (id) on delete cascade,
  body            text not null default '' check (char_length(body) <= 2000),
  image_path      text check (image_path like sender_id::text || '/' || conversation_id::text || '/%'),
  created_at      timestamptz not null default now(),
  check (btrim(body) <> '' or image_path is not null)
);
create index messages_conversation_idx on public.messages (conversation_id, created_at desc);
create index messages_sender_idx on public.messages (sender_id);

-- Each person's own view of a chat. Each time is the last_message_at it covers,
-- so a newer message makes the chat unread, unarchived or visible again.
create table public.conversation_settings (
  user_id         uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  read_at         timestamptz,
  archived_at     timestamptz,
  cleared_at      timestamptz,
  primary key (user_id, conversation_id)
);
create index conversation_settings_conversation_idx on public.conversation_settings (conversation_id);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.conversation_settings enable row level security;
revoke all on public.conversations, public.messages, public.conversation_settings from anon, authenticated;
grant all on public.conversations, public.messages, public.conversation_settings to service_role;
grant select on public.conversations, public.messages to authenticated;
-- The sender picks the id so a retry can't post the same message twice.
grant insert (id, conversation_id, sender_id, body, image_path) on public.messages to authenticated;

create policy "Participants see their chats" on public.conversations
  for select to authenticated using ((select auth.uid()) in (user_a, user_b));
create policy "Participants read messages" on public.messages
  for select to authenticated
  using (exists (
    select 1 from public.conversations c
    where c.id = conversation_id and (select auth.uid()) in (c.user_a, c.user_b)
  ));
create policy "Participants send messages" on public.messages
  for insert to authenticated
  with check (sender_id = (select auth.uid()) and exists (
    select 1 from public.conversations c
    where c.id = conversation_id and (select auth.uid()) in (c.user_a, c.user_b)
  ));

-- Finds or creates the chat with another member.
create function public.start_conversation(p_user_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_id uuid;
begin
  if v_me is null then
    raise exception 'Log in to chat.' using errcode = '42501';
  end if;
  if private.is_restricted() then
    raise exception 'Your account is locked, so you can''t do this.' using errcode = '42501';
  end if;
  if p_user_id = v_me then
    raise exception 'You can''t chat with yourself.';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) or p_user_id = any (private.banned_ids()) then
    raise exception 'That member is no longer here.';
  end if;
  insert into public.conversations (user_a, user_b)
  values (least(v_me, p_user_id), greatest(v_me, p_user_id))
  on conflict do nothing;
  select id into v_id from public.conversations
  where user_a = least(v_me, p_user_id) and user_b = greatest(v_me, p_user_id);
  return v_id;
end;
$$;

-- hidden: nothing sent yet, or deleted by this person with nothing new since.
create function public.my_conversations()
returns table (
  id uuid, other_id uuid, other_username text, other_avatar_url text,
  last_message text, last_sender_id uuid, last_message_at timestamptz,
  cleared_at timestamptz, unread boolean, archived boolean, hidden boolean
)
language sql stable security definer set search_path = ''
as $$
  select c.id, p.id, p.username, p.avatar_url,
         c.last_message, c.last_sender_id, c.last_message_at, s.cleared_at,
         coalesce(c.last_sender_id <> (select auth.uid())
                  and c.last_message_at > coalesce(s.read_at, '-infinity'), false),
         coalesce(s.archived_at >= c.last_message_at, false),
         c.last_message_at is null or coalesce(s.cleared_at >= c.last_message_at, false)
  from public.conversations c
  join public.profiles p on p.id = case when c.user_a = (select auth.uid()) then c.user_b else c.user_a end
  left join public.conversation_settings s on s.conversation_id = c.id and s.user_id = (select auth.uid())
  where (select auth.uid()) in (c.user_a, c.user_b)
    and p.id <> all ((select private.banned_ids())::uuid[])
  order by c.last_message_at desc nulls last, c.id
  limit 300
$$;

create function public.update_conversation(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_at timestamptz;
begin
  if p_action is null or p_action not in ('read', 'archive', 'unarchive', 'delete') then
    raise exception 'Choose read, archive, unarchive or delete.';
  end if;
  select last_message_at into v_at from public.conversations
  where id = p_id and v_me in (user_a, user_b);
  if not found then
    raise exception 'That chat is no longer here.' using errcode = '42501';
  end if;

  insert into public.conversation_settings (user_id, conversation_id) values (v_me, p_id)
  on conflict do nothing;
  update public.conversation_settings
  set read_at     = case when p_action in ('read', 'delete') then v_at else read_at end,
      archived_at = case p_action when 'archive' then v_at when 'unarchive' then null else archived_at end,
      cleared_at  = case when p_action = 'delete' then v_at else cleared_at end
  where user_id = v_me and conversation_id = p_id;

  if p_action in ('read', 'delete') then
    update public.notifications set read_at = now()
    where user_id = v_me and conversation_id = p_id and read_at is null;
  end if;
end;
$$;

-- Chat photos are private: <sender id>/<conversation id>/<file>, opened with short-lived links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-images', 'chat-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "THSeries: chat participants see photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'chat-images' and (
    (storage.foldername(objects.name))[1] = (select auth.uid())::text
    or exists (
      select 1 from public.conversations c
      where c.id::text = (storage.foldername(objects.name))[2] and (select auth.uid()) in (c.user_a, c.user_b)
    )
  ));
create policy "THSeries: chat participants upload photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'chat-images'
    and (storage.foldername(objects.name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.conversations c
      where c.id::text = (storage.foldername(objects.name))[2] and (select auth.uid()) in (c.user_a, c.user_b)
    ));
create policy "THSeries: senders delete their chat photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'chat-images' and (storage.foldername(objects.name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- In-app notifications, written only by the triggers below
-- ---------------------------------------------------------------------------

create table public.notifications (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  actor_id        uuid not null references public.profiles (id) on delete cascade,
  kind            text not null check (kind in ('comment', 'rating', 'message')),
  post_id         uuid references public.posts (id) on delete cascade,
  comment_id      uuid references public.comments (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete cascade,
  excerpt         text not null default '',
  read_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_actor_idx on public.notifications (actor_id);
create index notifications_post_idx on public.notifications (post_id);
create index notifications_comment_idx on public.notifications (comment_id);
create index notifications_conversation_idx on public.notifications (conversation_id);
-- One unread notification per person and thing: five messages in a row stay one line.
create unique index notifications_unread_key on public.notifications
  (user_id, actor_id, kind, (coalesce(post_id, conversation_id))) where read_at is null;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant all on public.notifications to service_role;
grant select, update (read_at) on public.notifications to authenticated;
create policy "Members see their notifications" on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()) and actor_id <> all ((select private.banned_ids())::uuid[]));
create policy "Members mark their notifications read" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function private.notify(
  p_user uuid, p_actor uuid, p_kind text, p_excerpt text, p_post uuid, p_comment uuid, p_conversation uuid
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_user is null or p_user = p_actor or exists (
    select 1 from public.notification_preferences n
    where n.user_id = p_user
      and not case p_kind when 'comment' then n.comments when 'rating' then n.ratings else n.messages end
  ) then
    return;
  end if;
  -- A chat keeps a single line in the list, not one per message.
  delete from public.notifications
  where user_id = p_user and conversation_id = p_conversation and read_at is not null;
  insert into public.notifications (user_id, actor_id, kind, excerpt, post_id, comment_id, conversation_id)
  values (p_user, p_actor, p_kind, left(p_excerpt, 140), p_post, p_comment, p_conversation)
  on conflict (user_id, actor_id, kind, (coalesce(post_id, conversation_id))) where read_at is null
  do update set excerpt = excluded.excerpt, comment_id = excluded.comment_id, created_at = now();
end;
$$;

create function private.on_comment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.notify((select user_id from public.posts where id = new.post_id),
    new.user_id, 'comment', btrim(new.body), new.post_id, new.id, null);
  return null;
end;
$$;
create trigger notify_comment after insert on public.comments
  for each row execute function private.on_comment();

create function private.on_rating() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.notify((select user_id from public.posts where id = new.post_id),
    new.user_id, 'rating', new.score::text, new.post_id, null, null);
  return null;
end;
$$;
create trigger notify_rating after insert on public.ratings
  for each row execute function private.on_rating();

create function private.on_message() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_preview text := case when btrim(new.body) = '' then 'Sent a photo' else left(btrim(new.body), 140) end;
  v_other   uuid;
begin
  update public.conversations
  set last_message = v_preview, last_sender_id = new.sender_id,
      last_message_at = greatest(last_message_at, new.created_at)
  where id = new.conversation_id
  returning case when user_a = new.sender_id then user_b else user_a end into v_other;
  perform private.notify(v_other, new.sender_id, 'message', v_preview, null, null, new.conversation_id);
  -- Replying counts as having read what came before.
  update public.notifications set read_at = now()
  where user_id = new.sender_id and conversation_id = new.conversation_id and read_at is null;
  return null;
end;
$$;
create trigger after_message after insert on public.messages
  for each row execute function private.on_message();

-- Locked members can read but not write, as everywhere else.
create trigger block_restricted_account before insert on public.messages
  for each statement execute function private.block_restricted_account();
create trigger block_restricted_account before insert or update on public.account_details
  for each statement execute function private.block_restricted_account();

-- ---------------------------------------------------------------------------
-- Live updates. Realtime applies the same read policies as any other request,
-- so private rows only reach the people allowed to see them.
-- (comments and account_moderation are already live.)
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table
  public.messages, public.notifications,
  public.posts, public.ratings, public.artists, public.profiles,
  public.reports;

-- Admins read reports through admin_list_reports; this lets the dashboard hear about new ones.
grant select on public.reports to authenticated;
create policy "Admins see reports" on public.reports
  for select to authenticated using ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------

revoke execute on function
  private.keep_previous_email(), private.check_password(text), private.on_comment(), private.on_rating(),
  private.on_message(), private.notify(uuid, uuid, text, text, uuid, uuid, uuid)
from public, anon, authenticated;

revoke execute on function
  public.set_login_email(text, text), public.delete_my_account(text), public.start_conversation(uuid),
  public.my_conversations(), public.update_conversation(uuid, text)
from public, anon;
grant execute on function
  public.set_login_email(text, text), public.delete_my_account(text), public.start_conversation(uuid),
  public.my_conversations(), public.update_conversation(uuid, text)
to authenticated;

commit;

-- ============================================================================================
-- Step 4: visits
-- ============================================================================================

-- THSeries: counts visits to posts, for "Most visited".
-- It only adds to the database, and running it twice is harmless.

begin;

-- Kept apart from public.posts so a visit doesn't count as an edit:
-- no post triggers fire and nothing is sent to everyone's live updates.
create table if not exists public.post_visits (
  post_id uuid primary key references public.posts (id) on delete cascade,
  visits  bigint not null default 0
);
alter table public.post_visits enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'post_visits' and policyname = 'Visit counts are public'
  ) then
    create policy "Visit counts are public" on public.post_visits for select using (true);
  end if;
end;
$$;

-- Visitors can read the counts. Only record_visit() changes them.
revoke all on public.post_visits from public, anon, authenticated;
grant select on public.post_visits to anon, authenticated;
grant all on public.post_visits to service_role;

-- Same view as before with visit_count added at the end.
create or replace view public.posts_with_stats with (security_invoker = true) as
select
  p.id, p.user_id, p.title, p.type, p.genres, p.release_year,
  p.content, p.poster_url, p.created_at,
  (select round(avg(r.score), 2) from public.ratings r where r.post_id = p.id) as avg_rating,
  (select count(*) from public.ratings r where r.post_id = p.id) as rating_count,
  (select count(*) from public.comments c where c.post_id = p.id) as comment_count,
  coalesce((select v.visits from public.post_visits v where v.post_id = p.id), 0) as visit_count
from public.posts p;

-- Adds one visit. Authors opening their own post are not counted.
create or replace function public.record_visit(p_post_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.post_visits as v (post_id, visits)
  select p.id, 1 from public.posts p
  where p.id = p_post_id and p.user_id is distinct from (select auth.uid())
  on conflict (post_id) do update set visits = v.visits + 1;
$$;
revoke execute on function public.record_visit(uuid) from public;
grant execute on function public.record_visit(uuid) to anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 5: edits_and_lists
-- ============================================================================================

-- THSeries: number of episodes, favorites, watchlists, and edits that members
-- suggest to a post and its publisher approves or rejects.
-- Existing posts and accounts are untouched, and running it twice is harmless.

begin;

-- ---------------------------------------------------------------------------
-- Number of episodes (series only, optional)
-- ---------------------------------------------------------------------------

alter table public.posts add column if not exists episodes integer check (episodes between 1 and 10000);
grant insert (episodes), update (episodes) on public.posts to authenticated;

-- Same view as before with episodes added at the end.
create or replace view public.posts_with_stats with (security_invoker = true) as
select
  p.id, p.user_id, p.title, p.type, p.genres, p.release_year,
  p.content, p.poster_url, p.created_at,
  (select round(avg(r.score), 2) from public.ratings r where r.post_id = p.id) as avg_rating,
  (select count(*) from public.ratings r where r.post_id = p.id) as rating_count,
  (select count(*) from public.comments c where c.post_id = p.id) as comment_count,
  coalesce((select v.visits from public.post_visits v where v.post_id = p.id), 0) as visit_count,
  p.episodes
from public.posts p;

-- Same function as before with p_episodes added. The old one has to go, or the two would clash.
drop function if exists public.save_post(text, text, text[], integer, text, text, uuid[], uuid);
create or replace function public.save_post(
  p_title        text,
  p_type         text,
  p_genres       text[],
  p_release_year integer,
  p_content      text,
  p_poster_url   text default null,
  p_artist_ids   uuid[] default '{}',
  p_id           uuid default null,
  p_episodes     integer default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id       uuid;
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
begin
  if p_id is null then
    insert into public.posts (user_id, title, type, genres, release_year, content, poster_url, episodes)
    values ((select auth.uid()), btrim(p_title), p_type, p_genres, p_release_year, btrim(p_content), p_poster_url,
            v_episodes)
    returning id into v_id;
  else
    update public.posts
    set title = btrim(p_title), type = p_type, genres = p_genres, release_year = p_release_year,
        content = btrim(p_content), poster_url = p_poster_url, episodes = v_episodes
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
revoke execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer)
  from public, anon;
grant execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Favorites and watchlists. Private: members only see their own.
-- Not sent through live updates, because those announce deletions to everyone.
-- ---------------------------------------------------------------------------

create table if not exists public.favorites (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  post_id    uuid not null references public.posts (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index if not exists favorites_post_idx on public.favorites (post_id);

create table if not exists public.watchlist (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  post_id    uuid not null references public.posts (id) on delete cascade,
  status     text not null check (status in ('plan', 'watching', 'completed')),
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index if not exists watchlist_post_idx on public.watchlist (post_id);

alter table public.favorites enable row level security;
alter table public.watchlist enable row level security;
revoke all on public.favorites, public.watchlist from public, anon, authenticated;
grant all on public.favorites, public.watchlist to service_role;
grant select, insert (user_id, post_id), delete on public.favorites to authenticated;
-- user_id and post_id are updatable only because an upsert writes every column it sends.
grant select, insert (user_id, post_id, status), update (user_id, post_id, status), delete
  on public.watchlist to authenticated;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'favorites') then
    create policy "Members manage their favorites" on public.favorites for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'watchlist') then
    create policy "Members manage their watchlist" on public.watchlist for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  end if;
end;
$$;
create or replace trigger block_restricted_account before insert or update or delete on public.favorites
  for each statement execute function private.block_restricted_account();
create or replace trigger block_restricted_account before insert or update or delete on public.watchlist
  for each statement execute function private.block_restricted_account();

-- ---------------------------------------------------------------------------
-- Suggested edits
-- ---------------------------------------------------------------------------

create table if not exists public.post_edits (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references public.posts (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  -- Only the fields that differ, so approving never undoes the publisher's other changes.
  changes     jsonb not null,
  note        text not null default '' check (char_length(note) <= 500),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists post_edits_post_idx on public.post_edits (post_id);
create index if not exists post_edits_user_idx on public.post_edits (user_id, created_at desc);
create unique index if not exists post_edits_one_pending on public.post_edits (post_id, user_id) where status = 'pending';

-- Seen by the person who suggested it and the publisher. Written only by the functions below.
alter table public.post_edits enable row level security;
revoke all on public.post_edits from public, anon, authenticated;
grant select on public.post_edits to authenticated;
grant all on public.post_edits to service_role;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'post_edits') then
    create policy "Suggester and publisher see edits" on public.post_edits for select to authenticated using (
      user_id = (select auth.uid())
      or (
        user_id <> all ((select private.banned_ids())::uuid[])
        and exists (select 1 from public.posts p where p.id = post_id and p.user_id = (select auth.uid()))
      )
    );
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'post_edits'
  ) then
    alter publication supabase_realtime add table public.post_edits;
  end if;
end;
$$;
create or replace trigger block_restricted_account before insert or update or delete on public.post_edits
  for each statement execute function private.block_restricted_account();

-- ---------------------------------------------------------------------------
-- Notifications for edits
-- ---------------------------------------------------------------------------

alter table public.notification_preferences add column if not exists edits boolean not null default true;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('comment', 'rating', 'message', 'edit_request', 'edit_approved', 'edit_rejected'));

-- As before, plus the edit kinds.
create or replace function private.notify(
  p_user uuid, p_actor uuid, p_kind text, p_excerpt text, p_post uuid, p_comment uuid, p_conversation uuid
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_user is null or p_user = p_actor or exists (
    select 1 from public.notification_preferences n
    where n.user_id = p_user
      and not case p_kind
        when 'comment' then n.comments
        when 'rating' then n.ratings
        when 'message' then n.messages
        else n.edits
      end
  ) then
    return;
  end if;
  -- A chat keeps a single line in the list, not one per message.
  delete from public.notifications
  where user_id = p_user and conversation_id = p_conversation and read_at is not null;
  insert into public.notifications (user_id, actor_id, kind, excerpt, post_id, comment_id, conversation_id)
  values (p_user, p_actor, p_kind, left(p_excerpt, 140), p_post, p_comment, p_conversation)
  on conflict (user_id, actor_id, kind, (coalesce(post_id, conversation_id))) where read_at is null
  do update set excerpt = excluded.excerpt, comment_id = excluded.comment_id, created_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Suggest, withdraw, review
-- ---------------------------------------------------------------------------

create or replace function public.submit_post_edit(
  p_post_id uuid, p_title text, p_type text, p_genres text[], p_release_year integer,
  p_content text, p_poster_url text, p_artist_ids uuid[], p_note text default '', p_episodes integer default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_post    public.posts;
  v_title   text := btrim(coalesce(p_title, ''));
  v_content text := btrim(coalesce(p_content, ''));
  v_genres  text[] := coalesce(p_genres, '{}');
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_new     uuid[];
  v_old     uuid[];
  v_changes jsonb := '{}';
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'Log in to suggest an edit.' using errcode = '42501';
  end if;
  select * into v_post from public.posts
  where id = p_post_id and user_id <> all (private.banned_ids());
  if v_post.id is null then
    raise exception 'That post no longer exists.';
  end if;
  if v_post.user_id = v_me then
    raise exception 'This is your post, so you can edit it directly.';
  end if;
  if exists (select 1 from public.post_edits where post_id = p_post_id and user_id = v_me and status = 'pending') then
    raise exception 'You already have an edit waiting on this post. Withdraw it to send another.';
  end if;

  -- The same limits as public.posts, checked now so that approving can't fail later.
  if char_length(v_title) not between 1 and 200
     or p_type is null or p_type not in ('Movie', 'Series')
     or cardinality(v_genres) not between 1 and 6 or array_position(v_genres, null) is not null
     or exists (select 1 from unnest(v_genres) g where char_length(g) > 40)
     or p_release_year is null or p_release_year not between 1870 and 2100
     or v_episodes not between 1 and 10000
     or char_length(v_content) not between 1 and 10000
     or (p_poster_url is not null and (p_poster_url !~* '^https?://' or char_length(p_poster_url) > 2000)) then
    raise exception 'Check the title, type, genres, year, episodes, synopsis and poster.';
  end if;

  select coalesce(array_agg(id order by id), '{}') into v_new
  from public.artists where id = any (coalesce(p_artist_ids, '{}'));
  select coalesce(array_agg(artist_id order by artist_id), '{}') into v_old
  from public.post_artists where post_id = p_post_id;

  if v_title <> v_post.title then v_changes := v_changes || jsonb_build_object('title', v_title); end if;
  if p_type <> v_post.type then v_changes := v_changes || jsonb_build_object('type', p_type); end if;
  if not (v_genres @> v_post.genres and v_genres <@ v_post.genres) then
    v_changes := v_changes || jsonb_build_object('genres', v_genres);
  end if;
  if p_release_year <> v_post.release_year then
    v_changes := v_changes || jsonb_build_object('release_year', p_release_year);
  end if;
  if v_episodes is distinct from v_post.episodes then
    v_changes := v_changes || jsonb_build_object('episodes', v_episodes);
  end if;
  if v_content <> v_post.content then v_changes := v_changes || jsonb_build_object('content', v_content); end if;
  if p_poster_url is distinct from v_post.poster_url then
    v_changes := v_changes || jsonb_build_object('poster_url', p_poster_url);
  end if;
  if v_new <> v_old then v_changes := v_changes || jsonb_build_object('artist_ids', v_new); end if;
  if v_changes = '{}' then
    raise exception 'Change something before sending.';
  end if;

  insert into public.post_edits (post_id, user_id, changes, note)
  values (p_post_id, v_me, v_changes, btrim(coalesce(p_note, '')))
  returning id into v_id;
  perform private.notify(v_post.user_id, v_me, 'edit_request', btrim(coalesce(p_note, '')), p_post_id, null, null);
  return v_id;
end;
$$;

create or replace function public.withdraw_post_edit(p_edit_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_post uuid;
begin
  delete from public.post_edits
  where id = p_edit_id and user_id = (select auth.uid()) and status = 'pending'
  returning post_id into v_post;
  if v_post is null then
    raise exception 'This edit was already answered or withdrawn.';
  end if;
  delete from public.notifications
  where actor_id = (select auth.uid()) and post_id = v_post and kind = 'edit_request' and read_at is null;
end;
$$;

-- p_poster_url: the publisher's own copy of a suggested poster that was uploaded here.
create or replace function public.review_post_edit(p_edit_id uuid, p_approve boolean, p_poster_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_edit    public.post_edits;
  c         jsonb;
  v_artists uuid[];
begin
  select e.* into v_edit from public.post_edits e
  join public.posts p on p.id = e.post_id
  where e.id = p_edit_id and p.user_id = v_me
  for update of e;
  if v_edit.id is null then
    raise exception 'Edit not found. It may have been withdrawn.' using errcode = '42501';
  end if;
  if v_edit.status <> 'pending' then
    raise exception 'This edit was already answered.';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or reject.';
  end if;

  if p_approve then
    c := v_edit.changes;
    update public.posts set
      title        = coalesce(c ->> 'title', title),
      type         = coalesce(c ->> 'type', type),
      genres       = case when c ? 'genres' then array(select jsonb_array_elements_text(c -> 'genres')) else genres end,
      release_year = coalesce((c ->> 'release_year')::integer, release_year),
      episodes     = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'episodes' then (c ->> 'episodes')::integer
                       else episodes
                     end,
      content      = coalesce(c ->> 'content', content),
      poster_url   = case
                       when not c ? 'poster_url' then poster_url
                       when c ->> 'poster_url' is null then null
                       else coalesce(p_poster_url, c ->> 'poster_url')
                     end
    where id = v_edit.post_id;

    if c ? 'artist_ids' then
      v_artists := array(select x::uuid from jsonb_array_elements_text(c -> 'artist_ids') x);
      delete from public.post_artists where post_id = v_edit.post_id and artist_id <> all (v_artists);
      insert into public.post_artists (post_id, artist_id)
      select v_edit.post_id, a.id from public.artists a where a.id = any (v_artists) -- skips artists removed since
      on conflict do nothing;
    end if;
  end if;

  update public.post_edits
  set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now()
  where id = p_edit_id;
  update public.notifications set read_at = now()
  where user_id = v_me and actor_id = v_edit.user_id and post_id = v_edit.post_id
    and kind = 'edit_request' and read_at is null;
  perform private.notify(v_edit.user_id, v_me, case when p_approve then 'edit_approved' else 'edit_rejected' end,
    '', v_edit.post_id, null, null);
end;
$$;

revoke execute on function
  public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer),
  public.withdraw_post_edit(uuid), public.review_post_edit(uuid, boolean, text)
from public, anon;
grant execute on function
  public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer),
  public.withdraw_post_edit(uuid), public.review_post_edit(uuid, boolean, text)
to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 6: release_month
-- ============================================================================================

-- THSeries: release month for series (optional).
-- Existing posts are untouched, and running it twice is harmless.

begin;

alter table public.posts add column if not exists release_month integer check (release_month between 1 and 12);
grant insert (release_month), update (release_month) on public.posts to authenticated;

-- Same view as before with release_month added at the end.
create or replace view public.posts_with_stats with (security_invoker = true) as
select
  p.id, p.user_id, p.title, p.type, p.genres, p.release_year,
  p.content, p.poster_url, p.created_at,
  (select round(avg(r.score), 2) from public.ratings r where r.post_id = p.id) as avg_rating,
  (select count(*) from public.ratings r where r.post_id = p.id) as rating_count,
  (select count(*) from public.comments c where c.post_id = p.id) as comment_count,
  coalesce((select v.visits from public.post_visits v where v.post_id = p.id), 0) as visit_count,
  p.episodes,
  p.release_month
from public.posts p;

-- Same functions as before with the month added. The old versions have to go, or the two would clash.
drop function if exists public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer);
create or replace function public.save_post(
  p_title        text,
  p_type         text,
  p_genres       text[],
  p_release_year integer,
  p_content      text,
  p_poster_url   text default null,
  p_artist_ids   uuid[] default '{}',
  p_id           uuid default null,
  p_episodes     integer default null,
  p_release_month integer default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id       uuid;
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_month    integer := case when p_type = 'Series' then p_release_month end;
begin
  if p_id is null then
    insert into public.posts (user_id, title, type, genres, release_year, content, poster_url, episodes,
                              release_month)
    values ((select auth.uid()), btrim(p_title), p_type, p_genres, p_release_year, btrim(p_content), p_poster_url,
            v_episodes, v_month)
    returning id into v_id;
  else
    update public.posts
    set title = btrim(p_title), type = p_type, genres = p_genres, release_year = p_release_year,
        content = btrim(p_content), poster_url = p_poster_url, episodes = v_episodes,
        release_month = v_month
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
revoke execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer)
  from public, anon;
grant execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer)
  to authenticated;

drop function if exists public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer);
create or replace function public.submit_post_edit(
  p_post_id uuid, p_title text, p_type text, p_genres text[], p_release_year integer,
  p_content text, p_poster_url text, p_artist_ids uuid[], p_note text default '', p_episodes integer default null,
  p_release_month integer default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_post    public.posts;
  v_title   text := btrim(coalesce(p_title, ''));
  v_content text := btrim(coalesce(p_content, ''));
  v_genres  text[] := coalesce(p_genres, '{}');
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_month   integer := case when p_type = 'Series' then p_release_month end;
  v_new     uuid[];
  v_old     uuid[];
  v_changes jsonb := '{}';
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'Log in to suggest an edit.' using errcode = '42501';
  end if;
  select * into v_post from public.posts
  where id = p_post_id and user_id <> all (private.banned_ids());
  if v_post.id is null then
    raise exception 'That post no longer exists.';
  end if;
  if v_post.user_id = v_me then
    raise exception 'This is your post, so you can edit it directly.';
  end if;
  if exists (select 1 from public.post_edits where post_id = p_post_id and user_id = v_me and status = 'pending') then
    raise exception 'You already have an edit waiting on this post. Withdraw it to send another.';
  end if;

  -- The same limits as public.posts, checked now so that approving can't fail later.
  if char_length(v_title) not between 1 and 200
     or p_type is null or p_type not in ('Movie', 'Series')
     or cardinality(v_genres) not between 1 and 6 or array_position(v_genres, null) is not null
     or exists (select 1 from unnest(v_genres) g where char_length(g) > 40)
     or p_release_year is null or p_release_year not between 1870 and 2100
     or v_episodes not between 1 and 10000
     or v_month not between 1 and 12
     or char_length(v_content) not between 1 and 10000
     or (p_poster_url is not null and (p_poster_url !~* '^https?://' or char_length(p_poster_url) > 2000)) then
    raise exception 'Check the title, type, genres, year, month, episodes, synopsis and poster.';
  end if;

  select coalesce(array_agg(id order by id), '{}') into v_new
  from public.artists where id = any (coalesce(p_artist_ids, '{}'));
  select coalesce(array_agg(artist_id order by artist_id), '{}') into v_old
  from public.post_artists where post_id = p_post_id;

  if v_title <> v_post.title then v_changes := v_changes || jsonb_build_object('title', v_title); end if;
  if p_type <> v_post.type then v_changes := v_changes || jsonb_build_object('type', p_type); end if;
  if not (v_genres @> v_post.genres and v_genres <@ v_post.genres) then
    v_changes := v_changes || jsonb_build_object('genres', v_genres);
  end if;
  if p_release_year <> v_post.release_year then
    v_changes := v_changes || jsonb_build_object('release_year', p_release_year);
  end if;
  if v_month is distinct from v_post.release_month then
    v_changes := v_changes || jsonb_build_object('release_month', v_month);
  end if;
  if v_episodes is distinct from v_post.episodes then
    v_changes := v_changes || jsonb_build_object('episodes', v_episodes);
  end if;
  if v_content <> v_post.content then v_changes := v_changes || jsonb_build_object('content', v_content); end if;
  if p_poster_url is distinct from v_post.poster_url then
    v_changes := v_changes || jsonb_build_object('poster_url', p_poster_url);
  end if;
  if v_new <> v_old then v_changes := v_changes || jsonb_build_object('artist_ids', v_new); end if;
  if v_changes = '{}' then
    raise exception 'Change something before sending.';
  end if;

  insert into public.post_edits (post_id, user_id, changes, note)
  values (p_post_id, v_me, v_changes, btrim(coalesce(p_note, '')))
  returning id into v_id;
  perform private.notify(v_post.user_id, v_me, 'edit_request', btrim(coalesce(p_note, '')), p_post_id, null, null);
  return v_id;
end;
$$;
revoke execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer)
  from public, anon;
grant execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer)
  to authenticated;

create or replace function public.review_post_edit(p_edit_id uuid, p_approve boolean, p_poster_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_edit    public.post_edits;
  c         jsonb;
  v_artists uuid[];
begin
  select e.* into v_edit from public.post_edits e
  join public.posts p on p.id = e.post_id
  where e.id = p_edit_id and p.user_id = v_me
  for update of e;
  if v_edit.id is null then
    raise exception 'Edit not found. It may have been withdrawn.' using errcode = '42501';
  end if;
  if v_edit.status <> 'pending' then
    raise exception 'This edit was already answered.';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or reject.';
  end if;

  if p_approve then
    c := v_edit.changes;
    update public.posts set
      title        = coalesce(c ->> 'title', title),
      type         = coalesce(c ->> 'type', type),
      genres       = case when c ? 'genres' then array(select jsonb_array_elements_text(c -> 'genres')) else genres end,
      release_year = coalesce((c ->> 'release_year')::integer, release_year),
      release_month = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'release_month' then (c ->> 'release_month')::integer
                       else release_month
                     end,
      episodes     = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'episodes' then (c ->> 'episodes')::integer
                       else episodes
                     end,
      content      = coalesce(c ->> 'content', content),
      poster_url   = case
                       when not c ? 'poster_url' then poster_url
                       when c ->> 'poster_url' is null then null
                       else coalesce(p_poster_url, c ->> 'poster_url')
                     end
    where id = v_edit.post_id;

    if c ? 'artist_ids' then
      v_artists := array(select x::uuid from jsonb_array_elements_text(c -> 'artist_ids') x);
      delete from public.post_artists where post_id = v_edit.post_id and artist_id <> all (v_artists);
      insert into public.post_artists (post_id, artist_id)
      select v_edit.post_id, a.id from public.artists a where a.id = any (v_artists) -- skips artists removed since
      on conflict do nothing;
    end if;
  end if;

  update public.post_edits
  set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now()
  where id = p_edit_id;
  update public.notifications set read_at = now()
  where user_id = v_me and actor_id = v_edit.user_id and post_id = v_edit.post_id
    and kind = 'edit_request' and read_at is null;
  perform private.notify(v_edit.user_id, v_me, case when p_approve then 'edit_approved' else 'edit_rejected' end,
    '', v_edit.post_id, null, null);
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 7: artist_details
-- ============================================================================================

-- THSeries: native name, birthday, gender and nationality for artists (all optional).
-- Age and zodiac sign are worked out from the birthday, so they are not stored.
-- Existing artists are untouched, and running it twice is harmless.

begin;

alter table public.artists
  add column if not exists native_name text check (char_length(btrim(native_name)) between 1 and 120),
  add column if not exists birthday    date check (birthday between '1800-01-01' and '2100-12-31'),
  add column if not exists gender      text check (gender in ('Male', 'Female', 'Non-binary', 'Other')),
  add column if not exists nationality text check (char_length(btrim(nationality)) between 1 and 60);

grant insert (native_name, birthday, gender, nationality), update (native_name, birthday, gender, nationality)
  on public.artists to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 8: cast_parts
-- ============================================================================================

-- THSeries: what each artist did in a title: Actor, Support Role, Guest Role, Director or Writer.
-- Existing posts are untouched, and running it twice is harmless.

begin;

-- Null follows the artist's own role, which is how every artist was shown before.
alter table public.post_artists add column if not exists part text
  check (part in ('Actor', 'Support Role', 'Guest Role', 'Director', 'Writer', 'Creator'));

-- Same functions as before with the parts added, in the same order as the artists.
-- The old versions have to go, or the two would clash.
drop function if exists public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer);
create or replace function public.save_post(
  p_title        text,
  p_type         text,
  p_genres       text[],
  p_release_year integer,
  p_content      text,
  p_poster_url   text default null,
  p_artist_ids   uuid[] default '{}',
  p_id           uuid default null,
  p_episodes     integer default null,
  p_release_month integer default null,
  p_artist_parts text[] default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id       uuid;
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_month    integer := case when p_type = 'Series' then p_release_month end;
begin
  if p_id is null then
    insert into public.posts (user_id, title, type, genres, release_year, content, poster_url, episodes,
                              release_month)
    values ((select auth.uid()), btrim(p_title), p_type, p_genres, p_release_year, btrim(p_content), p_poster_url,
            v_episodes, v_month)
    returning id into v_id;
  else
    update public.posts
    set title = btrim(p_title), type = p_type, genres = p_genres, release_year = p_release_year,
        content = btrim(p_content), poster_url = p_poster_url, episodes = v_episodes,
        release_month = v_month
    where id = p_id and user_id = (select auth.uid())
    returning id into v_id;

    if v_id is null then
      raise exception 'Post not found, or you do not own it' using errcode = '42501';
    end if;

    delete from public.post_artists
    where post_id = v_id and (p_artist_parts is not null or not (artist_id = any (coalesce(p_artist_ids, '{}'))));
  end if;

  insert into public.post_artists (post_id, artist_id, part)
  select v_id, x.id, x.part
  from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}')) as x (id, part)
  where x.id is not null
  on conflict do nothing;

  return v_id;
end;
$$;
revoke execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[])
  from public, anon;
grant execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[])
  to authenticated;

drop function if exists public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer);
create or replace function public.submit_post_edit(
  p_post_id uuid, p_title text, p_type text, p_genres text[], p_release_year integer,
  p_content text, p_poster_url text, p_artist_ids uuid[], p_note text default '', p_episodes integer default null,
  p_release_month integer default null, p_artist_parts text[] default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_post    public.posts;
  v_title   text := btrim(coalesce(p_title, ''));
  v_content text := btrim(coalesce(p_content, ''));
  v_genres  text[] := coalesce(p_genres, '{}');
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_month   integer := case when p_type = 'Series' then p_release_month end;
  v_new     uuid[];
  v_old     uuid[];
  v_parts     text[];
  v_old_parts text[];
  v_changes jsonb := '{}';
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'Log in to suggest an edit.' using errcode = '42501';
  end if;
  select * into v_post from public.posts
  where id = p_post_id and user_id <> all (private.banned_ids());
  if v_post.id is null then
    raise exception 'That post no longer exists.';
  end if;
  if v_post.user_id = v_me then
    raise exception 'This is your post, so you can edit it directly.';
  end if;
  if exists (select 1 from public.post_edits where post_id = p_post_id and user_id = v_me and status = 'pending') then
    raise exception 'You already have an edit waiting on this post. Withdraw it to send another.';
  end if;

  -- The same limits as public.posts, checked now so that approving can't fail later.
  if char_length(v_title) not between 1 and 200
     or p_type is null or p_type not in ('Movie', 'Series')
     or cardinality(v_genres) not between 1 and 6 or array_position(v_genres, null) is not null
     or exists (select 1 from unnest(v_genres) g where char_length(g) > 40)
     or p_release_year is null or p_release_year not between 1870 and 2100
     or v_episodes not between 1 and 10000
     or v_month not between 1 and 12
     or char_length(v_content) not between 1 and 10000
     or (p_poster_url is not null and (p_poster_url !~* '^https?://' or char_length(p_poster_url) > 2000)) then
    raise exception 'Check the title, type, genres, year, month, episodes, synopsis and poster.';
  end if;

  if exists (select 1 from unnest(p_artist_parts) t
             where t not in ('Actor', 'Support Role', 'Guest Role', 'Director', 'Writer', 'Creator')) then
    raise exception 'Choose a role from the list for each artist.';
  end if;
  -- A part that isn't given stays as it is on the post, or follows the artist's own role.
  select coalesce(array_agg(y.id order by y.id), '{}'), coalesce(array_agg(y.part order by y.id), '{}')
  into v_new, v_parts
  from (
    select distinct on (a.id) a.id, coalesce(x.part, l.part, a.role) as part
    from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}')) as x (id, part)
    join public.artists a on a.id = x.id
    left join public.post_artists l on l.post_id = p_post_id and l.artist_id = a.id
    order by a.id
  ) y;
  select coalesce(array_agg(l.artist_id order by l.artist_id), '{}'),
         coalesce(array_agg(coalesce(l.part, a.role) order by l.artist_id), '{}')
  into v_old, v_old_parts
  from public.post_artists l join public.artists a on a.id = l.artist_id
  where l.post_id = p_post_id;

  if v_title <> v_post.title then v_changes := v_changes || jsonb_build_object('title', v_title); end if;
  if p_type <> v_post.type then v_changes := v_changes || jsonb_build_object('type', p_type); end if;
  if not (v_genres @> v_post.genres and v_genres <@ v_post.genres) then
    v_changes := v_changes || jsonb_build_object('genres', v_genres);
  end if;
  if p_release_year <> v_post.release_year then
    v_changes := v_changes || jsonb_build_object('release_year', p_release_year);
  end if;
  if v_month is distinct from v_post.release_month then
    v_changes := v_changes || jsonb_build_object('release_month', v_month);
  end if;
  if v_episodes is distinct from v_post.episodes then
    v_changes := v_changes || jsonb_build_object('episodes', v_episodes);
  end if;
  if v_content <> v_post.content then v_changes := v_changes || jsonb_build_object('content', v_content); end if;
  if p_poster_url is distinct from v_post.poster_url then
    v_changes := v_changes || jsonb_build_object('poster_url', p_poster_url);
  end if;
  if v_new <> v_old or v_parts <> v_old_parts then
    v_changes := v_changes || jsonb_build_object('artist_ids', v_new, 'artist_parts', v_parts);
  end if;
  if v_changes = '{}' then
    raise exception 'Change something before sending.';
  end if;

  insert into public.post_edits (post_id, user_id, changes, note)
  values (p_post_id, v_me, v_changes, btrim(coalesce(p_note, '')))
  returning id into v_id;
  perform private.notify(v_post.user_id, v_me, 'edit_request', btrim(coalesce(p_note, '')), p_post_id, null, null);
  return v_id;
end;
$$;
revoke execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[])
  from public, anon;
grant execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[])
  to authenticated;

create or replace function public.review_post_edit(p_edit_id uuid, p_approve boolean, p_poster_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_edit    public.post_edits;
  c         jsonb;
  v_artists uuid[];
begin
  select e.* into v_edit from public.post_edits e
  join public.posts p on p.id = e.post_id
  where e.id = p_edit_id and p.user_id = v_me
  for update of e;
  if v_edit.id is null then
    raise exception 'Edit not found. It may have been withdrawn.' using errcode = '42501';
  end if;
  if v_edit.status <> 'pending' then
    raise exception 'This edit was already answered.';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or reject.';
  end if;

  if p_approve then
    c := v_edit.changes;
    update public.posts set
      title        = coalesce(c ->> 'title', title),
      type         = coalesce(c ->> 'type', type),
      genres       = case when c ? 'genres' then array(select jsonb_array_elements_text(c -> 'genres')) else genres end,
      release_year = coalesce((c ->> 'release_year')::integer, release_year),
      release_month = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'release_month' then (c ->> 'release_month')::integer
                       else release_month
                     end,
      episodes     = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'episodes' then (c ->> 'episodes')::integer
                       else episodes
                     end,
      content      = coalesce(c ->> 'content', content),
      poster_url   = case
                       when not c ? 'poster_url' then poster_url
                       when c ->> 'poster_url' is null then null
                       else coalesce(p_poster_url, c ->> 'poster_url')
                     end
    where id = v_edit.post_id;

    if c ? 'artist_ids' then
      v_artists := array(select x::uuid from jsonb_array_elements_text(c -> 'artist_ids') x);
      delete from public.post_artists where post_id = v_edit.post_id and artist_id <> all (v_artists);
      insert into public.post_artists (post_id, artist_id, part)
      select v_edit.post_id, a.id, c -> 'artist_parts' ->> (x.n - 1)::integer
      from unnest(v_artists) with ordinality as x (id, n)
      join public.artists a on a.id = x.id -- skips artists removed since
      on conflict (post_id, artist_id) do update set part = coalesce(excluded.part, post_artists.part);
    end if;
  end if;

  update public.post_edits
  set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now()
  where id = p_edit_id;
  update public.notifications set read_at = now()
  where user_id = v_me and actor_id = v_edit.user_id and post_id = v_edit.post_id
    and kind = 'edit_request' and read_at is null;
  perform private.notify(v_edit.user_id, v_me, case when p_approve then 'edit_approved' else 'edit_rejected' end,
    '', v_edit.post_id, null, null);
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 9: anyone_edits_artists
-- ============================================================================================

-- THSeries: any logged-in member can correct any artist, not only the person who added it.
-- Only admins can delete artists, and locked or banned accounts still can't change anything.
-- Replaced by 20261224000000_change_requests.sql. Don't run this one again after that file.

begin;

drop policy if exists "Users update artists they added" on public.artists;
drop policy if exists "Admins update any artist" on public.artists;
drop policy if exists "Members update any artist" on public.artists;
-- Who added an artist can't be changed: created_by has no update permission.
create policy "Members update any artist" on public.artists
  for update to authenticated using (true) with check (true);

commit;

-- ============================================================================================
-- Step 10: artist_socials
-- ============================================================================================

-- THSeries: Instagram, TikTok and X usernames for artists (all optional).
-- Only the username is stored, without the @. The site builds the link from it.
-- Existing artists are untouched, and running it twice is harmless.

begin;

alter table public.artists
  add column if not exists instagram text check (instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  add column if not exists tiktok    text check (tiktok ~ '^[A-Za-z0-9._]{1,30}$'),
  add column if not exists x         text check (x ~ '^[A-Za-z0-9._]{1,30}$');

grant insert (instagram, tiktok, x), update (instagram, tiktok, x) on public.artists to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 11: change_requests
-- ============================================================================================

-- THSeries: change requests. Members ask for a change to an artist and an admin approves or
-- rejects it. Admins can also answer the requests on any movie or series, as its publisher can.
-- This replaces 20261222000000_anyone_edits_artists.sql: only admins change an artist directly now.
-- Existing artists, posts and requests are untouched, and running it twice is harmless.

begin;

drop policy if exists "Users update artists they added" on public.artists;
drop policy if exists "Members update any artist" on public.artists;
drop policy if exists "Admins update any artist" on public.artists;
create policy "Admins update any artist" on public.artists
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Requests about artists
-- ---------------------------------------------------------------------------

create table if not exists public.artist_edits (
  id          uuid primary key default gen_random_uuid(),
  artist_id   uuid not null references public.artists (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  -- Only the fields that differ, so approving one request never undoes another.
  changes     jsonb not null,
  note        text not null default '' check (char_length(note) <= 500),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists artist_edits_artist_idx on public.artist_edits (artist_id);
create index if not exists artist_edits_user_idx on public.artist_edits (user_id, created_at desc);
create index if not exists artist_edits_pending_idx on public.artist_edits (created_at) where status = 'pending';
create unique index if not exists artist_edits_one_pending
  on public.artist_edits (artist_id, user_id) where status = 'pending';

-- Seen by the person who asked and the admins. Written only by the functions below.
alter table public.artist_edits enable row level security;
revoke all on public.artist_edits from public, anon, authenticated;
grant select on public.artist_edits to authenticated;
grant all on public.artist_edits to service_role;
drop policy if exists "Requester and admins see artist requests" on public.artist_edits;
create policy "Requester and admins see artist requests" on public.artist_edits for select to authenticated using (
  user_id = (select auth.uid())
  or ((select private.is_admin()) and user_id <> all ((select private.banned_ids())::uuid[]))
);
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'artist_edits'
  ) then
    alter publication supabase_realtime add table public.artist_edits;
  end if;
end;
$$;
create or replace trigger block_restricted_account before insert or update or delete on public.artist_edits
  for each statement execute function private.block_restricted_account();

-- ---------------------------------------------------------------------------
-- Requests about posts: admins see all of them too
-- ---------------------------------------------------------------------------

drop policy if exists "Suggester and publisher see edits" on public.post_edits;
drop policy if exists "Suggester, publisher and admins see edits" on public.post_edits;
create policy "Suggester, publisher and admins see edits" on public.post_edits for select to authenticated using (
  user_id = (select auth.uid())
  or (
    user_id <> all ((select private.banned_ids())::uuid[])
    and (
      (select private.is_admin())
      or exists (select 1 from public.posts p where p.id = post_id and p.user_id = (select auth.uid()))
    )
  )
);

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

alter table public.notifications
  add column if not exists artist_id uuid references public.artists (id) on delete cascade;
create index if not exists notifications_artist_idx on public.notifications (artist_id);
create unique index if not exists notifications_unread_artist_key
  on public.notifications (user_id, actor_id, kind, artist_id) where read_at is null and artist_id is not null;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'comment', 'rating', 'message', 'edit_request', 'edit_approved', 'edit_rejected',
  'artist_request', 'artist_approved', 'artist_rejected'
));

-- The excerpt holds the artist's name.
create or replace function private.notify_artist(p_user uuid, p_actor uuid, p_kind text, p_artist uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_user = p_actor
     or exists (select 1 from public.notification_preferences n where n.user_id = p_user and not n.edits) then
    return;
  end if;
  insert into public.notifications (user_id, actor_id, kind, excerpt, artist_id)
  select p_user, p_actor, p_kind, a.name, a.id from public.artists a where a.id = p_artist
  on conflict (user_id, actor_id, kind, artist_id) where read_at is null and artist_id is not null
  do update set excerpt = excluded.excerpt, created_at = now();
end;
$$;

-- The publisher is told by submit_post_edit. This tells the admins.
create or replace function private.tell_admins_of_post_edit() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.notify(a.user_id, new.user_id, 'edit_request', new.note, new.post_id, null, null)
  from public.app_admins a
  where a.user_id <> (select p.user_id from public.posts p where p.id = new.post_id);
  return null;
end;
$$;
create or replace trigger tell_admins after insert on public.post_edits
  for each row execute function private.tell_admins_of_post_edit();

-- ---------------------------------------------------------------------------
-- Ask, withdraw, review: artists
-- ---------------------------------------------------------------------------

-- Fields that are not in p_changes keep their value.
create or replace function private.change_artist(p_artist_id uuid, p_changes jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.artists a
  set (name, role, photo_url, bio, native_name, birthday, gender, nationality, instagram, tiktok, x) = (
    select r.name, r.role, r.photo_url, r.bio, r.native_name, r.birthday, r.gender, r.nationality,
           r.instagram, r.tiktok, r.x
    from jsonb_populate_record(a, p_changes) r
  )
  where a.id = p_artist_id;
exception
  when unique_violation then
    raise exception 'An artist with that name and role is already listed.';
end;
$$;

-- p_changes: the fields as the member wants them. Fields that are the same as now are ignored.
create or replace function public.submit_artist_edit(p_artist_id uuid, p_changes jsonb, p_note text default '')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_now     jsonb;
  v_changes jsonb;
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'Log in to request a change.' using errcode = '42501';
  end if;
  select to_jsonb(a) into v_now from public.artists a where a.id = p_artist_id;
  if v_now is null then
    raise exception 'That artist no longer exists.';
  end if;
  if exists (select 1 from public.artist_edits
             where artist_id = p_artist_id and user_id = v_me and status = 'pending') then
    raise exception 'You already have a request waiting on this artist. Withdraw it to send another.';
  end if;

  select jsonb_object_agg(y.k, y.v) into v_changes
  from (
    select k, nullif(btrim(p_changes ->> k), '') as v
    from unnest(array['name', 'role', 'photo_url', 'bio', 'native_name', 'birthday', 'gender', 'nationality',
                      'instagram', 'tiktok', 'x']) k
    where p_changes ? k
  ) y
  where y.v is distinct from v_now ->> y.k;
  if v_changes is null then
    raise exception 'Change something before sending.';
  end if;

  -- Try the change and undo it, so that a request that could never be approved isn't sent.
  begin
    if char_length(v_changes ->> 'photo_url') > 2000 then
      raise check_violation;
    end if;
    perform private.change_artist(p_artist_id, v_changes);
    raise exception 'fits' using errcode = 'TH001';
  exception
    when sqlstate 'TH001' then null;
    when check_violation or not_null_violation or data_exception then
      raise exception 'Check the name, role, details, photo and social media.';
  end;

  insert into public.artist_edits (artist_id, user_id, changes, note)
  values (p_artist_id, v_me, v_changes, btrim(coalesce(p_note, '')))
  returning id into v_id;
  perform private.notify_artist(a.user_id, v_me, 'artist_request', p_artist_id) from public.app_admins a;
  return v_id;
end;
$$;

create or replace function public.withdraw_artist_edit(p_edit_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_artist uuid;
begin
  delete from public.artist_edits
  where id = p_edit_id and user_id = (select auth.uid()) and status = 'pending'
  returning artist_id into v_artist;
  if v_artist is null then
    raise exception 'This request was already answered or withdrawn.';
  end if;
  delete from public.notifications
  where actor_id = (select auth.uid()) and artist_id = v_artist and kind = 'artist_request' and read_at is null;
end;
$$;

-- p_photo_url: the admin's own copy of a suggested photo that was uploaded here.
create or replace function public.review_artist_edit(p_edit_id uuid, p_approve boolean, p_photo_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me   uuid := (select auth.uid());
  v_edit public.artist_edits;
begin
  perform private.require_admin();
  select * into v_edit from public.artist_edits where id = p_edit_id for update;
  if v_edit.id is null then
    raise exception 'Request not found. It may have been withdrawn.';
  end if;
  if v_edit.status <> 'pending' then
    raise exception 'This request was already answered.';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or reject.';
  end if;

  if p_approve then
    perform private.change_artist(v_edit.artist_id, case
      when p_photo_url is not null and v_edit.changes ->> 'photo_url' is not null
        then v_edit.changes || jsonb_build_object('photo_url', p_photo_url)
      else v_edit.changes
    end);
  end if;

  update public.artist_edits
  set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now()
  where id = p_edit_id;
  update public.notifications set read_at = now()
  where actor_id = v_edit.user_id and artist_id = v_edit.artist_id and kind = 'artist_request' and read_at is null;
  perform private.notify_artist(v_edit.user_id, v_me,
    case when p_approve then 'artist_approved' else 'artist_rejected' end, v_edit.artist_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Review: posts. Same function as before, but admins can answer too.
-- ---------------------------------------------------------------------------

create or replace function public.review_post_edit(p_edit_id uuid, p_approve boolean, p_poster_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_edit    public.post_edits;
  c         jsonb;
  v_artists uuid[];
begin
  select e.* into v_edit from public.post_edits e
  join public.posts p on p.id = e.post_id
  where e.id = p_edit_id and (p.user_id = v_me or private.is_admin())
  for update of e;
  if v_edit.id is null then
    raise exception 'Edit not found. It may have been withdrawn.' using errcode = '42501';
  end if;
  if v_edit.status <> 'pending' then
    raise exception 'This edit was already answered.';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or reject.';
  end if;

  if p_approve then
    c := v_edit.changes;
    update public.posts set
      title        = coalesce(c ->> 'title', title),
      type         = coalesce(c ->> 'type', type),
      genres       = case when c ? 'genres' then array(select jsonb_array_elements_text(c -> 'genres')) else genres end,
      release_year = coalesce((c ->> 'release_year')::integer, release_year),
      release_month = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'release_month' then (c ->> 'release_month')::integer
                       else release_month
                     end,
      episodes     = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'episodes' then (c ->> 'episodes')::integer
                       else episodes
                     end,
      content      = coalesce(c ->> 'content', content),
      poster_url   = case
                       when not c ? 'poster_url' then poster_url
                       when c ->> 'poster_url' is null then null
                       else coalesce(p_poster_url, c ->> 'poster_url')
                     end
    where id = v_edit.post_id;

    if c ? 'artist_ids' then
      v_artists := array(select x::uuid from jsonb_array_elements_text(c -> 'artist_ids') x);
      delete from public.post_artists where post_id = v_edit.post_id and artist_id <> all (v_artists);
      insert into public.post_artists (post_id, artist_id, part)
      select v_edit.post_id, a.id, c -> 'artist_parts' ->> (x.n - 1)::integer
      from unnest(v_artists) with ordinality as x (id, n)
      join public.artists a on a.id = x.id -- skips artists removed since
      on conflict (post_id, artist_id) do update set part = coalesce(excluded.part, post_artists.part);
    end if;
  end if;

  update public.post_edits
  set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now()
  where id = p_edit_id;
  update public.notifications set read_at = now()
  where actor_id = v_edit.user_id and post_id = v_edit.post_id
    and kind = 'edit_request' and read_at is null;
  perform private.notify(v_edit.user_id, v_me, case when p_approve then 'edit_approved' else 'edit_rejected' end,
    '', v_edit.post_id, null, null);
end;
$$;

revoke execute on function
  private.notify_artist(uuid, uuid, text, uuid), private.tell_admins_of_post_edit(),
  private.change_artist(uuid, jsonb)
from public, anon, authenticated;
revoke execute on function
  public.submit_artist_edit(uuid, jsonb, text), public.withdraw_artist_edit(uuid),
  public.review_artist_edit(uuid, boolean, text)
from public, anon;
grant execute on function
  public.submit_artist_edit(uuid, jsonb, text), public.withdraw_artist_edit(uuid),
  public.review_artist_edit(uuid, boolean, text)
to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 12: release_status
-- ============================================================================================

-- THSeries: whether a series is Upcoming, Ongoing or Completed (optional).
-- Existing posts are untouched, and running it twice is harmless.

begin;

alter table public.posts add column if not exists release_status text
  check (release_status in ('Upcoming', 'Ongoing', 'Completed'));
grant insert (release_status), update (release_status) on public.posts to authenticated;

-- Same view as before with release_status added at the end.
create or replace view public.posts_with_stats with (security_invoker = true) as
select
  p.id, p.user_id, p.title, p.type, p.genres, p.release_year,
  p.content, p.poster_url, p.created_at,
  (select round(avg(r.score), 2) from public.ratings r where r.post_id = p.id) as avg_rating,
  (select count(*) from public.ratings r where r.post_id = p.id) as rating_count,
  (select count(*) from public.comments c where c.post_id = p.id) as comment_count,
  coalesce((select v.visits from public.post_visits v where v.post_id = p.id), 0) as visit_count,
  p.episodes,
  p.release_month,
  p.release_status
from public.posts p;

-- Same functions as before with the status added. The old versions have to go, or the two would clash.
drop function if exists public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[]);
create or replace function public.save_post(
  p_title        text,
  p_type         text,
  p_genres       text[],
  p_release_year integer,
  p_content      text,
  p_poster_url   text default null,
  p_artist_ids   uuid[] default '{}',
  p_id           uuid default null,
  p_episodes     integer default null,
  p_release_month integer default null,
  p_artist_parts text[] default null,
  p_release_status text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id       uuid;
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_month    integer := case when p_type = 'Series' then p_release_month end;
  v_status   text := case when p_type = 'Series' then p_release_status end;
begin
  if p_id is null then
    insert into public.posts (user_id, title, type, genres, release_year, content, poster_url, episodes,
                              release_month, release_status)
    values ((select auth.uid()), btrim(p_title), p_type, p_genres, p_release_year, btrim(p_content), p_poster_url,
            v_episodes, v_month, v_status)
    returning id into v_id;
  else
    update public.posts
    set title = btrim(p_title), type = p_type, genres = p_genres, release_year = p_release_year,
        content = btrim(p_content), poster_url = p_poster_url, episodes = v_episodes,
        release_month = v_month, release_status = v_status
    where id = p_id and user_id = (select auth.uid())
    returning id into v_id;

    if v_id is null then
      raise exception 'Post not found, or you do not own it' using errcode = '42501';
    end if;

    delete from public.post_artists
    where post_id = v_id and (p_artist_parts is not null or not (artist_id = any (coalesce(p_artist_ids, '{}'))));
  end if;

  insert into public.post_artists (post_id, artist_id, part)
  select v_id, x.id, x.part
  from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}')) as x (id, part)
  where x.id is not null
  on conflict do nothing;

  return v_id;
end;
$$;
revoke execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text)
  from public, anon;
grant execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text)
  to authenticated;

drop function if exists public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[]);
create or replace function public.submit_post_edit(
  p_post_id uuid, p_title text, p_type text, p_genres text[], p_release_year integer,
  p_content text, p_poster_url text, p_artist_ids uuid[], p_note text default '', p_episodes integer default null,
  p_release_month integer default null, p_artist_parts text[] default null,
  p_release_status text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_post    public.posts;
  v_title   text := btrim(coalesce(p_title, ''));
  v_content text := btrim(coalesce(p_content, ''));
  v_genres  text[] := coalesce(p_genres, '{}');
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_month   integer := case when p_type = 'Series' then p_release_month end;
  v_status  text := case when p_type = 'Series' then p_release_status end;
  v_new     uuid[];
  v_old     uuid[];
  v_parts     text[];
  v_old_parts text[];
  v_changes jsonb := '{}';
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'Log in to suggest an edit.' using errcode = '42501';
  end if;
  select * into v_post from public.posts
  where id = p_post_id and user_id <> all (private.banned_ids());
  if v_post.id is null then
    raise exception 'That post no longer exists.';
  end if;
  if v_post.user_id = v_me then
    raise exception 'This is your post, so you can edit it directly.';
  end if;
  if exists (select 1 from public.post_edits where post_id = p_post_id and user_id = v_me and status = 'pending') then
    raise exception 'You already have an edit waiting on this post. Withdraw it to send another.';
  end if;

  -- The same limits as public.posts, checked now so that approving can't fail later.
  if char_length(v_title) not between 1 and 200
     or p_type is null or p_type not in ('Movie', 'Series')
     or cardinality(v_genres) not between 1 and 6 or array_position(v_genres, null) is not null
     or exists (select 1 from unnest(v_genres) g where char_length(g) > 40)
     or p_release_year is null or p_release_year not between 1870 and 2100
     or v_episodes not between 1 and 10000
     or v_month not between 1 and 12
     or v_status not in ('Upcoming', 'Ongoing', 'Completed')
     or char_length(v_content) not between 1 and 10000
     or (p_poster_url is not null and (p_poster_url !~* '^https?://' or char_length(p_poster_url) > 2000)) then
    raise exception 'Check the title, type, genres, year, month, status, episodes, synopsis and poster.';
  end if;

  if exists (select 1 from unnest(p_artist_parts) t
             where t not in ('Actor', 'Support Role', 'Guest Role', 'Director', 'Writer', 'Creator')) then
    raise exception 'Choose a role from the list for each artist.';
  end if;
  -- A part that isn't given stays as it is on the post, or follows the artist's own role.
  select coalesce(array_agg(y.id order by y.id), '{}'), coalesce(array_agg(y.part order by y.id), '{}')
  into v_new, v_parts
  from (
    select distinct on (a.id) a.id, coalesce(x.part, l.part, a.role) as part
    from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}')) as x (id, part)
    join public.artists a on a.id = x.id
    left join public.post_artists l on l.post_id = p_post_id and l.artist_id = a.id
    order by a.id
  ) y;
  select coalesce(array_agg(l.artist_id order by l.artist_id), '{}'),
         coalesce(array_agg(coalesce(l.part, a.role) order by l.artist_id), '{}')
  into v_old, v_old_parts
  from public.post_artists l join public.artists a on a.id = l.artist_id
  where l.post_id = p_post_id;

  if v_title <> v_post.title then v_changes := v_changes || jsonb_build_object('title', v_title); end if;
  if p_type <> v_post.type then v_changes := v_changes || jsonb_build_object('type', p_type); end if;
  if not (v_genres @> v_post.genres and v_genres <@ v_post.genres) then
    v_changes := v_changes || jsonb_build_object('genres', v_genres);
  end if;
  if p_release_year <> v_post.release_year then
    v_changes := v_changes || jsonb_build_object('release_year', p_release_year);
  end if;
  if v_month is distinct from v_post.release_month then
    v_changes := v_changes || jsonb_build_object('release_month', v_month);
  end if;
  if v_status is distinct from v_post.release_status then
    v_changes := v_changes || jsonb_build_object('release_status', v_status);
  end if;
  if v_episodes is distinct from v_post.episodes then
    v_changes := v_changes || jsonb_build_object('episodes', v_episodes);
  end if;
  if v_content <> v_post.content then v_changes := v_changes || jsonb_build_object('content', v_content); end if;
  if p_poster_url is distinct from v_post.poster_url then
    v_changes := v_changes || jsonb_build_object('poster_url', p_poster_url);
  end if;
  if v_new <> v_old or v_parts <> v_old_parts then
    v_changes := v_changes || jsonb_build_object('artist_ids', v_new, 'artist_parts', v_parts);
  end if;
  if v_changes = '{}' then
    raise exception 'Change something before sending.';
  end if;

  insert into public.post_edits (post_id, user_id, changes, note)
  values (p_post_id, v_me, v_changes, btrim(coalesce(p_note, '')))
  returning id into v_id;
  perform private.notify(v_post.user_id, v_me, 'edit_request', btrim(coalesce(p_note, '')), p_post_id, null, null);
  return v_id;
end;
$$;
revoke execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text)
  from public, anon;
grant execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text)
  to authenticated;

create or replace function public.review_post_edit(p_edit_id uuid, p_approve boolean, p_poster_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_edit    public.post_edits;
  c         jsonb;
  v_artists uuid[];
begin
  select e.* into v_edit from public.post_edits e
  join public.posts p on p.id = e.post_id
  where e.id = p_edit_id and (p.user_id = v_me or private.is_admin())
  for update of e;
  if v_edit.id is null then
    raise exception 'Edit not found. It may have been withdrawn.' using errcode = '42501';
  end if;
  if v_edit.status <> 'pending' then
    raise exception 'This edit was already answered.';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or reject.';
  end if;

  if p_approve then
    c := v_edit.changes;
    update public.posts set
      title        = coalesce(c ->> 'title', title),
      type         = coalesce(c ->> 'type', type),
      genres       = case when c ? 'genres' then array(select jsonb_array_elements_text(c -> 'genres')) else genres end,
      release_year = coalesce((c ->> 'release_year')::integer, release_year),
      release_month = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'release_month' then (c ->> 'release_month')::integer
                       else release_month
                     end,
      release_status = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'release_status' then c ->> 'release_status'
                       else release_status
                     end,
      episodes     = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'episodes' then (c ->> 'episodes')::integer
                       else episodes
                     end,
      content      = coalesce(c ->> 'content', content),
      poster_url   = case
                       when not c ? 'poster_url' then poster_url
                       when c ->> 'poster_url' is null then null
                       else coalesce(p_poster_url, c ->> 'poster_url')
                     end
    where id = v_edit.post_id;

    if c ? 'artist_ids' then
      v_artists := array(select x::uuid from jsonb_array_elements_text(c -> 'artist_ids') x);
      delete from public.post_artists where post_id = v_edit.post_id and artist_id <> all (v_artists);
      insert into public.post_artists (post_id, artist_id, part)
      select v_edit.post_id, a.id, c -> 'artist_parts' ->> (x.n - 1)::integer
      from unnest(v_artists) with ordinality as x (id, n)
      join public.artists a on a.id = x.id -- skips artists removed since
      on conflict (post_id, artist_id) do update set part = coalesce(excluded.part, post_artists.part);
    end if;
  end if;

  update public.post_edits
  set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now()
  where id = p_edit_id;
  update public.notifications set read_at = now()
  where actor_id = v_edit.user_id and post_id = v_edit.post_id
    and kind = 'edit_request' and read_at is null;
  perform private.notify(v_edit.user_id, v_me, case when p_approve then 'edit_approved' else 'edit_rejected' end,
    '', v_edit.post_id, null, null);
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 13: release_day
-- ============================================================================================

-- THSeries: the exact release date. The day is new, and movies can have a month now too.
-- Month and day are both optional.
-- Existing posts are untouched, and running it twice is harmless.

begin;

create or replace function private.days_in_month(p_year integer, p_month integer) returns integer
language sql immutable set search_path = ''
as $$ select extract(day from make_date(p_year, p_month, 1) + interval '1 month - 1 day')::integer $$;
grant execute on function private.days_in_month(integer, integer) to authenticated; -- used by the check below

alter table public.posts add column if not exists release_day integer;
alter table public.posts drop constraint if exists posts_release_day_check;
alter table public.posts add constraint posts_release_day_check check (
  release_day is null
  or (release_month is not null and release_day between 1 and private.days_in_month(release_year, release_month))
);
grant insert (release_day), update (release_day) on public.posts to authenticated;

-- Same view as before with release_day added at the end.
create or replace view public.posts_with_stats with (security_invoker = true) as
select
  p.id, p.user_id, p.title, p.type, p.genres, p.release_year,
  p.content, p.poster_url, p.created_at,
  (select round(avg(r.score), 2) from public.ratings r where r.post_id = p.id) as avg_rating,
  (select count(*) from public.ratings r where r.post_id = p.id) as rating_count,
  (select count(*) from public.comments c where c.post_id = p.id) as comment_count,
  coalesce((select v.visits from public.post_visits v where v.post_id = p.id), 0) as visit_count,
  p.episodes,
  p.release_month,
  p.release_status,
  p.release_day
from public.posts p;

-- Same functions as before with the day added. The old versions have to go, or the two would clash.
drop function if exists public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text);
create or replace function public.save_post(
  p_title        text,
  p_type         text,
  p_genres       text[],
  p_release_year integer,
  p_content      text,
  p_poster_url   text default null,
  p_artist_ids   uuid[] default '{}',
  p_id           uuid default null,
  p_episodes     integer default null,
  p_release_month integer default null,
  p_artist_parts text[] default null,
  p_release_status text default null,
  p_release_day  integer default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id       uuid;
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_status   text := case when p_type = 'Series' then p_release_status end;
begin
  if p_id is null then
    insert into public.posts (user_id, title, type, genres, release_year, content, poster_url, episodes,
                              release_month, release_status, release_day)
    values ((select auth.uid()), btrim(p_title), p_type, p_genres, p_release_year, btrim(p_content), p_poster_url,
            v_episodes, p_release_month, v_status, p_release_day)
    returning id into v_id;
  else
    update public.posts
    set title = btrim(p_title), type = p_type, genres = p_genres, release_year = p_release_year,
        content = btrim(p_content), poster_url = p_poster_url, episodes = v_episodes,
        release_month = p_release_month, release_status = v_status, release_day = p_release_day
    where id = p_id and user_id = (select auth.uid())
    returning id into v_id;

    if v_id is null then
      raise exception 'Post not found, or you do not own it' using errcode = '42501';
    end if;

    delete from public.post_artists
    where post_id = v_id and (p_artist_parts is not null or not (artist_id = any (coalesce(p_artist_ids, '{}'))));
  end if;

  insert into public.post_artists (post_id, artist_id, part)
  select v_id, x.id, x.part
  from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}')) as x (id, part)
  where x.id is not null
  on conflict do nothing;

  return v_id;
end;
$$;
revoke execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text, integer)
  from public, anon;
grant execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text, integer)
  to authenticated;

drop function if exists public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text);
create or replace function public.submit_post_edit(
  p_post_id uuid, p_title text, p_type text, p_genres text[], p_release_year integer,
  p_content text, p_poster_url text, p_artist_ids uuid[], p_note text default '', p_episodes integer default null,
  p_release_month integer default null, p_artist_parts text[] default null,
  p_release_status text default null,
  p_release_day  integer default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_post    public.posts;
  v_title   text := btrim(coalesce(p_title, ''));
  v_content text := btrim(coalesce(p_content, ''));
  v_genres  text[] := coalesce(p_genres, '{}');
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_status  text := case when p_type = 'Series' then p_release_status end;
  v_new     uuid[];
  v_old     uuid[];
  v_parts     text[];
  v_old_parts text[];
  v_changes jsonb := '{}';
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'Log in to suggest an edit.' using errcode = '42501';
  end if;
  select * into v_post from public.posts
  where id = p_post_id and user_id <> all (private.banned_ids());
  if v_post.id is null then
    raise exception 'That post no longer exists.';
  end if;
  if v_post.user_id = v_me then
    raise exception 'This is your post, so you can edit it directly.';
  end if;
  if exists (select 1 from public.post_edits where post_id = p_post_id and user_id = v_me and status = 'pending') then
    raise exception 'You already have an edit waiting on this post. Withdraw it to send another.';
  end if;

  -- The same limits as public.posts, checked now so that approving can't fail later.
  if char_length(v_title) not between 1 and 200
     or p_type is null or p_type not in ('Movie', 'Series')
     or cardinality(v_genres) not between 1 and 6 or array_position(v_genres, null) is not null
     or exists (select 1 from unnest(v_genres) g where char_length(g) > 40)
     or p_release_year is null or p_release_year not between 1870 and 2100
     or v_episodes not between 1 and 10000
     or p_release_month not between 1 and 12
     or (p_release_day is not null and p_release_month is null)
     or p_release_day not between 1 and 31
     or v_status not in ('Upcoming', 'Ongoing', 'Completed')
     or char_length(v_content) not between 1 and 10000
     or (p_poster_url is not null and (p_poster_url !~* '^https?://' or char_length(p_poster_url) > 2000)) then
    raise exception 'Check the title, type, genres, release date, status, episodes, synopsis and poster.';
  end if;
  if p_release_day > private.days_in_month(p_release_year, p_release_month) then
    raise exception 'That month doesn''t have that many days.';
  end if;

  if exists (select 1 from unnest(p_artist_parts) t
             where t not in ('Actor', 'Support Role', 'Guest Role', 'Director', 'Writer', 'Creator')) then
    raise exception 'Choose a role from the list for each artist.';
  end if;
  -- A part that isn't given stays as it is on the post, or follows the artist's own role.
  select coalesce(array_agg(y.id order by y.id), '{}'), coalesce(array_agg(y.part order by y.id), '{}')
  into v_new, v_parts
  from (
    select distinct on (a.id) a.id, coalesce(x.part, l.part, a.role) as part
    from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}')) as x (id, part)
    join public.artists a on a.id = x.id
    left join public.post_artists l on l.post_id = p_post_id and l.artist_id = a.id
    order by a.id
  ) y;
  select coalesce(array_agg(l.artist_id order by l.artist_id), '{}'),
         coalesce(array_agg(coalesce(l.part, a.role) order by l.artist_id), '{}')
  into v_old, v_old_parts
  from public.post_artists l join public.artists a on a.id = l.artist_id
  where l.post_id = p_post_id;

  if v_title <> v_post.title then v_changes := v_changes || jsonb_build_object('title', v_title); end if;
  if p_type <> v_post.type then v_changes := v_changes || jsonb_build_object('type', p_type); end if;
  if not (v_genres @> v_post.genres and v_genres <@ v_post.genres) then
    v_changes := v_changes || jsonb_build_object('genres', v_genres);
  end if;
  if p_release_year <> v_post.release_year then
    v_changes := v_changes || jsonb_build_object('release_year', p_release_year);
  end if;
  if p_release_month is distinct from v_post.release_month then
    v_changes := v_changes || jsonb_build_object('release_month', p_release_month);
  end if;
  if p_release_day is distinct from v_post.release_day then
    v_changes := v_changes || jsonb_build_object('release_day', p_release_day);
  end if;
  if v_status is distinct from v_post.release_status then
    v_changes := v_changes || jsonb_build_object('release_status', v_status);
  end if;
  if v_episodes is distinct from v_post.episodes then
    v_changes := v_changes || jsonb_build_object('episodes', v_episodes);
  end if;
  if v_content <> v_post.content then v_changes := v_changes || jsonb_build_object('content', v_content); end if;
  if p_poster_url is distinct from v_post.poster_url then
    v_changes := v_changes || jsonb_build_object('poster_url', p_poster_url);
  end if;
  if v_new <> v_old or v_parts <> v_old_parts then
    v_changes := v_changes || jsonb_build_object('artist_ids', v_new, 'artist_parts', v_parts);
  end if;
  if v_changes = '{}' then
    raise exception 'Change something before sending.';
  end if;

  insert into public.post_edits (post_id, user_id, changes, note)
  values (p_post_id, v_me, v_changes, btrim(coalesce(p_note, '')))
  returning id into v_id;
  perform private.notify(v_post.user_id, v_me, 'edit_request', btrim(coalesce(p_note, '')), p_post_id, null, null);
  return v_id;
end;
$$;
revoke execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text, integer)
  from public, anon;
grant execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text, integer)
  to authenticated;

create or replace function public.review_post_edit(p_edit_id uuid, p_approve boolean, p_poster_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_edit    public.post_edits;
  c         jsonb;
  v_artists uuid[];
  v_year    integer;
  v_month   integer;
  v_day     integer;
begin
  select e.* into v_edit from public.post_edits e
  join public.posts p on p.id = e.post_id
  where e.id = p_edit_id and (p.user_id = v_me or private.is_admin())
  for update of e;
  if v_edit.id is null then
    raise exception 'Edit not found. It may have been withdrawn.' using errcode = '42501';
  end if;
  if v_edit.status <> 'pending' then
    raise exception 'This edit was already answered.';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or reject.';
  end if;

  if p_approve then
    c := v_edit.changes;
    select coalesce((c ->> 'release_year')::integer, p.release_year),
           case when c ? 'release_month' then (c ->> 'release_month')::integer else p.release_month end,
           case when c ? 'release_day' then (c ->> 'release_day')::integer else p.release_day end
    into v_year, v_month, v_day
    from public.posts p where p.id = v_edit.post_id;
    update public.posts set
      title        = coalesce(c ->> 'title', title),
      type         = coalesce(c ->> 'type', type),
      genres       = case when c ? 'genres' then array(select jsonb_array_elements_text(c -> 'genres')) else genres end,
      release_year = v_year,
      release_month = v_month,
      -- Left out if another change made meanwhile means the month no longer has that day.
      release_day  = case when v_day <= private.days_in_month(v_year, v_month) then v_day end,
      release_status = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'release_status' then c ->> 'release_status'
                       else release_status
                     end,
      episodes     = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'episodes' then (c ->> 'episodes')::integer
                       else episodes
                     end,
      content      = coalesce(c ->> 'content', content),
      poster_url   = case
                       when not c ? 'poster_url' then poster_url
                       when c ->> 'poster_url' is null then null
                       else coalesce(p_poster_url, c ->> 'poster_url')
                     end
    where id = v_edit.post_id;

    if c ? 'artist_ids' then
      v_artists := array(select x::uuid from jsonb_array_elements_text(c -> 'artist_ids') x);
      delete from public.post_artists where post_id = v_edit.post_id and artist_id <> all (v_artists);
      insert into public.post_artists (post_id, artist_id, part)
      select v_edit.post_id, a.id, c -> 'artist_parts' ->> (x.n - 1)::integer
      from unnest(v_artists) with ordinality as x (id, n)
      join public.artists a on a.id = x.id -- skips artists removed since
      on conflict (post_id, artist_id) do update set part = coalesce(excluded.part, post_artists.part);
    end if;
  end if;

  update public.post_edits
  set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now()
  where id = p_edit_id;
  update public.notifications set read_at = now()
  where actor_id = v_edit.user_id and post_id = v_edit.post_id
    and kind = 'edit_request' and read_at is null;
  perform private.notify(v_edit.user_id, v_me, case when p_approve then 'edit_approved' else 'edit_rejected' end,
    '', v_edit.post_id, null, null);
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 14: characters
-- ============================================================================================

-- THSeries: the character an artist plays in a movie or series. Optional.
-- Existing posts are untouched, and running it twice is harmless.

begin;

alter table public.post_artists add column if not exists character_name text
  check (char_length(character_name) between 1 and 120);

-- Same functions as before with the characters added, in the same order as the artists.
-- The old versions have to go, or the two would clash.
drop function if exists public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text, integer);
create or replace function public.save_post(
  p_title        text,
  p_type         text,
  p_genres       text[],
  p_release_year integer,
  p_content      text,
  p_poster_url   text default null,
  p_artist_ids   uuid[] default '{}',
  p_id           uuid default null,
  p_episodes     integer default null,
  p_release_month integer default null,
  p_artist_parts text[] default null,
  p_release_status text default null,
  p_release_day  integer default null,
  p_artist_characters text[] default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id       uuid;
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_status   text := case when p_type = 'Series' then p_release_status end;
  v_before   jsonb;
begin
  if p_id is null then
    insert into public.posts (user_id, title, type, genres, release_year, content, poster_url, episodes,
                              release_month, release_status, release_day)
    values ((select auth.uid()), btrim(p_title), p_type, p_genres, p_release_year, btrim(p_content), p_poster_url,
            v_episodes, p_release_month, v_status, p_release_day)
    returning id into v_id;
  else
    update public.posts
    set title = btrim(p_title), type = p_type, genres = p_genres, release_year = p_release_year,
        content = btrim(p_content), poster_url = p_poster_url, episodes = v_episodes,
        release_month = p_release_month, release_status = v_status, release_day = p_release_day
    where id = p_id and user_id = (select auth.uid())
    returning id into v_id;

    if v_id is null then
      raise exception 'Post not found, or you do not own it' using errcode = '42501';
    end if;

    select jsonb_object_agg(l.artist_id, jsonb_build_object('part', l.part, 'character', l.character_name))
    into v_before from public.post_artists l where l.post_id = v_id;
    delete from public.post_artists where post_id = v_id;
  end if;

  -- Parts or characters that aren't given stay as they were.
  insert into public.post_artists (post_id, artist_id, part, character_name)
  select v_id, x.id,
         case when p_artist_parts is null then v_before -> x.id::text ->> 'part' else x.part end,
         case when p_artist_characters is null then v_before -> x.id::text ->> 'character'
              else nullif(btrim(x.name), '') end
  from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}'), coalesce(p_artist_characters, '{}'))
    as x (id, part, name)
  where x.id is not null
  on conflict do nothing;

  return v_id;
end;
$$;
revoke execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text, integer, text[])
  from public, anon;
grant execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text, integer, text[])
  to authenticated;

drop function if exists public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text, integer);
create or replace function public.submit_post_edit(
  p_post_id uuid, p_title text, p_type text, p_genres text[], p_release_year integer,
  p_content text, p_poster_url text, p_artist_ids uuid[], p_note text default '', p_episodes integer default null,
  p_release_month integer default null, p_artist_parts text[] default null,
  p_release_status text default null,
  p_release_day  integer default null,
  p_artist_characters text[] default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_post    public.posts;
  v_title   text := btrim(coalesce(p_title, ''));
  v_content text := btrim(coalesce(p_content, ''));
  v_genres  text[] := coalesce(p_genres, '{}');
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_status  text := case when p_type = 'Series' then p_release_status end;
  v_new     uuid[];
  v_old     uuid[];
  v_parts     text[];
  v_old_parts text[];
  v_chars     text[]; -- '' for none
  v_old_chars text[];
  v_changes jsonb := '{}';
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'Log in to suggest an edit.' using errcode = '42501';
  end if;
  select * into v_post from public.posts
  where id = p_post_id and user_id <> all (private.banned_ids());
  if v_post.id is null then
    raise exception 'That post no longer exists.';
  end if;
  if v_post.user_id = v_me then
    raise exception 'This is your post, so you can edit it directly.';
  end if;
  if exists (select 1 from public.post_edits where post_id = p_post_id and user_id = v_me and status = 'pending') then
    raise exception 'You already have an edit waiting on this post. Withdraw it to send another.';
  end if;

  -- The same limits as public.posts, checked now so that approving can't fail later.
  if char_length(v_title) not between 1 and 200
     or p_type is null or p_type not in ('Movie', 'Series')
     or cardinality(v_genres) not between 1 and 6 or array_position(v_genres, null) is not null
     or exists (select 1 from unnest(v_genres) g where char_length(g) > 40)
     or p_release_year is null or p_release_year not between 1870 and 2100
     or v_episodes not between 1 and 10000
     or p_release_month not between 1 and 12
     or (p_release_day is not null and p_release_month is null)
     or p_release_day not between 1 and 31
     or v_status not in ('Upcoming', 'Ongoing', 'Completed')
     or char_length(v_content) not between 1 and 10000
     or (p_poster_url is not null and (p_poster_url !~* '^https?://' or char_length(p_poster_url) > 2000)) then
    raise exception 'Check the title, type, genres, release date, status, episodes, synopsis and poster.';
  end if;
  if p_release_day > private.days_in_month(p_release_year, p_release_month) then
    raise exception 'That month doesn''t have that many days.';
  end if;

  if exists (select 1 from unnest(p_artist_parts) t
             where t not in ('Actor', 'Support Role', 'Guest Role', 'Director', 'Writer', 'Creator')) then
    raise exception 'Choose a role from the list for each artist.';
  end if;
  if exists (select 1 from unnest(p_artist_characters) t where char_length(btrim(t)) > 120) then
    raise exception 'Keep each character name under 120 characters.';
  end if;
  -- A part or character that isn't given stays as it is on the post. A new artist's part follows their own role.
  select coalesce(array_agg(y.id order by y.id), '{}'), coalesce(array_agg(y.part order by y.id), '{}'),
         coalesce(array_agg(y.name order by y.id), '{}')
  into v_new, v_parts, v_chars
  from (
    select distinct on (a.id) a.id, coalesce(x.part, l.part, a.role) as part,
           coalesce(case when p_artist_characters is null then l.character_name else btrim(x.name) end, '') as name
    from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}'), coalesce(p_artist_characters, '{}'))
      as x (id, part, name)
    join public.artists a on a.id = x.id
    left join public.post_artists l on l.post_id = p_post_id and l.artist_id = a.id
    order by a.id
  ) y;
  select coalesce(array_agg(l.artist_id order by l.artist_id), '{}'),
         coalesce(array_agg(coalesce(l.part, a.role) order by l.artist_id), '{}'),
         coalesce(array_agg(coalesce(l.character_name, '') order by l.artist_id), '{}')
  into v_old, v_old_parts, v_old_chars
  from public.post_artists l join public.artists a on a.id = l.artist_id
  where l.post_id = p_post_id;

  if v_title <> v_post.title then v_changes := v_changes || jsonb_build_object('title', v_title); end if;
  if p_type <> v_post.type then v_changes := v_changes || jsonb_build_object('type', p_type); end if;
  if not (v_genres @> v_post.genres and v_genres <@ v_post.genres) then
    v_changes := v_changes || jsonb_build_object('genres', v_genres);
  end if;
  if p_release_year <> v_post.release_year then
    v_changes := v_changes || jsonb_build_object('release_year', p_release_year);
  end if;
  if p_release_month is distinct from v_post.release_month then
    v_changes := v_changes || jsonb_build_object('release_month', p_release_month);
  end if;
  if p_release_day is distinct from v_post.release_day then
    v_changes := v_changes || jsonb_build_object('release_day', p_release_day);
  end if;
  if v_status is distinct from v_post.release_status then
    v_changes := v_changes || jsonb_build_object('release_status', v_status);
  end if;
  if v_episodes is distinct from v_post.episodes then
    v_changes := v_changes || jsonb_build_object('episodes', v_episodes);
  end if;
  if v_content <> v_post.content then v_changes := v_changes || jsonb_build_object('content', v_content); end if;
  if p_poster_url is distinct from v_post.poster_url then
    v_changes := v_changes || jsonb_build_object('poster_url', p_poster_url);
  end if;
  if v_new <> v_old or v_parts <> v_old_parts or v_chars <> v_old_chars then
    v_changes := v_changes
      || jsonb_build_object('artist_ids', v_new, 'artist_parts', v_parts, 'artist_characters', v_chars);
  end if;
  if v_changes = '{}' then
    raise exception 'Change something before sending.';
  end if;

  insert into public.post_edits (post_id, user_id, changes, note)
  values (p_post_id, v_me, v_changes, btrim(coalesce(p_note, '')))
  returning id into v_id;
  perform private.notify(v_post.user_id, v_me, 'edit_request', btrim(coalesce(p_note, '')), p_post_id, null, null);
  return v_id;
end;
$$;
revoke execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text, integer, text[])
  from public, anon;
grant execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text, integer, text[])
  to authenticated;

create or replace function public.review_post_edit(p_edit_id uuid, p_approve boolean, p_poster_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_edit    public.post_edits;
  c         jsonb;
  v_artists uuid[];
  v_year    integer;
  v_month   integer;
  v_day     integer;
begin
  select e.* into v_edit from public.post_edits e
  join public.posts p on p.id = e.post_id
  where e.id = p_edit_id and (p.user_id = v_me or private.is_admin())
  for update of e;
  if v_edit.id is null then
    raise exception 'Edit not found. It may have been withdrawn.' using errcode = '42501';
  end if;
  if v_edit.status <> 'pending' then
    raise exception 'This edit was already answered.';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or reject.';
  end if;

  if p_approve then
    c := v_edit.changes;
    select coalesce((c ->> 'release_year')::integer, p.release_year),
           case when c ? 'release_month' then (c ->> 'release_month')::integer else p.release_month end,
           case when c ? 'release_day' then (c ->> 'release_day')::integer else p.release_day end
    into v_year, v_month, v_day
    from public.posts p where p.id = v_edit.post_id;
    update public.posts set
      title        = coalesce(c ->> 'title', title),
      type         = coalesce(c ->> 'type', type),
      genres       = case when c ? 'genres' then array(select jsonb_array_elements_text(c -> 'genres')) else genres end,
      release_year = v_year,
      release_month = v_month,
      -- Left out if another change made meanwhile means the month no longer has that day.
      release_day  = case when v_day <= private.days_in_month(v_year, v_month) then v_day end,
      release_status = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'release_status' then c ->> 'release_status'
                       else release_status
                     end,
      episodes     = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'episodes' then (c ->> 'episodes')::integer
                       else episodes
                     end,
      content      = coalesce(c ->> 'content', content),
      poster_url   = case
                       when not c ? 'poster_url' then poster_url
                       when c ->> 'poster_url' is null then null
                       else coalesce(p_poster_url, c ->> 'poster_url')
                     end
    where id = v_edit.post_id;

    if c ? 'artist_ids' then
      v_artists := array(select x::uuid from jsonb_array_elements_text(c -> 'artist_ids') x);
      delete from public.post_artists where post_id = v_edit.post_id and artist_id <> all (v_artists);
      insert into public.post_artists (post_id, artist_id, part, character_name)
      select v_edit.post_id, a.id, c -> 'artist_parts' ->> (x.n - 1)::integer,
             nullif(c -> 'artist_characters' ->> (x.n - 1)::integer, '')
      from unnest(v_artists) with ordinality as x (id, n)
      join public.artists a on a.id = x.id -- skips artists removed since
      on conflict (post_id, artist_id) do update set
        part = coalesce(excluded.part, post_artists.part),
        -- Requests sent before characters existed leave them alone.
        character_name = case when c ? 'artist_characters' then excluded.character_name
                              else post_artists.character_name end;
    end if;
  end if;

  update public.post_edits
  set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now()
  where id = p_edit_id;
  update public.notifications set read_at = now()
  where actor_id = v_edit.user_id and post_id = v_edit.post_id
    and kind = 'edit_request' and read_at is null;
  perform private.notify(v_edit.user_id, v_me, case when p_approve then 'edit_approved' else 'edit_rejected' end,
    '', v_edit.post_id, null, null);
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 15: end_date
-- ============================================================================================

-- THSeries: the date a movie or series ends. Optional. The site shows Completed from that date on.
-- Existing posts are untouched, and running it twice is harmless.

begin;

-- The first day a release date can mean: "March 2026" starts on March 1.
create or replace function private.release_start(p_year integer, p_month integer, p_day integer) returns date
language sql immutable set search_path = ''
as $$ select make_date(p_year, coalesce(p_month, 1), coalesce(p_day, 1)) $$;
grant execute on function private.release_start(integer, integer, integer) to authenticated; -- used by the check below

alter table public.posts add column if not exists end_date date;
alter table public.posts drop constraint if exists posts_end_date_check;
alter table public.posts add constraint posts_end_date_check check (
  end_date is null
  or end_date between private.release_start(release_year, release_month, release_day) and date '2100-12-31'
);
grant insert (end_date), update (end_date) on public.posts to authenticated;

-- Same view as before with end_date added at the end.
create or replace view public.posts_with_stats with (security_invoker = true) as
select
  p.id, p.user_id, p.title, p.type, p.genres, p.release_year,
  p.content, p.poster_url, p.created_at,
  (select round(avg(r.score), 2) from public.ratings r where r.post_id = p.id) as avg_rating,
  (select count(*) from public.ratings r where r.post_id = p.id) as rating_count,
  (select count(*) from public.comments c where c.post_id = p.id) as comment_count,
  coalesce((select v.visits from public.post_visits v where v.post_id = p.id), 0) as visit_count,
  p.episodes,
  p.release_month,
  p.release_status,
  p.release_day,
  p.end_date
from public.posts p;

-- Same functions as before with the end date added.
-- The old versions have to go, or the two would clash.
drop function if exists public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text, integer, text[]);
create or replace function public.save_post(
  p_title        text,
  p_type         text,
  p_genres       text[],
  p_release_year integer,
  p_content      text,
  p_poster_url   text default null,
  p_artist_ids   uuid[] default '{}',
  p_id           uuid default null,
  p_episodes     integer default null,
  p_release_month integer default null,
  p_artist_parts text[] default null,
  p_release_status text default null,
  p_release_day  integer default null,
  p_artist_characters text[] default null,
  p_end_date     date default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id       uuid;
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_status   text := case when p_type = 'Series' then p_release_status end;
  v_before   jsonb;
begin
  if p_id is null then
    insert into public.posts (user_id, title, type, genres, release_year, content, poster_url, episodes,
                              release_month, release_status, release_day, end_date)
    values ((select auth.uid()), btrim(p_title), p_type, p_genres, p_release_year, btrim(p_content), p_poster_url,
            v_episodes, p_release_month, v_status, p_release_day, p_end_date)
    returning id into v_id;
  else
    update public.posts
    set title = btrim(p_title), type = p_type, genres = p_genres, release_year = p_release_year,
        content = btrim(p_content), poster_url = p_poster_url, episodes = v_episodes,
        release_month = p_release_month, release_status = v_status, release_day = p_release_day,
        end_date = p_end_date
    where id = p_id and user_id = (select auth.uid())
    returning id into v_id;

    if v_id is null then
      raise exception 'Post not found, or you do not own it' using errcode = '42501';
    end if;

    select jsonb_object_agg(l.artist_id, jsonb_build_object('part', l.part, 'character', l.character_name))
    into v_before from public.post_artists l where l.post_id = v_id;
    delete from public.post_artists where post_id = v_id;
  end if;

  -- Parts or characters that aren't given stay as they were.
  insert into public.post_artists (post_id, artist_id, part, character_name)
  select v_id, x.id,
         case when p_artist_parts is null then v_before -> x.id::text ->> 'part' else x.part end,
         case when p_artist_characters is null then v_before -> x.id::text ->> 'character'
              else nullif(btrim(x.name), '') end
  from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}'), coalesce(p_artist_characters, '{}'))
    as x (id, part, name)
  where x.id is not null
  on conflict do nothing;

  return v_id;
end;
$$;
revoke execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text, integer, text[], date)
  from public, anon;
grant execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text, integer, text[], date)
  to authenticated;

drop function if exists public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text, integer, text[]);
create or replace function public.submit_post_edit(
  p_post_id uuid, p_title text, p_type text, p_genres text[], p_release_year integer,
  p_content text, p_poster_url text, p_artist_ids uuid[], p_note text default '', p_episodes integer default null,
  p_release_month integer default null, p_artist_parts text[] default null,
  p_release_status text default null,
  p_release_day  integer default null,
  p_artist_characters text[] default null,
  p_end_date     date default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_post    public.posts;
  v_title   text := btrim(coalesce(p_title, ''));
  v_content text := btrim(coalesce(p_content, ''));
  v_genres  text[] := coalesce(p_genres, '{}');
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_status  text := case when p_type = 'Series' then p_release_status end;
  v_new     uuid[];
  v_old     uuid[];
  v_parts     text[];
  v_old_parts text[];
  v_chars     text[]; -- '' for none
  v_old_chars text[];
  v_changes jsonb := '{}';
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'Log in to suggest an edit.' using errcode = '42501';
  end if;
  select * into v_post from public.posts
  where id = p_post_id and user_id <> all (private.banned_ids());
  if v_post.id is null then
    raise exception 'That post no longer exists.';
  end if;
  if v_post.user_id = v_me then
    raise exception 'This is your post, so you can edit it directly.';
  end if;
  if exists (select 1 from public.post_edits where post_id = p_post_id and user_id = v_me and status = 'pending') then
    raise exception 'You already have an edit waiting on this post. Withdraw it to send another.';
  end if;

  -- The same limits as public.posts, checked now so that approving can't fail later.
  if char_length(v_title) not between 1 and 200
     or p_type is null or p_type not in ('Movie', 'Series')
     or cardinality(v_genres) not between 1 and 6 or array_position(v_genres, null) is not null
     or exists (select 1 from unnest(v_genres) g where char_length(g) > 40)
     or p_release_year is null or p_release_year not between 1870 and 2100
     or v_episodes not between 1 and 10000
     or p_release_month not between 1 and 12
     or (p_release_day is not null and p_release_month is null)
     or p_release_day not between 1 and 31
     or v_status not in ('Upcoming', 'Ongoing', 'Completed')
     or char_length(v_content) not between 1 and 10000
     or (p_poster_url is not null and (p_poster_url !~* '^https?://' or char_length(p_poster_url) > 2000)) then
    raise exception 'Check the title, type, genres, release date, status, episodes, synopsis and poster.';
  end if;
  if p_release_day > private.days_in_month(p_release_year, p_release_month) then
    raise exception 'That month doesn''t have that many days.';
  end if;
  if p_end_date < private.release_start(p_release_year, p_release_month, p_release_day)
     or p_end_date > date '2100-12-31' then
    raise exception 'The end date must be on or after the release date.';
  end if;

  if exists (select 1 from unnest(p_artist_parts) t
             where t not in ('Actor', 'Support Role', 'Guest Role', 'Director', 'Writer', 'Creator')) then
    raise exception 'Choose a role from the list for each artist.';
  end if;
  if exists (select 1 from unnest(p_artist_characters) t where char_length(btrim(t)) > 120) then
    raise exception 'Keep each character name under 120 characters.';
  end if;
  -- A part or character that isn't given stays as it is on the post. A new artist's part follows their own role.
  select coalesce(array_agg(y.id order by y.id), '{}'), coalesce(array_agg(y.part order by y.id), '{}'),
         coalesce(array_agg(y.name order by y.id), '{}')
  into v_new, v_parts, v_chars
  from (
    select distinct on (a.id) a.id, coalesce(x.part, l.part, a.role) as part,
           coalesce(case when p_artist_characters is null then l.character_name else btrim(x.name) end, '') as name
    from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}'), coalesce(p_artist_characters, '{}'))
      as x (id, part, name)
    join public.artists a on a.id = x.id
    left join public.post_artists l on l.post_id = p_post_id and l.artist_id = a.id
    order by a.id
  ) y;
  select coalesce(array_agg(l.artist_id order by l.artist_id), '{}'),
         coalesce(array_agg(coalesce(l.part, a.role) order by l.artist_id), '{}'),
         coalesce(array_agg(coalesce(l.character_name, '') order by l.artist_id), '{}')
  into v_old, v_old_parts, v_old_chars
  from public.post_artists l join public.artists a on a.id = l.artist_id
  where l.post_id = p_post_id;

  if v_title <> v_post.title then v_changes := v_changes || jsonb_build_object('title', v_title); end if;
  if p_type <> v_post.type then v_changes := v_changes || jsonb_build_object('type', p_type); end if;
  if not (v_genres @> v_post.genres and v_genres <@ v_post.genres) then
    v_changes := v_changes || jsonb_build_object('genres', v_genres);
  end if;
  if p_release_year <> v_post.release_year then
    v_changes := v_changes || jsonb_build_object('release_year', p_release_year);
  end if;
  if p_release_month is distinct from v_post.release_month then
    v_changes := v_changes || jsonb_build_object('release_month', p_release_month);
  end if;
  if p_release_day is distinct from v_post.release_day then
    v_changes := v_changes || jsonb_build_object('release_day', p_release_day);
  end if;
  if p_end_date is distinct from v_post.end_date then
    v_changes := v_changes || jsonb_build_object('end_date', p_end_date);
  end if;
  if v_status is distinct from v_post.release_status then
    v_changes := v_changes || jsonb_build_object('release_status', v_status);
  end if;
  if v_episodes is distinct from v_post.episodes then
    v_changes := v_changes || jsonb_build_object('episodes', v_episodes);
  end if;
  if v_content <> v_post.content then v_changes := v_changes || jsonb_build_object('content', v_content); end if;
  if p_poster_url is distinct from v_post.poster_url then
    v_changes := v_changes || jsonb_build_object('poster_url', p_poster_url);
  end if;
  if v_new <> v_old or v_parts <> v_old_parts or v_chars <> v_old_chars then
    v_changes := v_changes
      || jsonb_build_object('artist_ids', v_new, 'artist_parts', v_parts, 'artist_characters', v_chars);
  end if;
  if v_changes = '{}' then
    raise exception 'Change something before sending.';
  end if;

  insert into public.post_edits (post_id, user_id, changes, note)
  values (p_post_id, v_me, v_changes, btrim(coalesce(p_note, '')))
  returning id into v_id;
  perform private.notify(v_post.user_id, v_me, 'edit_request', btrim(coalesce(p_note, '')), p_post_id, null, null);
  return v_id;
end;
$$;
revoke execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text, integer, text[], date)
  from public, anon;
grant execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text, integer, text[], date)
  to authenticated;

create or replace function public.review_post_edit(p_edit_id uuid, p_approve boolean, p_poster_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_edit    public.post_edits;
  c         jsonb;
  v_artists uuid[];
  v_year    integer;
  v_month   integer;
  v_day     integer;
  v_end     date;
begin
  select e.* into v_edit from public.post_edits e
  join public.posts p on p.id = e.post_id
  where e.id = p_edit_id and (p.user_id = v_me or private.is_admin())
  for update of e;
  if v_edit.id is null then
    raise exception 'Edit not found. It may have been withdrawn.' using errcode = '42501';
  end if;
  if v_edit.status <> 'pending' then
    raise exception 'This edit was already answered.';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or reject.';
  end if;

  if p_approve then
    c := v_edit.changes;
    select coalesce((c ->> 'release_year')::integer, p.release_year),
           case when c ? 'release_month' then (c ->> 'release_month')::integer else p.release_month end,
           case when c ? 'release_day' then (c ->> 'release_day')::integer else p.release_day end,
           case when c ? 'end_date' then (c ->> 'end_date')::date else p.end_date end
    into v_year, v_month, v_day, v_end
    from public.posts p where p.id = v_edit.post_id;
    -- Dates left out if another change made meanwhile means they no longer fit.
    v_day := case when v_day <= private.days_in_month(v_year, v_month) then v_day end;
    v_end := case when v_end >= private.release_start(v_year, v_month, v_day) then v_end end;
    update public.posts set
      title        = coalesce(c ->> 'title', title),
      type         = coalesce(c ->> 'type', type),
      genres       = case when c ? 'genres' then array(select jsonb_array_elements_text(c -> 'genres')) else genres end,
      release_year = v_year,
      release_month = v_month,
      release_day  = v_day,
      end_date     = v_end,
      release_status = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'release_status' then c ->> 'release_status'
                       else release_status
                     end,
      episodes     = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'episodes' then (c ->> 'episodes')::integer
                       else episodes
                     end,
      content      = coalesce(c ->> 'content', content),
      poster_url   = case
                       when not c ? 'poster_url' then poster_url
                       when c ->> 'poster_url' is null then null
                       else coalesce(p_poster_url, c ->> 'poster_url')
                     end
    where id = v_edit.post_id;

    if c ? 'artist_ids' then
      v_artists := array(select x::uuid from jsonb_array_elements_text(c -> 'artist_ids') x);
      delete from public.post_artists where post_id = v_edit.post_id and artist_id <> all (v_artists);
      insert into public.post_artists (post_id, artist_id, part, character_name)
      select v_edit.post_id, a.id, c -> 'artist_parts' ->> (x.n - 1)::integer,
             nullif(c -> 'artist_characters' ->> (x.n - 1)::integer, '')
      from unnest(v_artists) with ordinality as x (id, n)
      join public.artists a on a.id = x.id -- skips artists removed since
      on conflict (post_id, artist_id) do update set
        part = coalesce(excluded.part, post_artists.part),
        -- Requests sent before characters existed leave them alone.
        character_name = case when c ? 'artist_characters' then excluded.character_name
                              else post_artists.character_name end;
    end if;
  end if;

  update public.post_edits
  set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now()
  where id = p_edit_id;
  update public.notifications set read_at = now()
  where actor_id = v_edit.user_id and post_id = v_edit.post_id
    and kind = 'edit_request' and read_at is null;
  perform private.notify(v_edit.user_id, v_me, case when p_approve then 'edit_approved' else 'edit_rejected' end,
    '', v_edit.post_id, null, null);
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 16: events
-- ============================================================================================

-- THSeries: fan meets and events, with the artists who will be there.
-- Nothing that exists is changed, and running it twice is harmless.

begin;

create table if not exists public.events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 200),
  -- The date and time on the clock at the venue, so everyone reads the same time.
  event_date date not null check (event_date between date '1870-01-01' and date '2100-12-31'),
  event_time time,
  location   text not null check (char_length(btrim(location)) between 1 and 300),
  poster_url text check (poster_url ~* '^https?://' and char_length(poster_url) <= 2000),
  created_at timestamptz not null default now()
);
create index if not exists events_event_date_idx on public.events (event_date);
create index if not exists events_user_id_idx on public.events (user_id);

create table if not exists public.event_artists (
  event_id  uuid not null references public.events (id) on delete cascade,
  artist_id uuid not null references public.artists (id) on delete cascade,
  primary key (event_id, artist_id)
);
create index if not exists event_artists_artist_id_idx on public.event_artists (artist_id);

alter table public.events        enable row level security;
alter table public.event_artists enable row level security;

revoke all on public.events, public.event_artists from anon, authenticated;
grant select on public.events, public.event_artists to anon, authenticated;
grant all on public.events, public.event_artists to service_role;
grant insert (user_id, name, event_date, event_time, location, poster_url),
      update (name, event_date, event_time, location, poster_url),
      delete on public.events to authenticated;
grant insert, delete on public.event_artists to authenticated;

-- Everyone can read, except events from banned members.
-- Any member can add one. The person who added it and admins can change or delete it.
drop policy if exists "Events are public" on public.events;
create policy "Events are public" on public.events
  for select to anon, authenticated using (user_id <> all ((select private.banned_ids())::uuid[]));
drop policy if exists "Members add events" on public.events;
create policy "Members add events" on public.events
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "Members and admins update events" on public.events;
create policy "Members and admins update events" on public.events
  for update to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_admin()));
drop policy if exists "Members and admins delete events" on public.events;
create policy "Members and admins delete events" on public.events
  for delete to authenticated using (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "Event artists are public" on public.event_artists;
create policy "Event artists are public" on public.event_artists
  for select to anon, authenticated using (true);
drop policy if exists "Members and admins link artists to events" on public.event_artists;
create policy "Members and admins link artists to events" on public.event_artists
  for insert to authenticated with check (exists (
    select 1 from public.events e
    where e.id = event_id and (e.user_id = (select auth.uid()) or (select private.is_admin()))
  ));
drop policy if exists "Members and admins unlink artists from events" on public.event_artists;
create policy "Members and admins unlink artists from events" on public.event_artists
  for delete to authenticated using (exists (
    select 1 from public.events e
    where e.id = event_id and (e.user_id = (select auth.uid()) or (select private.is_admin()))
  ));

-- Locked and banned members cannot change anything.
drop trigger if exists block_restricted_account on public.events;
create trigger block_restricted_account before insert or update or delete on public.events
  for each statement execute function private.block_restricted_account();
drop trigger if exists block_restricted_account on public.event_artists;
create trigger block_restricted_account before insert or update or delete on public.event_artists
  for each statement execute function private.block_restricted_account();

-- Saves an event and its artists together, or neither. The policies above decide who may.
create or replace function public.save_event(
  p_name       text,
  p_date       date,
  p_time       time,
  p_location   text,
  p_poster_url text,
  p_artist_ids uuid[],
  p_id         uuid default null
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_id is null then
    insert into public.events (user_id, name, event_date, event_time, location, poster_url)
    values ((select auth.uid()), btrim(p_name), p_date, p_time, btrim(p_location), p_poster_url)
    returning id into v_id;
  else
    update public.events
    set name = btrim(p_name), event_date = p_date, event_time = p_time, location = btrim(p_location),
        poster_url = p_poster_url
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Event not found, or you can''t change it.' using errcode = '42501';
    end if;
    delete from public.event_artists
    where event_id = v_id and artist_id <> all (coalesce(p_artist_ids, '{}'));
  end if;

  insert into public.event_artists (event_id, artist_id)
  select v_id, x from unnest(coalesce(p_artist_ids, '{}')) x where x is not null
  on conflict do nothing;
  return v_id;
end;
$$;
revoke execute on function public.save_event(text, date, time, text, text, uuid[], uuid) from public, anon;
grant execute on function public.save_event(text, date, time, text, text, uuid[], uuid) to authenticated;

-- New and changed events appear on open pages by themselves.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'events'
  ) then
    alter publication supabase_realtime add table public.events;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 17: long_bio
-- ============================================================================================

-- THSeries: longer artist bios. The site allows up to 1,000 words, which fit in 10,000 characters.
-- Existing bios are untouched, and running it twice is harmless.

alter table public.artists drop constraint if exists artists_bio_check;
alter table public.artists add constraint artists_bio_check check (char_length(bio) <= 10000);

-- ============================================================================================
-- Step 18: event_country
-- ============================================================================================

-- THSeries: the country of each fan meet and event, and filtering them by month.
-- Events already added in Manila, Cebu and nearby cities are set to Philippines. Nothing else
-- about them changes, and running it twice is harmless.

begin;

alter table public.events
  add column if not exists country text check (char_length(btrim(country)) between 1 and 60),
  add column if not exists event_month integer generated always as (extract(month from event_date)::integer) stored;
grant insert (country), update (country) on public.events to authenticated;

update public.events set country = 'Philippines'
where country is null and location ~* '\m(Manila|Cebu|Quezon City|Pasay|Taguig|Philippines)\M';

-- The same function with p_country added. Left out, an event keeps the country it has.
drop function if exists public.save_event(text, date, time, text, text, uuid[], uuid);
create or replace function public.save_event(
  p_name       text,
  p_date       date,
  p_time       time,
  p_location   text,
  p_poster_url text,
  p_artist_ids uuid[],
  p_id         uuid default null,
  p_country    text default null
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_id is null then
    insert into public.events (user_id, name, event_date, event_time, location, country, poster_url)
    values ((select auth.uid()), btrim(p_name), p_date, p_time, btrim(p_location), btrim(p_country), p_poster_url)
    returning id into v_id;
  else
    update public.events
    set name = btrim(p_name), event_date = p_date, event_time = p_time, location = btrim(p_location),
        country = coalesce(btrim(p_country), country), poster_url = p_poster_url
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Event not found, or you can''t change it.' using errcode = '42501';
    end if;
    delete from public.event_artists
    where event_id = v_id and artist_id <> all (coalesce(p_artist_ids, '{}'));
  end if;

  insert into public.event_artists (event_id, artist_id)
  select v_id, x from unnest(coalesce(p_artist_ids, '{}')) x where x is not null
  on conflict do nothing;
  return v_id;
end;
$$;
revoke execute on function public.save_event(text, date, time, text, text, uuid[], uuid, text) from public, anon;
grant execute on function public.save_event(text, date, time, text, text, uuid[], uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 19: mascots
-- ============================================================================================

-- THSeries: adds Mascot to the roles an artist can have.
-- Existing artists and posts are untouched, and running it twice is harmless.

begin;

alter table public.artists drop constraint if exists artists_role_check;
alter table public.artists add constraint artists_role_check
  check (role in ('Actor', 'Director', 'Writer', 'Creator', 'Mascot'));

-- So a mascot can be listed in a movie or series too.
alter table public.post_artists drop constraint if exists post_artists_part_check;
alter table public.post_artists add constraint post_artists_part_check
  check (part in ('Actor', 'Support Role', 'Guest Role', 'Director', 'Writer', 'Creator', 'Mascot'));

-- The function for change requests checks the same list. Only that list changes in it.
do $$
declare
  f record;
begin
  for f in
    select pg_get_functiondef(p.oid) as def from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = 'submit_post_edit'
  loop
    execute replace(f.def, '''Writer'', ''Creator'')', '''Writer'', ''Creator'', ''Mascot'')');
  end loop;
end;
$$;

commit;

-- ============================================================================================
-- Step 20: approvals
-- ============================================================================================

-- THSeries: what members add waits until an admin or the super admin approves it.
-- Everything already on the site stays published, and running it twice is harmless.

begin;

-- ---------------------------------------------------------------------------
-- pending: waiting. approved: everyone sees it. rejected: its owner can fix it and send it again.
-- Members have no right to write this column: only the triggers and functions below set it.
-- ---------------------------------------------------------------------------

alter table public.posts add column if not exists review text not null default 'approved'
  check (review in ('pending', 'approved', 'rejected'));
alter table public.artists add column if not exists review text not null default 'approved'
  check (review in ('pending', 'approved', 'rejected'));
alter table public.events add column if not exists review text not null default 'approved'
  check (review in ('pending', 'approved', 'rejected'));
create index if not exists posts_waiting_idx on public.posts (created_at) where review <> 'approved';
create index if not exists artists_waiting_idx on public.artists (created_at) where review <> 'approved';
create index if not exists events_waiting_idx on public.events (created_at) where review <> 'approved';

-- Nobody is signed in when the SQL Editor makes a change, so that needs no approval.
create or replace function private.set_review() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null or private.is_admin() then
    if tg_op = 'INSERT' then
      new.review := 'approved';
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'posts' and old.review = 'approved' then
    raise exception 'This post is published, so send your change to the admins for approval.' using errcode = '42501';
  end if;
  new.review := 'pending';
  return new;
end;
$$;
create or replace trigger set_review before insert or update on public.posts
  for each row execute function private.set_review();
create or replace trigger set_review before insert or update on public.events
  for each row execute function private.set_review();
-- Members can't change artists. An update here can also come from an account being deleted.
create or replace trigger set_review before insert on public.artists
  for each row execute function private.set_review();

-- ---------------------------------------------------------------------------
-- Who sees what: waiting things are only for the person who added them and the admins
-- ---------------------------------------------------------------------------

alter policy "Posts are public" on public.posts using (
  user_id <> all ((select private.banned_ids())::uuid[])
  and (review = 'approved' or user_id = (select auth.uid()) or (select private.is_admin()))
);
alter policy "Events are public" on public.events using (
  user_id <> all ((select private.banned_ids())::uuid[])
  and (review = 'approved' or user_id = (select auth.uid()) or (select private.is_admin()))
);
alter policy "Artists are public" on public.artists using (
  review = 'approved' or created_by = (select auth.uid()) or (select private.is_admin())
);
alter policy "Post artists are public" on public.post_artists using (
  exists (select 1 from public.posts p where p.id = post_id)
);
alter policy "Event artists are public" on public.event_artists using (
  exists (select 1 from public.events e where e.id = event_id)
);

-- The cast of a published post is part of it, so members can't change that directly either.
alter policy "Authors link artists to their posts" on public.post_artists with check (exists (
  select 1 from public.posts p
  where p.id = post_id and p.user_id = (select auth.uid())
    and (p.review <> 'approved' or (select private.is_admin()))
));
alter policy "Authors unlink artists from their posts" on public.post_artists using (exists (
  select 1 from public.posts p
  where p.id = post_id and p.user_id = (select auth.uid())
    and (p.review <> 'approved' or (select private.is_admin()))
));
-- Saving an event sends it back for approval first, and its artists after that.
alter policy "Members and admins link artists to events" on public.event_artists with check (exists (
  select 1 from public.events e
  where e.id = event_id
    and ((e.user_id = (select auth.uid()) and e.review <> 'approved') or (select private.is_admin()))
));
alter policy "Members and admins unlink artists from events" on public.event_artists using (exists (
  select 1 from public.events e
  where e.id = event_id
    and ((e.user_id = (select auth.uid()) and e.review <> 'approved') or (select private.is_admin()))
));

-- Same view as before with review added at the end.
create or replace view public.posts_with_stats with (security_invoker = true) as
select
  p.id, p.user_id, p.title, p.type, p.genres, p.release_year,
  p.content, p.poster_url, p.created_at,
  (select round(avg(r.score), 2) from public.ratings r where r.post_id = p.id) as avg_rating,
  (select count(*) from public.ratings r where r.post_id = p.id) as rating_count,
  (select count(*) from public.comments c where c.post_id = p.id) as comment_count,
  coalesce((select v.visits from public.post_visits v where v.post_id = p.id), 0) as visit_count,
  p.episodes,
  p.release_month,
  p.release_status,
  p.release_day,
  p.end_date,
  p.review
from public.posts p;

-- An artist an admin puts in something published is published with it.
create or replace function private.publish_linked_artist() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if private.is_admin() then
    update public.artists set review = 'approved'
    where id = new.artist_id and review = 'pending'
      and case tg_table_name
            when 'post_artists' then exists (
              select 1 from public.posts where id = (to_jsonb(new) ->> 'post_id')::uuid and review = 'approved')
            else exists (
              select 1 from public.events where id = (to_jsonb(new) ->> 'event_id')::uuid and review = 'approved')
          end;
  end if;
  return null;
end;
$$;
create or replace trigger publish_linked_artist after insert on public.post_artists
  for each row execute function private.publish_linked_artist();
create or replace trigger publish_linked_artist after insert on public.event_artists
  for each row execute function private.publish_linked_artist();

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

alter table public.notifications
  add column if not exists event_id uuid references public.events (id) on delete cascade;
create index if not exists notifications_event_idx on public.notifications (event_id);
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'comment', 'rating', 'message', 'edit_request', 'edit_approved', 'edit_rejected',
  'artist_request', 'artist_approved', 'artist_rejected',
  'review_request', 'review_approved', 'review_rejected'
));

-- p_table says what p_id is. A rejected artist is gone, so p_id is null then. The excerpt holds the name.
create or replace function private.notify_review(
  p_user uuid, p_actor uuid, p_kind text, p_name text, p_table text, p_id uuid
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_user is null or p_actor is null or p_user = p_actor
     or exists (select 1 from public.notification_preferences n where n.user_id = p_user and not n.edits) then
    return;
  end if;
  -- Sent again: one line, not two.
  delete from public.notifications
  where user_id = p_user and actor_id = p_actor and kind = p_kind and read_at is null
    and coalesce(post_id, artist_id, event_id) = p_id;
  insert into public.notifications (user_id, actor_id, kind, excerpt, post_id, artist_id, event_id)
  values (p_user, p_actor, p_kind, left(p_name, 140),
          case when p_table = 'posts' then p_id end,
          case when p_table = 'artists' then p_id end,
          case when p_table = 'events' then p_id end);
end;
$$;

-- Tells the admins when something starts waiting, and clears that once one of them has answered.
create or replace function private.on_review_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(new);
begin
  if new.review = 'pending' then
    perform private.notify_review(a.user_id, coalesce(v_row ->> 'user_id', v_row ->> 'created_by')::uuid,
      'review_request', coalesce(v_row ->> 'title', v_row ->> 'name'), tg_table_name, new.id)
    from public.app_admins a;
  else
    update public.notifications set read_at = now()
    where kind = 'review_request' and read_at is null and coalesce(post_id, artist_id, event_id) = new.id;
  end if;
  return null;
end;
$$;
do $$
declare
  t text;
begin
  foreach t in array array['posts', 'artists', 'events'] loop
    execute format('create or replace trigger review_added after insert on public.%I
      for each row when (new.review = ''pending'') execute function private.on_review_change()', t);
    execute format('create or replace trigger review_changed after update on public.%I
      for each row when (old.review is distinct from new.review) execute function private.on_review_change()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Approve or reject. p_kind: 'post', 'artist' or 'event'.
-- ---------------------------------------------------------------------------

create or replace function public.review_submission(p_kind text, p_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me     uuid := (select auth.uid());
  v_owner  uuid;
  v_name   text;
  v_review text;
begin
  perform private.require_admin();
  if p_approve is null then
    raise exception 'Choose approve or reject.';
  end if;

  if p_kind = 'post' then
    select user_id, title, review into v_owner, v_name, v_review from public.posts where id = p_id for update;
  elsif p_kind = 'event' then
    select user_id, name, review into v_owner, v_name, v_review from public.events where id = p_id for update;
  elsif p_kind = 'artist' then
    select created_by, name, review into v_owner, v_name, v_review from public.artists where id = p_id for update;
  end if;
  if v_review is null then
    raise exception 'That no longer exists. It may have been deleted.';
  end if;
  if v_review = 'approved' or (v_review = 'rejected' and not p_approve) then
    raise exception 'This was already answered.';
  end if;

  if p_kind = 'post' then
    update public.posts set review = case when p_approve then 'approved' else 'rejected' end where id = p_id;
    update public.artists set review = 'approved'
    where p_approve and review = 'pending'
      and id in (select artist_id from public.post_artists where post_id = p_id);
  elsif p_kind = 'event' then
    update public.events set review = case when p_approve then 'approved' else 'rejected' end where id = p_id;
    update public.artists set review = 'approved'
    where p_approve and review = 'pending'
      and id in (select artist_id from public.event_artists where event_id = p_id);
  elsif p_approve then
    update public.artists set review = 'approved' where id = p_id;
  else
    -- Members can't edit an artist, and keeping it would block the name for everyone.
    delete from public.artists where id = p_id;
  end if;

  perform private.notify_review(v_owner, v_me, case when p_approve then 'review_approved' else 'review_rejected' end,
    v_name, p_kind || 's', case when p_kind <> 'artist' or p_approve then p_id end);
end;
$$;
revoke execute on function public.review_submission(text, uuid, boolean) from public, anon;
grant execute on function public.review_submission(text, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Change requests: publishers send them for their own posts too, and only admins answer.
-- Only these lines change in the two functions. If one can't be found, nothing is changed at all.
-- ---------------------------------------------------------------------------

create or replace function pg_temp.swap(p_def text, p_old text, p_new text) returns text
language plpgsql as $$
begin
  if strpos(p_def, p_new) > 0 then
    return p_def; -- done on an earlier run
  elsif strpos(p_def, p_old) = 0 then
    raise exception 'Could not find "%". Run the earlier files first.', p_old;
  end if;
  return replace(p_def, p_old, p_new);
end;
$$;
do $$
declare
  d text;
begin
  select pg_get_functiondef(oid) into strict d from pg_proc
  where pronamespace = 'public'::regnamespace and proname = 'submit_post_edit';
  d := pg_temp.swap(d, 'user_id <> all (private.banned_ids());',
                       'review = ''approved'' and user_id <> all (private.banned_ids());');
  d := pg_temp.swap(d, 'if v_post.user_id = v_me then', 'if v_post.user_id = v_me and private.is_admin() then');
  -- A publisher who is an admin still hears about it. The other admins are told by the tell_admins trigger.
  d := pg_temp.swap(d, 'perform private.notify(v_post.user_id, v_me,',
                       'perform private.notify((select a.user_id from public.app_admins a where a.user_id = v_post.user_id), v_me,');
  execute d;

  select pg_get_functiondef(oid) into strict d from pg_proc
  where pronamespace = 'public'::regnamespace and proname = 'review_post_edit';
  d := pg_temp.swap(d, '(p.user_id = v_me or private.is_admin())', '(private.is_admin())');
  execute d;
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 21: actresses
-- ============================================================================================

-- THSeries: adds Actress to the roles an artist can have.
-- Running it twice is harmless. It also does everything 20270101000000_mascots.sql does.
-- Actors whose gender is Female become actresses. Every other artist stays as it is.

begin;

alter table public.artists drop constraint if exists artists_role_check;
alter table public.artists add constraint artists_role_check
  check (role in ('Actor', 'Actress', 'Director', 'Writer', 'Creator', 'Mascot'));

alter table public.post_artists drop constraint if exists post_artists_part_check;
alter table public.post_artists add constraint post_artists_part_check
  check (part in ('Actor', 'Actress', 'Support Role', 'Guest Role', 'Director', 'Writer', 'Creator', 'Mascot'));

-- The function for change requests checks the same list. Only that list changes in it.
do $$
declare
  f record;
begin
  for f in
    select pg_get_functiondef(p.oid) as def from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = 'submit_post_edit'
  loop
    execute replace(replace(f.def,
      '''Writer'', ''Creator'')', '''Writer'', ''Creator'', ''Mascot'')'),
      '(''Actor'', ''Support Role''', '(''Actor'', ''Actress'', ''Support Role''');
  end loop;
end;
$$;

-- Skips anyone already listed as an actress under the same name.
update public.artists a set role = 'Actress'
where a.role = 'Actor' and a.gender = 'Female'
  and not exists (
    select 1 from public.artists b
    where b.role = 'Actress' and lower(btrim(b.name)) = lower(btrim(a.name))
  );

-- The titles they are in say the same.
update public.post_artists l set part = 'Actress'
from public.artists a
where a.id = l.artist_id and a.role = 'Actress' and a.gender = 'Female' and l.part = 'Actor';

commit;

-- ============================================================================================
-- Step 22: admins_edit_posts
-- ============================================================================================

-- SawadeeHub: admins edit any movie or series directly, without sending a change request.
-- Existing posts are untouched, and running it twice is harmless.
-- Adding and removing admins stays with the super admin: admin_set_admin checks that.

begin;

alter policy "Users update their own posts" on public.posts
  using (user_id = (select auth.uid()) or (select private.is_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

-- The cast. Members still change only the cast of their own posts that aren't published yet.
alter policy "Authors link artists to their posts" on public.post_artists with check (exists (
  select 1 from public.posts p
  where p.id = post_id
    and ((p.user_id = (select auth.uid()) and p.review <> 'approved') or (select private.is_admin()))
));
alter policy "Authors unlink artists from their posts" on public.post_artists using (exists (
  select 1 from public.posts p
  where p.id = post_id
    and ((p.user_id = (select auth.uid()) and p.review <> 'approved') or (select private.is_admin()))
));

-- Only this line changes in save_post. If it can't be found, nothing is changed at all.
do $$
declare
  d     text;
  v_old text := 'where id = p_id and user_id = (select auth.uid())';
  v_new text := 'where id = p_id and (user_id = (select auth.uid()) or private.is_admin())';
begin
  select pg_get_functiondef(oid) into strict d from pg_proc
  where pronamespace = 'public'::regnamespace and proname = 'save_post';
  if strpos(d, v_new) = 0 then
    if strpos(d, v_old) = 0 then
      raise exception 'Could not find the line to change in save_post. Run the earlier files first.';
    end if;
    execute replace(d, v_old, v_new);
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 23: event_extras
-- ============================================================================================

-- SawadeeHub: comments on events, saved events, gates time, time zone, ticket link and event notes.
-- Existing events and comments are untouched, and running it twice is harmless.

begin;

-- ---------------------------------------------------------------------------
-- New details of an event. event_time stays what it was: when the show starts.
-- ---------------------------------------------------------------------------

alter table public.events
  add column if not exists gates_time time,
  -- A name such as Asia/Manila. Null: the site goes by the country.
  add column if not exists timezone   text check (timezone ~ '^[A-Za-z0-9_+/-]{1,60}$'),
  add column if not exists ticket_url text check (ticket_url ~* '^https?://' and char_length(ticket_url) <= 2000),
  add column if not exists notes      text check (char_length(btrim(notes)) between 1 and 2000);
grant insert (gates_time, timezone, ticket_url, notes), update (gates_time, timezone, ticket_url, notes)
  on public.events to authenticated;

-- The same function with p_extra added. Left out, an event keeps the new details it has.
drop function if exists public.save_event(text, date, time, text, text, uuid[], uuid, text);
create or replace function public.save_event(
  p_name       text,
  p_date       date,
  p_time       time,
  p_location   text,
  p_poster_url text,
  p_artist_ids uuid[],
  p_id         uuid default null,
  p_country    text default null,
  p_extra      jsonb default null
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id     uuid;
  v_gates  time := nullif(p_extra ->> 'gates_time', '')::time;
  v_zone   text := nullif(btrim(p_extra ->> 'timezone'), '');
  v_ticket text := nullif(btrim(p_extra ->> 'ticket_url'), '');
  v_notes  text := nullif(btrim(p_extra ->> 'notes'), '');
begin
  if p_id is null then
    insert into public.events (user_id, name, event_date, event_time, location, country, poster_url,
                               gates_time, timezone, ticket_url, notes)
    values ((select auth.uid()), btrim(p_name), p_date, p_time, btrim(p_location), btrim(p_country), p_poster_url,
            v_gates, v_zone, v_ticket, v_notes)
    returning id into v_id;
  else
    update public.events
    set name = btrim(p_name), event_date = p_date, event_time = p_time, location = btrim(p_location),
        country = coalesce(btrim(p_country), country), poster_url = p_poster_url,
        gates_time = case when p_extra is null then gates_time else v_gates end,
        timezone   = case when p_extra is null then timezone   else v_zone end,
        ticket_url = case when p_extra is null then ticket_url else v_ticket end,
        notes      = case when p_extra is null then notes      else v_notes end
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Event not found, or you can''t change it.' using errcode = '42501';
    end if;
    delete from public.event_artists
    where event_id = v_id and artist_id <> all (coalesce(p_artist_ids, '{}'));
  end if;

  insert into public.event_artists (event_id, artist_id)
  select v_id, x from unnest(coalesce(p_artist_ids, '{}')) x where x is not null
  on conflict do nothing;
  return v_id;
end;
$$;
revoke execute on function public.save_event(text, date, time, text, text, uuid[], uuid, text, jsonb) from public, anon;
grant execute on function public.save_event(text, date, time, text, text, uuid[], uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Saved events. Private: members only see their own.
-- ---------------------------------------------------------------------------

create table if not exists public.saved_events (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  event_id   uuid not null references public.events (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);
create index if not exists saved_events_event_idx on public.saved_events (event_id);
alter table public.saved_events enable row level security;
revoke all on public.saved_events from public, anon, authenticated;
grant all on public.saved_events to service_role;
grant select, insert (user_id, event_id), delete on public.saved_events to authenticated;
drop policy if exists "Members manage their saved events" on public.saved_events;
create policy "Members manage their saved events" on public.saved_events for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create or replace trigger block_restricted_account before insert or update or delete on public.saved_events
  for each statement execute function private.block_restricted_account();

-- ---------------------------------------------------------------------------
-- Comments belong to a post or to an event. Reports, locks, bans and admin deletion already cover them.
-- ---------------------------------------------------------------------------

alter table public.comments
  add column if not exists event_id uuid references public.events (id) on delete cascade;
alter table public.comments alter column post_id drop not null;
alter table public.comments drop constraint if exists comments_one_target_check;
alter table public.comments add constraint comments_one_target_check check (num_nonnulls(post_id, event_id) = 1);
create index if not exists comments_event_id_idx on public.comments (event_id, created_at desc) where event_id is not null;
grant insert (event_id) on public.comments to authenticated;

-- Whoever added the event hears about a comment, unless they switched comment notifications off.
create or replace function private.on_comment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if new.event_id is null then
    perform private.notify((select user_id from public.posts where id = new.post_id),
      new.user_id, 'comment', btrim(new.body), new.post_id, new.id, null);
    return null;
  end if;

  select user_id into v_owner from public.events where id = new.event_id;
  if v_owner is null or v_owner = new.user_id or exists (
    select 1 from public.notification_preferences n where n.user_id = v_owner and not n.comments
  ) then
    return null;
  end if;
  -- Several comments in a row stay one line.
  delete from public.notifications
  where user_id = v_owner and actor_id = new.user_id and kind = 'comment' and event_id = new.event_id and read_at is null;
  insert into public.notifications (user_id, actor_id, kind, excerpt, event_id, comment_id)
  values (v_owner, new.user_id, 'comment', left(btrim(new.body), 140), new.event_id, new.id);
  return null;
end;
$$;
revoke execute on function private.on_comment() from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 24: event_map
-- ============================================================================================

-- SawadeeHub: a map link for the exact place of an event. The page keeps showing the location as typed.
-- Existing events are untouched, and running it twice is harmless.

begin;

alter table public.events
  add column if not exists map_url text check (map_url ~* '^https?://' and char_length(map_url) <= 2000);
grant insert (map_url), update (map_url) on public.events to authenticated;

-- The same function with p_map_url added. Left out, an event keeps its link; '' takes it away.
drop function if exists public.save_event(text, date, time, text, text, uuid[], uuid, text, jsonb);
create or replace function public.save_event(
  p_name       text,
  p_date       date,
  p_time       time,
  p_location   text,
  p_poster_url text,
  p_artist_ids uuid[],
  p_id         uuid default null,
  p_country    text default null,
  p_extra      jsonb default null,
  p_map_url    text default null
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id     uuid;
  v_gates  time := nullif(p_extra ->> 'gates_time', '')::time;
  v_zone   text := nullif(btrim(p_extra ->> 'timezone'), '');
  v_ticket text := nullif(btrim(p_extra ->> 'ticket_url'), '');
  v_notes  text := nullif(btrim(p_extra ->> 'notes'), '');
begin
  if p_id is null then
    insert into public.events (user_id, name, event_date, event_time, location, country, poster_url,
                               gates_time, timezone, ticket_url, notes, map_url)
    values ((select auth.uid()), btrim(p_name), p_date, p_time, btrim(p_location), btrim(p_country), p_poster_url,
            v_gates, v_zone, v_ticket, v_notes, nullif(btrim(p_map_url), ''))
    returning id into v_id;
  else
    update public.events
    set name = btrim(p_name), event_date = p_date, event_time = p_time, location = btrim(p_location),
        country = coalesce(btrim(p_country), country), poster_url = p_poster_url,
        gates_time = case when p_extra is null then gates_time else v_gates end,
        timezone   = case when p_extra is null then timezone   else v_zone end,
        ticket_url = case when p_extra is null then ticket_url else v_ticket end,
        notes      = case when p_extra is null then notes      else v_notes end,
        map_url    = case when p_map_url is null then map_url else nullif(btrim(p_map_url), '') end
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Event not found, or you can''t change it.' using errcode = '42501';
    end if;
    delete from public.event_artists
    where event_id = v_id and artist_id <> all (coalesce(p_artist_ids, '{}'));
  end if;

  insert into public.event_artists (event_id, artist_id)
  select v_id, x from unnest(coalesce(p_artist_ids, '{}')) x where x is not null
  on conflict do nothing;
  return v_id;
end;
$$;
revoke execute on function public.save_event(text, date, time, text, text, uuid[], uuid, text, jsonb, text) from public, anon;
grant execute on function public.save_event(text, date, time, text, text, uuid[], uuid, text, jsonb, text) to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 25: cameo
-- ============================================================================================

-- SawadeeHub: adds Cameo to what an artist can do in a movie or series.
-- Existing posts are untouched, and running it twice is harmless.
-- "Main Role" needs nothing here: it is how the site shows the parts saved as Actor or Actress.

begin;

alter table public.post_artists drop constraint if exists post_artists_part_check;
alter table public.post_artists add constraint post_artists_part_check
  check (part in ('Actor', 'Actress', 'Support Role', 'Guest Role', 'Cameo', 'Director', 'Writer', 'Creator', 'Mascot'));

-- The function for change requests checks the same list. Only that list changes in it.
do $$
declare
  d     text;
  v_old text := '''Guest Role'', ''Director''';
  v_new text := '''Guest Role'', ''Cameo'', ''Director''';
begin
  select pg_get_functiondef(oid) into strict d from pg_proc
  where pronamespace = 'public'::regnamespace and proname = 'submit_post_edit';
  if strpos(d, v_new) = 0 then
    if strpos(d, v_old) = 0 then
      raise exception 'Could not find the list of roles in submit_post_edit. Run the earlier files first.';
    end if;
    execute replace(d, v_old, v_new);
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 26: weekly_schedule
-- ============================================================================================

-- SawadeeHub: the weekly schedule of series on the Home page. Admins fill it in on the Admin page.
-- Existing posts are untouched, and running it twice is harmless.

begin;

create table if not exists public.weekly_schedule (
  post_id    uuid not null references public.posts (id) on delete cascade,
  -- 1 is Monday, 7 is Sunday.
  weekday    smallint not null check (weekday between 1 and 7),
  created_at timestamptz not null default now(),
  primary key (post_id, weekday)
);
alter table public.weekly_schedule enable row level security;
revoke all on public.weekly_schedule from public, anon, authenticated;
grant all on public.weekly_schedule to service_role;
grant select on public.weekly_schedule to anon, authenticated;
grant insert (post_id, weekday), delete on public.weekly_schedule to authenticated;

drop policy if exists "Anyone reads the schedule" on public.weekly_schedule;
create policy "Anyone reads the schedule" on public.weekly_schedule for select to anon, authenticated using (true);
drop policy if exists "Admins add to the schedule" on public.weekly_schedule;
create policy "Admins add to the schedule" on public.weekly_schedule for insert to authenticated
  with check ((select private.is_admin()));
drop policy if exists "Admins remove from the schedule" on public.weekly_schedule;
create policy "Admins remove from the schedule" on public.weekly_schedule for delete to authenticated
  using ((select private.is_admin()));

-- Open pages follow changes to the schedule.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'weekly_schedule'
  ) then
    alter publication supabase_realtime add table public.weekly_schedule;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 27: all_genres
-- ============================================================================================

-- Lets a movie or series have as many genres as fit it, instead of 6 at most.
-- Existing posts are untouched, and running it twice is harmless.
-- The site offers 16 genres. 50 only stops someone from flooding a post with made-up ones.

begin;

alter table public.posts drop constraint if exists posts_genres_check;
alter table public.posts add constraint posts_genres_check check (cardinality(genres) <= 50);

-- The function for change requests checks the same limit. Only that number changes in it.
do $$
declare
  d     text;
  v_old text := 'cardinality(v_genres) not between 1 and 6 ';
  v_new text := 'cardinality(v_genres) not between 1 and 50 ';
begin
  select pg_get_functiondef(oid) into strict d from pg_proc
  where pronamespace = 'public'::regnamespace and proname = 'submit_post_edit';
  if strpos(d, v_new) = 0 then
    if strpos(d, v_old) = 0 then
      raise exception 'Could not find the genre limit in submit_post_edit. Run the earlier files first.';
    end if;
    execute replace(d, v_old, v_new);
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 28: hidden_posts
-- ============================================================================================

-- SawadeeHub: admins can hide a movie or series, or show it only on Home under Coming Soon.
-- Everything on the site stays visible as it is, and running it twice is harmless.

begin;

-- public: everywhere. soon: only on Home, under Coming Soon. hidden: only admins see it.
-- Nobody has the right to write this column: only the function below sets it.
alter table public.posts add column if not exists visibility text not null default 'public'
  check (visibility in ('public', 'soon', 'hidden'));
create index if not exists posts_not_public_idx on public.posts (visibility) where visibility <> 'public';

-- Same rule as before, and hidden posts are for admins only. Not even the member who posted it sees it.
alter policy "Posts are public" on public.posts using (
  user_id <> all ((select private.banned_ids())::uuid[])
  and (
    (visibility <> 'hidden' and (review = 'approved' or user_id = (select auth.uid())))
    or (select private.is_admin())
  )
);

-- Same view as before with visibility added at the end.
create or replace view public.posts_with_stats with (security_invoker = true) as
select
  p.id, p.user_id, p.title, p.type, p.genres, p.release_year,
  p.content, p.poster_url, p.created_at,
  (select round(avg(r.score), 2) from public.ratings r where r.post_id = p.id) as avg_rating,
  (select count(*) from public.ratings r where r.post_id = p.id) as rating_count,
  (select count(*) from public.comments c where c.post_id = p.id) as comment_count,
  coalesce((select v.visits from public.post_visits v where v.post_id = p.id), 0) as visit_count,
  p.episodes,
  p.release_month,
  p.release_status,
  p.release_day,
  p.end_date,
  p.review,
  p.visibility
from public.posts p;

create or replace function public.set_post_visibility(p_id uuid, p_visibility text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_visibility is null or p_visibility not in ('public', 'soon', 'hidden') then
    raise exception 'Choose who can see this.';
  end if;
  update public.posts set visibility = p_visibility where id = p_id;
  if not found then
    raise exception 'That no longer exists. It may have been deleted.';
  end if;
end;
$$;
revoke execute on function public.set_post_visibility(uuid, text) from public, anon;
grant execute on function public.set_post_visibility(uuid, text) to authenticated;

-- Saves a post and who can see it in one go, so a hidden post is never public, not even for a moment.
-- p_post holds what save_post takes, by name.
create or replace function public.save_post_as(p_post jsonb, p_visibility text) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid;
begin
  v_id := public.save_post(
    p_id           => (p_post ->> 'p_id')::uuid,
    p_title        => p_post ->> 'p_title',
    p_type         => p_post ->> 'p_type',
    p_genres       => array(select g from jsonb_array_elements_text(p_post -> 'p_genres') with ordinality x (g, n) order by n),
    p_release_year => (p_post ->> 'p_release_year')::integer,
    p_content      => p_post ->> 'p_content',
    p_poster_url   => p_post ->> 'p_poster_url',
    p_artist_ids   => array(select a::uuid from jsonb_array_elements_text(p_post -> 'p_artist_ids') with ordinality x (a, n) order by n),
    p_artist_parts => case when p_post ? 'p_artist_parts' then
      array(select a from jsonb_array_elements_text(p_post -> 'p_artist_parts') with ordinality x (a, n) order by n) end,
    p_artist_characters => case when p_post ? 'p_artist_characters' then
      array(select a from jsonb_array_elements_text(p_post -> 'p_artist_characters') with ordinality x (a, n) order by n) end,
    p_episodes       => (p_post ->> 'p_episodes')::integer,
    p_release_month  => (p_post ->> 'p_release_month')::integer,
    p_release_day    => (p_post ->> 'p_release_day')::integer,
    p_release_status => p_post ->> 'p_release_status',
    p_end_date       => (p_post ->> 'p_end_date')::date
  );
  perform public.set_post_visibility(v_id, p_visibility);
  return v_id;
end;
$$;
revoke execute on function public.save_post_as(jsonb, text) from public, anon;
grant execute on function public.save_post_as(jsonb, text) to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 29: watch_link
-- ============================================================================================

-- SawadeeHub: a link on a movie or series, opened by the "Open Link" button beside Add to Watchlist.
-- Existing posts are untouched, and running it twice is harmless.

begin;

alter table public.posts add column if not exists watch_url text;
alter table public.posts drop constraint if exists posts_watch_url_check;
alter table public.posts add constraint posts_watch_url_check
  check (watch_url is null or (watch_url ~* '^https?://[^\s]+$' and length(watch_url) <= 500));

-- Same view as before with watch_url added at the end.
create or replace view public.posts_with_stats with (security_invoker = true) as
select
  p.id, p.user_id, p.title, p.type, p.genres, p.release_year,
  p.content, p.poster_url, p.created_at,
  (select round(avg(r.score), 2) from public.ratings r where r.post_id = p.id) as avg_rating,
  (select count(*) from public.ratings r where r.post_id = p.id) as rating_count,
  (select count(*) from public.comments c where c.post_id = p.id) as comment_count,
  coalesce((select v.visits from public.post_visits v where v.post_id = p.id), 0) as visit_count,
  p.episodes,
  p.release_month,
  p.release_status,
  p.release_day,
  p.end_date,
  p.review,
  p.visibility,
  p.watch_url
from public.posts p;

-- The member who posted it, or an admin, sets or clears the link. Blank clears it.
create or replace function public.set_post_link(p_id uuid, p_url text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_url text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if v_url is not null and (v_url !~* '^https?://[^\s]+$' or length(v_url) > 500) then
    raise exception 'The link has to start with http:// or https://.';
  end if;
  update public.posts set watch_url = v_url
  where id = p_id and (user_id = (select auth.uid()) or (select private.is_admin()));
  if not found then
    raise exception 'Post not found, or you can''t change it.' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.set_post_link(uuid, text) from public, anon;
grant execute on function public.set_post_link(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 30: username_changes
-- ============================================================================================

-- SawadeeHub: a member can change their username twice. An admin can reset that, for two more.
-- Everyone starts with two changes, and running it twice is harmless.

begin;

-- Members can't write this column: only the trigger and the admin reset below change it.
alter table public.profiles add column if not exists username_changes integer not null default 0;

create or replace function private.count_username_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.username is distinct from old.username then
    if old.username_changes >= 2 then
      raise exception 'You have already changed your username twice. Ask an admin to reset it.'
        using errcode = '42501';
    end if;
    new.username_changes := old.username_changes + 1;
  end if;
  return new;
end;
$$;
drop trigger if exists count_username_change on public.profiles;
create trigger count_username_change before update of username on public.profiles
  for each row execute function private.count_username_change();

create or replace function public.admin_reset_username_changes(p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.profiles set username_changes = 0 where id = p_user_id;
  if not found then
    raise exception 'That account no longer exists.';
  end if;
end;
$$;
revoke execute on function public.admin_reset_username_changes(uuid) from public, anon;
grant execute on function public.admin_reset_username_changes(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 31: keep_posts
-- ============================================================================================

-- SawadeeHub: deleting an account keeps its published posts and events on the site.
-- They move to the super admin (or, without one, the longest-serving admin). What was still
-- waiting for approval goes with the account, as do its ratings, comments and chats, and so
-- does everything of a banned member, which was hidden already.
-- Nothing changes until an account is deleted, and running it twice is harmless.

begin;

-- Moving a published post would otherwise count as an edit that needs approval.
-- The same function as in the approvals step, with that one exception added at the top.
create or replace function private.set_review() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- An account being deleted hands its published posts on, unchanged.
  if current_setting('app.moving_posts', true) = 'on' then
    return new;
  end if;
  if (select auth.uid()) is null or private.is_admin() then
    if tg_op = 'INSERT' then
      new.review := 'approved';
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'posts' and old.review = 'approved' then
    raise exception 'This post is published, so send your change to the admins for approval.' using errcode = '42501';
  end if;
  new.review := 'pending';
  return new;
end;
$$;

create or replace function private.keep_posts_of_deleted_account() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_heir uuid;
begin
  select user_id into v_heir from public.app_admins
  where user_id <> old.id
  order by role = 'super_admin' desc, added_at
  limit 1;
  -- No admin left to keep them, or a banned member's hidden posts: they go with the account, as before.
  if v_heir is null or old.id = any (private.banned_ids()) then
    return old;
  end if;
  perform set_config('app.moving_posts', 'on', true);
  update public.posts set user_id = v_heir where user_id = old.id and review = 'approved';
  update public.events set user_id = v_heir where user_id = old.id and review = 'approved';
  perform set_config('app.moving_posts', 'off', true);
  return old;
end;
$$;
drop trigger if exists keep_posts_of_deleted_account on public.profiles;
create trigger keep_posts_of_deleted_account before delete on public.profiles
  for each row execute function private.keep_posts_of_deleted_account();

commit;

-- ============================================================================================
-- Step 32: multiple_roles
-- ============================================================================================

-- SawadeeHub: an artist can have more than one role, such as Actor and Director.
-- role stays the main one, which the cast of a title follows. other_roles holds the rest.
-- Existing artists keep their one role, and running it twice is harmless.

begin;

alter table public.artists add column if not exists other_roles text[] not null default '{}';
alter table public.artists drop constraint if exists artists_other_roles_check;
alter table public.artists add constraint artists_other_roles_check check (
  other_roles <@ array['Actor', 'Actress', 'Director', 'Writer', 'Creator', 'Mascot']
  and not (role = any (other_roles))
  and cardinality(other_roles) <= 5
);
create index if not exists artists_other_roles_idx on public.artists using gin (other_roles);
grant insert (other_roles), update (other_roles) on public.artists to authenticated;

-- The same list in one order, so that a request can tell whether the roles really changed.
create or replace function private.role_set(p_roles jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_agg(distinct r order by r), '[]'::jsonb)
  from jsonb_array_elements_text(case when jsonb_typeof(p_roles) = 'array' then p_roles else '[]'::jsonb end) r
$$;

-- Fields that are not in p_changes keep their value. The same as before, with other_roles added.
create or replace function private.change_artist(p_artist_id uuid, p_changes jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.artists a
  set (name, role, other_roles, photo_url, bio, native_name, birthday, gender, nationality, instagram, tiktok, x) = (
    select r.name, r.role, r.other_roles, r.photo_url, r.bio, r.native_name, r.birthday, r.gender, r.nationality,
           r.instagram, r.tiktok, r.x
    from jsonb_populate_record(a, p_changes) r
  )
  where a.id = p_artist_id;
exception
  when unique_violation then
    raise exception 'An artist with that name and role is already listed.';
end;
$$;

-- p_changes: the fields as the member wants them. Fields that are the same as now are ignored.
-- The same as before, with other_roles added.
create or replace function public.submit_artist_edit(p_artist_id uuid, p_changes jsonb, p_note text default '')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_now     jsonb;
  v_changes jsonb;
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'Log in to request a change.' using errcode = '42501';
  end if;
  select to_jsonb(a) into v_now from public.artists a where a.id = p_artist_id;
  if v_now is null then
    raise exception 'That artist no longer exists.';
  end if;
  if exists (select 1 from public.artist_edits
             where artist_id = p_artist_id and user_id = v_me and status = 'pending') then
    raise exception 'You already have a request waiting on this artist. Withdraw it to send another.';
  end if;

  select jsonb_object_agg(y.k, y.v) into v_changes
  from (
    select k,
           case when k = 'other_roles' then private.role_set(p_changes -> k)
                else coalesce(to_jsonb(nullif(btrim(p_changes ->> k), '')), 'null'::jsonb) end as v
    from unnest(array['name', 'role', 'other_roles', 'photo_url', 'bio', 'native_name', 'birthday', 'gender',
                      'nationality', 'instagram', 'tiktok', 'x']) k
    where p_changes ? k
  ) y
  where y.v is distinct from case when y.k = 'other_roles' then private.role_set(v_now -> y.k)
                                  else coalesce(v_now -> y.k, 'null'::jsonb) end;
  if v_changes is null then
    raise exception 'Change something before sending.';
  end if;

  -- Try the change and undo it, so that a request that could never be approved isn't sent.
  begin
    if char_length(v_changes ->> 'photo_url') > 2000 then
      raise check_violation;
    end if;
    perform private.change_artist(p_artist_id, v_changes);
    raise exception 'fits' using errcode = 'TH001';
  exception
    when sqlstate 'TH001' then null;
    when check_violation or not_null_violation or data_exception then
      raise exception 'Check the name, roles, details, photo and social media.';
  end;

  insert into public.artist_edits (artist_id, user_id, changes, note)
  values (p_artist_id, v_me, v_changes, btrim(coalesce(p_note, '')))
  returning id into v_id;
  perform private.notify_artist(a.user_id, v_me, 'artist_request', p_artist_id) from public.app_admins a;
  return v_id;
end;
$$;

revoke execute on function private.role_set(jsonb), private.change_artist(uuid, jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 33: death_date
-- ============================================================================================

-- SawadeeHub: the date an artist died, for those who have passed away. Optional, and the year can be
-- left out as with the birthday (it is then saved as 1804, which the site reads as "year not given").
-- Existing artists are untouched, and running it twice is harmless.

begin;

alter table public.artists add column if not exists death_date date
  check (death_date between '1800-01-01' and '2100-12-31');
grant insert (death_date), update (death_date) on public.artists to authenticated;

-- Fields that are not in p_changes keep their value. The same as before, with death_date added.
create or replace function private.change_artist(p_artist_id uuid, p_changes jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.artists a
  set (name, role, other_roles, photo_url, bio, native_name, birthday, death_date, gender, nationality,
       instagram, tiktok, x) = (
    select r.name, r.role, r.other_roles, r.photo_url, r.bio, r.native_name, r.birthday, r.death_date, r.gender,
           r.nationality, r.instagram, r.tiktok, r.x
    from jsonb_populate_record(a, p_changes) r
  )
  where a.id = p_artist_id;
exception
  when unique_violation then
    raise exception 'An artist with that name and role is already listed.';
end;
$$;

-- p_changes: the fields as the member wants them. Fields that are the same as now are ignored.
-- The same as before, with death_date added.
create or replace function public.submit_artist_edit(p_artist_id uuid, p_changes jsonb, p_note text default '')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_now     jsonb;
  v_changes jsonb;
  v_id      uuid;
begin
  if v_me is null then
    raise exception 'Log in to request a change.' using errcode = '42501';
  end if;
  select to_jsonb(a) into v_now from public.artists a where a.id = p_artist_id;
  if v_now is null then
    raise exception 'That artist no longer exists.';
  end if;
  if exists (select 1 from public.artist_edits
             where artist_id = p_artist_id and user_id = v_me and status = 'pending') then
    raise exception 'You already have a request waiting on this artist. Withdraw it to send another.';
  end if;

  select jsonb_object_agg(y.k, y.v) into v_changes
  from (
    select k,
           case when k = 'other_roles' then private.role_set(p_changes -> k)
                else coalesce(to_jsonb(nullif(btrim(p_changes ->> k), '')), 'null'::jsonb) end as v
    from unnest(array['name', 'role', 'other_roles', 'photo_url', 'bio', 'native_name', 'birthday', 'death_date',
                      'gender', 'nationality', 'instagram', 'tiktok', 'x']) k
    where p_changes ? k
  ) y
  where y.v is distinct from case when y.k = 'other_roles' then private.role_set(v_now -> y.k)
                                  else coalesce(v_now -> y.k, 'null'::jsonb) end;
  if v_changes is null then
    raise exception 'Change something before sending.';
  end if;

  -- Try the change and undo it, so that a request that could never be approved isn't sent.
  begin
    if char_length(v_changes ->> 'photo_url') > 2000 then
      raise check_violation;
    end if;
    perform private.change_artist(p_artist_id, v_changes);
    raise exception 'fits' using errcode = 'TH001';
  exception
    when sqlstate 'TH001' then null;
    when check_violation or not_null_violation or data_exception then
      raise exception 'Check the name, roles, details, photo and social media.';
  end;

  insert into public.artist_edits (artist_id, user_id, changes, note)
  values (p_artist_id, v_me, v_changes, btrim(coalesce(p_note, '')))
  returning id into v_id;
  perform private.notify_artist(a.user_id, v_me, 'artist_request', p_artist_id) from public.app_admins a;
  return v_id;
end;
$$;

revoke execute on function private.change_artist(uuid, jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 34: event_packages
-- ============================================================================================

-- SawadeeHub: ticket packages of an event (Wish Package, VIP, Patron, Gen Ad and Watch Only), each with a price
-- its perks and a picture, and a picture of the stage setup. All optional.
-- Existing events are untouched, and running it twice is harmless.

begin;

-- packages: [{"tier": "VIP", "price": "PHP 12,500", "perks": "one perk a line", "image": "https://..."}],
-- at most one of each tier.
create or replace function private.valid_packages(p_packages jsonb) returns boolean
language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(p_packages) <> 'array' or jsonb_array_length(p_packages) > 5 then false
    else coalesce((
      select bool_and(jsonb_typeof(x) = 'object'
               and x ->> 'tier' in ('Wish Package', 'VIP', 'Patron', 'Gen Ad', 'Watch Only')
               and jsonb_typeof(coalesce(x -> 'price', '""')) = 'string'
               and jsonb_typeof(coalesce(x -> 'perks', '""')) = 'string'
               and char_length(coalesce(x ->> 'price', '')) <= 60
               and jsonb_typeof(coalesce(x -> 'image', '""')) = 'string'
               and char_length(coalesce(x ->> 'perks', '')) <= 1500
               and char_length(coalesce(x ->> 'image', '')) <= 2000
               and coalesce(x ->> 'image', '') ~* '^(https?://\S+)?$'
               and x - 'tier' - 'price' - 'perks' - 'image' = '{}'::jsonb)
             and count(distinct x ->> 'tier') = count(*)
      from jsonb_array_elements(p_packages) x), true)
  end
$$;
-- The table check runs it for whoever saves an event.
grant execute on function private.valid_packages(jsonb) to authenticated;

alter table public.events
  add column if not exists packages  jsonb not null default '[]'::jsonb,
  add column if not exists stage_url text check (stage_url ~* '^https?://' and char_length(stage_url) <= 2000);
alter table public.events drop constraint if exists events_packages_check;
alter table public.events add constraint events_packages_check check (private.valid_packages(packages));
grant insert (packages, stage_url), update (packages, stage_url) on public.events to authenticated;

-- The same function, with p_extra also taking packages and stage_url. Left out, an event keeps what it has.
create or replace function public.save_event(
  p_name       text,
  p_date       date,
  p_time       time,
  p_location   text,
  p_poster_url text,
  p_artist_ids uuid[],
  p_id         uuid default null,
  p_country    text default null,
  p_extra      jsonb default null,
  p_map_url    text default null
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id       uuid;
  v_gates    time := nullif(p_extra ->> 'gates_time', '')::time;
  v_zone     text := nullif(btrim(p_extra ->> 'timezone'), '');
  v_ticket   text := nullif(btrim(p_extra ->> 'ticket_url'), '');
  v_notes    text := nullif(btrim(p_extra ->> 'notes'), '');
  v_stage    text := nullif(btrim(p_extra ->> 'stage_url'), '');
  v_packages jsonb;
begin
  -- Trimmed, empty ones left out, in the order of the tiers.
  if jsonb_typeof(p_extra -> 'packages') = 'array' then
    select coalesce(jsonb_agg(jsonb_build_object('tier', t, 'price', price, 'perks', perks, 'image', image) order by o),
                    '[]'::jsonb)
    into v_packages
    from (
      select x ->> 'tier' t, btrim(coalesce(x ->> 'price', '')) price, btrim(coalesce(x ->> 'perks', '')) perks,
             btrim(coalesce(x ->> 'image', '')) image,
             array_position(array['Wish Package', 'VIP', 'Patron', 'Gen Ad', 'Watch Only'], x ->> 'tier') o
      from jsonb_array_elements(p_extra -> 'packages') x
    ) y
    where price <> '' or perks <> '' or image <> '';
  end if;

  if p_id is null then
    insert into public.events (user_id, name, event_date, event_time, location, country, poster_url,
                               gates_time, timezone, ticket_url, notes, map_url, packages, stage_url)
    values ((select auth.uid()), btrim(p_name), p_date, p_time, btrim(p_location), btrim(p_country), p_poster_url,
            v_gates, v_zone, v_ticket, v_notes, nullif(btrim(p_map_url), ''), coalesce(v_packages, '[]'::jsonb),
            v_stage)
    returning id into v_id;
  else
    update public.events
    set name = btrim(p_name), event_date = p_date, event_time = p_time, location = btrim(p_location),
        country = coalesce(btrim(p_country), country), poster_url = p_poster_url,
        gates_time = case when p_extra is null then gates_time else v_gates end,
        timezone   = case when p_extra is null then timezone   else v_zone end,
        ticket_url = case when p_extra is null then ticket_url else v_ticket end,
        notes      = case when p_extra is null then notes      else v_notes end,
        map_url    = case when p_map_url is null then map_url else nullif(btrim(p_map_url), '') end,
        packages   = coalesce(v_packages, packages),
        stage_url  = case when p_extra ? 'stage_url' then v_stage else stage_url end
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Event not found, or you can''t change it.' using errcode = '42501';
    end if;
    delete from public.event_artists
    where event_id = v_id and artist_id <> all (coalesce(p_artist_ids, '{}'));
  end if;

  insert into public.event_artists (event_id, artist_id)
  select v_id, x from unnest(coalesce(p_artist_ids, '{}')) x where x is not null
  on conflict do nothing;
  return v_id;
exception
  when check_violation then
    if sqlerrm like '%events_packages_check%' or sqlerrm like '%stage_url%' then
      raise exception 'Check the ticket packages and the stage setup link.';
    end if;
    raise;
end;
$$;
revoke execute on function public.save_event(text, date, time, text, text, uuid[], uuid, text, jsonb, text) from public, anon;
grant execute on function public.save_event(text, date, time, text, text, uuid[], uuid, text, jsonb, text) to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================================
-- Step 35: feedback
-- ============================================================================================

-- SawadeeHub: members send feedback and requests to the super admin, in place of chats.
-- Only the super admin can read them, mark them done or delete them.
-- Chats and notifications are no longer shown on the site; their tables are left as they are.
-- Running it twice is harmless.

begin;

create table if not exists public.feedback (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid default auth.uid() references public.profiles (id) on delete set null,
  kind       text not null check (kind in ('feedback', 'request')),
  message    text not null check (char_length(btrim(message)) between 1 and 2000),
  -- The page it was sent from.
  page       text check (char_length(page) <= 300),
  status     text not null default 'new' check (status in ('new', 'done')),
  created_at timestamptz not null default now(),
  done_at    timestamptz
);
create index if not exists feedback_status_idx on public.feedback (status, created_at desc);
create index if not exists feedback_user_id_idx on public.feedback (user_id);

alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;
grant all on public.feedback to service_role;
grant select, delete on public.feedback to authenticated;
grant insert (kind, message, page) on public.feedback to authenticated;
grant update (status, done_at) on public.feedback to authenticated;

drop policy if exists "Members send feedback" on public.feedback;
create policy "Members send feedback" on public.feedback
  for insert to authenticated
  with check (user_id = (select auth.uid()) and not (select private.is_restricted()));

drop policy if exists "The super admin reads feedback" on public.feedback;
create policy "The super admin reads feedback" on public.feedback
  for select to authenticated using ((select public.my_admin_role()) = 'super_admin');

drop policy if exists "The super admin updates feedback" on public.feedback;
create policy "The super admin updates feedback" on public.feedback
  for update to authenticated
  using ((select public.my_admin_role()) = 'super_admin')
  with check ((select public.my_admin_role()) = 'super_admin');

drop policy if exists "The super admin deletes feedback" on public.feedback;
create policy "The super admin deletes feedback" on public.feedback
  for delete to authenticated using ((select public.my_admin_role()) = 'super_admin');

-- At most 10 an hour from one member.
create or replace function private.limit_feedback() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select count(*) from public.feedback
      where user_id = new.user_id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'You''ve sent a lot in the last hour. Try again later.';
  end if;
  return new;
end;
$$;
revoke execute on function private.limit_feedback() from public, anon, authenticated;
create or replace trigger limit_feedback before insert on public.feedback
  for each row execute function private.limit_feedback();

-- So the super admin's inbox updates as they arrive. Row level security keeps them from everyone else.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'feedback'
  ) then
    alter publication supabase_realtime add table public.feedback;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
