-- SawadeeHub: admins can hide a movie or series, or show it only on Home under Coming Soon.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Everything on the site stays visible as it is, and running it twice is harmless.

begin;

-- public: everywhere. soon: only on Home, under Coming Soon. hidden: only admins see it.
-- Nobody has the right to write this column: only the function below sets it.
alter table public.posts add column if not exists visibility text not null default 'public'
  check (visibility in ('public', 'soon', 'hidden'));
create index if not exists posts_not_public_idx on public.posts (visibility) where visibility <> 'public';

-- Same rule as before, and hidden posts are for admins only. Not even the member who posted it sees it.
alter policy "Posts are public" on public.posts using (
  user_id <> all ((select private.banned_ids())::uuid[])
  and (
    (visibility <> 'hidden' and (review = 'approved' or user_id = (select auth.uid())))
    or (select private.is_admin())
  )
);

-- Same view as before with visibility added at the end.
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
  p.visibility
from public.posts p;

create or replace function public.set_post_visibility(p_id uuid, p_visibility text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_visibility is null or p_visibility not in ('public', 'soon', 'hidden') then
    raise exception 'Choose who can see this.';
  end if;
  update public.posts set visibility = p_visibility where id = p_id;
  if not found then
    raise exception 'That no longer exists. It may have been deleted.';
  end if;
end;
$$;
revoke execute on function public.set_post_visibility(uuid, text) from public, anon;
grant execute on function public.set_post_visibility(uuid, text) to authenticated;

-- Saves a post and who can see it in one go, so a hidden post is never public, not even for a moment.
-- p_post holds what save_post takes, by name.
create or replace function public.save_post_as(p_post jsonb, p_visibility text) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid;
begin
  v_id := public.save_post(
    p_id           => (p_post ->> 'p_id')::uuid,
    p_title        => p_post ->> 'p_title',
    p_type         => p_post ->> 'p_type',
    p_genres       => array(select g from jsonb_array_elements_text(p_post -> 'p_genres') with ordinality x (g, n) order by n),
    p_release_year => (p_post ->> 'p_release_year')::integer,
    p_content      => p_post ->> 'p_content',
    p_poster_url   => p_post ->> 'p_poster_url',
    p_artist_ids   => array(select a::uuid from jsonb_array_elements_text(p_post -> 'p_artist_ids') with ordinality x (a, n) order by n),
    p_artist_parts => case when p_post ? 'p_artist_parts' then
      array(select a from jsonb_array_elements_text(p_post -> 'p_artist_parts') with ordinality x (a, n) order by n) end,
    p_artist_characters => case when p_post ? 'p_artist_characters' then
      array(select a from jsonb_array_elements_text(p_post -> 'p_artist_characters') with ordinality x (a, n) order by n) end,
    p_episodes       => (p_post ->> 'p_episodes')::integer,
    p_release_month  => (p_post ->> 'p_release_month')::integer,
    p_release_day    => (p_post ->> 'p_release_day')::integer,
    p_release_status => p_post ->> 'p_release_status',
    p_end_date       => (p_post ->> 'p_end_date')::date
  );
  perform public.set_post_visibility(v_id, p_visibility);
  return v_id;
end;
$$;
revoke execute on function public.save_post_as(jsonb, text) from public, anon;
grant execute on function public.save_post_as(jsonb, text) to authenticated;

notify pgrst, 'reload schema';

commit;
