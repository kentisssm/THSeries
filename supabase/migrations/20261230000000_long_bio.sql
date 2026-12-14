-- THSeries: longer artist bios. The site allows up to 1,000 words, which fit in 10,000 characters.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Existing bios are untouched, and running it twice is harmless.

alter table public.artists drop constraint if exists artists_bio_check;
alter table public.artists add constraint artists_bio_check check (char_length(bio) <= 10000);
