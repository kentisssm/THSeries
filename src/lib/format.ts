import { MONTHS } from './constants'
import type { Post } from './types'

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

/** "October 2026", or only the year when no month is set. */
export function releaseDate(post: Pick<Post, 'release_year' | 'release_month'>, short = false) {
  const month = post.release_month ? MONTHS[post.release_month - 1] : null
  return month ? `${short ? month.slice(0, 3) : month} ${post.release_year}` : String(post.release_year)
}

export function plural(n: number, word: string) {
  return `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`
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
