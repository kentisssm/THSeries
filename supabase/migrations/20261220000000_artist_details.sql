-- THSeries: native name, birthday, gender and nationality for artists (all optional).
-- Age and zodiac sign are worked out from the birthday, so they are not stored.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Existing artists are untouched, and running it twice is harmless.

begin;

alter table public.artists
  add column if not exists native_name text check (char_length(btrim(native_name)) between 1 and 120),
  add column if not exists birthday    date check (birthday between '1800-01-01' and '2100-12-31'),
  add column if not exists gender      text check (gender in ('Male', 'Female', 'Non-binary', 'Other')),
  add column if not exists nationality text check (char_length(btrim(nationality)) between 1 and 60);

grant insert (native_name, birthday, gender, nationality), update (native_name, birthday, gender, nationality)
  on public.artists to authenticated;

notify pgrst, 'reload schema';

commit;
