import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, CheckCheck, Undo2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { MySubmissions } from '../components/Approvals'
import { ArtistPhoto, Avatar, Poster } from '../components/Images'
import { ConfirmModal } from '../components/Modal'
import { LoadMore } from '../components/PostGrid'
import { EmptyState, ErrorState, Segmented, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import {
  countWaiting,
  listAllWaiting,
  listArtistEdits,
  listEdits,
  reviewArtistEdit,
  reviewEdit,
  withdrawArtistEdit,
  withdrawEdit,
  type EditTab,
} from '../lib/api'
import { rolesText, SOCIALS } from '../lib/constants'
import { birthdayText, dateText, errorMessage, plural, releaseDate, timeAgo } from '../lib/format'
import { usePaged, useTitle } from '../lib/hooks'
import type { ArtistEdit, CastMember, PostEdit } from '../lib/types'

type Kind = 'artists' | 'posts'
type Edit = ArtistEdit | PostEdit
type Action = 'approve' | 'reject' | 'withdraw'

const isArtistEdit = (edit: Edit): edit is ArtistEdit => 'artist' in edit

const KINDS: { value: Kind; label: string }[] = [
  { value: 'artists', label: 'Artists' },
  { value: 'posts', label: 'Movies and Series' },
]

const COPY: Record<Action, { title: string; body: string; confirm: string; done: string }> = {
  approve: {
    title: 'Approve this request?',
    body: 'The change shows on the site straight away, and the member is told.',
    confirm: 'Approve request',
    done: 'Request approved',
  },
  reject: {
    title: 'Reject this request?',
    body: 'Nothing changes on the site, and the member is told.',
    confirm: 'Reject request',
    done: 'Request rejected',
  },
  withdraw: {
    title: 'Withdraw this request?',
    body: 'It will no longer be reviewed.',
    confirm: 'Withdraw request',
    done: 'Request withdrawn',
  },
}

/** What this member sent to the admins. For admins, also the change requests they can answer. */
export function EditsPage() {
  useTitle('Requests')
  const { user, loading, roleLoading, adminRole } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab = adminRole && params.get('tab') !== 'sent' ? 'review' : 'sent'
  if (loading || roleLoading) return <Spinner />
  if (!user) return <Navigate to="/login" state={{ from: `/edits?${params}` }} replace />

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-4xl sm:text-5xl">Requests</h1>
      <p className="mt-1 text-muted">
        Admins check what members add and the changes they ask for.
      </p>
      {adminRole && (
        <div className="mt-6 w-fit">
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
      )}
      <div className="mt-6">
        {tab === 'sent' && <MySubmissions userId={user.id} />}
        <h2 className="mb-3 text-2xl">Change requests</h2>
        <Requests tab={tab} userId={user.id} />
      </div>
    </div>
  )
}

/** The changes members asked for, for the admin dashboard. Nothing when none is waiting. */
export function ReviewRequests({ kind, userId }: { kind: Kind; userId: string }) {
  const { data: counts, isPending } = useQuery({ queryKey: ['edits', 'count', userId], queryFn: countWaiting })
  if (isPending) return <span hidden /> // keeps the page from saying nothing is waiting too early
  if (counts?.[kind] === 0) return null
  return (
    <section aria-labelledby="change-requests">
      <h2 id="change-requests" className="mb-1 text-2xl">
        Change requests
      </h2>
      <Edits key={kind} tab="review" kind={kind} userId={userId} />
    </section>
  )
}

function Requests({ tab, userId }: { tab: EditTab; userId: string }) {
  const [params, setParams] = useSearchParams()
  const kind: Kind = params.get('kind') === 'posts' ? 'posts' : 'artists'

  const { data: counts } = useQuery({
    queryKey: ['edits', 'count', userId],
    queryFn: countWaiting,
    enabled: tab === 'review',
  })
  const options = KINDS.map(({ value, label }) => ({
    value,
    label: tab === 'review' && counts?.[value] ? `${label} (${counts[value]})` : label,
  }))

  function pickKind(value: Kind) {
    const next = new URLSearchParams(params)
    next.set('kind', value)
    setParams(next, { replace: true })
  }

  return (
    <>
      <div className="mb-6 w-fit">
        <Segmented label="About" options={options} value={kind} onChange={pickKind} />
      </div>
      <Edits key={tab + kind} tab={tab} kind={kind} userId={userId} />
    </>
  )
}

function answer(edit: Edit, action: Action, userId: string) {
  if (action === 'withdraw') return isArtistEdit(edit) ? withdrawArtistEdit(edit) : withdrawEdit(edit)
  const approve = action === 'approve'
  return isArtistEdit(edit) ? reviewArtistEdit(edit, approve, userId) : reviewEdit(edit, approve, userId)
}

function emptyText(tab: EditTab, kind: Kind) {
  if (tab === 'sent') return `Open any ${kind === 'artists' ? 'artist' : 'movie or series'} and choose Request change.`
  return `When someone requests a change to ${kind === 'artists' ? 'an artist' : 'a movie or series'}, it shows up here.`
}

