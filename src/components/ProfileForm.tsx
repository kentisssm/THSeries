import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../context/ToastContext'
import { saveWithImage, updateProfile, type ImageValue } from '../lib/api'
import { errorMessage } from '../lib/format'
import type { Profile } from '../lib/types'
import { ImageField } from './ImageField'
import { Modal } from './Modal'
import { FormError } from './ui'

export function ProfileForm({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [bio, setBio] = useState(profile.bio ?? '')
  const [avatar, setAvatar] = useState<ImageValue>({ url: profile.avatar_url ?? '', file: null })

  const save = useMutation({
    mutationFn: () =>
      saveWithImage('avatars', profile.id, avatar, profile.avatar_url, (avatar_url) =>
        updateProfile(profile.id, { avatar_url, bio: bio.trim() || null }),
      ),
    onSuccess: () => {
      // The avatar also appears on posts and comments.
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
        <ImageField label="Avatar" value={avatar} onChange={setAvatar} />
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
        <p className="text-sm text-muted">
          To change your username,{' '}
          <Link to="/settings/security" className="link">
            open settings
          </Link>
          .
        </p>
        <FormError message={save.isError ? errorMessage(save.error) : null} />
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
