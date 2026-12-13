import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useToast } from '../context/ToastContext'
import { saveWithImage, updateProfile, type ImageValue } from '../lib/api'
import { USERNAME_HINT, USERNAME_PATTERN } from '../lib/constants'
import { errorMessage } from '../lib/format'
import type { Profile } from '../lib/types'
import { ImageField } from './ImageField'
import { Modal } from './Modal'
import { FormError } from './ui'

export function ProfileForm({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [username, setUsername] = useState(profile.username)
  const [bio, setBio] = useState(profile.bio ?? '')
  const [avatar, setAvatar] = useState<ImageValue>({ url: profile.avatar_url ?? '', file: null })

  const save = useMutation({
    mutationFn: () =>
      saveWithImage('avatars', profile.id, avatar, profile.avatar_url, (avatar_url) =>
        updateProfile(profile.id, { username, avatar_url, bio: bio.trim() || null }),
      ),
    onSuccess: () => {
      // The name and avatar also appear on posts and comments.
      queryClient.invalidateQueries()
      toast('Profile saved')
      onClose()
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    save.mutate()
  }

  return (
    <Modal title="Edit profile" onClose={() => !save.isPending && onClose()}>
      <form onSubmit={submit} className="space-y-5">
        <div>
          <label htmlFor="profile-username" className="label">
            Username
          </label>
          <input
            id="profile-username"
            className="field"
            required
            pattern={USERNAME_PATTERN}
            title={USERNAME_HINT}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <p className="mt-1.5 text-sm text-ink/70">{USERNAME_HINT}</p>
        </div>
        <div>
          <label htmlFor="profile-bio" className="label">
            Bio
          </label>
          <textarea
            id="profile-bio"
            className="field"
            rows={4}
            maxLength={500}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
          />
        </div>
        <ImageField label="Avatar" value={avatar} onChange={setAvatar} />
        <FormError message={save.isError ? errorMessage(save.error, 'That username is taken.') : null} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={onClose} disabled={save.isPending}>
            Cancel
          </button>
          <button className="btn-primary" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
