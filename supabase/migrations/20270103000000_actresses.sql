-- THSeries: adds Actress to the roles an artist can have.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Running it twice is harmless. It also does everything 20270101000000_mascots.sql does.
-- Actors whose gender is Female become actresses. Every other artist stays as it is.

begin;

alter table public.artists drop constraint if exists artists_role_check;
alter table public.artists add constraint artists_role_check
  check (role in ('Actor', 'Actress', 'Director', 'Writer', 'Creator', 'Mascot'));

alter table public.post_artists drop constraint if exists post_artists_part_check;
alter table public.post_artists add constraint post_artists_part_check
  check (part in ('Actor', 'Actress', 'Support Role', 'Guest Role', 'Director', 'Writer', 'Creator', 'Mascot'));

-- The function for change requests checks the same list. Only that list changes in it.
do $$
declare
  f record;
begin
  for f in
    select pg_get_functiondef(p.oid) as def from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = 'submit_post_edit'
  loop
    execute replace(replace(f.def,
      '''Writer'', ''Creator'')', '''Writer'', ''Creator'', ''Mascot'')'),
      '(''Actor'', ''Support Role''', '(''Actor'', ''Actress'', ''Support Role''');
  end loop;
end;
$$;

-- Skips anyone already listed as an actress under the same name.
update public.artists a set role = 'Actress'
where a.role = 'Actor' and a.gender = 'Female'
  and not exists (
    select 1 from public.artists b
    where b.role = 'Actress' and lower(btrim(b.name)) = lower(btrim(a.name))
  );

-- The titles they are in say the same.
update public.post_artists l set part = 'Actress'
from public.artists a
where a.id = l.artist_id and a.role = 'Actress' and a.gender = 'Female' and l.part = 'Actor';

commit;
