# THSeries

A community for movies and TV series: publish posts, rate titles from 1 to 5 stars, discuss them in live comment threads, and browse a shared directory of artists.

React 19, Vite, TypeScript, Tailwind CSS v4, Lucide icons, TanStack Query, Supabase, Firebase Hosting.

## 1. Set up Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste all of [`supabase/migrations/20261214000000_init.sql`](supabase/migrations/20261214000000_init.sql) and run it once. It creates the tables, security policies, sign-up trigger, realtime publication and storage buckets.
3. In **Authentication > URL Configuration**:
   - **Site URL**: your production URL, e.g. `https://your-firebase-project-id.web.app`
   - **Redirect URLs**: add `http://localhost:5173/**` and `https://your-firebase-project-id.web.app/**`

Email confirmation is on by default. Supabase's built-in email sender is heavily rate limited, so set up your own SMTP provider before launch.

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
  context/                    Auth session, toasts, create/edit post modal
  components/                 Post cards, forms, ratings, comments, layout
  pages/                      Feed, post, artists, artist, profile, login
```

## Theme

Tailwind v4 is configured in CSS, so the theme is the `@theme` block in [`src/index.css`](src/index.css) and there is no `tailwind.config.js`.

| Token | Value | Used for |
| --- | --- | --- |
| `canvas` | `#FFEFD2` | Page, navigation, modals |
| `surface` | `#FFF2A5` | Cards, comments, inputs |
| `accent` | `#6AB0AF` | Primary buttons, active tabs, borders |
| `coral` | `#F5A89A` | Star fills, badges, selected genres |
| `ink` | `#12302F` | Text and icons (`ink/70` for metadata) |

The first four are [this Color Hunt palette](https://colorhunt.co/palette/ffefd26ab0aff5a89afff2a5). `ink` is an addition: the palette has no color dark enough for readable text.

Tailwind's default colours are removed, so a class like `bg-red-500` produces nothing.

## How the rules are enforced

The browser is never trusted. Postgres enforces these:

- Anyone can read. Only signed-in users can write.
- People can edit and delete only their own posts and comments, and edit only their own profile.
- One rating per person per post, from a `unique (post_id, user_id)` constraint. Rating again updates it.
- Only a post's author can change which artists it links to.
- Anyone signed in can add an artist, and whoever added it can edit it. Nobody can delete artists from the app, because that would strip them from other people's posts. Use the Supabase dashboard.
- Uploads must be images up to 5 MB, stored in the uploader's own folder.

Averages and vote counts come from the `posts_with_stats` view, so they are always current.
