import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Comments } from '../components/Comments'
import { Avatar, Poster } from '../components/Images'
import { ConfirmModal } from '../components/Modal'
import { RatingPanel } from '../components/Rating'
import { ReportButton } from '../components/ReportButton'
import { ErrorState, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { usePostModal } from '../context/PostModalContext'
import { useToast } from '../context/ToastContext'
import { deletePost, getPost } from '../lib/api'
import { errorMessage, fullDate, timeAgo } from '../lib/format'
import { useTitle } from '../lib/hooks'
import type { PostDetail } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

export function PostPage() {
  const { id = '' } = useParams()
  const post = useQuery({ queryKey: ['posts', 'detail', id], queryFn: () => getPost(id) })
  useTitle(post.data?.title)

  if (post.isPending) return <Spinner label="Loading post" />
  if (post.data === undefined) return <ErrorState error={post.error} onRetry={() => post.refetch()} />
  if (post.data === null) return <NotFoundPage what="post" />
  return <PostView key={id} post={post.data} />
}

function PostView({ post }: { post: PostDetail }) {
  const { user, adminRole } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const openPostForm = usePostModal()
  const [confirming, setConfirming] = useState(false)
  const mine = user?.id === post.user_id

  const remove = useMutation({
    mutationFn: () => deletePost(post),
    onSuccess: () => {
      navigate('/', { replace: true })
      queryClient.invalidateQueries({ queryKey: ['posts'] })
      toast('Post deleted')
    },
    onError: (e) => {
      setConfirming(false)
      toast(errorMessage(e), 'error')
    },
  })

  return (
    <div className="grid gap-x-10 gap-y-8 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
      <div className="w-full max-w-48 md:max-w-none">
        <div className="overflow-hidden rounded-lg border border-line/50 md:sticky md:top-24">
          <Poster src={post.poster_url} title={post.title} eager />
        </div>
      </div>

      <div className="max-w-3xl space-y-8">
        <header>
          <h1 className="text-4xl leading-none font-bold break-words sm:text-6xl">{post.title}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="rounded bg-teal px-2.5 py-1 text-sm font-semibold text-canvas">{post.type}</span>
            <span className="mr-1 font-medium">{post.release_year}</span>
            {post.genres.map((g) => (
              <Link key={g} to={`/?genre=${encodeURIComponent(g)}`} className="chip">
                {g}
              </Link>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm">
              <Avatar src={post.author.avatar_url} name={post.author.username} />
              <div>
                <Link to={`/profile/${post.author.id}`} className="font-semibold hover:underline">
                  {post.author.username}
                </Link>
                <time dateTime={post.created_at} title={fullDate(post.created_at)} className="block text-muted">
                  Posted {timeAgo(post.created_at)}
                </time>
              </div>
            </div>
            <div className="flex gap-2">
              {mine && (
                <button type="button" className="btn-outline" onClick={() => openPostForm(post)}>
                  <Pencil className="size-4" aria-hidden /> Edit
                </button>
              )}
              {(mine || adminRole) && (
                <button type="button" className="btn-outline" onClick={() => setConfirming(true)}>
                  <Trash2 className="size-4" aria-hidden /> Delete
                </button>
              )}
              {!mine && !adminRole && <ReportButton target="post" id={post.id} />}
            </div>
          </div>
        </header>

        <RatingPanel post={post} />

        <p className="text-lg leading-relaxed break-words whitespace-pre-wrap">{post.content}</p>

        {post.artists.length > 0 && (
          <section aria-labelledby="cast-heading">
            <h2 id="cast-heading" className="text-3xl">
              Cast and artists
            </h2>
            {/* Set like the billing block at the foot of a film poster. */}
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 font-display text-2xl leading-tight">
              {post.artists.map((a) => (
                <li key={a.id}>
                  <Link to={`/artists/${a.id}`} className="group">
                    <span className="text-lg text-muted lowercase">{a.role} </span>
                    <span className="font-semibold uppercase decoration-sky decoration-2 underline-offset-4 group-hover:underline">
                      {a.name}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <Comments postId={post.id} />
      </div>

      {confirming && (
        <ConfirmModal
          title="Delete post?"
          body={`“${post.title}” will be removed along with its ratings and comments. This can't be undone.`}
          confirmLabel="Delete post"
          busy={remove.isPending}
          onConfirm={() => remove.mutate()}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  )
}
