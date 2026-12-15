import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ReviewBanner } from '../components/Approvals'
import { Comments } from '../components/Comments'
import { ArtistPhoto, Avatar, Poster } from '../components/Images'
import { ListButtons } from '../components/ListButtons'
import { ConfirmModal } from '../components/Modal'
import { PopupLink, usePopupClose } from '../components/PopupLink'
import { PostBadges } from '../components/PostBadges'
import { RatingPanel } from '../components/Rating'
import { ReportButton } from '../components/ReportButton'
import { EmptyState, ErrorState, Spinner } from '../components/ui'
import { VisibilityBanner, VisibilityButtons } from '../components/Visibility'
import { useAuth } from '../context/AuthContext'
import { usePostModal } from '../context/PostModalContext'
import { useToast } from '../context/ToastContext'
import { deletePost, getPost, listWaitingEdits, recordVisit } from '../lib/api'
import { CAST_PARTS } from '../lib/constants'
import { dateText, errorMessage, fullDate, plural, releaseDate, timeAgo } from '../lib/format'
import { useTitle } from '../lib/hooks'
import type { PostDetail } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

export function PostPage() {
  const { id = '' } = useParams()
  const { adminRole, loading, roleLoading } = useAuth()
  const post = useQuery({ queryKey: ['posts', 'detail', id], queryFn: () => getPost(id) })
  useTitle(post.data?.title)

  if (post.isPending) return <Spinner label="Loading post" />
  if (post.data === undefined) return <ErrorState error={post.error} onRetry={() => post.refetch()} />
  if (post.data === null) return <NotFoundPage what="post" />
  // Only admins open these before they are in the feed. Everyone else sees them on Home.
  if (post.data.visibility === 'soon' && !adminRole) {
    if (loading || roleLoading) return <Spinner label="Loading post" />
    return (
      <EmptyState title="Coming soon">
        <p>{post.data.title} isn't open yet. Check back later.</p>
        <Link to="/" className="btn-outline">
          Back to Home
        </Link>
      </EmptyState>
    )
  }
  // The comments get their own column by the room there is, which is less in a pop-up than on the page.
  return (
    <div className="@container">
      <PostView key={id} post={post.data} />
    </div>
  )
}

