-- THSeries: what members add waits until an admin or the super admin approves it.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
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
