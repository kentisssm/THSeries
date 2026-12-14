import type { Post, ReleaseStatus } from '../lib/types'

const LOOK: Record<ReleaseStatus, string> = {
  Upcoming: 'bg-gold text-deep',
  Ongoing: 'bg-accent text-white',
  Completed: 'bg-white text-deep',
}

/** Movie or Series, then where a series is in its run. The parent lays them out. */
export function PostBadges({ post, className }: { post: Pick<Post, 'type' | 'release_status'>; className: string }) {
  return (
    <>
      <span
        className={`rounded font-semibold text-deep ${post.type === 'Movie' ? 'bg-orange' : 'bg-teal'} ${className}`}
      >
        {post.type}
      </span>
      {post.type === 'Series' && post.release_status && (
        <span className={`rounded font-semibold ${LOOK[post.release_status]} ${className}`}>{post.release_status}</span>
      )}
    </>
  )
}
