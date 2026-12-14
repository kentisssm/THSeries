-- THSeries: any logged-in member can correct any artist, not only the person who added it.
-- Only admins can delete artists, and locked or banned accounts still can't change anything.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Replaced by 20261224000000_change_requests.sql. Don't run this one again after that file.

begin;

drop policy if exists "Users update artists they added" on public.artists;
drop policy if exists "Admins update any artist" on public.artists;
drop policy if exists "Members update any artist" on public.artists;
-- Who added an artist can't be changed: created_by has no update permission.
create policy "Members update any artist" on public.artists
  for update to authenticated using (true) with check (true);

commit;
