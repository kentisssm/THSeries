import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { saveEvent, type ImageValue } from '../lib/api'
import { COUNTRIES } from '../lib/countries'
import { errorMessage, firstDay } from '../lib/format'
import type { CastMember, Event } from '../lib/types'
import { ApprovalNote } from './Approvals'
import { ArtistPicker } from './ArtistPicker'
import { DateFields, dayOf, partsOf, type DateParts } from './DateFields'
import { ImageField } from './ImageField'
import { ConfirmModal, Modal } from './Modal'
import { FormError } from './ui'

/** Adds a fan meet or event, or edits one. */
export function EventForm({
  event,
  userId,
  onClose,
  onSaved,
}: {
  event?: Event
  userId: string
  onClose: () => void
  onSaved?: (id: string) => void
}) {
  const toast = useToast()
  const { adminRole } = useAuth()
  const queryClient = useQueryClient()
  const [name, setName] = useState(event?.name ?? '')
  const [date, setDate] = useState<DateParts>(
    event ? partsOf(event.event_date) : { year: String(new Date().getFullYear()), month: '', day: '' },
  )
  const [time, setTime] = useState(event?.event_time?.slice(0, 5) ?? '')
  const [location, setLocation] = useState(event?.location ?? '')
  const [country, setCountry] = useState(event?.country ?? '')
  const [poster, setPoster] = useState<ImageValue>({ url: event?.poster_url ?? '', file: null })
  const [artists, setArtists] = useState<CastMember[]>(event?.artists ?? [])
  const [discarding, setDiscarding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const snapshot = JSON.stringify([name, date, time, location, country, poster.url, artists.map((a) => a.id)])
  const [initial] = useState(snapshot)

  const save = useMutation({
    mutationFn: () =>
      saveEvent({
        id: event?.id,
        name: name.trim(),
        event_date: firstDay({
          release_year: Number(date.year),
          release_month: Number(date.month),
          release_day: Number(dayOf(date)),
        }),
        event_time: time || null,
        location: location.trim(),
        country,
        poster_url: poster.url.trim() || null,
        artistIds: artists.map((a) => a.id),
      }),
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: ['events'] })
      queryClient.invalidateQueries({ queryKey: ['approvals'] })
      toast(!adminRole ? 'Sent to the admins for approval' : event ? 'Changes saved' : 'Event added')
      onClose()
      onSaved?.(id)
    },
    onError: (e) => setError(errorMessage(e)),
  })

  function close() {
    if (save.isPending) return
    if (snapshot !== initial) return setDiscarding(true)
    onClose()
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!name.trim()) return setError('Add the name of the fan meet or event.')
    if (!date.month || !dayOf(date)) return setError('Pick the month and day.')
    if (!location.trim()) return setError('Add the location.')
    if (!country) return setError('Pick the country.')
    save.mutate()
  }

  return (
    <>
      <Modal title={event ? 'Edit FanMeet/Event' : 'Add FanMeet/Event'} onClose={close} wide>
        <form onSubmit={submit} className="space-y-5">
          <ApprovalNote>
            {event?.review === 'approved'
              ? 'An admin checks your changes first. The event is hidden from everyone else until they approve it.'
              : undefined}
          </ApprovalNote>
          <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
            <div className="min-w-0 space-y-5">
              <div>
                <label htmlFor="event-name" className="label">
                  FanMeet/Event name
                </label>
                <input
                  id="event-name"
                  className="field"
                  required
                  maxLength={200}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <DateFields id="event" legend="Date" value={date} onChange={setDate} yearRequired />
              <div className="sm:w-1/2">
                <label htmlFor="event-time" className="label">
                  Time <span className="font-normal text-muted">(at the venue, optional)</span>
                </label>
                <input
                  id="event-time"
                  className="field"
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </div>
              <div className="grid gap-x-3 gap-y-5 sm:grid-cols-[minmax(0,1fr)_12rem]">
                <div>
                  <label htmlFor="event-location" className="label">
                    Location
                  </label>
                  <input
                    id="event-location"
                    className="field"
                    required
                    placeholder="Venue, city"
                    maxLength={300}
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="event-country" className="label">
                    Country
                  </label>
                  <select
                    id="event-country"
                    className="field"
                    required
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                  >
                    <option value="">Select country</option>
                    {COUNTRIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div className="min-w-0 space-y-5">
              <ImageField linkOnly label="Poster" value={poster} onChange={setPoster} />
              <ArtistPicker namesOnly userId={userId} value={artists} onChange={setArtists} />
            </div>
          </div>

          <div className="form-actions">
            <FormError message={error} />
            <div className="flex justify-end gap-2 max-sm:*:flex-1 not-first:mt-3">
              <button type="button" className="btn-outline" onClick={close} disabled={save.isPending}>
                Cancel
              </button>
              <button className="btn-primary" disabled={save.isPending}>
                {save.isPending ? 'Saving…' : event ? 'Save changes' : 'Add event'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
      {discarding && (
        <ConfirmModal
          title="Discard what you have written?"
          body="Your changes haven't been saved and will be lost."
          confirmLabel="Discard"
          busy={false}
          onConfirm={onClose}
          onClose={() => setDiscarding(false)}
        />
      )}
    </>
  )
}
