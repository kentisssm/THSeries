import { CalendarDays, Clock, MapPin, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { EventBadge } from '../components/EventBadge'
import { EventForm } from '../components/EventForm'
import { HeaderToolbar } from '../components/HeaderToolbar'
import { Poster } from '../components/Images'
import { LoadMore } from '../components/PostGrid'
import { SearchBox } from '../components/SearchBox'
import { EmptyState, ErrorState, Segmented, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { listEvents } from '../lib/api'
import { dateText, timeText } from '../lib/format'
import { usePaged, useTitle } from '../lib/hooks'
import type { Event } from '../lib/types'

export function EventsPage() {
  useTitle('FanMeets and Events')
  const { user } = useAuth()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [when, setWhen] = useState<'upcoming' | 'past'>('upcoming')
  const [adding, setAdding] = useState(false)
  const query = usePaged(['events', 'list', search, when], (page) => listEvents(search, when, page))

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 sm:mb-6">
        <h1 className="text-4xl sm:text-5xl">FanMeets and Events</h1>
        <button
          type="button"
          className="btn-primary"
          onClick={() => (user ? setAdding(true) : navigate('/login', { state: { from: '/events' } }))}
        >
          <Plus className="size-4" aria-hidden /> Add FanMeet/Event
        </button>
      </div>

      <HeaderToolbar
        search={<SearchBox label="Search events" value={search} onChange={setSearch} />}
        active={when === 'past' ? 1 : 0}
      >
        <Segmented
          label="When"
          options={[
            { value: 'upcoming' as const, label: 'Upcoming' },
            { value: 'past' as const, label: 'Past' },
          ]}
          value={when}
          onChange={setWhen}
        />
      </HeaderToolbar>

      {query.isPending ? (
        <Spinner label="Loading events" />
      ) : query.isError && !query.items.length ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : query.items.length === 0 ? (
        <EmptyState title={search ? 'No events match' : when === 'past' ? 'No past events' : 'No upcoming events'}>
          <p>{search ? 'Try another search.' : 'Know about a fan meet? Add it so others can find it.'}</p>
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
            <MapPin aria-hidden /> <span className="line-clamp-2 min-w-0 break-words">{event.location}</span>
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
