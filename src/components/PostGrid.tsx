import type { QueryKey } from '@tanstack/react-query'
import { MessageCircle, Star } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { usePaged } from '../lib/hooks'
import type { Post, RatedPost } from '../lib/types'
import { Poster } from './Images'
import { RatingBadge } from './Rating'
import { ErrorState, Spinner } from './ui'

function PostCard({ post }: { post: Post | RatedPost }) {
  return (
    <article className="card relative flex flex-col overflow-hidden transition-colors hover:border-accent">
      <div className="relative">
        <Poster src={post.poster_url} title={post.title} />
        <span className="absolute top-2 left-2 rounded bg-coral px-2 py-0.5 text-xs font-semibold text-ink">
          {post.type}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h2 className="line-clamp-2 text-xl leading-tight">
          {/* The ::after overlay makes the whole card clickable with one link. */}
          <Link to={`/post/${post.id}`} className="after:absolute after:inset-0">
            {post.title}
          </Link>
        </h2>
        <p className="line-clamp-1 text-sm text-ink/70">{[post.release_year, ...post.genres].join(', ')}</p>
        {'userScore' in post && (
          <p className="inline-flex items-center gap-1 text-sm font-semibold">
            Rated {post.userScore} <Star className="size-4 fill-coral text-ink" aria-label="stars" />
          </p>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <RatingBadge post={post} />
          <span className="inline-flex items-center gap-1 text-sm text-ink/70">
            <MessageCircle className="size-4" aria-hidden />
            {post.comment_count.toLocaleString()}
            <span className="sr-only"> comments</span>
          </span>
        </div>
        <Link
          to={`/profile/${post.author.id}`}
          className="relative z-1 w-fit max-w-full truncate py-0.5 text-sm text-ink/70 hover:text-ink hover:underline"
        >
          by {post.author.username}
        </Link>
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
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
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
