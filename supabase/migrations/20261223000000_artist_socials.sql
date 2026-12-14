-- THSeries: Instagram, TikTok and X usernames for artists (all optional).
-- Only the username is stored, without the @. The site builds the link from it.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Existing artists are untouched, and running it twice is harmless.

begin;

alter table public.artists
  add column if not exists instagram text check (instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  add column if not exists tiktok    text check (tiktok ~ '^[A-Za-z0-9._]{1,30}$'),
  add column if not exists x         text check (x ~ '^[A-Za-z0-9._]{1,30}$');

grant insert (instagram, tiktok, x), update (instagram, tiktok, x) on public.artists to authenticated;

notify pgrst, 'reload schema';

commit;
