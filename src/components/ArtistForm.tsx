import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { useToast } from '../context/ToastContext'
import { createArtist, saveWithImage, submitArtistEdit, updateArtist, type ImageValue } from '../lib/api'
import { ARTIST_ROLES, BIO_WORDS, GENDERS, SOCIALS } from '../lib/constants'
import { ageOf, errorMessage, hasBirthYear, NO_BIRTH_YEAR, plural, socialName, wordCount, zodiacOf } from '../lib/format'
import type { Artist, ArtistRole, Gender } from '../lib/types'
import { ApprovalNote } from './Approvals'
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
  const [role, setRole] = useState<ArtistRole>(artist?.role ?? 'Actor')
  const [bio, setBio] = useState(artist?.bio ?? '')
  const [nativeName, setNativeName] = useState(artist?.native_name ?? '')
  // The year is optional: some artists only share the month and day.
  const [birth, setBirth] = useState<DateParts>(() => {
    if (!artist?.birthday) return { year: '', month: '', day: '' }
    const parts = partsOf(artist.birthday)
    return hasBirthYear(artist.birthday) ? parts : { ...parts, year: '' }
  })
  const birthday =
    birth.month && dayOf(birth)
      ? `${birth.year || NO_BIRTH_YEAR}-${birth.month.padStart(2, '0')}-${dayOf(birth).padStart(2, '0')}`
      : ''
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

  const save = useMutation({
    mutationFn: () => {
      // A request leaves the artist's current photo alone until it is approved.
      const oldPhoto = requesting ? null : (artist?.photo_url ?? null)
      return saveWithImage('artist-photos', userId, photo, oldPhoto, async (photo_url) => {
        const details = {
          native_name: nativeName.trim() || null,
          birthday: birthday || null,
          gender: gender || null,
          nationality: nationality.trim() || null,
          instagram: socialName('instagram', socials.instagram) || null,
          tiktok: socialName('tiktok', socials.tiktok) || null,
          x: socialName('x', socials.x) || null,
        }
        const input = {
          name: name.trim(),
          role,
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
    setFormError(null)
    if (name.trim()) save.mutate()
  }

  return (
    <Modal
      title={requesting ? 'Request a change' : artist ? 'Edit artist' : 'Add artist'}
      onClose={() => !save.isPending && onClose()}
      wide
    >
      <form onSubmit={submit} className="space-y-6">
        {requesting ? (
          <p className="text-muted">
            Change what needs fixing. The artist stays as it is until an admin approves your request.
          </p>
        ) : (
          !artist && <ApprovalNote />
        )}
        <p className="text-sm text-muted">Only the name is needed. Everything else is optional.</p>

        {/* The photo as it will look on the artist's card, next to who they are. */}
        <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
          <div className="self-start overflow-hidden rounded-xl border border-line/50 [&_div_div]:max-sm:text-3xl">
            <ArtistPhoto src={/^https?:\/\/\S+$/i.test(photo.url) ? photo.url : null} name={name.trim() || '?'} />
          </div>
          <div className="min-w-0 space-y-4">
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
            <ImageField linkOnly showPreview={false} label="Photo" value={photo} onChange={setPhoto} />
          </div>
        </div>

        <fieldset>
          <legend className="label">Role</legend>
          <div className="flex flex-wrap gap-2">
            {ARTIST_ROLES.map((r) => (
              <Chip
                key={r}
                on={role === r}
                onClick={() => {
                  setRole(r)
                  // Saves a tap: an actress is female and an actor usually male. It can still be changed.
                  if (!gender && r === 'Actress') setGender('Female')
                  if (!gender && r === 'Actor') setGender('Male')
                }}
              >
                {r}
              </Chip>
            ))}
          </div>
        </fieldset>

        <FormSection title="Details">
          <fieldset>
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
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 sm:col-span-2">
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
                  {[birth.year && `Age ${ageOf(birthday)}`, zodiacOf(birthday)].filter(Boolean).join(', ')}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="artist-nationality" className="label">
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
        </FormSection>

        <FormSection title="Social media" hint="A username or a profile link">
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
        </FormSection>

        <FormSection title="Bio" hint={`Up to ${BIO_WORDS.toLocaleString()} words`}>
          <div>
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
          </div>
        </FormSection>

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

/** A group of fields under a small heading, set apart by a line. */
function FormSection({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-4 border-t border-line/50 pt-5">
      <h3 className="font-sans text-base font-semibold tracking-normal">
        {title}
        {hint && <span className="ml-2 text-sm font-normal text-muted">{hint}</span>}
      </h3>
      {children}
    </section>
  )
}
