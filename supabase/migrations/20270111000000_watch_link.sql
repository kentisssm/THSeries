-- SawadeeHub: a link on a movie or series, opened by the "Open Link" button beside Add to Watchlist.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Existing posts are untouched, and running it twice is harmless.

begin;

alter table public.posts add column if not exists watch_url text;
alter table public.posts drop constraint if exists posts_watch_url_check;
alter table public.posts add constraint posts_watch_url_check
  check (watch_url is null or (watch_url ~* '^https?://[^\s]+$' and length(watch_url) <= 500));

-- Same view as before with watch_url added at the end.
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
  p.review,
  p.visibility,
  p.watch_url
from public.posts p;

-- The member who posted it, or an admin, sets or clears the link. Blank clears it.
create or replace function public.set_post_link(p_id uuid, p_url text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_url text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if v_url is not null and (v_url !~* '^https?://[^\s]+$' or length(v_url) > 500) then
    raise exception 'The link has to start with http:// or https://.';
  end if;
  update public.posts set watch_url = v_url
  where id = p_id and (user_id = (select auth.uid()) or (select private.is_admin()));
  if not found then
    raise exception 'Post not found, or you can''t change it.' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.set_post_link(uuid, text) from public, anon;
grant execute on function public.set_post_link(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;
