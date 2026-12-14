-- THSeries: the country of each fan meet and event, and filtering them by month.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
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
