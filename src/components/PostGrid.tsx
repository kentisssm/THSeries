import type { QueryKey } from '@tanstack/react-query'
import { Eye, MessageCircle, Star } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { WATCH_STATUS } from '../lib/constants'
import { releaseDate } from '../lib/format'
import { usePaged } from '../lib/hooks'
import type { Post, RatedPost, WatchlistPost } from '../lib/types'
import { Poster } from './Images'
import { PopupLink } from './PopupLink'
import { PostBadges } from './PostBadges'
import { RatingBadge } from './Rating'
import { ErrorState, Spinner } from './ui'

export function PostCard({ post }: { post: Post | RatedPost | WatchlistPost }) {
  return (
    <article className={`card-kind flex flex-col ${post.type === 'Movie' ? 'kind-movie' : 'kind-series'}`}>
      <div className="relative">
        <Poster src={post.poster_url} title={post.title} />
        <div className="absolute inset-x-1 top-1 flex flex-wrap gap-0.5 sm:inset-x-1.5 sm:top-2 sm:gap-1">
          <PostBadges post={post} className="px-1 py-0.5 text-[0.625rem] sm:px-1.5 sm:text-xs" />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-1.5 sm:p-3">
        <h2 className="line-clamp-2 text-base leading-tight sm:text-xl">
          {/* The ::after overlay makes the whole card clickable with one link. */}
          <PopupLink to={`/post/${post.id}`} className="after:absolute after:inset-0">
            {post.title}
          </PopupLink>
        </h2>
        <div className="text-xs text-muted sm:text-sm">
          <p>{releaseDate(post, true)}</p>
          <p className="line-clamp-1">{post.genres.join(', ')}</p>
        </div>
        {'watchStatus' in post && <p className="text-sm font-semibold">{WATCH_STATUS[post.watchStatus]}</p>}
        {'userScore' in post && (
          <p className="inline-flex items-center gap-1 text-sm font-semibold">
            Rated {post.userScore} <Star className="size-4 fill-gold text-star" aria-label="stars" />
          </p>
        )}
        <div className="mt-auto flex items-center justify-between gap-1 pt-1 sm:gap-2">
          <RatingBadge post={post} />
          <span className="inline-flex items-center gap-1 text-xs text-muted sm:text-sm">
            <MessageCircle className="size-3.5 sm:size-4" aria-hidden />
            {post.comment_count.toLocaleString()}
            <span className="sr-only"> comments</span>
          </span>
        </div>
        <div className="flex items-center justify-between gap-1 text-xs text-muted sm:gap-2 sm:text-sm">
          <Link
            to={`/profile/${post.author.id}`}
            className="relative z-1 min-w-0 truncate py-0.5 hover:text-ink hover:underline"
          >
            by {post.author.username}
          </Link>
          {post.visit_count !== undefined && (
            <span className="inline-flex shrink-0 items-center gap-1">
              <Eye className="size-3.5 sm:size-4" aria-hidden />
              {post.visit_count.toLocaleString()}
              <span className="sr-only"> visits</span>
            </span>
          )}
        </div>
      </div>
    </article>
  )
}

/** A paged grid of posts. Every key starts with 'posts' so one invalidation refreshes them all. */
export function PostGrid({
  queryKey,
  fetchPage,
  empty,
}: {
  queryKey: QueryKey
  fetchPage: (page: number) => Promise<Post[]>
  empty: ReactNode
}) {
  const query = usePaged(['posts', ...queryKey], fetchPage)
  if (query.isPending) return <Spinner label="Loading posts" />
  if (query.isError && !query.items.length) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (!query.items.length) return empty
  return (
    <>
      <div className="card-grid">
        {query.items.map((post) => (
          <PostCard key={post.id} post={post} />
        ))}
      </div>
      <LoadMore query={query} />
    </>
  )
}

export function LoadMore({
  query,
}: {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }
}) {
  if (!query.hasNextPage) return null
  return (
    <div className="mt-8 flex justify-center">
      <button
        type="button"
        className="btn-outline"
        disabled={query.isFetchingNextPage}
        onClick={() => query.fetchNextPage()}
      >
        {query.isFetchingNextPage ? 'Loading…' : 'Load more'}
      </button>
    </div>
  )
}
