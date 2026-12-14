import { statusOf } from '../lib/format'
import type { ReleaseStatus, Review, Visibility } from '../lib/types'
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
  post: Parameters<typeof statusOf>[0] & { review?: Review; visibility?: Visibility }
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
      {post.visibility === 'soon' ? (
        <span className={`rounded bg-violet font-semibold text-deep ${className}`}>Coming Soon</span>
      ) : status && (
        <span className={`rounded font-semibold ${LOOK[status]} ${className}`}>{status}</span>
      )}
      {post.visibility === 'hidden' && (
        <span className={`rounded bg-violet font-semibold text-deep ${className}`}>Hidden</span>
      )}
      <ReviewBadge review={post.review} className={className} />
    </>
  )
}
