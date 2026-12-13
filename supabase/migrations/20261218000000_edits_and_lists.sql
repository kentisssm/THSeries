-- THSeries: number of episodes, favorites, watchlists, and edits that members
-- suggest to a post and its publisher approves or rejects.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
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