function Edits({ tab, kind, userId }: { tab: EditTab; kind: Kind; userId: string }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const query = usePaged<Edit>(['edits', tab, kind, userId], (page) =>
    kind === 'artists' ? listArtistEdits(userId, tab, page) : listEdits(userId, tab, page),
  )
  const { data: waiting = [] } = useQuery({
    queryKey: ['edits', 'all-waiting', kind, userId],
    queryFn: () => listAllWaiting(kind, userId),
    enabled: tab === 'review',
  })
  const [pending, setPending] = useState<{ edit: Edit; action: Action } | null>(null)
  // The requests as they were when the button was pressed, so later ones are never approved unseen.
  const [approvingAll, setApprovingAll] = useState<Edit[] | null>(null)

  function refresh() {
    for (const key of ['edits', 'posts', 'artists', 'notifications']) queryClient.invalidateQueries({ queryKey: [key] })
  }
  const one = useMutation({
    mutationFn: ({ edit, action }: { edit: Edit; action: Action }) => answer(edit, action, userId),
    onSuccess: (_data, { action }) => toast(COPY[action].done),
    onError: (e) => toast(errorMessage(e), 'error'),
    onSettled: () => {
      setPending(null)
      refresh()
    },
  })
  const all = useMutation({
    mutationFn: async (edits: Edit[]) => {
      const errors: unknown[] = []
      // One at a time, in order. A request that can't be approved doesn't stop the rest.
      for (const edit of edits) {
        try {
          await answer(edit, 'approve', userId)
        } catch (e) {
          errors.push(e)
        }
      }
      return errors
    },
    onSuccess: (errors, edits) => {
      if (!errors.length) return toast(`${plural(edits.length, 'request')} approved`)
      toast(`Approved ${edits.length - errors.length} of ${edits.length}. ${errorMessage(errors[0])}`, 'error')
    },
    onSettled: () => {
      setApprovingAll(null)
      refresh()
    },
  })

  if (query.isPending) return <Spinner />
  if (query.isError && !query.items.length) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (!query.items.length) {
    return (
      <EmptyState title={tab === 'review' ? 'Nothing to review' : 'No requests sent yet'}>
        <p>{emptyText(tab, kind)}</p>
      </EmptyState>
    )
  }
  return (
    <>
      {waiting.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="font-medium">{plural(waiting.length, 'request')} waiting</p>
          <button type="button" className="btn-primary" onClick={() => setApprovingAll(waiting)}>
            <CheckCheck className="size-4" aria-hidden /> Approve all
          </button>
        </div>
      )}
      <ul className="space-y-4">
        {query.items.map((edit) => {
          const props = { sent: tab === 'sent', onAction: (action: Action) => setPending({ edit, action }) }
          return (
            <li key={edit.id} className="card p-4 sm:p-5">
              {isArtistEdit(edit) ? <ArtistEditCard edit={edit} {...props} /> : <PostEditCard edit={edit} {...props} />}
            </li>
          )
        })}
      </ul>
      <LoadMore query={query} />
      {pending && (
        <ConfirmModal
          title={COPY[pending.action].title}
          body={COPY[pending.action].body}
          confirmLabel={COPY[pending.action].confirm}
          busy={one.isPending}
          onConfirm={() => one.mutate(pending)}
          onClose={() => !one.isPending && setPending(null)}
        />
      )}
      {approvingAll && (
        <ConfirmModal
          title={approvingAll.length === 1 ? 'Approve 1 request?' : `Approve all ${approvingAll.length} requests?`}
          body={`Every waiting change to ${kind === 'artists' ? 'artists' : 'movies and series'} shows on the site straight away. If two requests change the same thing, the newest one is used.`}
          confirmLabel={all.isPending ? 'Approving…' : 'Approve all requests'}
          busy={all.isPending}
          onConfirm={() => all.mutate(approvingAll)}
          onClose={() => !all.isPending && setApprovingAll(null)}
        />
      )}
    </>
  )
}

const STATUS = {
  pending: { label: 'Waiting for approval', look: 'bg-gold text-deep' },
  approved: { label: 'Approved', look: 'bg-teal text-deep' },
  rejected: { label: 'Not approved', look: 'border border-line/50 text-muted' },
}

interface CardProps<T extends Edit> {
  edit: T
  sent: boolean
  onAction: (action: Action) => void
}

const ARTIST_FIELDS = [
  { key: 'name', label: 'Name' },
  { key: 'native_name', label: 'Native Name' },
  { key: 'gender', label: 'Gender' },
  { key: 'birthday', label: 'Birthday' },
  { key: 'death_date', label: 'Died' },
  { key: 'nationality', label: 'Nationality' },
  ...SOCIALS,
  { key: 'bio', label: 'Bio' },
] as const

