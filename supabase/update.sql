-- SawadeeHub: database changes the live site may still need.
-- Paste all of it into Supabase > SQL Editor and click Run. Running it again is harmless,
-- so when in doubt, run it. Each part runs in its own transaction.
--
-- Parts (the same steps as at the end of supabase/setup.sql):
--   1. multiple_roles
--   2. death_date


-- ============================================================================================
-- Part 1: multiple_roles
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
-- Part 2: death_date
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
