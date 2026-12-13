export type PostType = 'Movie' | 'Series'
export type ArtistRole = 'Actor' | 'Director' | 'Writer' | 'Creator'

export interface Profile {
  id: string
  username: string
  avatar_url: string | null
  bio: string | null
  created_at: string
}

export type Author = Pick<Profile, 'id' | 'username' | 'avatar_url'>

export interface Artist {
  id: string
  name: string
  role: ArtistRole
  photo_url: string | null
  bio: string | null
  created_by: string | null
  created_at: string
}

/** A row of the posts_with_stats view, joined with its author. */
export interface Post {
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
  author: Author
}

export interface PostDetail extends Post {
  artists: Artist[]
}

export interface RatedPost extends Post {
  /** The score given by the profile being viewed, not the community average. */
  userScore: number
}

export interface Comment {
  id: string
  post_id: string
  user_id: string
  body: string
  created_at: string
  author: Author
}
