import { PAGE_SIZE, shownPart } from './constants'
import { firstDay, today } from './format'
import { supabase } from './supabase'
import type {
  Account,
  Visibility,
  AccountDetails,
  AccountFilter,
  AdminRole,
  Artist,
  ArtistEdit,
  ArtistRole,
  Author,
  CastMember,
  ScheduledPost,
  StoredPart,
  Comment,
  CommentTarget,
  Conversation,
  CreditedPost,
  Event,
  EventPackage,
  Message,
  Moderation,
  ModerationAction,
  Notification,
  NotificationPreferences,
  Post,
  PostDetail,
  PostEdit,
  PostType,
  Profile,
  RatedPost,
  ReleaseStatus,
  Report,
  ReportAction,
  ReportTarget,
  Review,
  Social,
  WatchlistPost,
  WatchStatus,
} from './types'

const AUTHOR = 'author:profiles!posts_user_id_fkey(id, username, avatar_url)'
const COMMENT = '*, author:profiles!comments_user_id_fkey(id, username, avatar_url)'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Treat % _ and \ as ordinary characters in a search box. */
const contains = (term: string) => `%${term.replace(/[\\%_]/g, '\\$&')}%`
const pageRange = (page: number) => [page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1] as const

/** post_artists rows as they come from the database. part and character_name are missing until their migrations have been run. */
type CastLink = { artist: Artist; part?: StoredPart | null; character_name?: string | null }
const toCast = (links: CastLink[]): CastMember[] =>
  links
    // The database leaves out artists that are still waiting for approval.
    .filter((l) => l.artist)
    .map((l) => ({ ...l.artist, part: shownPart(l.part ?? l.artist.role), character: l.character_name ?? '' }))
    .sort((a, b) => a.name.localeCompare(b.name))

// ---- Approval -------------------------------------------------------------

let reviewReady = false
/**
 * Whether a list has to leave out what isn't published. The database already does that for everyone else, but the
 * person who added it and the admins are sent it too. False until the approvals step of supabase/setup.sql has been run.
 */
async function hideWaiting() {
  const { data } = await supabase.auth.getSession()
  if (!data.session) return false
  if (!reviewReady) reviewReady = !(await supabase.from('artists').select('review').limit(1)).error
  return reviewReady
}

let noVisibility = false
/** Runs a search for posts everyone can see, or for all of them until the hidden_posts step of supabase/setup.sql has been run. */
async function onlyPublic<T extends { error: { code: string; message: string } | null }>(
  run: (filter: boolean) => PromiseLike<T>,
) {
  if (noVisibility) return run(false)
  const result = await run(true)
  if (result.error?.code !== '42703' || !result.error.message.includes('visibility')) return result
  noVisibility = true
  return run(false)
}
const isPublic = (post: Post) => (post.visibility ?? 'public') === 'public'

export type SubmissionKind = 'post' | 'artist' | 'event'

/** Something a member added that isn't published. */
export interface Submission {
  kind: SubmissionKind
  id: string
  name: string
  /** What it is, such as Series or Event. */
  label: string
  image: string | null
  review: Review
  created_at: string
  author: Author | null
}

/** What is waiting for an admin, oldest first. With a member: what they added that isn't published. */
export async function listSubmissions(userId?: string): Promise<Submission[]> {
  type Row = Pick<Submission, 'id' | 'review' | 'created_at' | 'author'> & Record<string, string | null>
  const load = async (table: string, owner: string, columns: string) => {
    const base = supabase
      .from(table)
      .select(`id, review, created_at, ${columns}, author:profiles!${table}_${owner}_fkey(id, username, avatar_url)`)
    const { data, error } = await (userId ? base.eq(owner, userId).neq('review', 'approved') : base.eq('review', 'pending'))
      .order('created_at')
      .limit(200)
    // 42703: no such column, so nothing can be waiting yet.
    if (error?.code === '42703') return []
    if (error) throw error
    return data as unknown as Row[]
  }
  const item = (kind: SubmissionKind, r: Row, name: string | null, label: string, image: string | null): Submission => ({
    kind,
    id: r.id,
    name: name ?? '',
    label,
    image,
    review: r.review,
    created_at: r.created_at,
    author: r.author,
  })
  const [posts, artists, events] = await Promise.all([
    load('posts', 'user_id', 'title, type, poster_url'),
    load('artists', 'created_by', 'name, role, photo_url'),
    load('events', 'user_id', 'name, poster_url'),
  ])
  return [
    ...posts.map((p) => item('post', p, p.title, p.type ?? '', p.poster_url)),
    ...artists.map((a) => item('artist', a, a.name, `Artist (${a.role})`, a.photo_url)),
    ...events.map((e) => item('event', e, e.name, 'FanMeet/Event', e.poster_url)),
  ].sort((a, b) => a.created_at.localeCompare(b.created_at))
}

/** Publishes it, or tells the member it wasn't approved. A rejected artist is removed. */
export async function reviewSubmission(kind: SubmissionKind, id: string, approve: boolean) {
  const { error } = await supabase.rpc('review_submission', { p_kind: kind, p_id: id, p_approve: approve })
  if (error) throw error
}

// ---- Posts ----------------------------------------------------------------

export interface FeedFilters {
  search: string
  type: PostType | null
  genre: string | null
  year: number | null
  sort: 'newest' | 'top' | 'rated' | 'visited'
}

/** With `all`, also what isn't in the feed, for admins. */
export async function listFeed(filters: FeedFilters, page: number, all = false, byDay = true): Promise<Post[]> {
  const { search, type, genre, year, sort } = filters
  const approved = await hideWaiting()
  const { data, error } = await onlyPublic((filter) => {
    let query = supabase.from('posts_with_stats').select(`*, ${AUTHOR}`)
    if (approved) query = query.eq('review', 'approved')
    if (filter && !all) query = query.eq('visibility', 'public')
    if (search) query = query.ilike('title', contains(search))
    if (type) query = query.eq('type', type)
    if (genre) query = query.contains('genres', [genre])
    if (year) query = query.eq('release_year', year)
    if (sort === 'newest') {
      query = query
        .order('release_year', { ascending: false })
        .order('release_month', { ascending: false, nullsFirst: false })
      if (byDay) query = query.order('release_day', { ascending: false, nullsFirst: false })
    }
    if (sort === 'rated') query = query.order('rating_count', { ascending: false })
    if (sort === 'visited') query = query.order('visit_count', { ascending: false })
    if (sort === 'top') {
      query = query
        .order('avg_rating', { ascending: false, nullsFirst: false })
        .order('rating_count', { ascending: false })
    }
    return query
      .order('created_at', { ascending: false })
      .order('id') // tie-breaker, so pages never overlap
      .range(...pageRange(page))
  })
  // 42703: no such column, so the release_day step of supabase/setup.sql has not been run yet: go by month only.
  if (error?.code === '42703' && sort === 'newest' && byDay) return listFeed(filters, page, all, false)
  // Likewise for the visits step of supabase/setup.sql.
  if (error?.code === '42703' && sort === 'visited') {
    throw new Error("Most visited isn't ready yet. Pick another order for now.")
  }
  if (error) throw error
  return data as unknown as Post[]
}

