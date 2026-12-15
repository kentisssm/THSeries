import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AtSign, CalendarHeart, FileText, ImageIcon, Info, UserRound, type LucideIcon } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { useToast } from '../context/ToastContext'
import { createArtist, saveWithImage, submitArtistEdit, updateArtist, type ImageValue } from '../lib/api'
import { ARTIST_ROLES, BIO_WORDS, GENDERS, rolesOf, SOCIALS } from '../lib/constants'
import { ageOf, errorMessage, hasBirthYear, localDate, NO_BIRTH_YEAR, plural, socialName, wordCount, zodiacOf } from '../lib/format'
import type { Artist, ArtistRole, Gender } from '../lib/types'
import { DateFields, dayOf, partsOf, type DateParts } from './DateFields'
import { ImageField } from './ImageField'
import { Modal } from './Modal'
import { ArtistPhoto } from './Images'
import { SocialIcon } from './SocialLinks'
import { Chip, FormError } from './ui'

/** Adds an artist. For one already listed, admins change it and members request a change. */
export function ArtistForm({
  artist,
  requesting = false,
  userId,
  onClose,
}: {
  artist?: Artist
  requesting?: boolean
  userId: string
  onClose: () => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [name, setName] = useState(artist?.name ?? '')
  // One or more. The main role, which the cast of a title follows, stays the same while it is still chosen.
  const [roles, setRoles] = useState<ArtistRole[]>(artist ? rolesOf(artist) : ['Actor'])
  const role = artist && roles.includes(artist.role) ? artist.role : ARTIST_ROLES.find((r) => roles.includes(r))!
  const otherRoles = ARTIST_ROLES.filter((r) => r !== role && roles.includes(r))
  const [bio, setBio] = useState(artist?.bio ?? '')
  const [nativeName, setNativeName] = useState(artist?.native_name ?? '')
  // For both dates the year is optional: some artists only share the month and day.
  const [birth, setBirth] = useState(() => boxesOf(artist?.birthday))
  const birthday = dateOf(birth)
  const [death, setDeath] = useState(() => boxesOf(artist?.death_date))
  const deathDate = dateOf(death)
  const [formError, setFormError] = useState<string | null>(null)
  const [gender, setGender] = useState<Gender | ''>(artist?.gender ?? '')
  const [nationality, setNationality] = useState(artist?.nationality ?? '')
  const [socials, setSocials] = useState({
    instagram: artist?.instagram ?? '',
    tiktok: artist?.tiktok ?? '',
    x: artist?.x ?? '',
  })
  const words = wordCount(bio)
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<ImageValue>({ url: artist?.photo_url ?? '', file: null })
  const photoUrl = /^https?:\/\/\S+$/i.test(photo.url) ? photo.url : null

  const save = useMutation({
    mutationFn: () => {
      // A request leaves the artist's current photo alone until it is approved.
      const oldPhoto = requesting ? null : (artist?.photo_url ?? null)
      return saveWithImage('artist-photos', userId, photo, oldPhoto, async (photo_url) => {
        const details = {
          native_name: nativeName.trim() || null,
          birthday: birthday || null,
          death_date: deathDate || null,
          gender: gender || null,
          nationality: nationality.trim() || null,
          instagram: socialName('instagram', socials.instagram) || null,
          tiktok: socialName('tiktok', socials.tiktok) || null,
          x: socialName('x', socials.x) || null,
        }
        const input = {
          name: name.trim(),
          role,
          // Left out when there are none before and after, so saving works before the multiple_roles step.
          ...(otherRoles.length || artist?.other_roles?.length ? { other_roles: otherRoles } : {}),
          bio: bio.trim() || null,
          photo_url,
          // Left out when blank before and after, so saving works before the database has these columns.
          ...Object.fromEntries(
            Object.entries(details).filter(([key, value]) => value || artist?.[key as keyof typeof details]),
          ),
        }
        if (artist && requesting) {
          await submitArtistEdit(artist.id, input, note)
          return artist
        }
        return artist ? updateArtist(artist.id, input) : createArtist(input, userId)
      })
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['artists'] })
      queryClient.invalidateQueries({ queryKey: ['posts'] })
      queryClient.invalidateQueries({ queryKey: ['edits'] })
      queryClient.invalidateQueries({ queryKey: ['approvals'] })
      toast(
        requesting
          ? 'Change request sent'
          : artist
            ? 'Changes saved'
            : saved.review === 'pending'
              ? 'Sent to the admins for approval'
              : `${saved.name} added`,
      )
      onClose()
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if ((birth.year || birth.month) && !birthday) return setFormError('Pick the month and day of the birthday, or clear it.')
    if (birthday > new Date().toLocaleDateString('en-CA')) return setFormError('That birthday is in the future.')
    if ((death.year || death.month) && !deathDate) return setFormError('Pick the month and day they died, or clear it.')
    if (deathDate > new Date().toLocaleDateString('en-CA')) return setFormError('The date they died is in the future.')
    if (birth.year && death.year && deathDate < birthday) return setFormError('The date they died is before their birthday.')
    setFormError(null)
    if (name.trim()) save.mutate()
  }

  return (
    <Modal
      title={requesting ? 'Request a change' : artist ? 'Edit artist' : 'Add artist'}
      onClose={() => !save.isPending && onClose()}
      wide
    >
      <form onSubmit={submit} className="space-y-4">
        <p className="flex items-start gap-2.5 rounded-lg border border-sky/40 bg-accent/10 px-4 py-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-sky" aria-hidden />
          <span>
            {requesting
              ? 'Change what needs fixing. The artist stays as it is until an admin approves your request.'
              : artist
                ? 'Only the name is required.'
                : 'Only the name is required. An admin checks a new artist before everyone can see it.'}
          </span>
        </p>

        <div className="grid gap-4 md:grid-cols-[15rem_minmax(0,1fr)]">
          <Card icon={ImageIcon} title="Photo" className="max-md:order-2">
            {/* As it will look on the artist's card. Beside the link on phones, above it on wider screens. */}
            <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-4 md:grid-cols-1">
              {photoUrl ? (
                <div className="overflow-hidden rounded-lg border border-line/50 md:mx-auto md:w-40">
                  <ArtistPhoto src={photoUrl} name={name.trim() || '?'} />
                </div>
              ) : (
                <div className="flex aspect-2/3 flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-line/60 p-2 text-center text-xs text-muted md:mx-auto md:w-40">
                  <ImageIcon className="size-6" aria-hidden />
                  No photo yet
                </div>
              )}
              <ImageField linkOnly showPreview={false} label="Photo link" value={photo} onChange={setPhoto} />
            </div>
          </Card>

          <Card icon={UserRound} title="Basic info">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="artist-name" className="label">
                  Name
                </label>
                <input
                  id="artist-name"
                  className="field"
                  required
                  maxLength={120}
                  placeholder="Name in English"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="artist-native" className="label">
                  Native Name
                </label>
                <input
                  id="artist-native"
                  className="field"
                  placeholder="Written in Thai"
                  maxLength={120}
                  value={nativeName}
                  onChange={(e) => setNativeName(e.target.value)}
                />
              </div>
            </div>
            <fieldset className="mt-4">
              <legend className="label">
                Role <span className="font-normal text-muted">(choose all that apply)</span>
              </legend>
              <div className="flex flex-wrap gap-2">
                {ARTIST_ROLES.map((r) => (
                  <Chip
                    key={r}
                    on={roles.includes(r)}
                    onClick={() => {
                      if (roles.includes(r)) {
                        // At least one role stays chosen.
                        if (roles.length > 1) setRoles(roles.filter((x) => x !== r))
                        return
                      }
                      setRoles([...roles, r])
                      // Saves a tap: an actress is female and an actor usually male. It can still be changed.
                      if (!gender && r === 'Actress') setGender('Female')
                      if (!gender && r === 'Actor') setGender('Male')
                    }}
                  >
                    {r}
                  </Chip>
                ))}
              </div>
              {roles.length > 1 && (
                <p className="mt-2 text-sm text-muted">
                  Main role: <span className="font-medium text-ink">{role}</span>. Their cast parts follow it.
                </p>
              )}
            </fieldset>
            <fieldset className="mt-4">
              <legend className="label">Gender</legend>
              <div className="flex flex-wrap gap-2">
                {GENDERS.map((g) => (
                  // Tapping the chosen one again clears it.
                  <Chip key={g} on={gender === g} onClick={() => setGender(gender === g ? '' : g)}>
                    {g}
                  </Chip>
                ))}
              </div>
            </fieldset>
          </Card>
        </div>

        <Card icon={CalendarHeart} title="Personal details">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="min-w-0">
              <DateFields
                id="artist-birthday"
                legend="Birthday"
                hint="(the year is optional)"
                labelPrefix="Birthday "
                minYear={1900}
                maxYear={new Date().getFullYear()}
                value={birth}
                onChange={setBirth}
              />
              {birthday && (
                <p className="mt-1.5 text-sm text-muted">
                  {[birth.year && !deathDate && `Age ${ageOf(birthday)}`, zodiacOf(birthday)].filter(Boolean).join(', ')}
                </p>
              )}
              <div className="mt-4">
                <DateFields
                  id="artist-died"
                  legend="Died"
                  hint="(only if they have passed away; the year is optional)"
                  labelPrefix="Died "
                  minYear={1900}
                  maxYear={new Date().getFullYear()}
                  value={death}
                  onChange={setDeath}
                />
                {deathDate && birth.year && death.year && birthday && (
                  <p className="mt-1.5 text-sm text-muted">Died at age {ageOf(birthday, localDate(deathDate))}</p>
                )}
              </div>
            </div>
            <div className="min-w-0 lg:pt-[1.625rem]">
              <label htmlFor="artist-nationality" className="label lg:mb-1 lg:text-sm lg:font-normal lg:text-muted">
                Nationality
              </label>
              <input
                id="artist-nationality"
                className="field"
                placeholder="Thai"
                maxLength={60}
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
              />
            </div>
          </div>
        </Card>

        <Card icon={AtSign} title="Social media" hint="A username or a profile link">
          <div className="grid gap-3 sm:grid-cols-3">
            {SOCIALS.map(({ key, label }) => (
              <div key={key} className="min-w-0">
                <label htmlFor={`artist-${key}`} className="label">
                  {label}
                </label>
                <div className="relative">
                  <SocialIcon
                    social={key}
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
                  />
                  <input
                    id={`artist-${key}`}
                    className="field pl-9"
                    placeholder="@username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={300}
                    value={socials[key]}
                    onChange={(e) => {
                      const { value } = e.target
                      e.target.setCustomValidity(
                        socialName(key, value) === null
                          ? `Enter the ${label} username, or the link to their ${label} profile.`
                          : '',
                      )
                      setSocials((s) => ({ ...s, [key]: value }))
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card icon={FileText} title="Bio" hint={`Up to ${BIO_WORDS.toLocaleString()} words`}>
          <label htmlFor="artist-bio" className="sr-only">
            Bio
          </label>
          <textarea
            id="artist-bio"
            className="field"
            rows={6}
            maxLength={10000}
            placeholder="Who they are, what they're known for, and their best-known titles."
            aria-describedby="artist-bio-count"
            value={bio}
            onChange={(e) => {
              const { value } = e.target
              const over = wordCount(value) - BIO_WORDS
              e.target.setCustomValidity(over > 0 ? `The bio is ${plural(over, 'word')} too long.` : '')
              setBio(value)
            }}
          />
          <p id="artist-bio-count" className={`mt-1.5 text-sm ${words > BIO_WORDS ? 'font-semibold' : 'text-muted'}`}>
            {words > BIO_WORDS
              ? `${plural(words - BIO_WORDS, 'word')} too long`
              : `${plural(words, 'word')}. Leave an empty line to start a new paragraph.`}
          </p>
        </Card>

        {requesting && (
          <div>
            <label htmlFor="artist-note" className="label">
              Message <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id="artist-note"
              className="field"
              placeholder="What did you change, and why?"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        )}

        <div className="form-actions">
          <FormError
            message={
              formError ??
              (save.isError
                ? errorMessage(save.error, 'An artist with that name and role is already listed or waiting for approval.')
                : null)
            }
          />
          <div className="flex justify-end gap-2 max-sm:*:flex-1 not-first:mt-3">
            <button type="button" className="btn-outline" onClick={onClose} disabled={save.isPending}>
              Cancel
            </button>
            <button className="btn-primary" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : requesting ? 'Send request' : artist ? 'Save changes' : 'Add artist'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}

/** A group of fields in its own panel, under a title with an icon. */
function Card({
  icon: Icon,
  title,
  hint,
  className = '',
  children,
}: {
  icon: LucideIcon
  title: string
  hint?: string
  className?: string
  children: ReactNode
}) {
  return (
    // A shade apart from the window in both themes, so each group stands out and the white boxes inside it too.
    <section className={`min-w-0 overflow-hidden rounded-xl border border-line/40 bg-canvas ${className}`}>
      <h3 className="flex flex-wrap items-baseline gap-x-2 border-b border-line/30 bg-accent/10 px-4 py-2.5 font-sans text-base font-semibold tracking-normal sm:px-5">
        <Icon className="size-4 shrink-0 translate-y-0.5 text-sky" aria-hidden />
        {title}
        {hint && <span className="text-sm font-normal text-muted">{hint}</span>}
      </h3>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  )
}

/** A saved date as Month, Day and Year boxes. A date saved without its year leaves the Year box empty. */
function boxesOf(date?: string | null): DateParts {
  if (!date) return { year: '', month: '', day: '' }
  const parts = partsOf(date)
  return hasBirthYear(date) ? parts : { ...parts, year: '' }
}

/** The boxes as a date to save, or '' without a month and day. */
function dateOf(boxes: DateParts) {
  const day = dayOf(boxes)
  return boxes.month && day
    ? `${boxes.year || NO_BIRTH_YEAR}-${boxes.month.padStart(2, '0')}-${day.padStart(2, '0')}`
    : ''
}
