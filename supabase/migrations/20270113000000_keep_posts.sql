-- SawadeeHub: deleting an account keeps its published posts and events on the site.
-- They move to the super admin (or, without one, the longest-serving admin). What was still
-- waiting for approval goes with the account, as do its ratings, comments and chats, and so
-- does everything of a banned member, which was hidden already.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Nothing changes until an account is deleted, and running it twice is harmless.

begin;

-- Moving a published post would otherwise count as an edit that needs approval.
do $$
declare
  v_def text := pg_get_functiondef('private.set_review()'::regprocedure);
  v_from constant text := E'begin\n  if (select auth.uid()) is null';
begin
  if position('app.moving_posts' in v_def) = 0 then
    if position(v_from in v_def) = 0 then
      raise exception 'private.set_review() is not as expected. Nothing was changed.';
    end if;
    execute replace(v_def, v_from, E'begin\n'
      || E'  -- An account being deleted hands its published posts on, unchanged.\n'
      || E'  if current_setting(''app.moving_posts'', true) = ''on'' then\n'
      || E'    return new;\n'
      || E'  end if;\n'
      || E'  if (select auth.uid()) is null');
  end if;
end;
$$;

create or replace function private.keep_posts_of_deleted_account() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_heir uuid;
begin
  select user_id into v_heir from public.app_admins
  where user_id <> old.id
  order by role = 'super_admin' desc, added_at
  limit 1;
  -- No admin left to keep them, or a banned member's hidden posts: they go with the account, as before.
  if v_heir is null or old.id = any (private.banned_ids()) then
    return old;
  end if;
  perform set_config('app.moving_posts', 'on', true);
  update public.posts set user_id = v_heir where user_id = old.id and review = 'approved';
  update public.events set user_id = v_heir where user_id = old.id and review = 'approved';
  perform set_config('app.moving_posts', 'off', true);
  return old;
end;
$$;
drop trigger if exists keep_posts_of_deleted_account on public.profiles;
create trigger keep_posts_of_deleted_account before delete on public.profiles
  for each row execute function private.keep_posts_of_deleted_account();

commit;