/** Every post, waiting or hidden ones included, for the admin's Posts tab to sort into sections. */
export async function listAllPosts(search: string): Promise<Post[]> {
  let query = supabase.from('posts_with_stats').select(`*, ${AUTHOR}`)
  if (search) query = query.ilike('title', contains(search))
  const { data, error } = await query.order('created_at', { ascending: false }).order('id').limit(5000)
  if (error) throw error
  // Waiting and rejected ones stay under Approval.
  return (data as unknown as Post[]).filter((p) => !p.review || p.review === 'approved')
}

// ---- Weekly schedule ------------------------------------------------------

/** Every series on the schedule, by title. Also those that haven't started or have ended. */
export async function listSchedule(): Promise<ScheduledPost[]> {
  const { data, error } = await supabase
    .from('weekly_schedule')
    .select(`weekday, post:posts_with_stats!weekly_schedule_post_id_fkey!inner(*, ${AUTHOR})`)
  // No such table, so the weekly_schedule step of supabase/setup.sql has not been run yet.
  if (error?.code === 'PGRST205' || error?.code === '42P01') return []
  if (error) throw error
  return (data as unknown as ScheduledPost[])
    .filter((s) => s.post && (s.post.review ?? 'approved') === 'approved' && isPublic(s.post))
    .sort((a, b) => a.post.title.localeCompare(b.post.title))
}

/** Series that can go on the schedule: published, and not over yet. */
export async function listRunningSeries(): Promise<Post[]> {
  let query = supabase
    .from('posts_with_stats')
    .select(`*, ${AUTHOR}`)
    .eq('type', 'Series')
    .or(`end_date.is.null,end_date.gte.${today()}`)
  if (await hideWaiting()) query = query.eq('review', 'approved')
  const { data, error } = await query.order('title').order('id')
  if (error) throw error
  return (data as unknown as Post[]).filter(isPublic)
}

const NOT_READY = "This isn't ready yet. Run supabase/update.sql in Supabase first."

/** What is on Home under Coming Soon, first to come first. Not in the feed. */
export async function listComingSoon(): Promise<Post[]> {
  const { data, error } = await supabase
    .from('posts_with_stats')
    .select(`*, ${AUTHOR}`)
    .eq('visibility', 'soon')
    .eq('review', 'approved')
  if (error?.code === '42703') return []
  if (error) throw error
  return byRelease(data as unknown as Post[])
}

/** Everything that isn't in the feed. The database sends hidden posts to admins only. */
export async function listNotPublic(): Promise<Post[]> {
  const { data, error } = await supabase.from('posts_with_stats').select(`*, ${AUTHOR}`).neq('visibility', 'public')
  if (error?.code === '42703') throw new Error(NOT_READY)
  if (error) throw error
  return byRelease(data as unknown as Post[])
}

const byRelease = (posts: Post[]) =>
  posts.sort((a, b) => firstDay(a).localeCompare(firstDay(b)) || a.title.localeCompare(b.title))

export async function setVisibility(postId: string, visibility: Visibility) {
  const { error } = await supabase.rpc('set_post_visibility', { p_id: postId, p_visibility: visibility })
  if (error?.code === 'PGRST202') throw new Error(NOT_READY)
  if (error) throw error
}

export async function addToSchedule(postId: string, weekday: number) {
  const { error } = await supabase.from('weekly_schedule').insert({ post_id: postId, weekday })
  if (error?.code === 'PGRST205' || error?.code === '42P01') {
    throw new Error("The schedule isn't ready yet. Run supabase/update.sql in Supabase first.")
  }
  if (error && error.code !== '23505') throw error // 23505: another admin just added it
}

export async function removeFromSchedule(postId: string, weekday: number) {
  const { error } = await supabase.from('weekly_schedule').delete().eq('post_id', postId).eq('weekday', weekday)
  if (error) throw error
}

/** Release years that have posts, newest first, and genres that have posts, most used first. Supabase returns at most 1,000 rows, so very old years can drop off. */
export async function listPostFilters() {
  const { data, error } = await onlyPublic((filter) => {
    const query = supabase.from('posts').select('release_year, genres')
    return (filter ? query.eq('visibility', 'public') : query).order('release_year', { ascending: false })
  })
  if (error) throw error
  const rows = data as Pick<Post, 'release_year' | 'genres'>[]
  const uses = new Map<string, number>()
  for (const genre of rows.flatMap((p) => p.genres)) uses.set(genre, (uses.get(genre) ?? 0) + 1)
  return {
    years: [...new Set(rows.map((p) => p.release_year))],
    genres: [...uses.keys()].sort((a, b) => uses.get(b)! - uses.get(a)! || a.localeCompare(b)),
  }
}

/** Counts a visit, at most once a day for each post in this browser. */
export async function recordVisit(postId: string) {
  const key = 'thseries-visits'
  const today = new Date().toDateString()
  let seen: { day: string; ids: string[] } = { day: today, ids: [] }
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (saved?.day === today) seen = saved
  } catch {
    // Storage is blocked or damaged: count the visit anyway.
  }
  if (seen.ids.includes(postId)) return
  // Remembered before sending, so two quick calls can't both count.
  try {
    localStorage.setItem(key, JSON.stringify({ day: today, ids: [...seen.ids, postId] }))
  } catch {
    // Same as above.
  }
  // Errors are ignored: a missed count is not worth telling the visitor about.
  await supabase.rpc('record_visit', { p_post_id: postId })
}

