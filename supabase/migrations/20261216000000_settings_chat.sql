-- THSeries: account settings, in-app notifications and private chats.
-- Run once in Supabase > SQL Editor, after 20261215000000_admin.sql.
-- It only adds to the database; existing posts, ratings and accounts are untouched.

begin;

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Settings: personal details, extra emails, notification switches
-- ---------------------------------------------------------------------------

-- Real names are private. Posts, comments and chats show the username.
create table public.account_details (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  first_name  text not null default '' check (char_length(first_name) <= 60),
  middle_name text not null default '' check (char_length(middle_name) <= 60),
  last_name   text not null default '' check (char_length(last_name) <= 60)
);

-- A missing row means everything is on.
create table public.notification_preferences (
  user_id  uuid primary key references public.profiles (id) on delete cascade,
  comments boolean not null default true,
  ratings  boolean not null default true,
  messages boolean not null default true
);

-- Confirmed addresses other than the login email, which stays in auth.users.
create table public.account_emails (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  email    text not null,
  added_at timestamptz not null default now(),
  primary key (user_id, email)
);

alter table public.account_details enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.account_emails enable row level security;
revoke all on public.account_details, public.notification_preferences, public.account_emails from anon, authenticated;
grant all on public.account_details, public.notification_preferences, public.account_emails to service_role;

-- user_id is updatable only because an upsert writes every column it sends.
grant select, insert, update on public.account_details, public.notification_preferences to authenticated;
grant select, delete on public.account_emails to authenticated;

create policy "Members manage their own details" on public.account_details
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Members manage their own notification switches" on public.notification_preferences
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Members see their own emails" on public.account_emails
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Members delete their own emails" on public.account_emails
  for delete to authenticated using (user_id = (select auth.uid()));

-- Supabase Auth switches the login email once the new address is confirmed.
-- The old one, already confirmed, stays on the account until its owner deletes it.
create function private.keep_previous_email() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.account_emails where user_id = new.id and lower(email) = lower(new.email);
  if coalesce(old.email, '') <> '' and old.email_confirmed_at is not null then
    insert into public.account_emails (user_id, email)
    select p.id, old.email from public.profiles p where p.id = new.id
    on conflict do nothing;
  end if;
  return null;
end;
$$;
create trigger keep_previous_email after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.keep_previous_email();

-- ---------------------------------------------------------------------------
-- Actions that ask for the password again. They return false when it is wrong
-- (an exception would undo the count of failed attempts).
-- ---------------------------------------------------------------------------

create table private.password_attempts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  tries   integer not null default 1,
  since   timestamptz not null default now()
);

