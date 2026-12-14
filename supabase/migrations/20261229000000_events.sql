-- THSeries: fan meets and events, with the artists who will be there.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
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
