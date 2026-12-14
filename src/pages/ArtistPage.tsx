import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArtistForm } from '../components/ArtistForm'
import { ArtistPhoto } from '../components/Images'
import { ConfirmModal } from '../components/Modal'
import { PostGrid } from '../components/PostGrid'
import { SocialLinks } from '../components/SocialLinks'
import { EmptyState, ErrorState, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { deleteArtist, getArtist, listPostsByArtist, listWaitingArtistEdits } from '../lib/api'
import { ageOf, birthdayText, errorMessage, plural, zodiacOf } from '../lib/format'
import { useTitle } from '../lib/hooks'
import { NotFoundPage } from './NotFoundPage'

export function ArtistPage() {
  const { id = '' } = useParams()
  const { user, loading, roleLoading, adminRole } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const query = useQuery({ queryKey: ['artists', 'detail', id], queryFn: () => getArtist(id) })
  const artist = query.data
  useTitle(artist?.name)

  const { data: waiting = [] } = useQuery({
    queryKey: ['edits', 'artist', id, user?.id],
    queryFn: () => listWaitingArtistEdits(id),
    enabled: Boolean(user && artist),
  })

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
      {/* Phones: the details sit beside the photo, with the name and the rest below. Larger screens: all beside it,
          and on computers the buttons move up beside the name. */}
      <header className="grid grid-cols-[min(11rem,46%)_minmax(0,1fr)] gap-x-4 sm:grid-cols-[16rem_minmax(0,1fr)] sm:grid-rows-[auto_auto_auto_1fr] sm:gap-x-8 lg:grid-cols-[16rem_minmax(0,1fr)_auto] lg:grid-rows-[auto_auto_1fr]">
        <div className="self-start overflow-hidden rounded-lg border border-line/50 sm:row-span-4 lg:col-start-1 lg:row-span-3 lg:row-start-1">
          <ArtistPhoto src={artist.photo_url} name={artist.name} />
        </div>
        <div className="min-w-0 max-sm:col-span-2 max-sm:row-start-2 max-sm:mt-5 lg:col-start-2 lg:row-start-1">
          <h1 className="text-4xl leading-none font-bold break-words sm:text-6xl">{artist.name}</h1>
          <p className="mt-2 font-medium text-muted">{artist.role}</p>
        </div>
        {details.length > 0 && (
          <dl className="flex flex-col gap-3 max-sm:col-start-2 max-sm:row-start-1 max-sm:leading-tight sm:col-start-2 sm:mt-5 sm:grid sm:grid-cols-3 sm:gap-x-6 sm:gap-y-4 lg:col-span-2 lg:row-start-2 lg:grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] lg:border-y lg:border-line/50 lg:py-4">
            {details.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-sm text-muted max-sm:leading-tight">{label}</dt>
                <dd className="font-medium break-words">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="min-w-0 max-sm:col-span-2 sm:col-start-2 lg:col-span-2 lg:row-start-3">
          <SocialLinks artist={artist} className="mt-5" />
          {artist.bio && (
            // Two columns on wide screens, because lines that long are hard to read. A short bio stays in one.
            <p
              className={`mt-5 text-justify leading-relaxed whitespace-pre-wrap ${
                artist.bio.length > 300 ? 'gap-10 xl:columns-2' : 'max-w-3xl'
              }`}
            >
              {artist.bio}
            </p>
          )}
          {waiting.length > 0 && (
            <Link
              to={adminRole ? '/edits?kind=artists' : '/edits?tab=sent&kind=artists'}
              className="mt-5 flex items-center justify-between gap-3 rounded-lg border border-sky bg-accent/15 px-4 py-3 hover:bg-accent/25"
            >
              <span>
                {adminRole
                  ? `${plural(waiting.length, 'change request')} waiting for you`
                  : 'Your change request is waiting for approval'}
              </span>
              <span className="shrink-0 font-semibold underline decoration-sky decoration-2 underline-offset-4">
                {adminRole ? 'Review' : 'View'}
              </span>
            </Link>
          )}
        </div>
        {!loading && !roleLoading && (
          <div className="mt-5 flex items-start gap-2 max-sm:col-span-2 sm:col-start-2 lg:col-start-3 lg:row-start-1 lg:mt-0">
            {(adminRole || !waiting.length) && (
              <button
                type="button"
                className="btn-outline"
                onClick={() => (user ? setEditing(true) : navigate('/login', { state: { from: `/artists/${id}` } }))}
              >
                <Pencil className="size-4" aria-hidden /> {adminRole ? 'Edit artist' : 'Request change'}
              </button>
            )}
            {adminRole && (
              <button type="button" className="btn-outline" onClick={() => setConfirming(true)}>
                <Trash2 className="size-4" aria-hidden /> Delete
              </button>
            )}
          </div>
        )}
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

      {editing && user && (
        <ArtistForm artist={artist} requesting={!adminRole} userId={user.id} onClose={() => setEditing(false)} />
      )}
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
