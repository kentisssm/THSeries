import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArtistForm } from '../components/ArtistForm'
import { ArtistPhoto } from '../components/Images'
import { ConfirmModal } from '../components/Modal'
import { PostGrid } from '../components/PostGrid'
import { SocialLinks } from '../components/SocialLinks'
import { EmptyState, ErrorState, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { deleteArtist, getArtist, listPostsByArtist } from '../lib/api'
import { ageOf, birthdayText, errorMessage, zodiacOf } from '../lib/format'
import { useTitle } from '../lib/hooks'
import { NotFoundPage } from './NotFoundPage'

export function ArtistPage() {
  const { id = '' } = useParams()
  const { user, loading, adminRole } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const query = useQuery({ queryKey: ['artists', 'detail', id], queryFn: () => getArtist(id) })
  const artist = query.data
  useTitle(artist?.name)

  const remove = useMutation({
    mutationFn: () => deleteArtist(artist!),
    onSuccess: () => {
      navigate('/artists', { replace: true })
      queryClient.invalidateQueries({ queryKey: ['artists'] })
      queryClient.invalidateQueries({ queryKey: ['posts'] })
      toast('Artist deleted')
    },
    onError: (e) => {
      setConfirming(false)
      toast(errorMessage(e), 'error')
    },
  })

  if (query.isPending) return <Spinner label="Loading artist" />
  if (artist === undefined) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (artist === null) return <NotFoundPage what="artist" />

  const details = [
    ['Native Name', artist.native_name],
    ['Birthday', artist.birthday && birthdayText(artist.birthday)],
    ['Age', artist.birthday && ageOf(artist.birthday)],
    ['Gender', artist.gender],
    ['Nationality', artist.nationality],
    ['Zodiac Sign', artist.birthday && zodiacOf(artist.birthday)],
  ].filter(([, value]) => value || value === 0)

  return (
    <>
      <header className="flex flex-col gap-6 sm:flex-row sm:gap-8">
        <div className="w-44 shrink-0 self-start overflow-hidden rounded-lg border border-line/50 sm:w-64">
          <ArtistPhoto src={artist.photo_url} name={artist.name} />
        </div>
        <div className="min-w-0">
          <h1 className="text-4xl leading-none font-bold break-words sm:text-6xl">{artist.name}</h1>
          <p className="mt-2 font-medium text-muted">{artist.role}</p>
          {details.length > 0 && (
            <dl className="mt-5 grid max-w-2xl grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
              {details.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className="font-medium break-words">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <SocialLinks artist={artist} className="mt-5" />
          {artist.bio && (
            <p className="mt-5 max-w-2xl text-justify leading-relaxed whitespace-pre-wrap">{artist.bio}</p>
          )}
          {!loading && (
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className="btn-outline"
                onClick={() => (user ? setEditing(true) : navigate('/login', { state: { from: `/artists/${id}` } }))}
              >
                <Pencil className="size-4" aria-hidden /> Edit artist
              </button>
              {adminRole && (
                <button type="button" className="btn-outline" onClick={() => setConfirming(true)}>
                  <Trash2 className="size-4" aria-hidden /> Delete
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      <h2 className="mt-10 mb-4 text-3xl">Movies and series</h2>
      <PostGrid
        queryKey={['artist', id]}
        fetchPage={(page) => listPostsByArtist(id, page)}
        empty={
          <EmptyState title="Nothing linked yet">
            <p>Tag {artist.name} when you post a title they worked on and it will show up here.</p>
          </EmptyState>
        }
      />

      {editing && user && <ArtistForm artist={artist} userId={user.id} onClose={() => setEditing(false)} />}
      {confirming && (
        <ConfirmModal
          title="Delete artist?"
          body={`${artist.name} will be removed from the directory and from every post that lists them. This can't be undone.`}
          confirmLabel="Delete artist"
          busy={remove.isPending}
          onConfirm={() => remove.mutate()}
          onClose={() => setConfirming(false)}
        />
      )}
    </>
  )
}