export async function listPostsByUser(userId: string, page: number) {
  const { data, error } = await onlyPublic((filter) => {
    const query = supabase.from('posts_with_stats').select(`*, ${AUTHOR}`).eq('user_id', userId)
    return (filter ? query.eq('visibility', 'public') : query)
      .order('created_at', { ascending: false })
      .order('id')
      .range(...pageRange(page))
  })
  if (error) throw error
  return data as unknown as Post[]
}

/** Everything an artist worked on, newest first, each with their part in it. */
export async function listPostsByArtist(artistId: string): Promise<CreditedPost[]> {
  let query = supabase
    .from('posts_with_stats')
    .select(`*, ${AUTHOR}, post_artists!inner(*)`)
    .eq('post_artists.artist_id', artistId)
  if (await hideWaiting()) query = query.eq('review', 'approved')
  const { data, error } = await query
    .order('release_year', { ascending: false })
    .order('id')
  if (error) throw error
  return (data as unknown as (Post & { post_artists: { part?: StoredPart | null }[] })[])
    .filter(isPublic)
    .map(({ post_artists, ...post }) => ({ ...post, part: post_artists[0]?.part ?? null }))
}

export async function listRatedByUser(userId: string, page: number): Promise<RatedPost[]> {
  const { data, error } = await supabase
    .from('ratings')
    .select(`score, post:posts_with_stats!ratings_post_id_fkey!inner(*, ${AUTHOR})`)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .order('id')
    .range(...pageRange(page))
  if (error) throw error
  return (data as unknown as { score: number; post: Post }[]).map((r) => ({ ...r.post, userScore: r.score }))
}

export async function getPost(id: string): Promise<PostDetail | null> {
  if (!UUID.test(id)) return null
  const { data, error } = await supabase
    .from('posts_with_stats')
    .select(`*, ${AUTHOR}, post_artists(*, artist:artists(*))`)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const { post_artists, ...post } = data as unknown as Post & { post_artists: CastLink[] }
  return { ...post, artists: toCast(post_artists) }
}

export interface PostInput {
  id?: string
  title: string
  type: PostType
  genres: string[]
  release_year: number
  /** 1 to 12. */
  release_month: number | null
  /** Only with a month. */
  release_day: number | null
  /** The status picked before it followed the dates. Sent back as it was, so it never counts as a change. */
  oldStatus: ReleaseStatus | null
  /** Series only. YYYY-MM-DD, on or after the release date. */
  end_date: string | null
  /** Series only. */
  episodes: number | null
  content: string
  poster_url: string | null
  artistIds: string[]
  /** In the order of artistIds. Null when nobody's part was changed from the usual one. */
  artistParts: StoredPart[] | null
  /** In the order of artistIds, '' for none. Null when nobody has one, before or after. */
  artistCharacters: string[] | null
}

/** Until the all_genres step of supabase/setup.sql has been run, the database still takes 6 genres at most. */
const genresError = (error: { message: string }, input: PostInput) =>
  input.genres.length > 6 && error.message.includes('genres')
    ? new Error("More than 6 genres can't be saved yet. An admin has to run supabase/update.sql in Supabase first.")
    : error

/** With a visibility, also sets who can see it. Admins only. */
export async function savePost(input: PostInput, visibility?: Visibility) {
  const post = {
    p_id: input.id ?? null,
    p_title: input.title,
    p_type: input.type,
    p_genres: input.genres,
    p_release_year: input.release_year,
    p_content: input.content,
    p_poster_url: input.poster_url,
    p_artist_ids: input.artistIds,
    ...(input.artistParts && { p_artist_parts: input.artistParts }),
    ...(input.artistCharacters && { p_artist_characters: input.artistCharacters }),
    // Left out when blank, which the database stores as "unknown".
    ...(input.episodes !== null && { p_episodes: input.episodes }),
    ...(input.release_month !== null && { p_release_month: input.release_month }),
    ...(input.release_day !== null && { p_release_day: input.release_day }),
    ...(input.oldStatus && { p_release_status: input.oldStatus }),
    ...(input.end_date && { p_end_date: input.end_date }),
  }
  const { data, error } = await (visibility
    ? supabase.rpc('save_post_as', { p_post: post, p_visibility: visibility })
    : supabase.rpc('save_post', post))
  if (error?.code === 'PGRST202' && visibility) throw new Error(NOT_READY)
  if (error) throw genresError(error, input)
  return data as string
}

/** Sets or clears a post's link. Blank clears it. The poster or an admin only. */
export async function setPostLink(id: string, url: string) {
  const { error } = await supabase.rpc('set_post_link', { p_id: id, p_url: url.trim() })
  if (error?.code === 'PGRST202')
    throw new Error("The post was saved, but links can't be saved yet. Run supabase/update.sql in Supabase first.")
  if (error) throw error
}

export async function deletePost(post: Pick<Post, 'id' | 'poster_url'>) {
  const { error } = await supabase.from('posts').delete().eq('id', post.id)
  if (error) throw error
  await removeImage(post.poster_url)
}

// ---- Change requests ------------------------------------------------------

export async function submitEdit(postId: string, input: PostInput, note: string) {
  const { error } = await supabase.rpc('submit_post_edit', {
    p_post_id: postId,
    p_title: input.title,
    p_type: input.type,
    p_genres: input.genres,
    p_release_year: input.release_year,
    p_content: input.content,
    p_poster_url: input.poster_url,
    p_artist_ids: input.artistIds,
    ...(input.artistParts && { p_artist_parts: input.artistParts }),
    ...(input.artistCharacters && { p_artist_characters: input.artistCharacters }),
    p_note: note,
    p_episodes: input.episodes,
    ...(input.release_month !== null && { p_release_month: input.release_month }),
    ...(input.release_day !== null && { p_release_day: input.release_day }),
    ...(input.oldStatus && { p_release_status: input.oldStatus }),
    ...(input.end_date && { p_end_date: input.end_date }),
  })
  if (error) throw genresError(error, input)
}

/** 'review': waiting requests this person can answer. 'sent': every request they made. */
export type EditTab = 'review' | 'sent'

