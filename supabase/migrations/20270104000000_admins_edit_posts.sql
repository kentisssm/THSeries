-- SawadeeHub: admins edit any movie or series directly, without sending a change request.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Existing posts are untouched, and running it twice is harmless.
-- Adding and removing admins stays with the super admin: admin_set_admin checks that.

begin;

alter policy "Users update their own posts" on public.posts
  using (user_id = (select auth.uid()) or (select private.is_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

-- The cast. Members still change only the cast of their own posts that aren't published yet.
alter policy "Authors link artists to their posts" on public.post_artists with check (exists (
  select 1 from public.posts p
  where p.id = post_id
    and ((p.user_id = (select auth.uid()) and p.review <> 'approved') or (select private.is_admin()))
));
alter policy "Authors unlink artists from their posts" on public.post_artists using (exists (
  select 1 from public.posts p
  where p.id = post_id
    and ((p.user_id = (select auth.uid()) and p.review <> 'approved') or (select private.is_admin()))
));

-- Only this line changes in save_post. If it can't be found, nothing is changed at all.
do $$
declare
  d     text;
  v_old text := 'where id = p_id and user_id = (select auth.uid())';
  v_new text := 'where id = p_id and (user_id = (select auth.uid()) or private.is_admin())';
begin
  select pg_get_functiondef(oid) into strict d from pg_proc
  where pronamespace = 'public'::regnamespace and proname = 'save_post';
  if strpos(d, v_new) = 0 then
    if strpos(d, v_old) = 0 then
      raise exception 'Could not find the line to change in save_post. Run the earlier files first.';
    end if;
    execute replace(d, v_old, v_new);
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