function ArtistEditCard({ edit, sent, onAction }: CardProps<ArtistEdit>) {
  const { artist, changes: c } = edit
  const compare = edit.status === 'pending'
  const show = (key: string, value?: string | null) =>
    !value ? 'Not set' : key === 'birthday' || key === 'death_date' ? birthdayText(value) : value
  return (
    <EditCard edit={edit} sent={sent} onAction={onAction} to={`/artists/${artist.id}`} title={artist.name}>
      {(c.role !== undefined || c.other_roles !== undefined) && (
        <TextChange
          label="Roles"
          compare={compare}
          now={rolesText(artist)}
          next={rolesText({ role: c.role ?? artist.role, other_roles: c.other_roles ?? artist.other_roles })}
        />
      )}
      {ARTIST_FIELDS.map(
        ({ key, label }) =>
          c[key] !== undefined && (
            <TextChange key={key} label={label} compare={compare} now={show(key, artist[key])} next={show(key, c[key])} />
          ),
      )}
      {c.photo_url !== undefined && (
        <Change
          label="Photo"
          now={compare && <ArtistPhoto src={artist.photo_url} name={artist.name} />}
          next={<ArtistPhoto src={c.photo_url} name={c.name ?? artist.name} />}
          image
        />
      )}
    </EditCard>
  )
}

function PostEditCard({ edit, sent, onAction }: CardProps<PostEdit>) {
  const { post, changes: c } = edit
  const compare = edit.status === 'pending'
  const names = (artists: CastMember[]) =>
    artists.map((a) => `${a.name} (${a.part}${a.character && ` as ${a.character}`})`).join(', ') || 'None'
  const text = (label: string, now: string, next: string) => (
    <TextChange label={label} compare={compare} now={now} next={next} />
  )
  return (
    <EditCard edit={edit} sent={sent} onAction={onAction} to={`/post/${post.id}`} title={post.title}>
      {c.title !== undefined && text('Title', post.title, c.title)}
      {c.type !== undefined && text('Type', post.type, c.type)}
      {(c.release_year !== undefined || c.release_month !== undefined || c.release_day !== undefined) &&
        text('Release date', releaseDate(post), releaseDate({ ...post, ...c }))}
      {c.end_date !== undefined &&
        text('End date', post.end_date ? dateText(post.end_date) : 'Not set', c.end_date ? dateText(c.end_date) : 'Not set')}
      {c.release_status !== undefined &&
        text('Status', post.release_status ?? 'Not set', c.release_status ?? 'Not set')}
      {c.episodes !== undefined &&
        text('Number of episodes', String(post.episodes ?? 'Not set'), String(c.episodes ?? 'Not set'))}
      {c.genres !== undefined && text('Genres', post.genres.join(', ') || 'None', c.genres.join(', '))}
      {c.content !== undefined && text('Synopsis or review', post.content, c.content)}
      {c.artist_ids !== undefined && text('Cast and Artist', names(post.artists), names(edit.artists))}
      {c.poster_url !== undefined && (
        <Change
          label="Poster"
          now={compare && <Poster src={post.poster_url} title={post.title} />}
          next={<Poster src={c.poster_url} title={c.title ?? post.title} />}
          image
        />
      )}
    </EditCard>
  )
}

/** What every request has in common. Its children are the changes. */
function EditCard({
  edit,
  sent,
  onAction,
  to,
  title,
  children,
}: CardProps<Edit> & { to: string; title: string; children: ReactNode }) {
  return (
    <article>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Avatar src={edit.author.avatar_url} name={edit.author.username} />
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="font-sans text-base leading-snug font-normal tracking-normal break-words">
            <Link to={`/profile/${edit.author.id}`} className="font-semibold hover:underline">
              {sent ? 'You' : edit.author.username}
            </Link>{' '}
            requested a change to{' '}
            <Link to={to} className="font-semibold hover:underline">
              {title}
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

      <dl className="mt-4 divide-y divide-line/50 border-y border-line/50">{children}</dl>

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

/** `compare` is off once a request is answered: the page may have moved on, so a "Now" column would mislead. */
function TextChange({ label, compare, now, next }: { label: string; compare: boolean; now: string; next: string }) {
  return (
    <Change
      label={label}
      now={compare && <Marked text={now} other={next} />}
      next={<Marked text={next} other={compare ? now : next} />}
    />
  )
}

function Change({ label, now, next, image }: { label: string; now: ReactNode; next: ReactNode; image?: boolean }) {
  const box = image ? 'w-28 overflow-hidden rounded border border-line/50' : ''
  return (
    <div className="py-3">
      <dt className="font-semibold">{label}</dt>
      <dd className={`mt-1.5 grid gap-3 text-sm ${now ? 'sm:grid-cols-2' : ''} ${now && image ? 'grid-cols-2' : ''}`}>
        {now && (
          <div className="min-w-0">
            <p className="mb-0.5 text-muted">Now</p>
            <div className={box}>{now}</div>
          </div>
        )}
        <div className="min-w-0">
          <p className="mb-0.5 text-muted">Requested</p>
          <div className={box}>{next}</div>
        </div>
      </dd>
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