/** Requests on posts. Only admins have any to review. */
export async function listEdits(userId: string, tab: EditTab, page: number): Promise<PostEdit[]> {
  const base = supabase
    .from('post_edits')
    .select(
      'id, changes, note, status, created_at, author:profiles!post_edits_user_id_fkey(id, username, avatar_url), ' +
        'post:posts!post_edits_post_id_fkey!inner(*, post_artists(*, artist:artists(*)))',
    )
  const { data, error } = await (tab === 'sent' ? base.eq('user_id', userId) : base.eq('status', 'pending'))
    .order('created_at', { ascending: false })
    .order('id')
    .range(...pageRange(page))
  if (error) throw error
  const rows = data as unknown as (Omit<PostEdit, 'artists' | 'post'> & {
    post: Omit<PostEdit['post'], 'artists'> & { post_artists: CastLink[] }
  })[]

  const ids = [...new Set(rows.flatMap((r) => r.changes.artist_ids ?? []))]
  let suggested: Artist[] = []
  if (ids.length) {
    const found = await supabase.from('artists').select('*').in('id', ids)
    if (found.error) throw found.error
    suggested = found.data as Artist[]
  }
  return rows.map((r) => ({
    ...r,
    post: { ...r.post, artists: toCast(r.post.post_artists) },
    artists: toCast(
      suggested
        .filter((artist) => r.changes.artist_ids?.includes(artist.id))
        .map((artist) => {
          const i = r.changes.artist_ids!.indexOf(artist.id)
          // A request sent before characters existed leaves them as they are on the post.
          const now = r.post.post_artists.find((l) => l.artist.id === artist.id)?.character_name
          return {
            artist,
            part: r.changes.artist_parts?.[i],
            character_name: r.changes.artist_characters ? r.changes.artist_characters[i] : now,
          }
        }),
    ),
  }))
}

/** Who has a request waiting on this post. Its publisher and admins see all of them, others only their own. */
export async function listWaitingEdits(postId: string) {
  const { data, error } = await supabase
    .from('post_edits')
    .select('user_id')
    .eq('post_id', postId)
    .eq('status', 'pending')
  if (error) throw error
  return data.map((e) => e.user_id as string)
}

export async function reviewEdit(edit: PostEdit, approve: boolean, userId: string) {
  const review = async (poster: string | null) => {
    const { error } = await supabase.rpc('review_post_edit', {
      p_edit_id: edit.id,
      p_approve: approve,
      p_poster_url: poster,
    })
    if (error) throw error
  }
  const url = edit.changes.poster_url
  if (!approve || url === undefined) return review(null)

  return saveWithImage('posters', userId, await ownCopy(url), edit.post.poster_url, review)
}

/** An uploaded image is copied to the reviewer's folder, so it stays if the member who sent it leaves. */
async function ownCopy(url: string | null): Promise<ImageValue> {
  const stored = storedFile(url)
  if (!stored) return { url: url ?? '', file: null }
  const { data, error } = await supabase.storage.from(stored.bucket).download(stored.path)
  if (error) throw error
  return { url: '', file: new File([data], 'image', { type: data.type }) }
}

export async function withdrawEdit(edit: PostEdit) {
  const { error } = await supabase.rpc('withdraw_post_edit', { p_edit_id: edit.id })
  if (error) throw error
  // Storage rules only let members remove files they uploaded themselves.
  await removeImage(edit.changes.poster_url ?? null)
}

async function everyPage<T>(load: (page: number) => Promise<T[]>) {
  const all: T[] = []
  for (let page = 0; ; page++) {
    const rows = await load(page)
    all.push(...rows)
    if (rows.length < PAGE_SIZE) return all
  }
}

/** Every request waiting for an admin, oldest first, so the newest change to the same thing wins. */
export async function listAllWaiting(kind: 'artists' | 'posts', userId: string) {
  const all: (ArtistEdit | PostEdit)[] =
    kind === 'artists'
      ? await everyPage((page) => listArtistEdits(userId, 'review', page))
      : await everyPage((page) => listEdits(userId, 'review', page))
  return all.reverse()
}

/** How many requests are waiting for an admin. */
export async function countWaiting() {
  const count = async (table: 'artist_edits' | 'post_edits') => {
    const { count, error } = await supabase
      .from(table)
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
    if (error) throw error
    return count ?? 0
  }
  const [artists, posts] = await Promise.all([count('artist_edits'), count('post_edits')])
  return { artists, posts }
}

/** Requests on artists. Only admins have any to review. */
export async function listArtistEdits(userId: string, tab: EditTab, page: number) {
  const base = supabase
    .from('artist_edits')
    .select(
      'id, changes, note, status, created_at, ' +
        'author:profiles!artist_edits_user_id_fkey(id, username, avatar_url), artist:artists(*)',
    )
  const { data, error } = await (tab === 'sent' ? base.eq('user_id', userId) : base.eq('status', 'pending'))
    .order('created_at', { ascending: false })
    .order('id')
    .range(...pageRange(page))
  if (error) throw error
  return data as unknown as ArtistEdit[]
}

/** Who has a request waiting on this artist. Admins see all of them, others only their own. */
export async function listWaitingArtistEdits(artistId: string) {
  const { data, error } = await supabase
    .from('artist_edits')
    .select('user_id')
    .eq('artist_id', artistId)
    .eq('status', 'pending')
  if (error) throw error
  return data.map((e) => e.user_id as string)
}

export async function submitArtistEdit(artistId: string, input: ArtistInput, note: string) {
  const { error } = await supabase.rpc('submit_artist_edit', { p_artist_id: artistId, p_changes: input, p_note: note })
  if (error) throw rolesError(error)
}

export async function reviewArtistEdit(edit: ArtistEdit, approve: boolean, userId: string) {
  const review = async (photo: string | null) => {
    const { error } = await supabase.rpc('review_artist_edit', {
      p_edit_id: edit.id,
      p_approve: approve,
      p_photo_url: photo,
    })
    if (error) throw error
  }
  const url = edit.changes.photo_url
  if (!approve || url === undefined) return review(null)
  return saveWithImage('artist-photos', userId, await ownCopy(url), edit.artist.photo_url, review)
}

export async function withdrawArtistEdit(edit: ArtistEdit) {
  const { error } = await supabase.rpc('withdraw_artist_edit', { p_edit_id: edit.id })
  if (error) throw error
  await removeImage(edit.changes.photo_url ?? null)
}

// ---- Favorites and watchlist ----------------------------------------------
// Private: row level security only returns the signed-in member's own rows.

