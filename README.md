# SawadeeHub

A community for movies and TV series: publish posts, rate titles from 1 to 5 stars, discuss them in live comment threads, and browse a shared directory of artists.

React 19, Vite, TypeScript, Tailwind CSS v4, Lucide icons, TanStack Query, Supabase, Firebase Hosting.

## 1. Set up Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste all of [`supabase/migrations/20261214000000_init.sql`](supabase/migrations/20261214000000_init.sql) and run it once. It creates the tables, security policies, sign-up trigger, realtime publication and storage buckets. Then do the same, in order, with [`20261215000000_admin.sql`](supabase/migrations/20261215000000_admin.sql), which adds admins and reports, and [`20261216000000_settings_chat.sql`](supabase/migrations/20261216000000_settings_chat.sql), which adds account settings, notifications and chats, [`20261217000000_visits.sql`](supabase/migrations/20261217000000_visits.sql), which counts visits to posts, and [`20261218000000_edits_and_lists.sql`](supabase/migrations/20261218000000_edits_and_lists.sql), which adds episode counts, favorites, watchlists and suggested edits, and [`20261219000000_release_month.sql`](supabase/migrations/20261219000000_release_month.sql), which adds the release month of a series, and [`20261220000000_artist_details.sql`](supabase/migrations/20261220000000_artist_details.sql), which adds native name, birthday, gender and nationality to artists, and [`20261221000000_cast_parts.sql`](supabase/migrations/20261221000000_cast_parts.sql), which adds what each artist did in a title, and [`20261222000000_anyone_edits_artists.sql`](supabase/migrations/20261222000000_anyone_edits_artists.sql), which lets every member edit artists, and [`20261223000000_artist_socials.sql`](supabase/migrations/20261223000000_artist_socials.sql), which adds Instagram, TikTok and X usernames to artists, and [`20261224000000_change_requests.sql`](supabase/migrations/20261224000000_change_requests.sql), which makes members request changes to artists and lets admins answer every change request, and [`20261225000000_release_status.sql`](supabase/migrations/20261225000000_release_status.sql), which adds Upcoming, Ongoing or Completed to series, and [`20261226000000_release_day.sql`](supabase/migrations/20261226000000_release_day.sql), which adds the exact release date, and [`20261227000000_characters.sql`](supabase/migrations/20261227000000_characters.sql), which adds the character each artist plays, and [`20261228000000_end_date.sql`](supabase/migrations/20261228000000_end_date.sql), which adds an end date, and [`20261229000000_events.sql`](supabase/migrations/20261229000000_events.sql), which adds fan meets and events, and [`20261230000000_long_bio.sql`](supabase/migrations/20261230000000_long_bio.sql), which makes room for longer artist bios, and [`20261231000000_event_country.sql`](supabase/migrations/20261231000000_event_country.sql), which adds the country of each event, and [`20270101000000_mascots.sql`](supabase/migrations/20270101000000_mascots.sql), which adds mascots to the artists, and [`20270102000000_approvals.sql`](supabase/migrations/20270102000000_approvals.sql), which makes what members add wait for an admin's approval, and [`20270103000000_actresses.sql`](supabase/migrations/20270103000000_actresses.sql), which adds actresses to the artists, and [`20270104000000_admins_edit_posts.sql`](supabase/migrations/20270104000000_admins_edit_posts.sql), which lets admins edit every post, and [`20270105000000_event_extras.sql`](supabase/migrations/20270105000000_event_extras.sql), which adds comments, saving, gates time, time zone, ticket link and notes to events, and [`20270106000000_event_map.sql`](supabase/migrations/20270106000000_event_map.sql), which adds a map link to events, and [`20270107000000_cameo.sql`](supabase/migrations/20270107000000_cameo.sql), which adds the Cameo role, and [`20270108000000_weekly_schedule.sql`](supabase/migrations/20270108000000_weekly_schedule.sql), which adds the weekly schedule, and [`20270109000000_all_genres.sql`](supabase/migrations/20270109000000_all_genres.sql), which lets a post have more than 6 genres, and [`20270110000000_hidden_posts.sql`](supabase/migrations/20270110000000_hidden_posts.sql), which lets admins hide posts or show them only under Coming Soon, and [`20270111000000_watch_link.sql`](supabase/migrations/20270111000000_watch_link.sql), which adds the Open Link button to posts, and [`20270112000000_username_changes.sql`](supabase/migrations/20270112000000_username_changes.sql), which lets members change their username twice until an admin resets it, and [`20270113000000_keep_posts.sql`](supabase/migrations/20270113000000_keep_posts.sql), which keeps published posts and events when an account is deleted. Run new files before deploying the matching version of the site.
3. In **Authentication > URL Configuration**:
   - **Site URL**: your production URL, e.g. `https://your-firebase-project-id.web.app`
   - **Redirect URLs**: add `http://localhost:5173/**` and `https://your-firebase-project-id.web.app/**`

