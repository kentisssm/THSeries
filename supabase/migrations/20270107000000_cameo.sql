-- SawadeeHub: adds Cameo to what an artist can do in a movie or series.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Existing posts are untouched, and running it twice is harmless.
-- "Main Role" needs nothing here: it is how the site shows the parts saved as Actor or Actress.

begin;

alter table public.post_artists drop constraint if exists post_artists_part_check;
alter table public.post_artists add constraint post_artists_part_check
  check (part in ('Actor', 'Actress', 'Support Role', 'Guest Role', 'Cameo', 'Director', 'Writer', 'Creator', 'Mascot'));

-- The function for change requests checks the same list. Only that list changes in it.
do $$
declare
  d     text;
  v_old text := '''Guest Role'', ''Director''';
  v_new text := '''Guest Role'', ''Cameo'', ''Director''';
begin
  select pg_get_functiondef(oid) into strict d from pg_proc
  where pronamespace = 'public'::regnamespace and proname = 'submit_post_edit';
  if strpos(d, v_new) = 0 then
    if strpos(d, v_old) = 0 then
      raise exception 'Could not find the list of roles in submit_post_edit. Run the earlier files first.';
    end if;
    execute replace(d, v_old, v_new);
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
