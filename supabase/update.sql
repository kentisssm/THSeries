-- SawadeeHub: database changes the live site may still need.
-- Paste all of it into Supabase > SQL Editor and click Run. Running it again is harmless,
-- so when in doubt, run it. Each part runs in its own transaction.
--
-- Parts (the same steps as at the end of supabase/setup.sql):
--   1. multiple_roles
--   2. death_date
--   3. event_packages
--   4. feedback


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

-- ============================================================================================
-- Part 3: event_packages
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
-- Part 4: feedback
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
