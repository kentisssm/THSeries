import { MONTHS } from './constants'
import { visitorTime, zoneName, zoneOfCountry } from './timezones'
import type { Event, Post, ReleaseStatus, Social } from './types'

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
]

export function timeAgo(iso: string) {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return relative.format(Math.trunc(seconds / size), unit)
  }
  return 'just now'
}

export function fullDate(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })
}

const clock = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const DAY = 86_400_000

/** Short time for the chat list: "3:20 PM", "Tue", "Dec 4". */
export function chatTime(iso: string) {
  const date = new Date(iso)
  const age = Date.now() - date.getTime()
  if (date.toDateString() === new Date().toDateString()) return clock(date)
  if (age < 6 * DAY) return date.toLocaleDateString(undefined, { weekday: 'short' })
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: age > 300 * DAY ? 'numeric' : undefined,
  })
}

/** Divider between groups of messages: "3:20 PM", "Tue 3:20 PM". */
export function chatDivider(iso: string) {
  const day = chatTime(iso)
  const time = clock(new Date(iso))
  return day === time ? time : `${day} ${time}`
}

export function monthYear(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

/** "October 12, 2026", or as much of it as is known. */
export function releaseDate(
  { release_year: year, release_month, release_day: day }: Pick<Post, 'release_year' | 'release_month' | 'release_day'>,
  short = false,
) {
  if (!release_month) return String(year)
  const name = MONTHS[release_month - 1]
  const month = short ? name.slice(0, 3) : name
  return day ? `${month} ${day}, ${year}` : `${month} ${year}`
}

/** A plain date (YYYY-MM-DD) written like a release date. */
export function dateText(date: string, short = false) {
  const [release_year, release_month, release_day] = date.split('-').map(Number)
  return releaseDate({ release_year, release_month, release_day }, short)
}

export const weekday = (date: string) =>
  new Date(date).toLocaleDateString('en', { weekday: 'long', timeZone: 'UTC' })

/** "17:30:00" as "5:30 PM". */
export const timeText = (time: string) =>
  new Date(`2000-01-01T${time}`).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })

/** "5:30 PM PHT". The zone comes from the country when the event doesn't say. */
export function venueTime(event: Pick<Event, 'event_date' | 'timezone' | 'country'>, time: string) {
  const zone = event.timezone || zoneOfCountry(event.country)
  return {
    text: `${timeText(time)} ${zone ? zoneName(event.event_date, time, zone) : 'at the venue'}`.trim(),
    visitor: zone ? visitorTime(event.event_date, time, zone) : null,
  }
}

/** Today here, as YYYY-MM-DD. */
export const today = () => new Date().toLocaleDateString('en-CA')

type Dates = Pick<Post, 'release_year' | 'release_month' | 'release_day' | 'end_date'>

/** The first day a release date can mean, as YYYY-MM-DD: "March 2026" starts on March 1. */
export function firstDay({ release_year, release_month, release_day }: Dates) {
  const two = (n: number | null | undefined) => String(n || 1).padStart(2, '0')
  return `${String(release_year).padStart(4, '0')}-${two(release_month)}-${two(release_day)}`
}

/** Worked out from the dates. A released movie has none. */
export function statusOf(post: Dates & Pick<Post, 'type'>): ReleaseStatus | null {
  const now = today()
  if (now < firstDay(post)) return 'Upcoming'
  if (post.type === 'Movie') return null
  return post.end_date && post.end_date <= now ? 'Completed' : 'Ongoing'
}

/** Whether a series is on the weekly schedule now. Its last day still counts, although the status is Completed by then. */
export function airsNow(post: Dates & Pick<Post, 'type'>) {
  const now = today()
  return post.type === 'Series' && now >= firstDay(post) && (!post.end_date || now <= post.end_date)
}

export function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/**
 * The year saved for a birthday whose year isn't known, such as 1804-04-21 for "April 21".
 * The database needs a whole date. 1804 has a February 29, and no artist here was born then.
 */
export const NO_BIRTH_YEAR = 1804
export const hasBirthYear = (date: string) => Number(date.slice(0, 4)) !== NO_BIRTH_YEAR

// Birthdays are plain dates (YYYY-MM-DD), so they are read without a time zone that could shift the day.
export function birthdayText(date: string) {
  return new Date(date).toLocaleDateString(
    undefined,
    hasBirthYear(date) ? { dateStyle: 'long', timeZone: 'UTC' } : { month: 'long', day: 'numeric', timeZone: 'UTC' },
  )
}

/** A YYYY-MM-DD date as a local Date, for working out an age at that day. */
export const localDate = (date: string) => {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** Null when the year isn't known. */
export function ageOf(date: string, today = new Date()) {
  if (!hasBirthYear(date)) return null
  const [year, month, day] = date.split('-').map(Number)
  const hadBirthday = today.getMonth() + 1 > month || (today.getMonth() + 1 === month && today.getDate() >= day)
  return today.getFullYear() - year - (hadBirthday ? 0 : 1)
}

/** The last day of each sign, as month * 100 + day. */
const ZODIAC: [number, string][] = [
  [119, 'Capricorn'],
  [218, 'Aquarius'],
  [320, 'Pisces'],
  [419, 'Aries'],
  [520, 'Taurus'],
  [620, 'Gemini'],
  [722, 'Cancer'],
  [822, 'Leo'],
  [922, 'Virgo'],
  [1022, 'Libra'],
  [1121, 'Scorpio'],
  [1221, 'Sagittarius'],
]
export function zodiacOf(date: string) {
  const [, month, day] = date.split('-').map(Number)
  return ZODIAC.find(([last]) => month * 100 + day <= last)?.[1] ?? 'Capricorn'
}

const PROFILE_LINK: Record<Social, RegExp> = {
  instagram: /^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/([^/?#]+)\/?(?:[?#].*)?$/i,
  tiktok: /^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([^/?#]+)\/?(?:[?#].*)?$/i,
  x: /^(?:https?:\/\/)?(?:www\.|mobile\.|m\.)?(?:x|twitter)\.com\/([^/?#]+)\/?(?:[?#].*)?$/i,
}

/** The username in "name", "@name" or a pasted profile link. Blank stays blank, null means it isn't one. */
export function socialName(site: Social, text: string) {
  const value = text.trim()
  const name = (value.match(PROFILE_LINK[site])?.[1] ?? value).replace(/^@/, '')
  // A dot is allowed in usernames, so another site's address could pass for one.
  if (/^www\.|\.com$/i.test(name)) return null
  return value === '' || /^[A-Za-z0-9._]{1,30}$/.test(name) ? name : null
}

export function plural(n: number, word: string) {
  return `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`
}

/** The location with its country, unless it was already typed in. */
export function placeText({ location, country }: { location: string; country: string | null }) {
  return !country || location.toLowerCase().endsWith(country.toLowerCase()) ? location : `${location}, ${country}`
}

export function wordCount(text: string) {
  return text.trim() ? text.trim().split(/\s+/).length : 0
}

export function errorMessage(error: unknown, duplicate = 'That already exists.') {
  if (error && typeof error === 'object') {
    if ('code' in error && error.code === '23505') return duplicate
    if ('message' in error && typeof error.message === 'string' && error.message) {
      return error.message === 'Failed to fetch'
        ? "Can't reach the server. Check your connection and try again."
        : error.message
    }
  }
  return 'Something went wrong. Try again.'
}
