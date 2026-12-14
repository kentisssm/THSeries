-- Lets a movie or series have as many genres as fit it, instead of 6 at most.
-- Existing posts are untouched, and running it twice is harmless.
-- The site offers 16 genres. 50 only stops someone from flooding a post with made-up ones.

begin;

alter table public.posts drop constraint if exists posts_genres_check;
alter table public.posts add constraint posts_genres_check check (cardinality(genres) <= 50);

-- The function for change requests checks the same limit. Only that number changes in it.
do $$
declare
  d     text;
  v_old text := 'cardinality(v_genres) not between 1 and 6 ';
  v_new text := 'cardinality(v_genres) not between 1 and 50 ';
begin
  select pg_get_functiondef(oid) into strict d from pg_proc
  where pronamespace = 'public'::regnamespace and proname = 'submit_post_edit';
  if strpos(d, v_new) = 0 then
    if strpos(d, v_old) = 0 then
      raise exception 'Could not find the genre limit in submit_post_edit. Run the earlier files first.';
    end if;
    execute replace(d, v_old, v_new);
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
