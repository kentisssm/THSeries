export type PostType = 'Movie' | 'Series'
/** Where a series is in its run. */
export type ReleaseStatus = 'Upcoming' | 'Ongoing' | 'Completed'
/** What members add is pending until an admin answers. Everyone sees what is approved. */
export type Review = 'pending' | 'approved' | 'rejected'

export type ArtistRole = 'Actor' | 'Actress' | 'Director' | 'Writer' | 'Creator' | 'Mascot'

export type Gender = 'Male' | 'Female' | 'Non-binary' | 'Other'

export interface Profile {
  id: string
  username: string
  avatar_url: string | null
  bio: string | null
  created_at: string
  /** 0 to 2. Missing until the username_changes step of supabase/setup.sql has been run. */
  username_changes?: number
}

export type Author = Pick<Profile, 'id' | 'username' | 'avatar_url'>

export type Social = 'instagram' | 'tiktok' | 'x'

export interface Artist {
  /** Missing until the approvals step of supabase/setup.sql has been run. */
  review?: Review
  id: string
  name: string
  /** The main role: the cast of a title follows it. */
  role: ArtistRole
  /** Their other roles. Missing until the multiple_roles step of supabase/setup.sql has been run. */
  other_roles?: ArtistRole[]
  photo_url: string | null
  bio: string | null
  // Null when unknown, missing until the artist_details step of supabase/setup.sql has been run.
  native_name?: string | null
  /** YYYY-MM-DD */
  birthday?: string | null
  /** YYYY-MM-DD, for artists who have died. Missing until the death_date step of supabase/setup.sql has been run. */
  death_date?: string | null
  gender?: Gender | null
  nationality?: string | null
  // Usernames without the @. Missing until the artist_socials step of supabase/setup.sql has been run.
  instagram?: string | null
  tiktok?: string | null
  x?: string | null
  created_by: string | null
  created_at: string
}

/** A series on a day of the weekly schedule. 1 is Monday, 7 is Sunday. */
export interface ScheduledPost {
  weekday: number
  post: Post
}

type MinorPart = 'Support Role' | 'Guest Role' | 'Cameo'
/** What someone did in a title, as the site shows it. */
export type CastPart = Exclude<ArtistRole, 'Actor' | 'Actress'> | 'Main Role' | MinorPart
/** The same, as the database keeps it: a main role is saved as Actor or Actress. */
export type StoredPart = ArtistRole | MinorPart

/** An artist on a post, with what they did in it. */
export interface CastMember extends Artist {
  part: CastPart
  /** Who they play. Empty when not given, or when the part has no character. */
  character: string
}

/** A fan meet or event. */
export interface Event {
  /** Missing until the approvals step of supabase/setup.sql has been run. */
  review?: Review
  id: string
  user_id: string
  name: string
  /** YYYY-MM-DD, on the calendar at the venue. */
  event_date: string
  /** When the show starts. HH:MM:SS, on the clock at the venue. Null when not announced. */
  event_time: string | null
  // Missing until the event_extras step of supabase/setup.sql has been run, and so are comments on events and saved events.
  /** When the doors open. HH:MM:SS, like event_time. */
  gates_time?: string | null
  /** Such as Asia/Manila. Null: go by the country. */
  timezone?: string | null
  ticket_url?: string | null
  /** Venue rules, dress code, hashtags. */
  notes?: string | null
  /** The exact place on a map. Missing until the event_map step of supabase/setup.sql has been run. */
  map_url?: string | null
  // Missing until the event_packages step of supabase/setup.sql has been run.
  /** In the order of PACKAGE_TIERS, only the ones with a price or perks. */
  packages?: EventPackage[]
  /** A picture of the stage and the seats. */
  stage_url?: string | null
  location: string
  /** Null on events added before countries were. */
  country: string | null
  poster_url: string | null
  created_at: string
  author: Author
  artists: CastMember[]
}

export type PackageTier = 'Wish Package' | 'VIP' | 'Patron' | 'Gen Ad' | 'Watch Only'

/** A ticket package of an event. */
export interface EventPackage {
  tier: PackageTier
  /** As written, such as PHP 12,500. */
  price: string
  /** One perk a line. */
  perks: string
  /** A link to a picture of the package, or ''. Missing on packages saved before it could be added. */
  image?: string
}

/** public: everywhere. soon: only on Home, under Coming Soon. hidden: only admins see it. */
export type Visibility = 'public' | 'soon' | 'hidden'

/** A row of the posts_with_stats view, joined with its author. */
export interface Post {
  /** Missing until the hidden_posts step of supabase/setup.sql has been run. */
  visibility?: Visibility
  /** Opened by the Open Link button. Missing until the watch_link step of supabase/setup.sql has been run. */
  watch_url?: string | null
  /** Missing until the approvals step of supabase/setup.sql has been run. */
  review?: Review
  id: string
  user_id: string
  title: string
  type: PostType
  genres: string[]
  release_year: number
  content: string
  poster_url: string | null
  created_at: string
  avg_rating: number | null
  rating_count: number
  comment_count: number
  /** Missing until the visits step of supabase/setup.sql has been run. */
  visit_count?: number
  /** Series only. Null when unknown, missing until the edits_and_lists step of supabase/setup.sql has been run. */
  episodes?: number | null
  /** 1 to 12. Null when unknown, missing until the release_month step of supabase/setup.sql has been run. */
  release_month?: number | null
  /** Only with a month. Null when unknown, missing until the release_day step of supabase/setup.sql has been run. */
  release_day?: number | null
  /** No longer shown: see statusOf. Picked by hand before the status followed the dates. */
  release_status?: ReleaseStatus | null
  /** Series only. YYYY-MM-DD. On or after the release date. Missing until the end_date step of supabase/setup.sql has been run. */
  end_date?: string | null
  author: Author
}

