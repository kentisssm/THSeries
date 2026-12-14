-- THSeries: the date a movie or series ends. Optional. The site shows Completed from that date on.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Existing posts are untouched, and running it twice is harmless.

begin;

-- The first day a release date can mean: "March 2026" starts on March 1.
create or replace function private.release_start(p_year integer, p_month integer, p_day integer) returns date
language sql immutable set search_path = ''
as $$ select make_date(p_year, coalesce(p_month, 1), coalesce(p_day, 1)) $$;
grant execute on function private.release_start(integer, integer, integer) to authenticated; -- used by the check below

alter table public.posts add column if not exists end_date date;
alter table public.posts drop constraint if exists posts_end_date_check;
alter table public.posts add constraint posts_end_date_check check (
  end_date is null
  or end_date between private.release_start(release_year, release_month, release_day) and date '2100-12-31'
);
grant insert (end_date), update (end_date) on public.posts to authenticated;

-- Same view as before with end_date added at the end.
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
  p.end_date
from public.posts p;

-- Same functions as before with the end date added.
-- The old versions have to go, or the two would clash.
drop function if exists public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text, integer, text[]);
create or replace function public.save_post(
  p_title        text,
  p_type         text,
  p_genres       text[],
  p_release_year integer,
  p_content      text,
  p_poster_url   text default null,
  p_artist_ids   uuid[] default '{}',
  p_id           uuid default null,
  p_episodes     integer default null,
  p_release_month integer default null,
  p_artist_parts text[] default null,
  p_release_status text default null,
  p_release_day  integer default null,
  p_artist_characters text[] default null,
  p_end_date     date default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id       uuid;
  v_episodes integer := case when p_type = 'Series' then p_episodes end;
  v_status   text := case when p_type = 'Series' then p_release_status end;
  v_before   jsonb;
begin
  if p_id is null then
    insert into public.posts (user_id, title, type, genres, release_year, content, poster_url, episodes,
                              release_month, release_status, release_day, end_date)
    values ((select auth.uid()), btrim(p_title), p_type, p_genres, p_release_year, btrim(p_content), p_poster_url,
            v_episodes, p_release_month, v_status, p_release_day, p_end_date)
    returning id into v_id;
  else
    update public.posts
    set title = btrim(p_title), type = p_type, genres = p_genres, release_year = p_release_year,
        content = btrim(p_content), poster_url = p_poster_url, episodes = v_episodes,
        release_month = p_release_month, release_status = v_status, release_day = p_release_day,
        end_date = p_end_date
    where id = p_id and user_id = (select auth.uid())
    returning id into v_id;

    if v_id is null then
      raise exception 'Post not found, or you do not own it' using errcode = '42501';
    end if;

    select jsonb_object_agg(l.artist_id, jsonb_build_object('part', l.part, 'character', l.character_name))
    into v_before from public.post_artists l where l.post_id = v_id;
    delete from public.post_artists where post_id = v_id;
  end if;

  -- Parts or characters that aren't given stay as they were.
  insert into public.post_artists (post_id, artist_id, part, character_name)
  select v_id, x.id,
         case when p_artist_parts is null then v_before -> x.id::text ->> 'part' else x.part end,
         case when p_artist_characters is null then v_before -> x.id::text ->> 'character'
              else nullif(btrim(x.name), '') end
  from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}'), coalesce(p_artist_characters, '{}'))
    as x (id, part, name)
  where x.id is not null
  on conflict do nothing;

  return v_id;
end;
$$;
revoke execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text, integer, text[], date)
  from public, anon;
grant execute on function public.save_post(text, text, text[], integer, text, text, uuid[], uuid, integer, integer, text[], text, integer, text[], date)
  to authenticated;

