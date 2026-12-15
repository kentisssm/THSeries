import type { ArtistRole, CastPart, Gender, PackageTier, PostType, Social, StoredPart, WatchStatus } from './types'

export const POST_TYPES: PostType[] = ['Movie', 'Series']
export const ARTIST_ROLES: ArtistRole[] = ['Actor', 'Actress', 'Director', 'Writer', 'Creator', 'Mascot']
/** What an artist can do in a title, in the order a post lists them. */
export const CAST_PARTS: CastPart[] = ['Main Role', 'Support Role', 'Guest Role', 'Cameo', 'Director', 'Writer']
/** The parts that play a character. */
export const ACTING_PARTS: CastPart[] = ['Main Role', 'Support Role', 'Guest Role', 'Cameo']
/** A saved part, or an artist's own role, as a title shows it. */
export const shownPart = (part: StoredPart): CastPart => (part === 'Actor' || part === 'Actress' ? 'Main Role' : part)
export const storedPart = (part: CastPart, role: ArtistRole): StoredPart =>
  part !== 'Main Role' ? part : role === 'Actress' ? 'Actress' : 'Actor'

/** The ticket packages an event can list, from the most to the least. */
export const PACKAGE_TIERS: PackageTier[] = ['Wish Package', 'VIP', 'Patron', 'Gen Ad', 'Watch Only']

export const GENDERS: Gender[] = ['Male', 'Female', 'Non-binary', 'Other']

/** The most words in an artist's bio. The database allows 10,000 characters. */
export const BIO_WORDS = 1000

export const SOCIALS: { key: Social; label: string; url: string }[] = [
  { key: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/' },
  { key: 'tiktok', label: 'TikTok', url: 'https://www.tiktok.com/@' },
  { key: 'x', label: 'X', url: 'https://x.com/' },
]

export const WATCH_STATUS: Record<WatchStatus, string> = {
  plan: 'Plan to Watch',
  watching: 'Currently Watching',
  completed: 'Completed',
}

export const GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Anime',
  'Anthology',
  'Body Swap',
  'Boys Love',
  'Campus',
  'Comedy',
  'Coming-of-Age',
  'Crime',
  'Dark Comedy',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'Folklore',
  'Gangster',
  'Ghost',
  'Girls Love',
  'Historical',
  'Horror',
  'Horror Comedy',
  'Idol',
  'Lakorn',
  'Legal',
  'Mafia',
  'Martial Arts',
  'Medical',
  'Melodrama',
  'Music',
  'Musical',
  'Mystery',
  'Occult',
  'Office Romance',
  'Parallel Universe',
  'Period Drama',
  'Political',
  'Psychological',
  'Reality TV',
  'Revenge',
  'Rom-Com',
  'Romance',
  'School',
  'Sci-Fi',
  'Sitcom',
  'Slice of Life',
  'Soap Opera',
  'Sports',
  'Supernatural',
  'Suspense',
  'Teen',
  'Thriller',
  'Time Travel',
  'Variety',
  'Workplace',
  'Youth',
]
/** The short names people know these by, shown and searched next to the full ones. */
export const GENRE_SHORT: Record<string, string> = { 'Boys Love': 'BL', 'Girls Love': 'GL' }

// These mirror the CHECK constraints in the SQL migration.
export const MAX_SCORE = 5
export const MIN_YEAR = 1870
export const MAX_YEAR = 2100
export const MAX_EPISODES = 10000
/** Numbered 1 to 7 in the weekly schedule. */
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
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

/** An artist's roles, the main one first and the rest in the usual order. */
export const rolesOf = (artist: { role: ArtistRole; other_roles?: ArtistRole[] }): ArtistRole[] => [
  artist.role,
  ...ARTIST_ROLES.filter((r) => r !== artist.role && artist.other_roles?.includes(r)),
]
export const rolesText = (artist: { role: ArtistRole; other_roles?: ArtistRole[] }) => rolesOf(artist).join(' · ')
