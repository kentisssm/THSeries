-- SawadeeHub: a member can change their username twice. An admin can reset that, for two more.
-- Paste the whole file into Supabase > SQL Editor and run it, after the earlier files.
-- Everyone starts with two changes, and running it twice is harmless.

begin;

-- Members can't write this column: only the trigger and the admin reset below change it.
alter table public.profiles add column if not exists username_changes integer not null default 0;

create or replace function private.count_username_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.username is distinct from old.username then
    if old.username_changes >= 2 then
      raise exception 'You have already changed your username twice. Ask an admin to reset it.'
        using errcode = '42501';
    end if;
    new.username_changes := old.username_changes + 1;
  end if;
  return new;
end;
$$;
drop trigger if exists count_username_change on public.profiles;
create trigger count_username_change before update of username on public.profiles
  for each row execute function private.count_username_change();

create or replace function public.admin_reset_username_changes(p_user_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.profiles set username_changes = 0 where id = p_user_id;
  if not found then
    raise exception 'That account no longer exists.';
  end if;
end;
$$;
revoke execute on function public.admin_reset_username_changes(uuid) from public, anon;
grant execute on function public.admin_reset_username_changes(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