create function private.check_password(p_password text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_me    uuid := (select auth.uid());
  v_hash  text;
  v_tries integer;
begin
  if v_me is null then
    raise exception 'Log in first.' using errcode = '42501';
  end if;
  if private.is_restricted() then
    raise exception 'Your account is locked, so you can''t do this.' using errcode = '42501';
  end if;
  select encrypted_password into v_hash from auth.users where id = v_me;
  if coalesce(v_hash, '') = '' then
    raise exception 'Your account has no password yet. Use "Forgot your password?" on the login page to set one.';
  end if;

  insert into private.password_attempts as a (user_id) values (v_me)
  on conflict (user_id) do update
  set tries = case when a.since < now() - interval '15 minutes' then 1 else a.tries + 1 end,
      since = case when a.since < now() - interval '15 minutes' then now() else a.since end
  returning tries into v_tries;
  if v_tries > 5 then
    raise exception 'Too many wrong passwords. Try again in 15 minutes.';
  end if;

  if extensions.crypt(p_password, v_hash) is distinct from v_hash then
    return false;
  end if;
  delete from private.password_attempts where user_id = v_me;
  return true;
end;
$$;

create function public.set_login_email(p_email text, p_password text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if not exists (select 1 from public.account_emails where user_id = v_me and email = p_email) then
    raise exception 'That email is not on your account.';
  end if;
  if not private.check_password(p_password) then
    return false;
  end if;
  begin
    update auth.users set email = p_email, updated_at = now() where id = v_me;
  exception when unique_violation then
    raise exception 'That email is now used by another account.';
  end;
  update auth.identities
  set identity_data = identity_data || jsonb_build_object('email', p_email), updated_at = now()
  where user_id = v_me and provider = 'email';
  return true;
end;
$$;

-- Deletes the login, the profile, and everything tied to it.
create function public.delete_my_account(p_password text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if public.my_admin_role() = 'super_admin' then
    raise exception 'You are the super admin. Hand that role to another account before deleting this one.';
  end if;
  if not private.check_password(p_password) then
    return false;
  end if;
  delete from auth.users where id = (select auth.uid());
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Chats between two members
-- ---------------------------------------------------------------------------

create table public.conversations (
  id              uuid primary key default gen_random_uuid(),
  user_a          uuid not null references public.profiles (id) on delete cascade,
  user_b          uuid not null references public.profiles (id) on delete cascade,
  last_message    text not null default '',
  last_sender_id  uuid,
  last_message_at timestamptz,
  created_at      timestamptz not null default now(),
  check (user_a < user_b),
  unique (user_a, user_b)
);
create index conversations_user_b_idx on public.conversations (user_b);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid not null references public.profiles (id) on delete cascade,
  body            text not null default '' check (char_length(body) <= 2000),
  image_path      text check (image_path like sender_id::text || '/' || conversation_id::text || '/%'),
  created_at      timestamptz not null default now(),
  check (btrim(body) <> '' or image_path is not null)
);
create index messages_conversation_idx on public.messages (conversation_id, created_at desc);
create index messages_sender_idx on public.messages (sender_id);

-- Each person's own view of a chat. Each time is the last_message_at it covers,
-- so a newer message makes the chat unread, unarchived or visible again.
create table public.conversation_settings (
  user_id         uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  read_at         timestamptz,
  archived_at     timestamptz,
  cleared_at      timestamptz,
  primary key (user_id, conversation_id)
);
create index conversation_settings_conversation_idx on public.conversation_settings (conversation_id);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.conversation_settings enable row level security;
revoke all on public.conversations, public.messages, public.conversation_settings from anon, authenticated;
grant all on public.conversations, public.messages, public.conversation_settings to service_role;
grant select on public.conversations, public.messages to authenticated;
-- The sender picks the id so a retry can't post the same message twice.
grant insert (id, conversation_id, sender_id, body, image_path) on public.messages to authenticated;

create policy "Participants see their chats" on public.conversations
  for select to authenticated using ((select auth.uid()) in (user_a, user_b));
create policy "Participants read messages" on public.messages
  for select to authenticated
  using (exists (
    select 1 from public.conversations c
    where c.id = conversation_id and (select auth.uid()) in (c.user_a, c.user_b)
  ));
create policy "Participants send messages" on public.messages
  for insert to authenticated
  with check (sender_id = (select auth.uid()) and exists (
    select 1 from public.conversations c
    where c.id = conversation_id and (select auth.uid()) in (c.user_a, c.user_b)
  ));

-- Finds or creates the chat with another member.
create function public.start_conversation(p_user_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_id uuid;
begin
  if v_me is null then
    raise exception 'Log in to chat.' using errcode = '42501';
  end if;
  if private.is_restricted() then
    raise exception 'Your account is locked, so you can''t do this.' using errcode = '42501';
  end if;
  if p_user_id = v_me then
    raise exception 'You can''t chat with yourself.';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) or p_user_id = any (private.banned_ids()) then
    raise exception 'That member is no longer here.';
  end if;
  insert into public.conversations (user_a, user_b)
  values (least(v_me, p_user_id), greatest(v_me, p_user_id))
  on conflict do nothing;
  select id into v_id from public.conversations
  where user_a = least(v_me, p_user_id) and user_b = greatest(v_me, p_user_id);
  return v_id;
end;
$$;

-- hidden: nothing sent yet, or deleted by this person with nothing new since.
create function public.my_conversations()
returns table (
  id uuid, other_id uuid, other_username text, other_avatar_url text,
  last_message text, last_sender_id uuid, last_message_at timestamptz,
  cleared_at timestamptz, unread boolean, archived boolean, hidden boolean
)
language sql stable security definer set search_path = ''
as $$
  select c.id, p.id, p.username, p.avatar_url,
         c.last_message, c.last_sender_id, c.last_message_at, s.cleared_at,
         coalesce(c.last_sender_id <> (select auth.uid())
                  and c.last_message_at > coalesce(s.read_at, '-infinity'), false),
         coalesce(s.archived_at >= c.last_message_at, false),
         c.last_message_at is null or coalesce(s.cleared_at >= c.last_message_at, false)
  from public.conversations c
  join public.profiles p on p.id = case when c.user_a = (select auth.uid()) then c.user_b else c.user_a end
  left join public.conversation_settings s on s.conversation_id = c.id and s.user_id = (select auth.uid())
  where (select auth.uid()) in (c.user_a, c.user_b)
    and p.id <> all ((select private.banned_ids())::uuid[])
  order by c.last_message_at desc nulls last, c.id
  limit 300
$$;

create function public.update_conversation(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_at timestamptz;
begin
  if p_action is null or p_action not in ('read', 'archive', 'unarchive', 'delete') then
    raise exception 'Choose read, archive, unarchive or delete.';
  end if;
  select last_message_at into v_at from public.conversations
  where id = p_id and v_me in (user_a, user_b);
  if not found then
    raise exception 'That chat is no longer here.' using errcode = '42501';
  end if;

  insert into public.conversation_settings (user_id, conversation_id) values (v_me, p_id)
  on conflict do nothing;
  update public.conversation_settings
  set read_at     = case when p_action in ('read', 'delete') then v_at else read_at end,
      archived_at = case p_action when 'archive' then v_at when 'unarchive' then null else archived_at end,
      cleared_at  = case when p_action = 'delete' then v_at else cleared_at end
  where user_id = v_me and conversation_id = p_id;

  if p_action in ('read', 'delete') then
    update public.notifications set read_at = now()
    where user_id = v_me and conversation_id = p_id and read_at is null;
  end if;
end;
$$;

-- Chat photos are private: <sender id>/<conversation id>/<file>, opened with short-lived links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-images', 'chat-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "THSeries: chat participants see photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'chat-images' and (
    (storage.foldername(objects.name))[1] = (select auth.uid())::text
    or exists (
      select 1 from public.conversations c
      where c.id::text = (storage.foldername(objects.name))[2] and (select auth.uid()) in (c.user_a, c.user_b)
    )
  ));
create policy "THSeries: chat participants upload photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'chat-images'
    and (storage.foldername(objects.name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.conversations c
      where c.id::text = (storage.foldername(objects.name))[2] and (select auth.uid()) in (c.user_a, c.user_b)
    ));
create policy "THSeries: senders delete their chat photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'chat-images' and (storage.foldername(objects.name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- In-app notifications, written only by the triggers below
-- ---------------------------------------------------------------------------

create table public.notifications (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  actor_id        uuid not null references public.profiles (id) on delete cascade,
  kind            text not null check (kind in ('comment', 'rating', 'message')),
  post_id         uuid references public.posts (id) on delete cascade,
  comment_id      uuid references public.comments (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete cascade,
  excerpt         text not null default '',
  read_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_actor_idx on public.notifications (actor_id);
create index notifications_post_idx on public.notifications (post_id);
create index notifications_comment_idx on public.notifications (comment_id);
create index notifications_conversation_idx on public.notifications (conversation_id);
-- One unread notification per person and thing: five messages in a row stay one line.
create unique index notifications_unread_key on public.notifications
  (user_id, actor_id, kind, (coalesce(post_id, conversation_id))) where read_at is null;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant all on public.notifications to service_role;
grant select, update (read_at) on public.notifications to authenticated;
create policy "Members see their notifications" on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()) and actor_id <> all ((select private.banned_ids())::uuid[]));
create policy "Members mark their notifications read" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function private.notify(
  p_user uuid, p_actor uuid, p_kind text, p_excerpt text, p_post uuid, p_comment uuid, p_conversation uuid
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_user is null or p_user = p_actor or exists (
    select 1 from public.notification_preferences n
    where n.user_id = p_user
      and not case p_kind when 'comment' then n.comments when 'rating' then n.ratings else n.messages end
  ) then
    return;
  end if;
  -- A chat keeps a single line in the list, not one per message.
  delete from public.notifications
  where user_id = p_user and conversation_id = p_conversation and read_at is not null;
  insert into public.notifications (user_id, actor_id, kind, excerpt, post_id, comment_id, conversation_id)
  values (p_user, p_actor, p_kind, left(p_excerpt, 140), p_post, p_comment, p_conversation)
  on conflict (user_id, actor_id, kind, (coalesce(post_id, conversation_id))) where read_at is null
  do update set excerpt = excluded.excerpt, comment_id = excluded.comment_id, created_at = now();
end;
$$;

create function private.on_comment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.notify((select user_id from public.posts where id = new.post_id),
    new.user_id, 'comment', btrim(new.body), new.post_id, new.id, null);
  return null;
end;
$$;
create trigger notify_comment after insert on public.comments
  for each row execute function private.on_comment();

create function private.on_rating() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.notify((select user_id from public.posts where id = new.post_id),
    new.user_id, 'rating', new.score::text, new.post_id, null, null);
  return null;
end;
$$;
create trigger notify_rating after insert on public.ratings
  for each row execute function private.on_rating();

create function private.on_message() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_preview text := case when btrim(new.body) = '' then 'Sent a photo' else left(btrim(new.body), 140) end;
  v_other   uuid;
begin
  update public.conversations
  set last_message = v_preview, last_sender_id = new.sender_id,
      last_message_at = greatest(last_message_at, new.created_at)
  where id = new.conversation_id
  returning case when user_a = new.sender_id then user_b else user_a end into v_other;
  perform private.notify(v_other, new.sender_id, 'message', v_preview, null, null, new.conversation_id);
  -- Replying counts as having read what came before.
  update public.notifications set read_at = now()
  where user_id = new.sender_id and conversation_id = new.conversation_id and read_at is null;
  return null;
end;
$$;
create trigger after_message after insert on public.messages
  for each row execute function private.on_message();

-- Locked members can read but not write, as everywhere else.
create trigger block_restricted_account before insert on public.messages
  for each statement execute function private.block_restricted_account();
create trigger block_restricted_account before insert or update on public.account_details
  for each statement execute function private.block_restricted_account();

-- ---------------------------------------------------------------------------
-- Live updates. Realtime applies the same read policies as any other request,
-- so private rows only reach the people allowed to see them.
-- (comments and account_moderation are already live.)
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table
  public.messages, public.notifications,
  public.posts, public.ratings, public.artists, public.profiles,
  public.reports;

-- Admins read reports through admin_list_reports; this lets the dashboard hear about new ones.
grant select on public.reports to authenticated;
create policy "Admins see reports" on public.reports
  for select to authenticated using ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------

revoke execute on function
  private.keep_previous_email(), private.check_password(text), private.on_comment(), private.on_rating(),
  private.on_message(), private.notify(uuid, uuid, text, text, uuid, uuid, uuid)
from public, anon, authenticated;

revoke execute on function
  public.set_login_email(text, text), public.delete_my_account(text), public.start_conversation(uuid),
  public.my_conversations(), public.update_conversation(uuid, text)
from public, anon;
grant execute on function
  public.set_login_email(text, text), public.delete_my_account(text), public.start_conversation(uuid),
  public.my_conversations(), public.update_conversation(uuid, text)
to authenticated;

commit;