Email confirmation is on by default. Supabase's built-in email sender is heavily rate limited and only meant for testing, so set up your own SMTP provider before launch. Password resets and adding an email address in Settings depend on it too.

### Google or GitHub login (optional)

1. Create an OAuth app with the provider. Its callback URL is `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`.
2. Enable the provider in **Authentication > Providers** and paste in the client ID and secret.
3. List it in `VITE_OAUTH_PROVIDERS`, e.g. `google,github`. Only listed providers get a button.

## 2. Run locally

Needs Node 22.12 or newer.

```sh
npm install
cp .env.example .env.local   # PowerShell: Copy-Item .env.example .env.local
npm run dev
```

Fill in `.env.local` from **Project Settings > API**, then restart the dev server. The anon (or publishable) key is meant to be public. Never use the `service_role` or secret key here.

## 3. Deploy to Firebase Hosting

Create a project at [console.firebase.google.com](https://console.firebase.google.com), then:

```sh
npm install -g firebase-tools
firebase login
firebase use --add             # pick your project, alias it "default"; this updates .firebaserc
npm run deploy                 # type-checks, builds to dist/, uploads
```

You don't need `firebase init`. `firebase.json` is already configured, and init would offer to overwrite it.

`VITE_*` values are baked in when you build, so `.env.local` must be filled in first, and you need to redeploy after changing it.

`firebase.json` serves `/index.html` for every route so deep links work. The exception is `/assets/**`: those files are fingerprinted and cached for a year, so a missing one returns a 404 instead of a cached HTML page.

## Admin accounts

There is one super admin, who can add and remove other admins. Admins log in on the normal login page and land on `/admin`. Use a separate email for the admin account:

1. Sign up on the site with the admin email and confirm it.
2. In the Supabase SQL Editor, put that email in this query and run it:

   ```sql
   begin;
   update public.app_admins set role = 'co_admin' where role = 'super_admin';
   insert into public.app_admins (user_id, role)
   select id, 'super_admin' from auth.users where lower(email) = lower('admin@example.com')
   on conflict (user_id) do update set role = 'super_admin'
   returning user_id, role;
   commit;
   ```

Running it again with another email hands over the super admin role, and the previous super admin becomes a normal admin. If no account has that email, nobody is left as super admin, so check the spelling and run it again.

The dashboard has six sections:

- **Approval**: what members added, and the changes they asked for, under Artist, Movies/Series and FanMeet/Event. Approve or reject them one by one, or approve all.
- **Schedule**: which series airs on which day of the week. Home shows the ongoing series of the day under Airing Today.
- **Coming Soon**: posts that aren't in the feed. Coming Soon ones show only on Home, hidden ones only to admins. Show, hide or move them here. Any post can be hidden from its own page.
- **Reports**: members can report posts, comments and other members. Dismiss a report, remove the content, or ban the account.
- **Accounts**: search by username or email. Lock, ban or delete a member. The super admin also adds and removes admins here.
- **Posts**: find, hide and delete any post. Admins also get a delete button on every post, comment and artist.

**Locked** members can log in and look around but not change anything. **Banned** members are signed out, can't log in, and everything they posted is hidden until they are unbanned. Admins can't be locked, banned or deleted until the super admin removes their admin access.

Admins can't read private chats. Images uploaded by an account an admin deletes stay in Storage. Remove them from the Supabase dashboard if needed.

## Settings, notifications and chats

**Settings** (avatar menu) has four sections:

- **Personal Details**: first, middle and last name. Only the member sees them.
- **Login and Security**: username, emails and password. A new email becomes the login email once it is confirmed, and the old one is kept until it is deleted. Any kept email can be made the login email again.
- **Notifications**: switches for comments, ratings, chat messages and change requests. These show under the bell and are never emailed.
- **Manage Account**: delete the account. The database checks the password and allows five wrong tries per 15 minutes.

**Chats** are private, between two members. Start one from a member's profile or the search box in the chat window. Messages and photos arrive live. Archiving and deleting only affect your own copy. The open chat is in the URL (`?chat=`), so the Back button works on phones.

## Live updates

New posts, edits, ratings, comments, artists and profile changes appear on open pages within about a second, without a reload. Chats, notifications and admin reports do too. `src/components/LiveUpdates.tsx` listens through Supabase Realtime and refetches what is on screen.

## Project structure

```
firebase.json, .firebaserc    Hosting config
supabase/migrations/          Schema, RLS policies, storage buckets
src/
  index.css                   Tailwind theme (colours, fonts) and shared classes
  main.tsx, App.tsx           Providers and routes
  lib/
    supabase.ts               Client setup
    api.ts                    Every database and storage call
    types.ts, constants.ts    Data shapes; genres, roles and limits
    hooks.ts, format.ts       Paging, dates, error messages
  context/                    Auth session, toasts, chat state, create/edit post modal
  components/                 Post cards, forms, ratings, comments, menus, layout
  components/chat/            Chat window: list and conversation
  pages/                      Home, feed, post, artists, artist, profile, settings, login, admin
```

## Theme

Tailwind v4 is configured in CSS, so the theme is the `@theme` block in [`src/index.css`](src/index.css) and there is no `tailwind.config.js`.

| Token | Value | Used for |
| --- | --- | --- |
| `canvas` | `#0B1120` | Page background |
| `panel` | `#0F172A` | Navigation, modals |
| `surface` | `#1E293B` | Cards, comments, inputs |
| `line` | `#64748B` | Borders |
| `accent` | `#2563EB` | Primary buttons, active tabs, selected genres |
| `navy` | `#1E3A8A` | Button hover, avatars, placeholder posters |
| `sky` | `#60A5FA` | Link underlines, focus rings, hover borders, logo |
| `teal` | `#2DD4BF` | Series cards and badges |
| `orange` | `#FB923C` | Movie cards and badges |
| `violet` | `#A78BFA` | Artist cards and roles |
| `pink` | `#F472B6` | Fan meet and event cards |
| `gold` | `#FBBF24` | Star fills |
| `white` | `#FFFFFF` | Text on blue |
| `ink` | `#F8FAFC` | Main text and icons |
| `muted` | `#CBD5E1` | Secondary text |
| `cloud` | `#F1F5F9` | Toasts |
| `danger` | `#FB7185` | Log out, delete account |

These are the dark theme, which is the default. The sun/moon button in the header switches to the light theme and remembers the choice in the browser. Light values are in the `:root[data-theme='light']` block of the same file.

Tailwind's default colours are removed, so a class like `bg-red-500` produces nothing.

## How the rules are enforced

The browser is never trusted. Postgres enforces these:

- Anyone can read. Only signed-in users can write.
- People can edit and delete only their own posts and comments, and edit only their own profile. Admins can edit any post, artist or event.
- Only the super admin can add or remove admins.
- One rating per person per post, from a `unique (post_id, user_id)` constraint. Rating again updates it.
- Only a post's author and admins can change which artists it links to.
- Anyone signed in can add an artist and request a change to any artist. Only admins can edit artists and answer those requests.
- Posts, artists and events that members add stay hidden until an admin or the super admin approves them. What admins add is published straight away.
- Members request changes to published posts, their own too. Changing a published event hides it until it is approved again.
- Only admins answer change requests.
- Anyone signed in can add a fan meet or event. The person who added it and admins can edit or delete it.
- Only admins can delete artists, because that strips them from other people's posts.
- Posters and artist photos are added as image links. Avatars and chat photos can be uploaded.
- Uploads must be images up to 5 MB, stored in the uploader's own folder.
- Only the two people in a chat can read its messages or open its photos.

Averages and vote counts come from the `posts_with_stats` view, so they are always current.
