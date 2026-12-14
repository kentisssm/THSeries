-- SawadeeHub: comments on events, saved events, gates time, time zone, ticket link and event notes.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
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
