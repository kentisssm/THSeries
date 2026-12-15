import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Armchair, CalendarHeart, Clock, ImageIcon, MapPin, NotebookPen, Ticket, UsersRound } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { saveEvent, type ImageValue } from '../lib/api'
import { PACKAGE_TIERS } from '../lib/constants'
import { COUNTRIES, currencyOf, priceText } from '../lib/countries'
import { errorMessage, firstDay } from '../lib/format'
import { TIMEZONES, zoneOfCountry } from '../lib/timezones'
import type { CastMember, Event, PackageTier } from '../lib/types'
import { ApprovalNote } from './Approvals'
import { ArtistPicker } from './ArtistPicker'
import { DateFields, dayOf, partsOf, type DateParts } from './DateFields'
import { ImageField, PosterPreview } from './ImageField'
import { ConfirmModal, Modal } from './Modal'
import { TIER_BORDER } from './TicketPackages'
import { FormError, FormSection } from './ui'

/** The link in the text, with https:// added when it was left out, or null if there is none. */
function webLink(text: string) {
  // Sharing from a phone often copies the name of the place along with its link.
  const value = text.match(/https?:\/\/\S+/i)?.[0] ?? text.trim()
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`)
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : null
  } catch {
    return null
  }
}

/** Adds a fan meet or event, or edits one. */
export function EventForm({
  event,
  userId,
  onClose,
}: {
  event?: Event
  userId: string
  onClose: () => void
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
  const [gates, setGates] = useState(event?.gates_time?.slice(0, 5) ?? '')
  const [zone, setZone] = useState(event?.timezone || zoneOfCountry(event?.country ?? null))
  const [map, setMap] = useState(event?.map_url ?? '')
  const [ticket, setTicket] = useState(event?.ticket_url ?? '')
  const [notes, setNotes] = useState(event?.notes ?? '')
  const [poster, setPoster] = useState<ImageValue>({ url: event?.poster_url ?? '', file: null })
  const [artists, setArtists] = useState<CastMember[]>(event?.artists ?? [])
  const [packages, setPackages] = useState(() =>
    PACKAGE_TIERS.map((tier) => {
      const saved = event?.packages?.find((p) => p.tier === tier)
      return { tier, price: saved?.price ?? '', perks: saved?.perks ?? '', image: saved?.image ?? '' }
    }),
  )
  const [stage, setStage] = useState<ImageValue>({ url: event?.stage_url ?? '', file: null })
  const [discarding, setDiscarding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const snapshot = JSON.stringify([
    name, date, time, location, country, map, gates, zone, ticket, notes, poster.url,
    artists.map((a) => a.id),
    packages,
    stage.url,
  ])
  const [initial] = useState(snapshot)

  const link = webLink(ticket)
  const mapLink = webLink(map)
  const packageList = packages
    .filter((p) => p.price.trim() || p.perks.trim() || p.image.trim())
    .map((p) => ({ ...p, image: p.image.trim() }))
  const changePackage = (tier: PackageTier, changes: { price?: string; perks?: string; image?: string }) =>
    setPackages((list) => list.map((p) => (p.tier === tier ? { ...p, ...changes } : p)))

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
        // Left out when there is nothing to keep, so plain events still save before the database is updated.
        extra:
          event?.notes !== undefined ||
          gates ||
          link ||
          notes.trim() ||
          zone !== zoneOfCountry(country) ||
          packageList.length ||
          stage.url.trim()
            ? {
                gates_time: gates || null,
                timezone: zone || null,
                ticket_url: link,
                notes: notes.trim() || null,
                packages: packageList,
                stage_url: stage.url.trim() || null,
              }
            : null,
        map_url: mapLink ?? (event?.map_url ? '' : null),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] })
      queryClient.invalidateQueries({ queryKey: ['approvals'] })
      toast(!adminRole ? 'Sent to the admins for approval' : event ? 'Changes saved' : 'Event added')
      onClose()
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
    if (map.trim() && !mapLink) return setError("That map link doesn't look right. Copy it from Google Maps.")
    if (ticket.trim() && !link) return setError("That ticket link doesn't look right. Copy it from your browser.")
    if (stage.url.trim() && !/^https?:\/\/\S+$/i.test(stage.url.trim())) {
      return setError("That stage setup link doesn't look right. Copy the image address from your browser.")
    }
    const badImage = packageList.find((p) => p.image && !/^https?:\/\/\S+$/i.test(p.image))
    if (badImage) {
      return setError(`That ${badImage.tier} picture link doesn't look right. Copy the image address from your browser.`)
    }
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
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className="min-w-0 space-y-5">
              <FormSection icon={CalendarHeart} title="Event details" hint="Name and date" tone="pink">
                <div className="space-y-5">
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
                </div>
              </FormSection>

              <FormSection icon={MapPin} title="Venue" hint="Where it happens" tone="teal">
                <div className="space-y-5">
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
                        onChange={(e) => {
                          // Follows the country, unless another zone was picked by hand.
                          if (!zone || zone === zoneOfCountry(country)) setZone(zoneOfCountry(e.target.value))
                          setCountry(e.target.value)
                        }}
                      >
                        <option value="">Select country</option>
                        {COUNTRIES.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="event-map" className="label">
                      Google Maps link <span className="font-normal text-muted">(optional)</span>
                    </label>
                    <input
                      id="event-map"
                      className="field"
                      inputMode="url"
                      autoComplete="off"
                      placeholder="https://maps.app.goo.gl/…"
                      maxLength={2000}
                      value={map}
                      onChange={(e) => setMap(e.target.value)}
                    />
                    <p className="mt-2 text-sm text-muted">
                      Opens when someone taps the location. In Google Maps, find the place, press Share, then Copy link.
                    </p>
                  </div>
                </div>
              </FormSection>

              <FormSection icon={Clock} title="Times and tickets" hint="Optional" tone="orange">
                <div className="space-y-5">
                  <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[9rem_9rem_minmax(0,1fr)]">
                    <div>
                      <label htmlFor="event-gates" className="label">
                        Gates open
                      </label>
                      <input
                        id="event-gates"
                        className="field"
                        type="time"
                        value={gates}
                        onChange={(e) => setGates(e.target.value)}
                      />
                    </div>
                    <div>
                      <label htmlFor="event-time" className="label">
                        Showtime
                      </label>
                      <input
                        id="event-time"
                        className="field"
                        type="time"
                        value={time}
                        onChange={(e) => setTime(e.target.value)}
                      />
                    </div>
                    <div className="max-sm:col-span-2">
                      <label htmlFor="event-zone" className="label">
                        Time zone
                      </label>
                      <select id="event-zone" className="field" value={zone} onChange={(e) => setZone(e.target.value)}>
                        <option value="">Not set</option>
                        {TIMEZONES.map((t) => (
                          <option key={t.zone} value={t.zone}>
                            {t.label}
                            {t.short && ` (${t.short})`}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="col-span-full -mt-3 text-sm text-muted">
                      Copy the times from the poster. The time zone follows the country.
                    </p>
                  </div>
                  <div>
                    <label htmlFor="event-ticket" className="label">
                      Ticket link <span className="font-normal text-muted">(optional)</span>
                    </label>
                    <input
                      id="event-ticket"
                      className="field"
                      inputMode="url"
                      autoComplete="off"
                      placeholder="Where to buy tickets"
                      maxLength={2000}
                      value={ticket}
                      onChange={(e) => setTicket(e.target.value)}
                    />
                  </div>
                </div>
              </FormSection>

              <FormSection
                icon={NotebookPen}
                title="Event notes"
                hint="Optional. Venue rules, dress code, official hashtag"
                tone="sky"
              >
                <div>
                  <label htmlFor="event-notes-field" className="sr-only">
                    Event notes
                  </label>
                  <textarea
                    id="event-notes-field"
                    className="field"
                    rows={4}
                    maxLength={2000}
                    placeholder="Venue rules, dress code, official hashtag"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
              </FormSection>
            </div>

            <div className="min-w-0 space-y-5">
              <FormSection icon={ImageIcon} title="Poster" hint="Paste the link of the image itself" tone="gold">
                <div className="flex gap-4">
                  <PosterPreview url={poster.url} />
                  <div className="min-w-0 flex-1">
                    <ImageField linkOnly showPreview={false} label="Image link" value={poster} onChange={setPoster} />
                  </div>
                </div>
              </FormSection>

              <FormSection
                icon={UsersRound}
                title="Cast and Artist"
                hint="Who is coming"
                tone="violet"
                aside={artists.length > 0 && `${artists.length} added`}
              >
                <ArtistPicker bare namesOnly userId={userId} value={artists} onChange={setArtists} />
              </FormSection>
            </div>
          </div>

          <FormSection
            icon={Ticket}
            title="Ticket packages"
            hint="Optional. Fill in only the packages the event sells, one perk on each line. Type a price as a number, like 12500, and it takes the currency of the country."
            tone="pink"
            aside={packageList.length > 0 && `${packageList.length} filled in`}
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {packages.map(({ tier, price, perks, image }) => {
                const key = tier.toLowerCase().replace(/\W+/g, '-')
                return (
                  <div
                    key={tier}
                    role="group"
                    aria-labelledby={`package-${key}`}
                    className={`min-w-0 rounded-lg border border-t-4 border-line/50 bg-panel p-3 shadow-sm ${TIER_BORDER[tier]}`}
                  >
                    <h3 id={`package-${key}`} className="font-sans text-base font-semibold tracking-normal">
                      {tier}
                    </h3>
                    <label htmlFor={`package-${key}-price`} className="mt-2 block text-sm text-muted">
                      Price
                    </label>
                    <input
                      id={`package-${key}-price`}
                      aria-label={`${tier} price`}
                      className="field mt-1"
                      autoComplete="off"
                      placeholder={`e.g. ${currencyOf(country) ? '12500' : 'PHP 12,500'}`}
                      maxLength={60}
                      value={price}
                      onChange={(e) => changePackage(tier, { price: e.target.value })}
                    />
                    {/* A plain number takes the currency of the country under Venue. */}
                    {priceText(price, country) !== price.trim() && (
                      <p className="mt-1 text-xs text-muted">
                        Shows as <span className="font-semibold text-ink">{priceText(price, country)}</span>
                      </p>
                    )}
                    <label htmlFor={`package-${key}-perks`} className="mt-2 block text-sm text-muted">
                      Perks
                    </label>
                    <textarea
                      id={`package-${key}-perks`}
                      aria-label={`${tier} perks`}
                      className="field mt-1"
                      rows={5}
                      maxLength={1500}
                      placeholder="One perk on each line"
                      value={perks}
                      onChange={(e) => changePackage(tier, { perks: e.target.value })}
                    />
                    <label htmlFor={`package-${key}-image`} className="mt-2 block text-sm text-muted">
                      Picture link
                    </label>
                    <input
                      id={`package-${key}-image`}
                      aria-label={`${tier} picture link`}
                      inputMode="url"
                      className="field mt-1"
                      autoComplete="off"
                      placeholder="https://…"
                      maxLength={2000}
                      value={image}
                      onChange={(e) => changePackage(tier, { image: e.target.value })}
                    />
                  </div>
                )
              })}
            </div>
          </FormSection>

          <FormSection
            icon={Armchair}
            title="Stage setup"
            hint="Optional. A picture of the stage and the seats"
            tone="teal"
          >
            <div className="max-w-xl">
              <ImageField linkOnly label="Image link" value={stage} onChange={setStage} />
            </div>
          </FormSection>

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
