import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bookmark, ExternalLink, Heart } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { getMyLists, setFavorite, setWatchStatus } from '../lib/api'
import { WATCH_STATUS } from '../lib/constants'
import { errorMessage } from '../lib/format'
import type { WatchStatus } from '../lib/types'

type Lists = Awaited<ReturnType<typeof getMyLists>>

/** Favorite and watchlist controls on a post. */
export function ListButtons({ postId, link }: { postId: string; link?: string | null }) {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const key = ['my-lists', postId, user?.id]
  const { data } = useQuery({ queryKey: key, queryFn: () => getMyLists(postId, user!.id), enabled: Boolean(user) })

  const save = useMutation({
    mutationFn: (change: Partial<Lists>) =>
      change.favorite !== undefined
        ? setFavorite(postId, user!.id, change.favorite)
        : setWatchStatus(postId, user!.id, change.status ?? null),
    onMutate: (change) => queryClient.setQueryData<Lists>(key, (old) => old && { ...old, ...change }),
    onSuccess: (_data, { favorite, status }) => {
      if (favorite !== undefined) toast(favorite ? 'Added to your favorites' : 'Removed from your favorites')
      else toast(status ? `On your watchlist: ${WATCH_STATUS[status]}` : 'Removed from your watchlist')
    },
    onError: (e) => toast(errorMessage(e), 'error'),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: key })
      queryClient.invalidateQueries({ queryKey: ['posts'] }) // the Favorites and My Watchlist pages
    },
  })

  if (loading || (user && !data)) return null
  const logIn = () => navigate('/login', { state: { from: pathname } })

  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        className="btn-outline max-sm:flex-auto"
        aria-pressed={data?.favorite ?? false}
        disabled={save.isPending}
        onClick={() => (data ? save.mutate({ favorite: !data.favorite }) : logIn())}
      >
        <Heart className={`size-4 ${data?.favorite ? 'fill-danger text-danger' : ''}`} aria-hidden />
        {data?.favorite ? 'Favorited' : 'Add to Favorites'}
      </button>
      {data ? (
        <div className="relative max-sm:flex-auto">
          <Bookmark
            className={`pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 ${data.status ? 'fill-sky text-sky' : ''}`}
            aria-hidden
          />
          <select
            aria-label="My Watchlist"
            className="field w-auto pl-9 max-sm:min-w-full font-semibold"
            disabled={save.isPending}
            value={data.status ?? ''}
            onChange={(e) => save.mutate({ status: (e.target.value || null) as WatchStatus | null })}
          >
            <option value="">{data.status ? 'Remove from Watchlist' : 'Add to Watchlist'}</option>
            {Object.entries(WATCH_STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <button type="button" className="btn-outline max-sm:flex-auto" onClick={logIn}>
          <Bookmark className="size-4" aria-hidden /> Add to Watchlist
        </button>
      )}
      {link && (
        <a href={link} target="_blank" rel="noopener noreferrer" className="btn-outline max-sm:flex-auto">
          <ExternalLink className="size-4" aria-hidden /> Open Link
        </a>
      )}
    </div>
  )
}
