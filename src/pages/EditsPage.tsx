import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Undo2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { Avatar, Poster } from '../components/Images'
import { ConfirmModal } from '../components/Modal'
import { LoadMore } from '../components/PostGrid'
import { EmptyState, ErrorState, Segmented, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { listEdits, reviewEdit, withdrawEdit } from '../lib/api'
import { MONTHS } from '../lib/constants'
import { errorMessage, timeAgo } from '../lib/format'
import { usePaged, useTitle } from '../lib/hooks'
import type { Artist, PostEdit } from '../lib/types'

type Action = 'approve' | 'reject' | 'withdraw'

const COPY: Record<Action, { title: string; body: string; confirm: string; done: string }> = {
  approve: {
    title: 'Approve this edit?',
    body: 'Your post changes straight away. You can still edit it yourself afterwards.',
    confirm: 'Approve edit',
    done: 'Edit approved. Your post is updated.',
  },
  reject: {
    title: 'Reject this edit?',
    body: 'Your post stays as it is, and the member is told.',
    confirm: 'Reject edit',
    done: 'Edit rejected',
  },
  withdraw: {
    title: 'Withdraw this edit?',
    body: 'The publisher will no longer see it.',
    confirm: 'Withdraw edit',
    done: 'Edit withdrawn',
  },
}

const monthName = (month?: number | null) => (month ? MONTHS[month - 1] : 'Not set')

/** Edits other members suggested for your posts, and the ones you suggested for theirs. */
export function EditsPage() {
  useTitle('Edit requests')
  const { user, loading } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'sent' ? 'sent' : 'review'
  if (loading) return <Spinner />
  if (!user) return <Navigate to="/login" state={{ from: tab === 'sent' ? '/edits?tab=sent' : '/edits' }} replace />

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-4xl sm:text-5xl">Edit requests</h1>
      <p className="mt-1 text-muted">Members can suggest edits to a post. Its publisher decides.</p>
      <div className="mt-6 mb-6 w-fit">
        <Segmented
          label="Show"
          options={[
            { value: 'review', label: 'For you to review' },
            { value: 'sent', label: 'Sent by you' },
          ]}
          value={tab}
          onChange={(v) => setParams(v === 'sent' ? { tab: v } : {}, { replace: true })}
        />
      </div>
      <Edits key={tab} userId={user.id} tab={tab} />
    </div>
  )
}

function Edits({ userId, tab }: { userId: string; tab: 'review' | 'sent' }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const query = usePaged(['edits', tab, userId], (page) => listEdits(userId, tab, page))
  const [pending, setPending] = useState<{ edit: PostEdit; action: Action } | null>(null)
  const act = useMutation({
    mutationFn: ({ edit, action }: { edit: PostEdit; action: Action }) =>
      action === 'withdraw' ? withdrawEdit(edit) : reviewEdit(edit, action === 'approve', userId),
    onSuccess: (_data, { action }) => toast(COPY[action].done),
    onError: (e) => toast(errorMessage(e), 'error'),
    onSettled: () => {
      setPending(null)
      for (const key of ['edits', 'posts', 'notifications']) queryClient.invalidateQueries({ queryKey: [key] })
    },
  })

  if (query.isPending) return <Spinner />
  if (query.isError && !query.items.length) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (!query.items.length) {
    return (
      <EmptyState title={tab === 'review' ? 'Nothing to review' : 'No edits sent yet'}>
        <p>
          {tab === 'review'
            ? 'When someone suggests an edit to one of your posts, it shows up here.'
            : 'Open any post and choose Suggest edit.'}
        </p>
      </EmptyState>
    )
  }
  return (
    <>
      <ul className="space-y-4">
        {query.items.map((edit) => (
          <li key={edit.id} className="card p-4 sm:p-5">
            <EditCard edit={edit} sent={tab === 'sent'} onAction={(action) => setPending({ edit, action })} />
          </li>
        ))}
      </ul>
      <LoadMore query={query} />
      {pending && (
        <ConfirmModal
          title={COPY[pending.action].title}
          body={COPY[pending.action].body}
          confirmLabel={COPY[pending.action].confirm}
          busy={act.isPending}
          onConfirm={() => act.mutate(pending)}
          onClose={() => !act.isPending && setPending(null)}
        />
      )}
    </>
  )
}

const STATUS = {
  pending: { label: 'Waiting for the publisher', look: 'bg-gold text-deep' },
  approved: { label: 'Approved', look: 'bg-teal text-deep' },
  rejected: { label: 'Not approved', look: 'border border-line/50 text-muted' },
}

