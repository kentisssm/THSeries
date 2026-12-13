-- THSeries: counts visits to posts, for "Most visited".
-- Paste the whole file into Supabase > SQL Editor and run it.
-- It only adds to the database, and running it twice is harmless.

begin;

-- Kept apart from public.posts so a visit doesn't count as an edit:
-- no post triggers fire and nothing is sent to everyone's live updates.
create table if not exists public.post_visits (
  post_id uuid primary key references public.posts (id) on delete cascade,
  visits  bigint not null default 0
);
alter table public.post_visits enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'post_visits' and policyname = 'Visit counts are public'
  ) then
    create policy "Visit counts are public" on public.post_visits for select using (true);
  end if;
end;
$$;

-- Visitors can read the counts. Only record_visit() changes them.
revoke all on public.post_visits from public, anon, authenticated;
grant select on public.post_visits to anon, authenticated;
grant all on public.post_visits to service_role;

-- Same view as before with visit_count added at the end.
create or replace view public.posts_with_stats with (security_invoker = true) as
select
  p.id, p.user_id, p.title, p.type, p.genres, p.release_year,
  p.content, p.poster_url, p.created_at,
  (select round(avg(r.score), 2) from public.ratings r where r.post_id = p.id) as avg_rating,
  (select count(*) from public.ratings r where r.post_id = p.id) as rating_count,
  (select count(*) from public.comments c where c.post_id = p.id) as comment_count,
  coalesce((select v.visits from public.post_visits v where v.post_id = p.id), 0) as visit_count
from public.posts p;

-- Adds one visit. Authors opening their own post are not counted.
create or replace function public.record_visit(p_post_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.post_visits as v (post_id, visits)
  select p.id, 1 from public.posts p
  where p.id = p_post_id and p.user_id is distinct from (select auth.uid())
  on conflict (post_id) do update set visits = v.visits + 1;
$$;
revoke execute on function public.record_visit(uuid) from public;
grant execute on function public.record_visit(uuid) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
