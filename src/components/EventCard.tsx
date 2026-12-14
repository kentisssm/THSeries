import { CalendarDays, Clock, MapPin } from 'lucide-react'
import { dateText, venueTime } from '../lib/format'
import type { Event } from '../lib/types'
import { EventBadge } from './EventBadge'
import { Poster } from './Images'
import { PopupLink } from './PopupLink'

export function EventCard({ event }: { event: Event }) {
  return (
    <article className="card-kind kind-event flex flex-col">
      <div className="relative">
        <Poster src={event.poster_url} title={event.name} />
        <div className="absolute inset-x-1 top-1 flex sm:inset-x-1.5 sm:top-2">
          <EventBadge event={event} className="px-1 py-0.5 text-[0.625rem] sm:px-1.5 sm:text-xs" />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-1.5 sm:gap-2 sm:p-3">
        <h2 className="line-clamp-3 text-base leading-tight break-words sm:text-xl">
          {/* The ::after overlay makes the whole card clickable with one link. */}
          <PopupLink to={`/events/${event.id}`} className="after:absolute after:inset-0">
            {event.name}
          </PopupLink>
        </h2>
        <ul className="space-y-1 text-xs text-muted *:flex *:gap-1 sm:text-sm sm:*:gap-1.5 [&_svg]:mt-px [&_svg]:size-3.5 sm:[&_svg]:mt-0.5 sm:[&_svg]:size-4 [&_svg]:shrink-0">
          <li>
            <CalendarDays aria-hidden /> {dateText(event.event_date, true)}
          </li>
          {event.event_time && (
            <li>
              <Clock aria-hidden /> {venueTime(event, event.event_time).text}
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
            <p className="line-clamp-2 text-xs font-medium sm:text-sm break-words">
              {event.artists.map((a) => a.name).join(', ')}
            </p>
          </div>
        )}
      </div>
    </article>
  )
}
