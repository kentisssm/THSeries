-- SawadeeHub: the weekly schedule of series on the Home page. Admins fill it in on the Admin page.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Existing posts are untouched, and running it twice is harmless.

begin;

create table if not exists public.weekly_schedule (
  post_id    uuid not null references public.posts (id) on delete cascade,
  -- 1 is Monday, 7 is Sunday.
  weekday    smallint not null check (weekday between 1 and 7),
  created_at timestamptz not null default now(),
  primary key (post_id, weekday)
);
alter table public.weekly_schedule enable row level security;
revoke all on public.weekly_schedule from public, anon, authenticated;
grant all on public.weekly_schedule to service_role;
grant select on public.weekly_schedule to anon, authenticated;
grant insert (post_id, weekday), delete on public.weekly_schedule to authenticated;

drop policy if exists "Anyone reads the schedule" on public.weekly_schedule;
create policy "Anyone reads the schedule" on public.weekly_schedule for select to anon, authenticated using (true);
drop policy if exists "Admins add to the schedule" on public.weekly_schedule;
create policy "Admins add to the schedule" on public.weekly_schedule for insert to authenticated
  with check ((select private.is_admin()));
drop policy if exists "Admins remove from the schedule" on public.weekly_schedule;
create policy "Admins remove from the schedule" on public.weekly_schedule for delete to authenticated
  using ((select private.is_admin()));

-- Open pages follow changes to the schedule.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'weekly_schedule'
  ) then
    alter publication supabase_realtime add table public.weekly_schedule;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
