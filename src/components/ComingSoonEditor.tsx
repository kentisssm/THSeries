import { useQuery } from '@tanstack/react-query'
import { EyeOff, Rocket, Plus, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePostModal } from '../context/PostModalContext'
import { listNotPublic } from '../lib/api'
import { releaseDate, statusOf } from '../lib/format'
import type { Post } from '../lib/types'
import { Poster } from './Images'
import { ErrorState, Spinner } from './ui'
import { VisibilityButtons } from './Visibility'

/** For admins: the posts that aren't in the feed, and which of them are on Home under Coming Soon. */
export function ComingSoonEditor() {
  const openPostForm = usePostModal()
  const { data, error, isPending, refetch } = useQuery({ queryKey: ['posts', 'not-public'], queryFn: listNotPublic })
  if (isPending) return <Spinner />
  if (!data) return <ErrorState error={error} onRetry={() => refetch()} />
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4 rounded-lg border border-dashed border-violet/60 bg-violet/5 p-4">
        <p className="min-w-0 flex-1 basis-64 text-sm text-muted">
          To keep a new post out of the feed, choose Coming Soon or Hidden under “Who can see this” in its form. To hide
          one that is already posted, open it and press Hide.
        </p>
        <button type="button" className="btn-primary" onClick={() => openPostForm(undefined, 'soon')}>
          <Plus className="size-4" aria-hidden /> Add to Coming Soon
        </button>
      </div>
      <Group
        title="Coming Soon"
        note="Everyone sees these on Home. Only admins can open them."
        icon={Rocket}
        posts={data.filter((p) => p.visibility === 'soon')}
        empty="Nothing here yet, so the section doesn't show on Home."
      />
      <Group
        title="Hidden"
        note="Only admins see these."
        icon={EyeOff}
        posts={data.filter((p) => p.visibility === 'hidden')}
        empty="Nothing is hidden."
      />
    </div>
  )
}

function Group({
  title,
  note,
  icon: Icon,
  posts,
  empty,
}: {
  title: string
  note: string
  icon: LucideIcon
  posts: Post[]
  empty: string
}) {
  return (
    <section aria-label={title} className="overflow-hidden rounded-xl border border-line/50 bg-panel">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line/50 bg-violet/15 px-3 py-2.5 sm:px-4">
        <Icon className="size-5 shrink-0" aria-hidden />
        <h2 className="text-2xl leading-tight">
          {title} ({posts.length})
        </h2>
        <p className="text-sm text-muted max-sm:w-full sm:ml-auto">{note}</p>
      </div>
      {posts.length ? (
        <ul className="grid gap-3 p-3 sm:p-4 lg:grid-cols-2 min-[100rem]:grid-cols-3">
          {posts.map((post) => (
            <li key={post.id} className="card flex gap-4 p-3">
              <span aria-hidden className="block w-20 shrink-0 self-start overflow-hidden rounded">
                <Poster src={post.poster_url} title="" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Link to={`/post/${post.id}`} className="font-semibold break-words hover:underline">
                  {post.title}
                </Link>
                <p className="text-sm text-muted">
                  {post.type}, {releaseDate(post, true)}
                  {statusOf(post) !== 'Upcoming' && '. The release date has passed.'}
                </p>
                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  <VisibilityButtons post={post} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-6 text-center text-sm text-muted">{empty}</p>
      )}
    </section>
  )
}
