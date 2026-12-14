import { statusOf } from '../lib/format'
import type { Post, ReleaseStatus } from '../lib/types'

const LOOK: Record<ReleaseStatus, string> = {
  Upcoming: 'bg-gold text-deep',
  Ongoing: 'bg-accent text-white',
  Completed: 'bg-white text-deep',
}

/** Movie or Series, then where it is in its run. The parent lays them out. */
export function PostBadges({ post, className }: { post: Pick<Post, 'type' | 'release_status' | 'end_date'>; className: string }) {
  const status = statusOf(post)
  return (
    <>
      <span
        className={`rounded font-semibold text-deep ${post.type === 'Movie' ? 'bg-orange' : 'bg-teal'} ${className}`}
      >
        {post.type}
      </span>
      {status && (
        <span className={`rounded font-semibold ${LOOK[status]} ${className}`}>{status}</span>
      )}
    </>
  )
}