function EditCard({ edit, sent, onAction }: { edit: PostEdit; sent: boolean; onAction: (action: Action) => void }) {
  const { post, changes: c } = edit
  // Once answered, the post may have moved on, so a "Now" column would mislead.
  const compare = edit.status === 'pending'
  const names = (artists: Artist[]) => artists.map((a) => `${a.name} (${a.role.toLowerCase()})`).join(', ') || 'None'
  const text = (label: string, now: string, next: string) => (
    <Change
      label={label}
      now={compare && <Marked text={now} other={next} />}
      next={compare ? <Marked text={next} other={now} /> : <Marked text={next} other={next} />}
    />
  )

  return (
    <article>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Avatar src={edit.author.avatar_url} name={edit.author.username} />
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="font-sans text-base leading-snug font-normal tracking-normal break-words">
            <Link to={`/profile/${edit.author.id}`} className="font-semibold hover:underline">
              {sent ? 'You' : edit.author.username}
            </Link>{' '}
            suggested an edit to{' '}
            <Link to={`/post/${post.id}`} className="font-semibold hover:underline">
              {post.title}
            </Link>
          </h2>
          <p className="text-sm text-muted">{timeAgo(edit.created_at)}</p>
        </div>
        {sent && (
          <span className={`rounded px-2 py-0.5 text-xs font-semibold ${STATUS[edit.status].look}`}>
            {STATUS[edit.status].label}
          </span>
        )}
      </div>

      {edit.note && <p className="mt-3 break-words whitespace-pre-wrap">“{edit.note}”</p>}

      <dl className="mt-4 divide-y divide-line/50 border-y border-line/50">
        {c.title !== undefined && text('Title', post.title, c.title)}
        {c.type !== undefined && text('Type', post.type, c.type)}
        {c.release_year !== undefined && text('Release year', String(post.release_year), String(c.release_year))}
        {c.release_month !== undefined && text('Release month', monthName(post.release_month), monthName(c.release_month))}
        {c.episodes !== undefined &&
          text('Number of episodes', String(post.episodes ?? 'Not set'), String(c.episodes ?? 'Not set'))}
        {c.genres !== undefined && text('Genres', post.genres.join(', ') || 'None', c.genres.join(', '))}
        {c.content !== undefined && text('Synopsis or review', post.content, c.content)}
        {c.artist_ids !== undefined && text('Cast and Artist', names(post.artists), names(edit.artists))}
        {c.poster_url !== undefined && (
          <Change
            label="Poster"
            now={compare && <SmallPoster src={post.poster_url} title={post.title} />}
            next={<SmallPoster src={c.poster_url} title={c.title ?? post.title} />}
          />
        )}
      </dl>

      {edit.status === 'pending' && (
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {sent ? (
            <button type="button" className="btn-outline" onClick={() => onAction('withdraw')}>
              <Undo2 className="size-4" aria-hidden /> Withdraw
            </button>
          ) : (
            <>
              <button type="button" className="btn-outline" onClick={() => onAction('reject')}>
                <X className="size-4" aria-hidden /> Reject
              </button>
              <button type="button" className="btn-primary" onClick={() => onAction('approve')}>
                <Check className="size-4" aria-hidden /> Approve
              </button>
            </>
          )}
        </div>
      )}
    </article>
  )
}

function Change({ label, now, next }: { label: string; now: ReactNode; next: ReactNode }) {
  return (
    <div className="py-3">
      <dt className="font-semibold">{label}</dt>
      <dd className={`mt-1.5 grid gap-3 text-sm ${now ? 'sm:grid-cols-2' : ''}`}>
        {now && (
          <div className="min-w-0">
            <p className="mb-0.5 text-muted">Now</p>
            {now}
          </div>
        )}
        <div className="min-w-0">
          <p className="mb-0.5 text-muted">Suggested</p>
          {next}
        </div>
      </dd>
    </div>
  )
}

function SmallPoster({ src, title }: { src: string | null; title: string }) {
  return (
    <div className="w-28 overflow-hidden rounded border border-line/50">
      <Poster src={src} title={title} />
    </div>
  )
}

/** Highlights the part of `text` that differs from `other`: everything between their shared start and end. */
function Marked({ text, other }: { text: string; other: string }) {
  const a = text.split(/(\s+)/)
  const b = other.split(/(\s+)/)
  const shortest = Math.min(a.length, b.length)
  let start = 0
  while (start < shortest && a[start] === b[start]) start++
  let end = 0
  while (end < shortest - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const middle = a.slice(start, a.length - end).join('')
  return (
    <p className="max-h-80 overflow-y-auto break-words whitespace-pre-wrap">
      {a.slice(0, start).join('')}
      {middle && <mark className="rounded-sm bg-accent/30 text-ink">{middle}</mark>}
      {a.slice(a.length - end).join('')}
    </p>
  )
}
