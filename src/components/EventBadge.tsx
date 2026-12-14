import { today } from '../lib/format'
import type { Event } from '../lib/types'

/** Upcoming, Today or Ended, from the date. */
export function EventBadge({ event, className }: { event: Pick<Event, 'event_date'>; className: string }) {
  const now = today()
  const [label, look] =
    event.event_date > now
      ? ['Upcoming', 'bg-gold text-deep']
      : event.event_date === now
        ? ['Today', 'bg-accent text-white']
        : ['Ended', 'bg-white text-deep']
  return <span className={`rounded font-semibold ${look} ${className}`}>{label}</span>
}
