import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useToast } from '../context/ToastContext'
import { createArtist, saveWithImage, updateArtist, type ImageValue } from '../lib/api'
import { ARTIST_ROLES } from '../lib/constants'
import { errorMessage } from '../lib/format'
import type { Artist, ArtistRole } from '../lib/types'
import { ImageField } from './ImageField'
import { Modal } from './Modal'
import { FormError } from './ui'

export function ArtistForm({
  artist,
  userId,
  onClose,
  onSaved,
}: {
  artist?: Artist
  userId: string
  onClose: () => void
  onSaved?: (artist: Artist) => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [name, setName] = useState(artist?.name ?? '')
  const [role, setRole] = useState<ArtistRole>(artist?.role ?? 'Actor')
  const [bio, setBio] = useState(artist?.bio ?? '')
  const [photo, setPhoto] = useState<ImageValue>({ url: artist?.photo_url ?? '', file: null })

  const save = useMutation({
    mutationFn: () =>
      saveWithImage('artist-photos', userId, photo, artist?.photo_url ?? null, (photo_url) => {
        const input = { name: name.trim(), role, bio: bio.trim() || null, photo_url }
        return artist ? updateArtist(artist.id, input) : createArtist(input, userId)
      }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['artists'] })
      queryClient.invalidateQueries({ queryKey: ['posts'] })
      toast(artist ? 'Changes saved' : `${saved.name} added`)
      onClose()
      onSaved?.(saved)
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (name.trim()) save.mutate()
  }

  return (
    <Modal title={artist ? 'Edit artist' : 'Add artist'} onClose={() => !save.isPending && onClose()}>
      <form onSubmit={submit} className="space-y-5">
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
          <label htmlFor="artist-bio" className="label">
            Short bio <span className="font-normal text-ink/70">(optional)</span>
          </label>
          <textarea
            id="artist-bio"
            className="field"
            rows={4}
            maxLength={1000}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
          />
        </div>
        <ImageField label="Photo" value={photo} onChange={setPhoto} />
        <FormError
          message={save.isError ? errorMessage(save.error, 'An artist with that name and role is already listed.') : null}
        />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={onClose} disabled={save.isPending}>
            Cancel
          </button>
          <button className="btn-primary" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : artist ? 'Save changes' : 'Add artist'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
