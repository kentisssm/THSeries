import { useQuery } from '@tanstack/react-query'
import { CalendarDays, Clock, MapPin, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { EventBadge } from '../components/EventBadge'
import { EventForm } from '../components/EventForm'
import { HeaderToolbar } from '../components/HeaderToolbar'
import { Poster } from '../components/Images'
import { LoadMore } from '../components/PostGrid'
import { SearchBox } from '../components/SearchBox'
import { EmptyState, ErrorState, Segmented, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { listEventOptions, listEvents, type EventFilters } from '../lib/api'
import { MAX_YEAR, MIN_YEAR, MONTHS } from '../lib/constants'
import { COUNTRIES } from '../lib/countries'
import { dateText, timeText } from '../lib/format'
import { usePaged, useTitle } from '../lib/hooks'
import type { Event } from '../lib/types'

export function EventsPage() {
  useTitle('FanMeets and Events')
  const { user } = useAuth()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  // Filters live in the URL so they survive opening an event and going Back.
  const [params, setParams] = useSearchParams()
  const country = params.get('country')
  const month = Number(params.get('month'))
  const year = Number(params.get('year'))
  const filters: EventFilters = {
    search: params.get('q') ?? '',
    when: params.get('when') === 'past' ? 'past' : 'upcoming',
    country: country && COUNTRIES.includes(country) ? country : null,
    month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : null,
    year: Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR ? year : null,
  }
  const past = filters.when === 'past'
  const filtered = Boolean(filters.search || filters.country || filters.month || filters.year)
  const query = usePaged(['events', 'list', filters], (page) => listEvents(filters, page))

  const { data: options } = useQuery({ queryKey: ['events', 'options'], queryFn: listEventOptions })
  // A shared link can hold a country or year that has no events (any more).
  const withCurrent = <T,>(list: T[] = [], current: T | null) =>
    current === null || list.includes(current) ? list : [current, ...list]

  function set(key: string, value: string | null) {
    // Read the live URL: the search box reports late, after other filters may have changed.
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 sm:mb-6">
        <h1 className="text-4xl sm:text-5xl">FanMeets and Events</h1>
        <div className="flex flex-wrap items-center gap-3 max-sm:w-full max-sm:*:flex-1">
          <Segmented
            label="When"
            options={[
              { value: 'upcoming', label: 'Upcoming' },
              { value: 'past', label: 'Past' },
            ]}
            value={filters.when}
            onChange={(v) => set('when', v === 'past' ? v : null)}
          />
          <button
            type="button"
            className="btn-primary whitespace-nowrap"
            onClick={() => (user ? setAdding(true) : navigate('/login', { state: { from: '/events' } }))}
          >
            <Plus className="size-4" aria-hidden /> Add FanMeet/Event
          </button>
        </div>
      </div>

      <HeaderToolbar
        search={<SearchBox label="Search events" value={filters.search} onChange={(v) => set('q', v)} />}
        active={[filters.country, filters.month, filters.year].filter(Boolean).length}
      >
        <div className="grid flex-1 grid-cols-2 gap-3 md:grid-cols-[9.5rem_8rem_6.5rem]">
          <select
            aria-label="Country"
            className="field max-md:col-span-2"
            value={filters.country ?? ''}
            onChange={(e) => set('country', e.target.value)}
          >
            <option value="">All countries</option>
            {withCurrent(options?.countries, filters.country).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select
            aria-label="Month"
            className="field"
            value={filters.month ?? ''}
            onChange={(e) => set('month', e.target.value)}
          >
            <option value="">All months</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
          <select
            aria-label="Year"
            className="field"
            value={filters.year ?? ''}
            onChange={(e) => set('year', e.target.value)}
          >
            <option value="">All years</option>
            {withCurrent(options?.years, filters.year).map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </div>
      </HeaderToolbar>

      {query.isPending ? (
        <Spinner label="Loading events" />
      ) : query.isError && !query.items.length ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : query.items.length === 0 ? (
        <EmptyState title={filtered ? `No ${filters.when} events match` : past ? 'No past events' : 'No upcoming events'}>
          {filtered ? (
            <>
              <p>Look in {past ? 'Upcoming' : 'Past'}, or clear the search and filters.</p>
              <button
                type="button"
                className="btn-outline"
                onClick={() => setParams(past ? { when: 'past' } : {}, { replace: true })}
              >
                Clear filters
              </button>
            </>
          ) : (
            <p>Know about a fan meet? Add it so others can find it.</p>
          )}
        </EmptyState>
      ) : (
        <>
          <div className="card-grid">
            {query.items.map((e) => (
              <EventCard key={e.id} event={e} />
            ))}
          </div>
          <LoadMore query={query} />
        </>
      )}

      {adding && user && (
        <EventForm userId={user.id} onClose={() => setAdding(false)} onSaved={(id) => navigate(`/events/${id}`)} />
      )}
    </>
  )
}

function EventCard({ event }: { event: Event }) {
  return (
    <article className="card-kind kind-event flex flex-col">
      <div className="relative">
        <Poster src={event.poster_url} title={event.name} />
        <div className="absolute inset-x-1.5 top-2 flex">
          <EventBadge event={event} className="px-1.5 py-0.5 text-xs" />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-2.5 sm:p-3">
        <h2 className="line-clamp-3 text-lg leading-tight break-words sm:text-xl">
          {/* The ::after overlay makes the whole card clickable with one link. */}
          <Link to={`/events/${event.id}`} className="after:absolute after:inset-0">
            {event.name}
          </Link>
        </h2>
        <ul className="space-y-1 text-sm text-muted *:flex *:gap-1.5 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0">
          <li>
            <CalendarDays aria-hidden /> {dateText(event.event_date, true)}
          </li>
          {event.event_time && (
            <li>
              <Clock aria-hidden /> {timeText(event.event_time)}
            </li>
          )}
          <li>
            <MapPin aria-hidden />
            <div className="min-w-0 break-words">
              <p className="line-clamp-2">{event.location}</p>
              {event.country && <p className="font-medium text-ink">{event.country}</p>}
            </div>
          </li>
        </ul>
        {event.artists.length > 0 && (
          <div className="mt-auto border-t border-pink/50 pt-2">
            <p className="line-clamp-2 text-sm font-medium break-words">
              {event.artists.map((a) => a.name).join(', ')}
            </p>
          </div>
        )}
      </div>
    </article>
  )
}
