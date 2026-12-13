import type { ArtistRole, PostType } from './types'

export const POST_TYPES: PostType[] = ['Movie', 'Series']
export const ARTIST_ROLES: ArtistRole[] = ['Actor', 'Director', 'Writer', 'Creator']

export const GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Anime',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Fantasy',
  'Horror',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Thriller',
]

// These mirror the CHECK constraints in the SQL migration.
export const MAX_GENRES = 6
export const MAX_SCORE = 5
export const MIN_YEAR = 1870
export const MAX_YEAR = 2100
export const USERNAME_PATTERN = '[A-Za-z0-9_]{3,24}'
export const USERNAME_HINT = '3–24 letters, numbers or underscores'

export const MIN_PASSWORD = 8

export const PAGE_SIZE = 24

/** Keys match the CHECK constraint on public.reports.reason. */
export const REPORT_REASONS: Record<string, string> = {
  spam: 'Spam or advertising',
  harassment: 'Harassment or bullying',
  hate: 'Hate speech',
  sexual: 'Sexual or graphic content',
  spoilers: 'Unmarked spoilers',
  false_info: 'False information',
  other: 'Something else',
}
