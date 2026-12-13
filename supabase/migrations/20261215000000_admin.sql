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
