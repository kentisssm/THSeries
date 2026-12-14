-- SawadeeHub: a map link for the exact place of an event. The page keeps showing the location as typed.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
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
