import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useToast } from '../context/ToastContext'
import { createArtist, saveWithImage, submitArtistEdit, updateArtist, type ImageValue } from '../lib/api'
import { ARTIST_ROLES, BIO_WORDS, GENDERS, SOCIALS } from '../lib/constants'
import { ageOf, errorMessage, plural, socialName, wordCount, zodiacOf } from '../lib/format'
import type { Artist, ArtistRole, Gender } from '../lib/types'
import { ApprovalNote } from './Approvals'
import { ImageField } from './ImageField'
import { Modal } from './Modal'
import { FormError } from './ui'

/** Adds an artist. For one already listed, admins change it and members request a change. */
export function ArtistForm({
  artist,
  requesting = false,
  userId,
  onClose,
  onSaved,
}: {
  artist?: Artist
  requesting?: boolean
  userId: string
  onClose: () => void
  onSaved?: (artist: Artist) => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [name, setName] = useState(artist?.name ?? '')
  const [role, setRole] = useState<ArtistRole>(artist?.role ?? 'Actor')
  const [bio, setBio] = useState(artist?.bio ?? '')
  const [nativeName, setNativeName] = useState(artist?.native_name ?? '')
  const [birthday, setBirthday] = useState(artist?.birthday ?? '')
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
      onSaved?.(saved)
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (name.trim()) save.mutate()
  }

  return (
    <Modal
      title={requesting ? 'Request a change' : artist ? 'Edit artist' : 'Add artist'}
      onClose={() => !save.isPending && onClose()}
      wide
    >
      <form onSubmit={submit} className="space-y-5">
        {requesting && (
          <p className="text-muted">
            Change what needs fixing. The artist stays as it is until an admin approves your request.
          </p>
        )}
        {!artist && <ApprovalNote />}
        <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
          <div className="grid min-w-0 content-start gap-x-5 gap-y-5 sm:grid-cols-2">
            <div>
              <label htmlFor="artist-name" className="label">
                Name
              </label>
              <input
                id="artist-name"
                className="field"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="artist-native" className="label">
                Native Name <span className="font-normal text-muted">(optional)</span>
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
            <div>
              <label htmlFor="artist-role" className="label">
                Role
              </label>
              <select
                id="artist-role"
                className="field"
                value={role}
                onChange={(e) => setRole(e.target.value as ArtistRole)}
              >
                {ARTIST_ROLES.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="artist-gender" className="label">
                Gender <span className="font-normal text-muted">(optional)</span>
              </label>
              <select
                id="artist-gender"
                className="field"
                value={gender}
                onChange={(e) => setGender(e.target.value as Gender | '')}
              >
                <option value="">Not set</option>
                {GENDERS.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="artist-birthday" className="label">
                Birthday <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id="artist-birthday"
                className="field"
                type="date"
                min="1800-01-01"
                max={new Date().toLocaleDateString('en-CA')} // YYYY-MM-DD
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
              />
              {birthday && (
                <p className="mt-1.5 text-sm text-muted">
                  Age {ageOf(birthday)}, {zodiacOf(birthday)}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="artist-nationality" className="label">
                Nationality <span className="font-normal text-muted">(optional)</span>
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
            <fieldset className="min-w-0 sm:col-span-2">
              <legend className="label">
                Social media <span className="font-normal text-muted">(username or profile link, optional)</span>
              </legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {SOCIALS.map(({ key, label }) => (
                  <div key={key} className="min-w-0">
                    <label htmlFor={`artist-${key}`} className="mb-1 block text-sm text-muted">
                      {label}
                    </label>
                    <input
                      id={`artist-${key}`}
                      className="field"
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
                ))}
              </div>
            </fieldset>
          </div>

          <div className="min-w-0 space-y-5">
            <div>
              <label htmlFor="artist-bio" className="label">
                Bio <span className="font-normal text-muted">(up to {BIO_WORDS.toLocaleString()} words, optional)</span>
              </label>
              <textarea
                id="artist-bio"
                className="field"
                rows={10}
                maxLength={10000}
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
            <ImageField linkOnly label="Photo" value={photo} onChange={setPhoto} />
          </div>
        </div>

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
              save.isError ? errorMessage(save.error, 'An artist with that name and role is already listed or waiting for approval.') : null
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