function PostView({ post }: { post: PostDetail }) {
  const { user, adminRole, loading } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const closePopup = usePopupClose()
  const queryClient = useQueryClient()
  const openPostForm = usePostModal()
  const [confirming, setConfirming] = useState(false)
  const mine = user?.id === post.user_id
  const reviews = Boolean(adminRole)
  const published = !post.review || post.review === 'approved'
  // Admins edit any post. Once a post is published, members request changes to their own too.
  const direct = reviews || (mine && post.review !== 'approved')
  // New artists join the cast once an admin approves them. Until then the banner names them.
  const cast = reviews ? post.artists : post.artists.filter((a) => a.review !== 'pending')

  // Wait for the login check, so authors opening their own post are not counted.
  const countable = !loading && !mine && published && post.visibility !== 'hidden'
  useEffect(() => {
    if (countable) recordVisit(post.id)
  }, [countable, post.id])

  const { data: waiting = [] } = useQuery({
    queryKey: ['edits', 'post', post.id, user?.id],
    queryFn: () => listWaitingEdits(post.id),
    enabled: Boolean(user),
  })

  const sentRequest = Boolean(user && waiting.includes(user.id))

  const remove = useMutation({
    mutationFn: () => deletePost(post),
    onSuccess: () => {
      if (closePopup) closePopup()
      else navigate('/feed', { replace: true })
      queryClient.invalidateQueries({ queryKey: ['posts'] })
      toast('Post deleted')
    },
    onError: (e) => {
      setConfirming(false)
      toast(errorMessage(e), 'error')
    },
  })

  return (
    <>
      <ReviewBanner
        item={{ kind: 'post', id: post.id, name: post.title }}
        review={post.review}
        newArtists={post.artists.filter((a) => a.review === 'pending').map((a) => a.name)}
      />
      {adminRole && published && <VisibilityBanner post={post} />}
      {/* Phones: poster beside the title, the rest below. Tablets: poster beside everything.
          Wide screens: comments get their own column. */}
      <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-6 md:grid-cols-[17rem_minmax(0,1fr)] md:grid-rows-[auto_auto_1fr] md:gap-x-8 md:gap-y-8 @min-[82rem]:grid-cols-[20rem_minmax(0,1fr)_minmax(0,26rem)] @min-[82rem]:grid-rows-[auto_1fr] @min-[82rem]:gap-x-10">
        <div className="md:row-span-3 @min-[82rem]:row-span-2">
          <div className="overflow-hidden rounded-lg border border-line/50 md:sticky md:top-22">
            <Poster src={post.poster_url} title={post.title} eager />
          </div>
        </div>

        <header className="min-w-0">
          <h1 className="text-3xl leading-none font-bold break-words sm:text-6xl">{post.title}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <PostBadges post={post} className="px-2.5 py-1 text-sm" />
          </div>
          {/* Beside their labels, or below them on phones, where the poster leaves little room. */}
          <dl className="mt-4 grid gap-x-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-y-3 [&>dt]:text-sm [&>dt]:text-muted max-sm:[&>dt:not(:first-child)]:mt-3">
            <dt className="sm:leading-6">Date</dt>
            <dd className="font-medium">
              {releaseDate(post)}
              {post.type === 'Series' && post.end_date && <> – {dateText(post.end_date)}</>}
            </dd>
            {post.type === 'Series' && post.episodes && (
              <>
                <dt className="sm:leading-6">Episodes</dt>
                <dd className="font-medium">{post.episodes}</dd>
              </>
            )}
            <dt className="sm:leading-9">Genre</dt>
            <dd className="flex flex-wrap gap-2 max-sm:mt-1">
              {post.genres.map((g) => (
                <Link key={g} to={`/feed?genre=${encodeURIComponent(g)}`} className="chip">
                  {g}
                </Link>
              ))}
            </dd>
          </dl>
        </header>

        <div className="min-w-0 space-y-7 max-md:col-span-2 max-sm:space-y-5 @min-[82rem]:max-w-4xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm">
              <Avatar src={post.author.avatar_url} name={post.author.username} />
              <div>
                <Link to={`/profile/${post.author.id}`} className="font-semibold hover:underline">
                  {post.author.username}
                </Link>
                <p className="text-muted">
                  <time dateTime={post.created_at} title={fullDate(post.created_at)}>
                    Posted {timeAgo(post.created_at)}
                  </time>
                  {post.visit_count !== undefined && <> · {plural(post.visit_count, 'visit')}</>}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:flex-1">
              {!loading && !direct && published && !sentRequest && (
                <button type="button" className="btn-outline" onClick={() => openPostForm(post)}>
                  <Pencil className="size-4" aria-hidden /> Request change
                </button>
              )}
              {direct && (
                <button type="button" className="btn-outline" onClick={() => openPostForm(post)}>
                  <Pencil className="size-4" aria-hidden /> Edit
                </button>
              )}
              {adminRole && published && (post.visibility ?? 'public') === 'public' && <VisibilityButtons post={post} />}
              {(mine || adminRole) && (
                <button type="button" className="btn-outline" onClick={() => setConfirming(true)}>
                  <Trash2 className="size-4" aria-hidden /> Delete
                </button>
              )}
              {!mine && !adminRole && published && <ReportButton target="post" id={post.id} />}
            </div>
          </div>

          {published && <ListButtons postId={post.id} link={post.watch_url} />}

          {(reviews ? waiting.length > 0 : sentRequest) && (
            <Link
              to={reviews ? '/edits?kind=posts' : '/edits?tab=sent&kind=posts'}
              className="flex items-center justify-between gap-3 rounded-lg border border-sky bg-accent/15 px-4 py-3 hover:bg-accent/25"
            >
              <span>
                {reviews
                  ? `${plural(waiting.length, 'change request')} waiting for you`
                  : 'Your change request is waiting for approval'}
              </span>
              <span className="shrink-0 font-semibold underline decoration-sky decoration-2 underline-offset-4">
                {reviews ? 'Review' : 'View'}
              </span>
            </Link>
          )}

          {published && <RatingPanel post={post} />}

          <p className="text-justify leading-relaxed sm:text-lg break-words whitespace-pre-wrap">{post.content}</p>

          {cast.length > 0 && (
            <section aria-labelledby="cast-heading">
              <h2 id="cast-heading" className="text-3xl">
                Cast and Artist
              </h2>
              {/* Set like the billing block at the foot of a film poster. */}
              <div className="mt-3 divide-y divide-line/50">
                {[...CAST_PARTS, 'Creator' as const, 'Mascot' as const].map((part) => {
                  const people = cast.filter((a) => a.part === part)
                  if (!people.length) return null
                  return (
                    // Phones: the part above, then two artists a row, each photo over its name.
                    <div key={part} className="py-4 sm:grid sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-x-4">
                      <h3 className="mb-3 font-sans text-sm font-medium text-muted sm:mb-0 sm:pt-1">{part}</h3>
                      <ul className="grid grid-cols-2 gap-x-3 gap-y-5 font-display text-base leading-tight sm:grid-cols-[repeat(auto-fill,minmax(min(17rem,100%),1fr))] sm:gap-x-6 sm:gap-y-4 sm:text-xl">
                        {people.map((a) => (
                          <li key={a.id} className="min-w-0 break-words">
                            <PopupLink
                              to={`/artists/${a.id}`}
                              className="group flex flex-col items-center gap-2 text-center sm:flex-row sm:gap-3 sm:text-left"
                            >
                              {/* The name is right next to it, so screen readers skip the photo. */}
                              <span
                                aria-hidden
                                className="block w-24 shrink-0 overflow-hidden rounded-lg border border-line/50 group-hover:border-sky sm:w-14 [&_div_div]:text-xl"
                              >
                                <ArtistPhoto src={a.photo_url} name={a.name} />
                              </span>
                              <span className="min-w-0">
                                <span className="block font-semibold uppercase decoration-sky decoration-2 underline-offset-4 group-hover:underline">
                                  {a.name}
                                </span>
                                {a.character && (
                                  <span className="mt-0.5 block font-sans text-sm leading-snug text-muted sm:text-base">
                                    as {a.character}
                                  </span>
                                )}
                              </span>
                            </PopupLink>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                })}
              </div>
            </section>
          )}
        </div>

        <div className="min-w-0 max-md:col-span-2 @min-[82rem]:col-start-3 @min-[82rem]:row-span-2 @min-[82rem]:row-start-1">
          {published && <Comments target={{ kind: 'post', id: post.id }} />}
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
    </>
  )
}
