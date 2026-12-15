import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, CheckCheck, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { countWaiting, listSubmissions, reviewSubmission, type Submission, type SubmissionKind } from '../lib/api'
import { errorMessage, timeAgo } from '../lib/format'
import type { Review } from '../lib/types'
import { ArtistPhoto, Poster } from './Images'
import { ConfirmModal } from './Modal'
import { ErrorState, Spinner } from './ui'

const PATH: Record<SubmissionKind, string> = { post: '/post/', artist: '/artists/', event: '/events/' }

/** Tells members that what they are adding is checked first. What admins add is published straight away. */
export function ApprovalNote({ children }: { children?: string }) {
  const { adminRole, roleLoading } = useAuth()
  if (adminRole || roleLoading) return null
  return <p className="text-muted">{children ?? 'An admin checks this before everyone can see it.'}</p>
}

/** Marks what isn't published yet. Nothing for what is. */
export function ReviewBadge({ review, className }: { review?: Review; className: string }) {
  if (!review || review === 'approved') return null
  return (
    <span className={`rounded bg-violet font-semibold text-deep ${className}`}>
      {review === 'pending' ? 'Waiting for approval' : 'Not approved'}
    </span>
  )
}

/** What is waiting for an admin. Loaded for admins only. */
export function useWaiting(enabled: boolean) {
  return useQuery({
    queryKey: ['approvals', 'waiting'],
    queryFn: () => listSubmissions(),
    enabled,
    refetchInterval: 60_000, // in case the live connection drops
  })
}

/** How much is waiting for an admin, new things and change requests together. */
export function useApprovalCounts(enabled: boolean) {
  const { user } = useAuth()
  const { data: added = [] } = useWaiting(enabled)
  const { data: changes } = useQuery({
    queryKey: ['edits', 'count', user?.id],
    queryFn: countWaiting,
    enabled: enabled && Boolean(user),
    refetchInterval: 60_000,
  })
  const count = (kind: SubmissionKind) => added.filter((s) => s.kind === kind).length
  const artists = count('artist') + (changes?.artists ?? 0)
  const posts = count('post') + (changes?.posts ?? 0)
  const events = count('event')
  return { artists, posts, events, total: artists + posts + events }
}

type Target = Pick<Submission, 'kind' | 'id' | 'name'>

function ReviewButtons({ item, review }: { item: Target; review: Review }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [rejecting, setRejecting] = useState(false)
  const answer = useMutation({
    mutationFn: (approve: boolean) => reviewSubmission(item.kind, item.id, approve),
    onSuccess: (_data, approve) => toast(approve ? 'Approved and published' : 'Rejected'),
    onError: (e) => toast(errorMessage(e), 'error'),
    onSettled: () => {
      setRejecting(false)
      for (const key of ['approvals', 'posts', 'artists', 'events', 'notifications']) {
        queryClient.invalidateQueries({ queryKey: [key] })
      }
    },
  })
  return (
    <div className="flex shrink-0 flex-wrap justify-end gap-2">
      {review === 'pending' && (
        <button
          type="button"
          className="btn-outline"
          aria-label={`Reject ${item.name}`}
          disabled={answer.isPending}
          onClick={() => setRejecting(true)}
        >
          <X className="size-4" aria-hidden /> Reject
        </button>
      )}
      <button
        type="button"
        className="btn-primary"
        aria-label={`Approve ${item.name}`}
        disabled={answer.isPending}
        onClick={() => answer.mutate(true)}
      >
        <Check className="size-4" aria-hidden /> Approve
      </button>
      {rejecting && (
        <ConfirmModal
          title="Reject this?"
          body={
            item.kind === 'artist'
              ? `${item.name} is removed, and the member is told.`
              : `“${item.name}” stays hidden, and the member is told. They can change it and send it again.`
          }
          confirmLabel="Reject"
          busy={answer.isPending}
          onConfirm={() => answer.mutate(false)}
          onClose={() => setRejecting(false)}
        />
      )}
    </div>
  )
}

/** At the top of a page that isn't published: says so, and lets admins answer. */
export function ReviewBanner({
  item,
  review,
  newArtists = [],
}: {
  item: Target
  review?: Review
  /** Names of artists that are published together with it. */
  newArtists?: string[]
}) {
  const { adminRole } = useAuth()
  if (!review || review === 'approved') return null
  const waiting = review === 'pending'
  const text = adminRole
    ? waiting
      ? 'Check this before everyone can see it.'
      : 'Only its owner and the admins can see it.'
    : waiting
      ? 'An admin is checking this. Until then, only you and the admins can see it.'
      : 'You can edit it and send it again, or delete it.'
  return (
    <div
      role="status"
      className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-violet bg-violet/10 px-4 py-3"
    >
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-semibold">{waiting ? 'Waiting for approval' : 'Not approved'}</p>
        <p className="text-sm">{text}</p>
        {newArtists.length > 0 && (
          <p className="text-sm break-words">
            {adminRole
              ? `Approving also publishes new artists: ${newArtists.join(', ')}`
              : `New artists waiting for approval: ${newArtists.join(', ')}. They join the cast once an admin approves them.`}
          </p>
        )}
      </div>
      {adminRole && <ReviewButtons item={item} review={review} />}
    </div>
  )
}

