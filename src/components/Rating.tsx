import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Star } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { getMyRating, setMyRating } from '../lib/api'
import { MAX_SCORE } from '../lib/constants'
import { errorMessage, plural } from '../lib/format'
import type { Post } from '../lib/types'

const SCORES = Array.from({ length: MAX_SCORE }, (_, i) => i + 1)

/** Average and vote count, compact enough for a card. */
export function RatingBadge({ post }: { post: Post }) {
  if (post.avg_rating === null) return <span className="text-sm text-ink/70">No ratings yet</span>
  return (
    <span className="inline-flex items-center gap-1 text-sm text-ink/70">
      <Star className="size-4 fill-coral text-ink" aria-hidden />
      <span className="sr-only">Average rating</span>
      <strong className="font-semibold text-ink">{post.avg_rating.toFixed(1)}</strong>
      <span>
        ({post.rating_count.toLocaleString()}
        <span className="sr-only"> votes</span>)
      </span>
    </span>
  )
}

function StarRow({ className }: { className: string }) {
  return (
    <span className="flex">
      {SCORES.map((n) => (
        <Star key={n} className={`size-6 shrink-0 ${className}`} />
      ))}
    </span>
  )
}

/** Stars filled to a fraction, e.g. 4.3 of 5. */
function AverageStars({ value }: { value: number }) {
  return (
    <span aria-hidden className="relative inline-block">
      <StarRow className="text-ink" />
      <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${(value / MAX_SCORE) * 100}%` }}>
        <StarRow className="fill-coral text-ink" />
      </span>
    </span>
  )
}

export function RatingPanel({ post }: { post: Post }) {
  const { user } = useAuth()
  const toast = useToast()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [hovered, setHovered] = useState<number | null>(null)

  const key = ['my-rating', post.id, user?.id]
  const { data: mine = null, isSuccess } = useQuery({
    queryKey: key,
    queryFn: () => getMyRating(post.id, user!.id),
    enabled: Boolean(user),
  })

  const rate = useMutation({
    mutationFn: (score: number | null) => setMyRating(post.id, user!.id, score),
    onSuccess: (_data, score) => {
      queryClient.setQueryData(key, score)
      // Every list shows averages, so refresh them all.
      return queryClient.invalidateQueries({ queryKey: ['posts'] })
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })

  // While saving, show the score being saved rather than the old one.
  const current = rate.isPending ? (rate.variables ?? 0) : (mine ?? 0)
  const shown = hovered ?? current

  return (
    <section aria-label="Ratings" className="grid gap-6 border-y border-accent/60 py-5 sm:grid-cols-2">
      <div>
        <h2 className="font-sans text-sm font-medium text-ink/70">Community rating</h2>
        {post.avg_rating === null ? (
          <p className="mt-1.5 text-lg font-medium">No ratings yet</p>
        ) : (
          <div className="mt-1 flex items-center gap-3">
            <span className="font-display text-5xl leading-none font-bold">{post.avg_rating.toFixed(1)}</span>
            <div>
              <AverageStars value={post.avg_rating} />
              <p className="text-sm text-ink/70">
                out of {MAX_SCORE}, {plural(post.rating_count, 'vote')}
              </p>
            </div>
          </div>
        )}
      </div>

      <div>
        <h2 className="font-sans text-sm font-medium text-ink/70">Your rating</h2>
        {user ? (
          <>
            <div className="mt-1 -ml-1.5 flex w-fit" onPointerLeave={() => setHovered(null)}>
              {SCORES.map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={!isSuccess || rate.isPending}
                  aria-label={`Rate ${n} out of ${MAX_SCORE}`}
                  aria-pressed={mine === n}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setHovered(n)}
                  onClick={() => rate.mutate(n)}
                  className="rounded p-1.5"
                >
                  <Star className={`size-8 text-ink transition-colors ${n <= shown ? 'fill-coral' : ''}`} />
                </button>
              ))}
            </div>
            <p className="min-h-5 text-sm text-ink/70">
              {mine === null ? (
                'Pick a star to rate it.'
              ) : (
                <>
                  You gave it {mine} out of {MAX_SCORE}.{' '}
                  <button type="button" className="link" disabled={rate.isPending} onClick={() => rate.mutate(null)}>
                    Remove rating
                  </button>
                </>
              )}
            </p>
          </>
        ) : (
          <p className="mt-1.5">
            <Link to="/login" state={{ from: location.pathname }} className="link">
              Log in
            </Link>{' '}
            to rate this title.
          </p>
        )}
      </div>
    </section>
  )
}
