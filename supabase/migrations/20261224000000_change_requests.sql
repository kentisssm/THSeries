-- THSeries: change requests. Members ask for a change to an artist and an admin approves or
-- rejects it. Admins can also answer the requests on any movie or series, as its publisher can.
-- This replaces 20261222000000_anyone_edits_artists.sql: only admins change an artist directly now.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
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