drop function if exists public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text, integer, text[]);
create or replace function public.submit_post_edit(
  p_post_id uuid, p_title text, p_type text, p_genres text[], p_release_year integer,
  p_content text, p_poster_url text, p_artist_ids uuid[], p_note text default '', p_episodes integer default null,
  p_release_month integer default null, p_artist_parts text[] default null,
  p_release_status text default null,
  p_release_day  integer default null,
  p_artist_characters text[] default null,
  p_end_date     date default null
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
  v_status  text := case when p_type = 'Series' then p_release_status end;
  v_new     uuid[];
  v_old     uuid[];
  v_parts     text[];
  v_old_parts text[];
  v_chars     text[]; -- '' for none
  v_old_chars text[];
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
     or p_release_month not between 1 and 12
     or (p_release_day is not null and p_release_month is null)
     or p_release_day not between 1 and 31
     or v_status not in ('Upcoming', 'Ongoing', 'Completed')
     or char_length(v_content) not between 1 and 10000
     or (p_poster_url is not null and (p_poster_url !~* '^https?://' or char_length(p_poster_url) > 2000)) then
    raise exception 'Check the title, type, genres, release date, status, episodes, synopsis and poster.';
  end if;
  if p_release_day > private.days_in_month(p_release_year, p_release_month) then
    raise exception 'That month doesn''t have that many days.';
  end if;
  if p_end_date < private.release_start(p_release_year, p_release_month, p_release_day)
     or p_end_date > date '2100-12-31' then
    raise exception 'The end date must be on or after the release date.';
  end if;

  if exists (select 1 from unnest(p_artist_parts) t
             where t not in ('Actor', 'Support Role', 'Guest Role', 'Director', 'Writer', 'Creator')) then
    raise exception 'Choose a role from the list for each artist.';
  end if;
  if exists (select 1 from unnest(p_artist_characters) t where char_length(btrim(t)) > 120) then
    raise exception 'Keep each character name under 120 characters.';
  end if;
  -- A part or character that isn't given stays as it is on the post. A new artist's part follows their own role.
  select coalesce(array_agg(y.id order by y.id), '{}'), coalesce(array_agg(y.part order by y.id), '{}'),
         coalesce(array_agg(y.name order by y.id), '{}')
  into v_new, v_parts, v_chars
  from (
    select distinct on (a.id) a.id, coalesce(x.part, l.part, a.role) as part,
           coalesce(case when p_artist_characters is null then l.character_name else btrim(x.name) end, '') as name
    from unnest(coalesce(p_artist_ids, '{}'), coalesce(p_artist_parts, '{}'), coalesce(p_artist_characters, '{}'))
      as x (id, part, name)
    join public.artists a on a.id = x.id
    left join public.post_artists l on l.post_id = p_post_id and l.artist_id = a.id
    order by a.id
  ) y;
  select coalesce(array_agg(l.artist_id order by l.artist_id), '{}'),
         coalesce(array_agg(coalesce(l.part, a.role) order by l.artist_id), '{}'),
         coalesce(array_agg(coalesce(l.character_name, '') order by l.artist_id), '{}')
  into v_old, v_old_parts, v_old_chars
  from public.post_artists l join public.artists a on a.id = l.artist_id
  where l.post_id = p_post_id;

  if v_title <> v_post.title then v_changes := v_changes || jsonb_build_object('title', v_title); end if;
  if p_type <> v_post.type then v_changes := v_changes || jsonb_build_object('type', p_type); end if;
  if not (v_genres @> v_post.genres and v_genres <@ v_post.genres) then
    v_changes := v_changes || jsonb_build_object('genres', v_genres);
  end if;
  if p_release_year <> v_post.release_year then
    v_changes := v_changes || jsonb_build_object('release_year', p_release_year);
  end if;
  if p_release_month is distinct from v_post.release_month then
    v_changes := v_changes || jsonb_build_object('release_month', p_release_month);
  end if;
  if p_release_day is distinct from v_post.release_day then
    v_changes := v_changes || jsonb_build_object('release_day', p_release_day);
  end if;
  if p_end_date is distinct from v_post.end_date then
    v_changes := v_changes || jsonb_build_object('end_date', p_end_date);
  end if;
  if v_status is distinct from v_post.release_status then
    v_changes := v_changes || jsonb_build_object('release_status', v_status);
  end if;
  if v_episodes is distinct from v_post.episodes then
    v_changes := v_changes || jsonb_build_object('episodes', v_episodes);
  end if;
  if v_content <> v_post.content then v_changes := v_changes || jsonb_build_object('content', v_content); end if;
  if p_poster_url is distinct from v_post.poster_url then
    v_changes := v_changes || jsonb_build_object('poster_url', p_poster_url);
  end if;
  if v_new <> v_old or v_parts <> v_old_parts or v_chars <> v_old_chars then
    v_changes := v_changes
      || jsonb_build_object('artist_ids', v_new, 'artist_parts', v_parts, 'artist_characters', v_chars);
  end if;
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
revoke execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text, integer, text[], date)
  from public, anon;
grant execute on function public.submit_post_edit(uuid, text, text, text[], integer, text, text, uuid[], text, integer, integer, text[], text, integer, text[], date)
  to authenticated;

create or replace function public.review_post_edit(p_edit_id uuid, p_approve boolean, p_poster_url text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_edit    public.post_edits;
  c         jsonb;
  v_artists uuid[];
  v_year    integer;
  v_month   integer;
  v_day     integer;
  v_end     date;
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
    select coalesce((c ->> 'release_year')::integer, p.release_year),
           case when c ? 'release_month' then (c ->> 'release_month')::integer else p.release_month end,
           case when c ? 'release_day' then (c ->> 'release_day')::integer else p.release_day end,
           case when c ? 'end_date' then (c ->> 'end_date')::date else p.end_date end
    into v_year, v_month, v_day, v_end
    from public.posts p where p.id = v_edit.post_id;
    -- Dates left out if another change made meanwhile means they no longer fit.
    v_day := case when v_day <= private.days_in_month(v_year, v_month) then v_day end;
    v_end := case when v_end >= private.release_start(v_year, v_month, v_day) then v_end end;
    update public.posts set
      title        = coalesce(c ->> 'title', title),
      type         = coalesce(c ->> 'type', type),
      genres       = case when c ? 'genres' then array(select jsonb_array_elements_text(c -> 'genres')) else genres end,
      release_year = v_year,
      release_month = v_month,
      release_day  = v_day,
      end_date     = v_end,
      release_status = case
                       when coalesce(c ->> 'type', type) <> 'Series' then null
                       when c ? 'release_status' then c ->> 'release_status'
                       else release_status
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
      insert into public.post_artists (post_id, artist_id, part, character_name)
      select v_edit.post_id, a.id, c -> 'artist_parts' ->> (x.n - 1)::integer,
             nullif(c -> 'artist_characters' ->> (x.n - 1)::integer, '')
      from unnest(v_artists) with ordinality as x (id, n)
      join public.artists a on a.id = x.id -- skips artists removed since
      on conflict (post_id, artist_id) do update set
        part = coalesce(excluded.part, post_artists.part),
        -- Requests sent before characters existed leave them alone.
        character_name = case when c ? 'artist_characters' then excluded.character_name
                              else post_artists.character_name end;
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

notify pgrst, 'reload schema';

commit;