export async function getMyLists(postId: string, userId: string) {
  const [favorite, watch] = await Promise.all([
    supabase.from('favorites').select('post_id').eq('post_id', postId).eq('user_id', userId).maybeSingle(),
    supabase.from('watchlist').select('status').eq('post_id', postId).eq('user_id', userId).maybeSingle(),
  ])
  if (favorite.error) throw favorite.error
  if (watch.error) throw watch.error
  return { favorite: favorite.data !== null, status: (watch.data?.status as WatchStatus | undefined) ?? null }
}

export async function setFavorite(postId: string, userId: string, on: boolean) {
  const { error } = on
    ? await supabase.from('favorites').insert({ user_id: userId, post_id: postId })
    : await supabase.from('favorites').delete().eq('user_id', userId).eq('post_id', postId)
  if (error && error.code !== '23505') throw error // 23505: already a favorite, from another tab
}

/** null takes the post off the watchlist. */
export async function setWatchStatus(postId: string, userId: string, status: WatchStatus | null) {
  const { error } = status
    ? await supabase
        .from('watchlist')
        .upsert({ user_id: userId, post_id: postId, status }, { onConflict: 'user_id,post_id' })
    : await supabase.from('watchlist').delete().eq('user_id', userId).eq('post_id', postId)
  if (error) throw error
}

export async function listFavorites(userId: string, page: number): Promise<Post[]> {
  const { data, error } = await supabase
    .from('favorites')
    .select(`post:posts_with_stats!favorites_post_id_fkey!inner(*, ${AUTHOR})`)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .order('post_id')
    .range(...pageRange(page))
  if (error) throw error
  return (data as unknown as { post: Post }[]).map((f) => f.post)
}

export async function listWatchlist(userId: string, status: WatchStatus | null, page: number): Promise<WatchlistPost[]> {
  let query = supabase
    .from('watchlist')
    .select(`status, post:posts_with_stats!watchlist_post_id_fkey!inner(*, ${AUTHOR})`)
    .eq('user_id', userId)
  if (status) query = query.eq('status', status)
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .order('post_id')
    .range(...pageRange(page))
  if (error) throw error
  return (data as unknown as { status: WatchStatus; post: Post }[]).map((w) => ({ ...w.post, watchStatus: w.status }))
}

// ---- Ratings --------------------------------------------------------------

