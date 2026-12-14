import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Clock, MapPin, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ReviewBanner } from '../components/Approvals'
import { EventBadge } from '../components/EventBadge'
import { EventForm } from '../components/EventForm'
import { ArtistPhoto, Poster } from '../components/Images'
import { ConfirmModal } from '../components/Modal'
import { PopupLink, usePopupClose } from '../components/PopupLink'
import { ErrorState, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { deleteEvent, getEvent } from '../lib/api'
import { dateText, errorMessage, placeText, timeText, weekday } from '../lib/format'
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

  const details = [
    { label: 'Date', icon: CalendarDays, value: `${weekday(event.event_date)}, ${dateText(event.event_date)}` },
    {
      label: 'Time',
      icon: Clock,
      value: event.event_time ? `${timeText(event.event_time)} at the venue` : 'To be announced',
    },
    { label: 'Location', icon: MapPin, value: placeText(event) },
  ]

  return (
    <>
      <ReviewBanner
        item={{ kind: 'event', id, name: event.name }}
        review={event.review}
        newArtists={event.artists.filter((a) => a.review === 'pending').map((a) => a.name)}
      />
      <div className="grid gap-6 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-8 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="w-full max-w-72 self-start overflow-hidden rounded-lg border border-line/50 max-sm:mx-auto sm:max-w-none">
          <Poster src={event.poster_url} title={event.name} eager />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 basis-72">
              <EventBadge event={event} className="inline-block px-2.5 py-1 text-sm" />
              <h1 className="mt-3 text-4xl leading-none font-bold break-words sm:text-6xl">{event.name}</h1>
              <p className="mt-3 text-sm text-muted">
                Added by{' '}
                <Link to={`/profile/${event.author.id}`} className="font-semibold text-ink hover:underline">
                  {event.author.username}
                </Link>
              </p>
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

          <dl className="mt-6 grid gap-x-6 gap-y-4 border-y border-line/50 py-4 lg:grid-cols-3">
            {details.map(({ label, icon: Icon, value }) => (
              <div key={label} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] content-start gap-x-3">
                <dt className="col-span-2 grid grid-cols-subgrid items-center text-sm text-muted">
                  <Icon className="size-5 text-pink" aria-hidden /> {label}
                </dt>
                <dd className="col-start-2 font-medium break-words">{value}</dd>
              </div>
            ))}
          </dl>

          {event.artists.length > 0 && (
            <section aria-labelledby="event-cast" className="mt-8">
              <h2 id="event-cast" className="text-3xl">
                Cast and Artist
              </h2>
              <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(8rem,10rem))] sm:gap-4">
                {event.artists.map((a) => (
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
        </div>
      </div>

      {editing && user && <EventForm event={event} userId={user.id} onClose={() => setEditing(false)} />}
      {confirming && (
        <ConfirmModal
          title="Delete event?"
          body={`“${event.name}” will be removed. This can't be undone.`}
          confirmLabel="Delete event"
          busy={remove.isPending}
          onConfirm={() => remove.mutate()}
          onClose={() => setConfirming(false)}
        />
      )}
    </>
  )
}
