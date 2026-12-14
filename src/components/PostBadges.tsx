import { statusOf } from '../lib/format'
import type { ReleaseStatus, Review } from '../lib/types'
import { ReviewBadge } from './Approvals'

const LOOK: Record<ReleaseStatus, string> = {
  Upcoming: 'bg-gold text-deep',
  Ongoing: 'bg-accent text-white',
  Completed: 'bg-white text-deep',
}

/** Movie or Series, where it is in its run, and whether it still needs approval. The parent lays them out. */
export function PostBadges({
  post,
  className,
}: {
  post: Parameters<typeof statusOf>[0] & { review?: Review }
  className: string
}) {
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
      <ReviewBadge review={post.review} className={className} />
    </>
  )
}