export async function getMyRating(postId: string, userId: string) {
  const { data, error } = await supabase
    .from('ratings')
    .select('score')
    .eq('post_id', postId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return (data?.score as number | undefined) ?? null
}

/** Sets, changes, or (with null) removes the user's single rating for a post. */
export async function setMyRating(postId: string, userId: string, score: number | null) {
  const { error } =
    score === null
      ? await supabase.from('ratings').delete().eq('post_id', postId).eq('user_id', userId)
      : await supabase
          .from('ratings')
          .upsert({ post_id: postId, user_id: userId, score }, { onConflict: 'post_id,user_id' })
  if (error) throw error
}

// ---- Comments -------------------------------------------------------------

export async function listComments({ kind, id }: CommentTarget) {
  const { data, error } = await supabase
    .from('comments')
    .select(COMMENT)
    .eq(`${kind}_id`, id)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as unknown as Comment[]
}

export async function addComment({ kind, id }: CommentTarget, userId: string, body: string) {
  const { error } = await supabase.from('comments').insert({ [`${kind}_id`]: id, user_id: userId, body })
  if (error) throw error
}

export async function updateComment(id: string, body: string) {
  const { error } = await supabase.from('comments').update({ body }).eq('id', id)
  if (error) throw error
}

export async function deleteComment(id: string) {
  const { error } = await supabase.from('comments').delete().eq('id', id)
  if (error) throw error
}

/** Live updates for one thread. Returns an unsubscribe function. */
export function watchComments({ kind, id }: CommentTarget, onChange: () => void, onDelete: (id: string) => void) {
  const filter = `${kind}_id=eq.${id}`
  const channel = supabase
    .channel(`comments:${id}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'comments', filter }, onChange)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'comments', filter }, onChange)
    // Supabase cannot filter deletes: the event only carries the primary key.
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'comments' }, (e) =>
      onDelete((e.old as { id: string }).id),
    )
    .subscribe()
  return () => void supabase.removeChannel(channel)
}

// ---- Fan meets and events -------------------------------------------------

const EVENT = '*, author:profiles!events_user_id_fkey(id, username, avatar_url), event_artists(artist:artists(*))'
type EventRow = Omit<Event, 'artists'> & { event_artists: CastLink[] }
const toEvent = ({ event_artists, ...event }: EventRow): Event => ({ ...event, artists: toCast(event_artists) })

export interface EventFilters {
  search: string
  when: 'upcoming' | 'past'
  country: string | null
  month: number | null
  year: number | null
}

/** An event is upcoming until its day is over. The nearest comes first. */
export async function listEvents({ search, when, country, month, year }: EventFilters, page: number) {
  const upcoming = when === 'upcoming'
  let query = supabase.from('events').select(EVENT)
  if (await hideWaiting()) query = query.eq('review', 'approved')
  query = upcoming ? query.gte('event_date', today()) : query.lt('event_date', today())
  if (search) query = query.ilike('name', contains(search))
  if (country) query = query.eq('country', country)
  if (month) query = query.eq('event_month', month)
  if (year) query = query.gte('event_date', `${year}-01-01`).lte('event_date', `${year}-12-31`)
  const { data, error } = await query
    .order('event_date', { ascending: upcoming })
    .order('event_time', { ascending: upcoming, nullsFirst: false })
    .order('id')
    .range(...pageRange(page))
  if (error) throw error
  return (data as unknown as EventRow[]).map(toEvent)
}

/** Every event with this artist, latest date first. */
export async function listEventsByArtist(artistId: string, page: number) {
  // Joined a second time to filter, because filtering event_artists would leave the other artists out.
  let query = supabase
    .from('events')
    .select(`${EVENT}, link:event_artists!inner(artist_id)`)
    .eq('link.artist_id', artistId)
  if (await hideWaiting()) query = query.eq('review', 'approved')
  const { data, error } = await query
    .order('event_date', { ascending: false })
    .order('id')
    .range(...pageRange(page))
  if (error) throw error
  return (data as unknown as EventRow[]).map(toEvent)
}

/** The countries and years that have events, for the filters. */
export async function listEventOptions() {
  const { data, error } = await supabase.from('events').select('country, event_date')
  if (error) throw error
  return {
    countries: [...new Set(data.map((e) => e.country as string | null))].filter((c) => c !== null).sort(),
    years: [...new Set(data.map((e) => Number(e.event_date.slice(0, 4))))].sort((a, b) => b - a),
  }
}

export async function getEvent(id: string): Promise<Event | null> {
  if (!UUID.test(id)) return null
  const { data, error } = await supabase.from('events').select(EVENT).eq('id', id).maybeSingle()
  if (error) throw error
  return data && toEvent(data as unknown as EventRow)
}

export type EventInput = Pick<Event, 'name' | 'event_date' | 'event_time' | 'location' | 'country' | 'poster_url'> & {
  id?: string
  artistIds: string[]
  /** null leaves them as they are, which also works before the event_extras step of supabase/setup.sql has been run. */
  extra:
    | (Pick<Event, 'gates_time' | 'timezone' | 'ticket_url' | 'notes'> & {
        /** Left out leaves them as they are, which also works before the event_packages step has been run. */
        packages?: EventPackage[]
        stage_url?: string | null
      })
    | null
  /** '' for none. null leaves it out, which also works before the event_map step of supabase/setup.sql has been run. */
  map_url: string | null
}

let packagesReady = false
let packageImagesReady = false
export async function saveEvent(input: EventInput) {
  // An older database would quietly drop them.
  if (!packagesReady && (input.extra?.packages?.length || input.extra?.stage_url)) {
    packagesReady = !(await supabase.from('events').select('packages').limit(1)).error
    if (!packagesReady) {
      throw new Error("Ticket packages and the stage setup can't be saved yet. Run supabase/update.sql in Supabase first.")
    }
  }
  const { data, error } = await supabase.rpc('save_event', {
    p_id: input.id ?? null,
    p_name: input.name,
    p_date: input.event_date,
    p_time: input.event_time,
    p_location: input.location,
    p_country: input.country,
    p_poster_url: input.poster_url,
    p_artist_ids: input.artistIds,
    ...(input.extra && { p_extra: input.extra }),
    ...(input.map_url !== null && { p_map_url: input.map_url }),
  })
  if (error) throw error
  // A database from before package pictures keeps the rest of the package and quietly drops the picture.
  if (!packageImagesReady && input.extra?.packages?.some((p) => p.image)) {
    const saved = await supabase.from('events').select('packages').eq('id', data).single()
    packageImagesReady = !!(saved.data?.packages as EventPackage[] | undefined)?.some((p) => p.image)
    if (!packageImagesReady) {
      throw new Error("The event was saved, but not the package pictures. Run supabase/update.sql in Supabase, then save again.")
    }
  }
  return data as string
}

export async function deleteEvent(id: string) {
  const { error } = await supabase.from('events').delete().eq('id', id)
  if (error) throw error
}

// Saved events are private: row level security only returns the signed-in member's own rows.

export async function isEventSaved(eventId: string, userId: string) {
  const { data, error } = await supabase
    .from('saved_events')
    .select('event_id')
    .eq('event_id', eventId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data !== null
}

export async function setEventSaved(eventId: string, userId: string, on: boolean) {
  const { error } = on
    ? await supabase.from('saved_events').insert({ user_id: userId, event_id: eventId })
    : await supabase.from('saved_events').delete().eq('user_id', userId).eq('event_id', eventId)
  if (error && error.code !== '23505') throw error // 23505: already saved, from another tab
}

/** The last one saved comes first. */
export async function listSavedEvents(userId: string, page: number): Promise<Event[]> {
  const { data, error } = await supabase
    .from('saved_events')
    .select(`event:events!inner(${EVENT})`)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .order('event_id')
    .range(...pageRange(page))
  if (error) throw error
  return (data as unknown as { event: EventRow }[]).map((s) => toEvent(s.event))
}

// ---- Artists --------------------------------------------------------------

let rolesReady = true

/** `all` includes artists that are still waiting, so the member who added one can pick it. */
export async function listArtists(search: string, role: ArtistRole | null, page: number) {
  let query = supabase.from('artists').select('*')
  if (await hideWaiting()) query = query.eq('review', 'approved')
  if (search) query = query.ilike('name', contains(search))
  if (role) query = rolesReady ? query.or(`role.eq.${role},other_roles.cs.{${role}}`) : query.eq('role', role)
  const { data, error } = await query
    .order('name')
    .order('id')
    .range(...pageRange(page))
  // Before the multiple_roles step has been run, only the main role can be searched.
  if (rolesReady && role && error?.message.includes('other_roles')) {
    rolesReady = false
    return listArtists(search, role, page)
  }
  if (error) throw error
  return data as Artist[]
}

export async function getArtist(id: string) {
  if (!UUID.test(id)) return null
  const { data, error } = await supabase.from('artists').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data as Artist | null
}

export type ArtistInput = Pick<
  Artist,
  'name' | 'role' | 'other_roles' | 'photo_url' | 'bio' | 'native_name' | 'birthday' | 'death_date' | 'gender' | 'nationality' | Social
>

/** More than one role, or the date an artist died, can't be saved until their steps have been run. */
const rolesError = (error: { message: string }) =>
  error.message.includes('other_roles')
    ? new Error("More than one role can't be saved yet. Run supabase/update.sql in Supabase first.")
    : error.message.includes('death_date')
      ? new Error("The date an artist died can't be saved yet. Run supabase/update.sql in Supabase first.")
      : error

export async function createArtist(input: ArtistInput, userId: string) {
  const { data, error } = await supabase
    .from('artists')
    .insert({ ...input, created_by: userId })
    .select()
    .single()
  if (error) throw rolesError(error)
  return data as Artist
}

export async function updateArtist(id: string, input: ArtistInput) {
  const { data, error } = await supabase.from('artists').update(input).eq('id', id).select().maybeSingle()
  if (error) throw rolesError(error)
  if (!data) throw new Error("This artist can't be edited. It may have been removed.")
  return data as Artist
}

// ---- Profiles -------------------------------------------------------------

export async function getProfile(id: string) {
  if (!UUID.test(id)) return null
  const { data, error } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data as Profile | null
}

export async function updateProfile(id: string, input: Partial<Pick<Profile, 'username' | 'avatar_url' | 'bio'>>) {
  const { error } = await supabase.from('profiles').update(input).eq('id', id)
  if (error) throw error
}

export async function isUsernameTaken(username: string) {
  const { count, error } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .ilike('username', username.replace(/_/g, '\\_'))
  if (error) throw error
  return (count ?? 0) > 0
}

/** Other members whose username contains the term. */
export async function searchMembers(term: string, myId: string) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, username, avatar_url')
    .ilike('username', contains(term))
    .neq('id', myId)
    .order('username')
    .limit(20)
  if (error) throw error
  return data as Author[]
}

// ---- Images ---------------------------------------------------------------

export type Bucket = 'posters' | 'avatars' | 'artist-photos'

export const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

async function uploadImage(bucket: Bucket, userId: string, file: File) {
  const path = `${userId}/${crypto.randomUUID()}.${IMAGE_TYPES[file.type]}`
  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, file, { contentType: file.type, cacheControl: '31536000' })
  if (error) throw error
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
}

/** Where an image lives in our storage, or null for a link to another site. */
function storedFile(url: string | null) {
  const marker = '/storage/v1/object/public/'
  const base = supabase.storage.from('posters').getPublicUrl('').data.publicUrl.split(marker)[0]
  if (!url?.startsWith(base + marker)) return null
  const [bucket, ...path] = url.slice((base + marker).length).split('/')
  return { bucket, path: path.join('/') }
}

/** Best effort: a leftover file should never block the action that replaced it. */
async function removeImage(url: string | null) {
  const file = storedFile(url)
  if (!file) return
  await supabase.storage
    .from(file.bucket)
    .remove([file.path])
    .catch(() => undefined)
}

/** What an image field holds: a link, or a local file that still needs uploading. */
export interface ImageValue {
  url: string
  file: File | null
}

/**
 * Uploads the chosen image (if any), runs `save` with its final URL, then removes
 * whichever file is no longer used: the old one on success, the new one on failure.
 */
export async function saveWithImage<T>(
  bucket: Bucket,
  userId: string,
  image: ImageValue,
  previousUrl: string | null,
  save: (url: string | null) => Promise<T>,
) {
  const url = image.file ? await uploadImage(bucket, userId, image.file) : image.url.trim() || null
  try {
    const result = await save(url)
    if (previousUrl !== url) await removeImage(previousUrl)
    return result
  } catch (error) {
    if (image.file) await removeImage(url)
    throw error
  }
}

// ---- Reports and admin ----------------------------------------------------
// Every admin_* function checks the caller's role again in the database.

async function rpc<T>(name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw error
  return data as T
}

const pageArgs = (page: number) => ({ p_limit: PAGE_SIZE, p_offset: page * PAGE_SIZE })

export const getMyAdminRole = () => rpc<AdminRole | null>('my_admin_role')

export async function getMyModeration(userId: string) {
  const { data, error } = await supabase
    .from('account_moderation')
    .select('locked, banned, reason')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data as Moderation | null
}

export function watchMyModeration(userId: string, onChange: () => void) {
  const channel = supabase
    .channel(`moderation:${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'account_moderation', filter: `user_id=eq.${userId}` },
      onChange,
    )
    .subscribe()
  return () => void supabase.removeChannel(channel)
}

export const submitReport = (target: ReportTarget, id: string, reason: string, details: string) =>
  rpc<void>('submit_report', { p_target_type: target, p_target_id: id, p_reason: reason, p_details: details })

export async function listReports(open: boolean, page: number) {
  const reports = await rpc<Report[]>('admin_list_reports', { p_open: open, ...pageArgs(page) })
  // A reported comment without a post is on an event.
  const ids = reports.flatMap((r) => (r.comment_id && !r.post_id ? [r.comment_id] : []))
  if (!ids.length) return reports
  const { data, error } = await supabase.from('comments').select('id, event_id').in('id', ids)
  if (error) throw error
  return reports.map((r) => ({ ...r, event_id: data.find((c) => c.id === r.comment_id)?.event_id ?? null }))
}

export async function resolveReport(report: Report, action: ReportAction) {
  await rpc<void>('admin_resolve_report', { p_report_id: report.id, p_action: action })
  if (action === 'content_removed' && report.target_type === 'post') await removeImage(report.poster_url)
}

export const listAccounts = (search: string, filter: AccountFilter, page: number) =>
  rpc<Account[]>('admin_list_accounts', { p_search: search, p_filter: filter, ...pageArgs(page) })

/** Super admin and admins together. 100 is the most the database returns at once. */
export const listAdmins = (search: string) =>
  rpc<Account[]>('admin_list_accounts', { p_search: search, p_filter: 'admins', p_limit: 100, p_offset: 0 })

export const moderateAccount = (userId: string, action: ModerationAction, reason = '') =>
  rpc<void>('admin_moderate_account', { p_user_id: userId, p_action: action, p_reason: reason })

export const setAdmin = (userId: string, on: boolean) => rpc<void>('admin_set_admin', { p_user_id: userId, p_on: on })

export const resetUsernameChanges = (userId: string) => rpc<void>('admin_reset_username_changes', { p_user_id: userId })

/** How many times each account has changed its username, by id. Empty until the username_changes step of supabase/setup.sql has been run. */
export async function listUsernameChanges(ids: string[]): Promise<Record<string, number>> {
  if (!ids.length) return {}
  const { data, error } = await supabase.from('profiles').select('id, username_changes').in('id', ids)
  if (error?.code === '42703') return {}
  if (error) throw error
  return Object.fromEntries((data as { id: string; username_changes: number }[]).map((p) => [p.id, p.username_changes]))
}

export const deleteAccount = (userId: string) => rpc<void>('admin_delete_account', { p_user_id: userId })

export async function deleteArtist(artist: Pick<Artist, 'id' | 'photo_url'>) {
  const { error } = await supabase.from('artists').delete().eq('id', artist.id)
  if (error) throw error
  await removeImage(artist.photo_url)
}

// ---- Account settings -----------------------------------------------------

export async function getAccountDetails(userId: string): Promise<AccountDetails> {
  const { data, error } = await supabase
    .from('account_details')
    .select('first_name, middle_name, last_name')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data ?? { first_name: '', middle_name: '', last_name: '' }
}

export async function saveAccountDetails(userId: string, details: AccountDetails) {
  const { error } = await supabase.from('account_details').upsert({ user_id: userId, ...details })
  if (error) throw error
}

/** Confirmed addresses other than the login email. */
export async function listExtraEmails(userId: string) {
  const { data, error } = await supabase.from('account_emails').select('email').eq('user_id', userId).order('added_at')
  if (error) throw error
  return (data as { email: string }[]).map((row) => row.email)
}

export async function deleteExtraEmail(userId: string, email: string) {
  const { error } = await supabase.from('account_emails').delete().eq('user_id', userId).eq('email', email)
  if (error) throw error
}

const WRONG_PASSWORD = 'That password is incorrect.'

export async function setLoginEmail(email: string, password: string) {
  if (!(await rpc<boolean>('set_login_email', { p_email: email, p_password: password })))
    throw new Error(WRONG_PASSWORD)
  // The saved session still names the old address.
  await supabase.auth.refreshSession()
}

/** current is null for an account made with Google, which has no password to check. */
export async function changePassword(email: string, current: string | null, next: string) {
  if (current !== null) {
    const { error: wrong } = await supabase.auth.signInWithPassword({ email, password: current })
    if (wrong) throw wrong.code === 'invalid_credentials' ? new Error(WRONG_PASSWORD) : wrong
  }
  const { error } = await supabase.auth.updateUser({ password: next })
  if (error) throw error
  await supabase.auth.signOut({ scope: 'others' })
}

/** The database checks the password, so this can't be skipped from the browser. Sign out afterwards. */
export async function deleteMyAccount(userId: string, password: string) {
  const files = await listMyFiles(userId)
  if (!(await rpc<boolean>('delete_my_account', { p_password: password }))) throw new Error(WRONG_PASSWORD)
  // Best effort, while this browser's token still works. The account is already gone.
  await Promise.allSettled(
    Object.entries(files).map(([bucket, paths]) => paths.length && supabase.storage.from(bucket).remove(paths)),
  )
}

async function listMyFiles(userId: string) {
  const files: Record<string, string[]> = {}
  // Artist photos stay: they belong to the shared directory.
  for (const bucket of ['posters', 'avatars']) {
    const { data } = await supabase.storage.from(bucket).list(userId, { limit: 1000 })
    files[bucket] = (data ?? []).map((file) => `${userId}/${file.name}`)
  }
  // Published posts stay on the site, so their posters do too.
  const { data: kept } = await supabase.from('posts').select('poster_url').eq('user_id', userId).eq('review', 'approved')
  const keptUrls = ((kept ?? []) as { poster_url: string | null }[]).map((p) => p.poster_url ?? '')
  files.posters = files.posters.filter((path) => !keptUrls.some((url) => url.endsWith(path)))
  const { data } = await supabase
    .from('messages')
    .select('image_path')
    .eq('sender_id', userId)
    .not('image_path', 'is', null)
  files[CHAT_BUCKET] = ((data ?? []) as { image_path: string }[]).map((m) => m.image_path)
  return files
}

// ---- Notifications --------------------------------------------------------

export async function getNotificationPreferences(userId: string): Promise<NotificationPreferences> {
  const { data, error } = await supabase
    .from('notification_preferences')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data ?? { comments: true, ratings: true, messages: true, edits: true }
}

export async function saveNotificationPreferences(userId: string, prefs: Partial<NotificationPreferences>) {
  const { error } = await supabase.from('notification_preferences').upsert({ user_id: userId, ...prefs })
  if (error) throw error
}

export async function listNotifications() {
  const { data, error } = await supabase
    .from('notifications')
    .select(
      '*, actor:profiles!notifications_actor_id_fkey(id, username, avatar_url), post:posts(title)',
    )
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) throw error
  return data as unknown as Notification[]
}

