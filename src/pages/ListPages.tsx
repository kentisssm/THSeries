import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { EventCard } from '../components/EventCard'
import { LoadMore, PostGrid } from '../components/PostGrid'
import { Chip, EmptyState, ErrorState, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { listFavorites, listSavedEvents, listWatchlist } from '../lib/api'
import { WATCH_STATUS } from '../lib/constants'
import { usePaged, useTitle } from '../lib/hooks'
import type { WatchStatus } from '../lib/types'

const browse = (
  <Link to="/feed" className="btn-outline">
    Browse posts
  </Link>
)

export function FavoritesPage() {
  useTitle('Favorites')
  const { user, loading } = useAuth()
  if (loading) return <Spinner />
  if (!user) return <Navigate to="/login" state={{ from: '/favorites' }} replace />

  return (
    <>
      <h1 className="text-4xl sm:text-5xl">Favorites</h1>
      <p className="mt-1 mb-6 text-muted">Only you see this list.</p>
      <PostGrid
        queryKey={['favorites', user.id]}
        fetchPage={(page) => listFavorites(user.id, page)}
        empty={
          <EmptyState title="No favorites yet">
            <p>Open a movie or series and choose Add to Favorites.</p>
            {browse}
          </EmptyState>
        }
      />
    </>
  )
}

export function SavedEventsPage() {
  useTitle('Saved Events')
  const { user, loading } = useAuth()
  if (loading) return <Spinner />
  if (!user) return <Navigate to="/login" state={{ from: '/saved-events' }} replace />

  return (
    <>
      <h1 className="text-4xl sm:text-5xl">Saved Events</h1>
      <p className="mt-1 mb-6 text-muted">Only you see this list.</p>
      <SavedEvents userId={user.id} />
    </>
  )
}

function SavedEvents({ userId }: { userId: string }) {
  const query = usePaged(['events', 'saved', userId], (page) => listSavedEvents(userId, page))
  if (query.isPending) return <Spinner label="Loading events" />
  if (query.isError && !query.items.length) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (!query.items.length) {
    return (
      <EmptyState title="No saved events yet">
        <p>Open a FanMeet or event and press Save.</p>
        <Link to="/events" className="btn-outline">
          Browse events
        </Link>
      </EmptyState>
    )
  }
  return (
    <>
      <div className="card-grid">
        {query.items.map((e) => (
          <EventCard key={e.id} event={e} />
        ))}
      </div>
      <LoadMore query={query} />
    </>
  )
}

export function WatchlistPage() {
  useTitle('My Watchlist')
  const { user, loading } = useAuth()
  const [params, setParams] = useSearchParams()
  const param = params.get('status') ?? ''
  const status = Object.hasOwn(WATCH_STATUS, param) ? (param as WatchStatus) : null
  if (loading) return <Spinner />
  if (!user) return <Navigate to="/login" state={{ from: '/watchlist' }} replace />

  return (
    <>
      <h1 className="text-4xl sm:text-5xl">My Watchlist</h1>
      <p className="mt-1 text-muted">Only you see this list.</p>
      <div role="group" aria-label="Status" className="mt-5 mb-6 flex flex-wrap gap-2">
        <Chip on={!status} onClick={() => setParams({}, { replace: true })}>
          All
        </Chip>
        {(Object.keys(WATCH_STATUS) as WatchStatus[]).map((key) => (
          <Chip key={key} on={status === key} onClick={() => setParams({ status: key }, { replace: true })}>
            {WATCH_STATUS[key]}
          </Chip>
        ))}
      </div>
      <PostGrid
        queryKey={['watchlist', user.id, status]}
        fetchPage={(page) => listWatchlist(user.id, status, page)}
        empty={
          <EmptyState title={status ? `Nothing under ${WATCH_STATUS[status]}` : 'Your watchlist is empty'}>
            <p>Open a movie or series and choose Add to Watchlist.</p>
            {browse}
          </EmptyState>
        }
      />
    </>
  )
}
