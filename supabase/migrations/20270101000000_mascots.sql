-- THSeries: adds Mascot to the roles an artist can have.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Existing artists and posts are untouched, and running it twice is harmless.

begin;

alter table public.artists drop constraint if exists artists_role_check;
alter table public.artists add constraint artists_role_check
  check (role in ('Actor', 'Director', 'Writer', 'Creator', 'Mascot'));

-- So a mascot can be listed in a movie or series too.
alter table public.post_artists drop constraint if exists post_artists_part_check;
alter table public.post_artists add constraint post_artists_part_check
  check (part in ('Actor', 'Support Role', 'Guest Role', 'Director', 'Writer', 'Creator', 'Mascot'));

-- The function for change requests checks the same list. Only that list changes in it.
do $$
declare
  f record;
begin
  for f in
    select pg_get_functiondef(p.oid) as def from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = 'submit_post_edit'
  loop
    execute replace(f.def, '''Writer'', ''Creator'')', '''Writer'', ''Creator'', ''Mascot'')');
  end loop;
end;
$$;

commit;