/** One notification, or all of them. */
export async function markNotificationsRead(userId: string, id?: string) {
  let query = supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('read_at', null)
  if (id) query = query.eq('id', id)
  const { error } = await query
  if (error) throw error
}

// ---- Chats ----------------------------------------------------------------

const CHAT_BUCKET = 'chat-images'

export const listConversations = () => rpc<Conversation[]>('my_conversations')

export const startConversation = (userId: string) => rpc<string>('start_conversation', { p_user_id: userId })

export const updateConversation = (id: string, action: 'read' | 'archive' | 'unarchive' | 'delete') =>
  rpc<void>('update_conversation', { p_id: id, p_action: action })

/** The newest messages, returned oldest first. */
export async function listMessages(conversationId: string, clearedAt: string | null, limit: number) {
  let query = supabase.from('messages').select('*').eq('conversation_id', conversationId)
  if (clearedAt) query = query.gt('created_at', clearedAt)
  const { data, error } = await query.order('created_at', { ascending: false }).order('id').limit(limit)
  if (error) throw error
  return (data as Message[]).reverse()
}

export async function sendMessage(
  message: Pick<Message, 'id' | 'conversation_id' | 'sender_id' | 'body'>,
  photo: File | null,
) {
  let image_path: string | null = null
  if (photo) {
    image_path = `${message.sender_id}/${message.conversation_id}/${crypto.randomUUID()}.${IMAGE_TYPES[photo.type]}`
    const { error } = await supabase.storage.from(CHAT_BUCKET).upload(image_path, photo, { contentType: photo.type })
    if (error) throw error
  }
  const { error } = await supabase.from('messages').insert({ ...message, image_path })
  // 23505: a retry of a message that did arrive the first time.
  if (error && error.code !== '23505') throw error
}

/** Chat photos are private, so each one is opened with a link that expires. */
export async function getChatPhotoUrl(path: string) {
  const { data, error } = await supabase.storage.from(CHAT_BUCKET).createSignedUrl(path, 3600)
  if (error) throw error
  return data.signedUrl
}

/** Live messages and notifications. Row level security limits both to the signed-in member. */
export function watchInbox(userId: string, onMessage: (message: Message) => void, onNotification: () => void) {
  const channel = supabase
    .channel(`inbox:${userId}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (e) =>
      onMessage(e.new as Message),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      onNotification,
    )
    .subscribe()
  return () => void supabase.removeChannel(channel)
}

// ---- Live updates ---------------------------------------------------------

/**
 * Calls back with the table name whenever anyone changes it, and with null after a dropped
 * connection returns, because changes made in between were missed.
 */
export function watchTables(name: string, tables: string[], onChange: (table: string | null) => void) {
  let connected = false
  const channel = supabase.channel(name)
  for (const table of tables) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => onChange(table))
  }
  channel.subscribe((status) => {
    if (status !== 'SUBSCRIBED') return
    if (connected) onChange(null)
    connected = true
  })
  return () => void supabase.removeChannel(channel)
}
