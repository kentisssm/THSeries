import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Clock, DoorOpen, ExternalLink, MapPin, Pencil, Ticket, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ReviewBanner } from '../components/Approvals'
import { Comments } from '../components/Comments'
import { EventBadge } from '../components/EventBadge'
import { EventForm } from '../components/EventForm'
import { ArtistPhoto, Poster } from '../components/Images'
import { ConfirmModal } from '../components/Modal'
import { PopupLink, usePopupClose } from '../components/PopupLink'
import { SaveEventButton } from '../components/SaveEventButton'
import { StageSetup, TicketPackages } from '../components/TicketPackages'
import { ErrorState, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { deleteEvent, getEvent } from '../lib/api'
import { dateText, errorMessage, placeText, today, venueTime, weekday } from '../lib/format'
import { useTitle } from '../lib/hooks'
import { NotFoundPage } from './NotFoundPage'

export function EventPage() {
  const { id = '' } = useParams()
  const { user, adminRole } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const closePopup = usePopupClose()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const query = useQuery({ queryKey: ['events', 'detail', id], queryFn: () => getEvent(id) })
  const event = query.data
  useTitle(event?.name)

  const remove = useMutation({
    mutationFn: () => deleteEvent(id),
    onSuccess: () => {
      if (closePopup) closePopup()
      else navigate('/events', { replace: true })
      queryClient.invalidateQueries({ queryKey: ['events'] })
      toast('Event deleted')
    },
    onError: (e) => {
      setConfirming(false)
      toast(errorMessage(e), 'error')
    },
  })

  if (query.isPending) return <Spinner label="Loading event" />
  if (event === undefined) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (event === null) return <NotFoundPage what="event" />

  const published = !event.review || event.review === 'approved'
  // Comments and saving need the same database update as these details.
  const ready = event.notes !== undefined
  const place = placeText(event)
  const timeOf = (time: string) => {
    const { text, visitor } = venueTime(event, time)
    return (
      <>
        {text}
        {visitor && <span className="block text-sm font-normal text-muted">{visitor} your time</span>}
      </>
    )
  }
  const details: { label: string; icon: typeof Clock; value: ReactNode }[] = [
    { label: 'Date', icon: CalendarDays, value: `${weekday(event.event_date)}, ${dateText(event.event_date)}` },
    ...(event.gates_time ? [{ label: 'Gates open', icon: DoorOpen, value: timeOf(event.gates_time) }] : []),
    { label: 'Showtime', icon: Clock, value: event.event_time ? timeOf(event.event_time) : 'To be announced' },
    {
      label: 'Location',
      icon: MapPin,
      value: (
        <a
          // Without a link to the exact place, Google Maps searches for the words.
          href={event.map_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="group block"
        >
          <span className="underline decoration-sky decoration-2 underline-offset-4">{place}</span>
          <span className="mt-1 flex items-center gap-1 text-sm font-normal text-muted group-hover:text-ink">
            {!event.map_url || /^https?:\/\/[^/]*goo(gle|\.gl)/i.test(event.map_url) ? 'Open in Google Maps' : 'Open map'}{' '}
            <ExternalLink className="size-3.5" aria-hidden />
          </span>
        </a>
      ),
    },
  ]

  // New artists join the cast once an admin approves them. Until then the banner names them.
  const cast = adminRole ? event.artists : event.artists.filter((a) => a.review !== 'pending')

  return (
    <>
      <ReviewBanner
        item={{ kind: 'event', id, name: event.name }}
        review={event.review}
        newArtists={event.artists.filter((a) => a.review === 'pending').map((a) => a.name)}
      />
      <div className="grid gap-6 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-8 lg:grid-cols-[20rem_minmax(0,1fr)]">
        {/* Stays in sight beside the details on wider screens. */}
        <div className="w-full max-w-72 self-start overflow-hidden rounded-lg border border-line/50 max-sm:mx-auto sm:sticky sm:top-22 sm:max-w-none">
          <Poster src={event.poster_url} title={event.name} eager />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 basis-72">
              <EventBadge event={event} className="inline-block px-2.5 py-1 text-sm" />
              <h1 className="mt-3 text-4xl leading-none font-bold break-words sm:text-6xl">{event.name}</h1>
            </div>
            {(user?.id === event.user_id || adminRole) && (
              <div className="flex gap-2">
                <button type="button" className="btn-outline" onClick={() => setEditing(true)}>
                  <Pencil className="size-4" aria-hidden /> Edit
                </button>
                <button type="button" className="btn-outline" onClick={() => setConfirming(true)}>
                  <Trash2 className="size-4" aria-hidden /> Delete
                </button>
              </div>
            )}
          </div>

          {published && (
            <div className="mt-5 flex flex-wrap gap-2 max-sm:*:flex-1">
              {event.ticket_url && event.event_date >= today() && (
                <a href={event.ticket_url} target="_blank" rel="noopener noreferrer nofollow" className="btn-primary">
                  <Ticket className="size-4" aria-hidden /> Get tickets
                  <ExternalLink className="size-3.5" aria-hidden />
                </a>
              )}
              {ready && <SaveEventButton eventId={id} />}
            </div>
          )}

          <dl
            className={`mt-6 grid gap-x-6 gap-y-4 border-y border-line/50 py-4 ${details.length > 3 ? 'lg:grid-cols-2' : 'lg:grid-cols-3'}`}
          >
            {details.map(({ label, icon: Icon, value }) => (
              <div key={label} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] content-start gap-x-3">
                <dt className="col-span-2 grid grid-cols-subgrid items-center text-sm text-muted">
                  <Icon className="size-5 text-pink" aria-hidden /> {label}
                </dt>
                <dd className="col-start-2 font-medium break-words">{value}</dd>
              </div>
            ))}
          </dl>

          {event.notes && (
            <section aria-labelledby="event-notes" className="mt-8">
              <h2 id="event-notes" className="text-3xl">
                Event Notes
              </h2>
              <p className="mt-3 max-w-prose leading-relaxed break-words whitespace-pre-wrap">{event.notes}</p>
            </section>
          )}

          {cast.length > 0 && (
            <section aria-labelledby="event-cast" className="mt-8">
              <h2 id="event-cast" className="text-3xl">
                Cast and Artist
              </h2>
              <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(8rem,10rem))] sm:gap-4">
                {cast.map((a) => (
                  <li key={a.id}>
                    <PopupLink to={`/artists/${a.id}`} className="group block">
                      <span className="block overflow-hidden rounded-xl border-2 border-violet/50 group-hover:border-violet">
                        <ArtistPhoto src={a.photo_url} name={a.name} />
                      </span>
                      <span className="mt-2 block font-display text-lg leading-tight font-semibold break-words group-hover:underline">
                        {a.name}
                      </span>
                    </PopupLink>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {event.packages && event.packages.length > 0 && <TicketPackages packages={event.packages} country={event.country} />}
          {event.stage_url && <StageSetup src={event.stage_url} name={event.name} />}

          {ready && published && (
            <div className="mt-10 max-w-3xl">
              <Comments
                target={{ kind: 'event', id }}
                title="Fan Discussion"
                placeholder="Plan a fan project, ask about the venue, or find a concert buddy"
              />
            </div>
          )}
        </div>
      </div>

      {editing && user && <EventForm event={event} userId={user.id} onClose={() => setEditing(false)} />}
      {confirming && (
        <ConfirmModal
          title="Delete event?"
          body={`“${event.name}” will be removed along with its comments. This can't be undone.`}
          confirmLabel="Delete event"
          busy={remove.isPending}
          onConfirm={() => remove.mutate()}
          onClose={() => setConfirming(false)}
        />
      )}
    </>
  )
}