export interface PostDetail extends Post {
  artists: CastMember[]
}

export interface RatedPost extends Post {
  /** The score given by the profile being viewed, not the community average. */
  userScore: number
}

export type WatchStatus = 'plan' | 'watching' | 'completed'

/** A title an artist worked on. */
export interface CreditedPost extends Post {
  /** Null when they did what they usually do. */
  part: StoredPart | null
}

/** A post on the signed-in member's watchlist. */
export interface WatchlistPost extends Post {
  watchStatus: WatchStatus
}

/** What a comment is about. */
export type CommentTarget = { kind: 'post' | 'event'; id: string }

export interface Comment {
  id: string
  user_id: string
  body: string
  created_at: string
  author: Author
}

export type AdminRole = 'super_admin' | 'co_admin'

/** The signed-in member's own lock or ban. */
export interface Moderation {
  locked: boolean
  banned: boolean
  reason: string
}

export type ReportTarget = 'post' | 'comment' | 'user'
export type ReportAction = 'dismissed' | 'content_removed' | 'account_banned'

export interface Report {
  id: string
  target_type: ReportTarget
  post_id: string | null
  comment_id: string | null
  /** Set when the comment is on an event. */
  event_id?: string | null
  excerpt: string
  reason: string
  details: string
  status: 'open' | ReportAction
  created_at: string
  resolved_at: string | null
  resolved_by_name: string | null
  reporter_name: string | null
  reported_user_id: string | null
  reported_name: string | null
  reported_is_admin: boolean
  poster_url: string | null
}

export interface Account extends Moderation {
  id: string
  username: string
  avatar_url: string | null
  email: string
  created_at: string
  last_sign_in_at: string | null
  admin_role: AdminRole | null
  post_count: number
  comment_count: number
}

export type AccountFilter = 'all' | 'admins' | 'locked' | 'banned'
export type ModerationAction = 'lock' | 'unlock' | 'ban' | 'unban'

/** Private to the member. Everyone else sees the username. */
export interface AccountDetails {
  first_name: string
  middle_name: string
  last_name: string
}

/** A change a member asked for on an artist. Admins answer it. */
export interface ArtistEdit {
  id: string
  /** Only the fields that differ from the artist. */
  changes: Partial<
    Pick<
      Artist,
      | 'name'
      | 'role'
      | 'other_roles'
      | 'photo_url'
      | 'bio'
      | 'native_name'
      | 'birthday'
      | 'death_date'
      | 'gender'
      | 'nationality'
      | Social
    >
  >
  note: string
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
  author: Author
  artist: Artist
}

/** A change a member asked for on a published post, their own too. Admins answer it. */
export interface PostEdit {
  id: string
  /** Only the fields that differ from the post. */
  changes: Partial<
    Pick<
      Post,
      | 'title'
      | 'type'
      | 'genres'
      | 'release_year'
      | 'release_month'
      | 'release_day'
      | 'release_status'
      | 'end_date'
      | 'episodes'
      | 'content'
      | 'poster_url'
    >
  > & {
    artist_ids?: string[]
    /** In the order of artist_ids. Missing on edits sent before parts existed. */
    artist_parts?: StoredPart[]
    /** In the order of artist_ids, '' for none. Missing on requests sent before characters existed. */
    artist_characters?: string[]
  }
  note: string
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
  author: Author
  post: Pick<
    PostDetail,
    | 'id'
    | 'title'
    | 'type'
    | 'genres'
    | 'release_year'
    | 'release_month'
    | 'release_day'
    | 'release_status'
    | 'end_date'
    | 'episodes'
    | 'content'
    | 'poster_url'
    | 'artists'
  >
  /** The artists in changes.artist_ids. */
  artists: CastMember[]
}

export interface NotificationPreferences {
  comments: boolean
  ratings: boolean
  messages: boolean
  /** Missing until the edits_and_lists step of supabase/setup.sql has been run. */
  edits?: boolean
}

export interface Notification {
  id: string
  kind:
    | 'comment'
    | 'rating'
    | 'message'
    | 'edit_request'
    | 'edit_approved'
    | 'edit_rejected'
    | 'artist_request'
    | 'artist_approved'
    | 'artist_rejected'
    | 'review_request'
    | 'review_approved'
    | 'review_rejected'
  post_id: string | null
  conversation_id: string | null
  /** Missing until the change_requests step of supabase/setup.sql has been run. */
  artist_id?: string | null
  /** Missing until the approvals step of supabase/setup.sql has been run. */
  event_id?: string | null
  /** The comment or message text, the score for a rating, or the name of what was added or changed. */
  excerpt: string
  read_at: string | null
  created_at: string
  actor: Author
  post: { title: string } | null
}

/** A chat as the signed-in member sees it. */
export interface Conversation {
  id: string
  other_id: string
  other_username: string
  other_avatar_url: string | null
  last_message: string
  last_sender_id: string | null
  last_message_at: string | null
  /** Messages up to this time were deleted by this member. */
  cleared_at: string | null
  unread: boolean
  archived: boolean
  /** Empty, or deleted by this member with nothing new since. */
  hidden: boolean
}

export interface Message {
  id: string
  conversation_id: string
  sender_id: string
  body: string
  image_path: string | null
  created_at: string
}
