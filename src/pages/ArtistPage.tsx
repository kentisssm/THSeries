import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ReviewBanner } from '../components/Approvals'
import { ArtistForm } from '../components/ArtistForm'
import { Bio } from '../components/Bio'
import { EventCard } from '../components/EventCard'
import { ArtistPhoto } from '../components/Images'
import { ConfirmModal } from '../components/Modal'
import { usePopupClose } from '../components/PopupLink'
import { LoadMore, PostCard } from '../components/PostGrid'
import { SocialLinks } from '../components/SocialLinks'
import { EmptyState, ErrorState, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { deleteArtist, getArtist, listEventsByArtist, listPostsByArtist, listWaitingArtistEdits } from '../lib/api'
import { CAST_PARTS, rolesText, shownPart } from '../lib/constants'
import { ageOf, birthdayText, errorMessage, hasBirthYear, localDate, plural, zodiacOf } from '../lib/format'
import { usePaged, useTitle } from '../lib/hooks'
import type { Artist, CastPart } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

export function ArtistPage() {
  const { id = '' } = useParams()
  const { user, loading, roleLoading, adminRole } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const closePopup = usePopupClose()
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
      if (closePopup) closePopup()
      else navigate('/artists', { replace: true })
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
    ['Died', artist.death_date && birthdayText(artist.death_date)],
    // For someone who has died: their age on that day, when both years are known.
    [
      artist.death_date ? 'Age at Death' : 'Age',
      artist.birthday &&
        (artist.death_date
          ? hasBirthYear(artist.death_date)
            ? ageOf(artist.birthday, localDate(artist.death_date))
            : null
          : ageOf(artist.birthday)),
    ],
    ['Gender', artist.gender],
    ['Nationality', artist.nationality],
    ['Zodiac Sign', artist.birthday && zodiacOf(artist.birthday)],
  ].filter((row): row is [string, string | number] => Boolean(row[1]) || row[1] === 0)

  return (
    <>
      <ReviewBanner item={{ kind: 'artist', id, name: artist.name }} review={artist.review} />
      {/* Phones: the details sit beside the photo, with the name and the rest below. Larger screens: all beside it,
          and on computers the buttons move up beside the name. */}
      <header className="grid grid-cols-[min(11rem,46%)_minmax(0,1fr)] gap-x-4 sm:grid-cols-[16rem_minmax(0,1fr)] sm:grid-rows-[auto_auto_auto_1fr] sm:gap-x-8 lg:grid-cols-[16rem_minmax(0,1fr)_auto] lg:grid-rows-[auto_auto_1fr]">
        <div className="self-start overflow-hidden rounded-lg border border-line/50 sm:row-span-4 lg:col-start-1 lg:row-span-3 lg:row-start-1">
          <ArtistPhoto src={artist.photo_url} name={artist.name} />
        </div>
        <div className="min-w-0 max-sm:col-span-2 max-sm:row-start-2 max-sm:mt-5 lg:col-start-2 lg:row-start-1">
          <h1 className="text-4xl leading-none font-bold break-words sm:text-6xl">{artist.name}</h1>
          <p className="mt-2 font-medium text-muted">{rolesText(artist)}</p>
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
          {artist.bio && <Bio key={id} text={artist.bio} />}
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

      <ArtistCredits artist={artist} />

      <ArtistEvents id={id} />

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

const PANEL_TITLE = 'text-2xl leading-tight'

/** A framed group of cards with its name on a strip along the top. */
function Panel({
  title,
  label,
  note,
  strip = 'bg-accent/15',
  children,
}: {
  title: ReactNode
  label: string
  note?: string
  /** The colour of the strip. */
  strip?: string
  children: ReactNode
}) {
  return (
    <section aria-label={label} className="overflow-hidden rounded-xl border border-line/50 bg-panel">
      <div className={`flex items-center justify-between gap-3 border-b border-line/50 px-3 py-2.5 sm:px-4 ${strip}`}>
        {title}
        {note && <span className="shrink-0 text-sm font-medium text-ink">{note}</span>}
      </div>
      <div className="p-2 sm:p-4">{children}</div>
    </section>
  )
}

const CREDIT_TITLES: Partial<Record<CastPart, string>> = {
  'Main Role': 'Main Roles',
  'Support Role': 'Support Roles',
  'Guest Role': 'Guest Roles',
}

/** Their movies and series, in a separate card for each kind of part. */
function ArtistCredits({ artist }: { artist: Artist }) {
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ['posts', 'artist', artist.id],
    queryFn: () => listPostsByArtist(artist.id),
  })
  const groups = [...CAST_PARTS, 'Creator' as const, 'Mascot' as const]
    .map((part) => ({ part, posts: (data ?? []).filter((p) => shownPart(p.part ?? artist.role) === part) }))
    .filter((g) => g.posts.length > 0)
  return (
    <section aria-labelledby="artist-credits">
      <h2 id="artist-credits" className="mt-10 mb-4 text-3xl">
        Movies &amp; Series
      </h2>
      {isPending ? (
        <Spinner label="Loading posts" />
      ) : !data ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : groups.length === 0 ? (
        <EmptyState title="Nothing linked yet">
          <p>Tag {artist.name} when you post a title they worked on and it will show up here.</p>
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map(({ part, posts }) => {
            const title = CREDIT_TITLES[part] ?? part
            return (
              <Panel key={part} title={<h3 className={PANEL_TITLE}>{title}</h3>} label={title} note={plural(posts.length, 'title')}>
                <div className="card-grid">
                  {posts.map((post) => (
                    <PostCard key={post.id} post={post} />
                  ))}
                </div>
              </Panel>
            )
          })}
        </div>
      )}
    </section>
  )
}

function ArtistEvents({ id }: { id: string }) {
  const query = usePaged(['events', 'artist', id], (page) => listEventsByArtist(id, page))
  return (
    <section aria-labelledby="artist-events" className="mt-10 border-t border-line/50 pt-8">
      <h2 id="artist-events" className="mb-4 text-3xl">
        FanMeets &amp; Events
      </h2>
      <Panel
        title={<h3 className={PANEL_TITLE}>All Events</h3>}
        label="All Events"
        strip="bg-pink/15"
        // With more still to load, the total isn't known yet.
        note={query.items.length && !query.hasNextPage ? plural(query.items.length, 'event') : undefined}
      >
        {query.isPending ? (
          <Spinner label="Loading events" />
        ) : query.isError && !query.items.length ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : query.items.length === 0 ? (
          <p className="text-muted">No fan meets or events yet.</p>
        ) : (
          <>
            <div className="card-grid">
              {query.items.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
            <LoadMore query={query} />
          </>
        )}
      </Panel>
    </section>
  )
}