function SubmissionRow({ item, canReview }: { item: Submission; canReview: boolean }) {
  return (
    <li className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
      <div className="w-14 shrink-0 overflow-hidden rounded border border-line/50">
        {item.kind === 'artist' ? (
          <ArtistPhoto src={item.image} name={item.name} />
        ) : (
          <Poster src={item.image} title={item.name} />
        )}
      </div>
      <div className="min-w-0 flex-1 basis-40">
        <p className="text-sm text-muted">{item.label}</p>
        <h3 className="font-sans text-base font-semibold tracking-normal break-words">
          <Link to={PATH[item.kind] + item.id} className="hover:underline">
            {item.name}
          </Link>
        </h3>
        <p className="text-sm text-muted">
          {canReview && item.author && (
            <>
              by{' '}
              <Link to={`/profile/${item.author.id}`} className="font-medium text-ink hover:underline">
                {item.author.username}
              </Link>
              ,{' '}
            </>
          )}
          {timeAgo(item.created_at)}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 max-sm:w-full">
        {canReview ? (
          <>
            <Link to={PATH[item.kind] + item.id} className="btn-outline" aria-label={`Open ${item.name}`}>
              Open
            </Link>
            <ReviewButtons item={item} review={item.review} />
          </>
        ) : (
          <ReviewBadge review={item.review} className="px-2 py-0.5 text-xs" />
        )}
      </div>
    </li>
  )
}

/** What members added of one kind, oldest first, for the admin dashboard. Nothing when none is waiting. */
export function ApprovalQueue({ kind, title }: { kind: SubmissionKind; title: string }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const query = useWaiting(true)
  // The list as it was when the button was pressed, so later ones are never approved unseen.
  const [approvingAll, setApprovingAll] = useState<Submission[] | null>(null)
  const all = useMutation({
    mutationFn: async (items: Submission[]) => {
      const errors: unknown[] = []
      // One at a time. One that can't be approved doesn't stop the rest.
      for (const item of items) {
        try {
          await reviewSubmission(item.kind, item.id, true)
        } catch (e) {
          errors.push(e)
        }
      }
      return errors
    },
    onSuccess: (errors, items) => {
      if (!errors.length) return toast(`${items.length} approved`)
      toast(`Approved ${items.length - errors.length} of ${items.length}. ${errorMessage(errors[0])}`, 'error')
    },
    onSettled: () => {
      setApprovingAll(null)
      return queryClient.invalidateQueries()
    },
  })

  if (query.isPending) return <Spinner />
  if (!query.data) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  const items = query.data.filter((s) => s.kind === kind)
  if (!items.length) return null
  return (
    <section aria-label={title}>
      <h2 className="text-2xl">{title}</h2>
      <div className="mt-1 mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="font-medium">{items.length} waiting for approval</p>
        <button type="button" className="btn-primary" onClick={() => setApprovingAll(items)}>
          <CheckCheck className="size-4" aria-hidden /> Approve all
        </button>
      </div>
      <ul className="space-y-3">
        {items.map((item) => (
          <SubmissionRow key={item.id} item={item} canReview />
        ))}
      </ul>
      {approvingAll && (
        <ConfirmModal
          title={`Approve all ${approvingAll.length}?`}
          body="Everyone can see them straight away."
          confirmLabel={all.isPending ? 'Approving…' : 'Approve all'}
          busy={all.isPending}
          onConfirm={() => all.mutate(approvingAll)}
          onClose={() => !all.isPending && setApprovingAll(null)}
        />
      )}
    </section>
  )
}

/** A member's own things that aren't published. Nothing when there are none. */
export function MySubmissions({ userId }: { userId: string }) {
  const { data = [] } = useQuery({
    queryKey: ['approvals', 'mine', userId],
    queryFn: () => listSubmissions(userId),
  })
  if (!data.length) return null
  return (
    <section aria-labelledby="my-submissions" className="mb-10">
      <h2 id="my-submissions" className="text-2xl">
        Not published yet
      </h2>
      <p className="mt-1 mb-3 text-muted">Only you and the admins can see these.</p>
      <ul className="space-y-3">
        {data.map((item) => (
          <SubmissionRow key={item.id} item={item} canReview={false} />
        ))}
      </ul>
    </section>
  )
}
