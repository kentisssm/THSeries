import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RotateCcw } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { ApprovalQueue, useApprovalCounts } from '../components/Approvals'
import { ComingSoonEditor } from '../components/ComingSoonEditor'
import { useNewFeedback } from '../components/FeedbackButton'
import { Avatar } from '../components/Images'
import { ConfirmModal, Modal } from '../components/Modal'
import { LoadMore } from '../components/PostGrid'
import { ScheduleEditor } from '../components/ScheduleEditor'
import { SearchBox } from '../components/SearchBox'
import { EmptyState, ErrorState, FormError, Segmented, Spinner } from '../components/ui'
import { VisibilityButtons } from '../components/Visibility'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import {
  deleteAccount,
  deleteFeedback,
  deletePost,
  listAccounts,
  listAdmins,
  listAllPosts,
  listFeedback,
  listUsernameChanges,
  listReports,
  moderateAccount,
  resetUsernameChanges,
  resolveReport,
  setAdmin,
  setFeedbackDone,
  watchTables,
} from '../lib/api'
import { REPORT_REASONS } from '../lib/constants'
import { errorMessage, firstDay, fullDate, plural, statusOf, timeAgo } from '../lib/format'
import { usePaged, useTitle } from '../lib/hooks'
import type { Account, AccountFilter, Feedback, Post, Report, ReportAction } from '../lib/types'
import { ReviewRequests } from './EditsPage'
import { NotFoundPage } from './NotFoundPage'

const TABS = ['approvals', 'schedule', 'soon', 'reports', 'feedback', 'accounts', 'posts'] as const
type Tab = (typeof TABS)[number]

export default function AdminPage() {
  useTitle('Admin')
  const { user, loading, adminRole, roleLoading } = useAuth()
  const [params, setParams] = useSearchParams()
  const param = params.get('tab')
  const isSuper = adminRole === 'super_admin'
  // Feedback is for the super admin only.
  const tab: Tab = TABS.find((t) => t === param && (t !== 'feedback' || isSuper)) ?? 'approvals'
  const { total } = useApprovalCounts(Boolean(adminRole))
  const newFeedback = useNewFeedback(isSuper)

  if (loading || roleLoading) return <Spinner />
  if (!user) return <Navigate to="/login" state={{ from: '/admin' }} replace />
  if (!adminRole) return <NotFoundPage />

  return (
    <>
      <h1 className="text-4xl sm:text-5xl">Admin</h1>
      <p className="mt-1 text-muted">You are {adminRole === 'super_admin' ? 'the super admin' : 'an admin'}.</p>
      <div className="mt-6 mb-6 overflow-x-auto *:w-fit max-sm:**:[button]:px-1.5">
        <Segmented
          label="Section"
          options={[
            { value: 'approvals', label: total ? `Approval (${total})` : 'Approval' },
            { value: 'schedule', label: 'Schedule' },
            { value: 'soon', label: 'Coming Soon' },
            { value: 'reports', label: 'Reports' },
            ...(isSuper
              ? [{ value: 'feedback' as const, label: newFeedback ? `Feedback (${newFeedback})` : 'Feedback' }]
              : []),
            { value: 'accounts', label: 'Accounts' },
            { value: 'posts', label: 'Posts' },
          ]}
          value={tab}
          onChange={(v) => setParams({ tab: v }, { replace: true })}
        />
      </div>
      {tab === 'approvals' && <Approval userId={user.id} />}
      {tab === 'schedule' && <ScheduleEditor />}
      {tab === 'soon' && <ComingSoonEditor />}
      {tab === 'reports' && <Reports />}
      {tab === 'feedback' && <FeedbackInbox />}
      {tab === 'accounts' && <Accounts isSuper={isSuper} />}
      {tab === 'posts' && <Posts />}
    </>
  )
}

// ---- Approval -------------------------------------------------------------

const APPROVAL_KINDS = [
  { value: 'artists', label: 'Artist', kind: 'artist', title: 'New artists' },
  { value: 'posts', label: 'Movies/Series', kind: 'post', title: 'New movies and series' },
  // Changing a published event sends it back here, so these aren't all new.
  { value: 'events', label: 'FanMeet/Event', kind: 'event', title: 'New and changed events' },
] as const

/** What members added and the changes they asked for, one kind at a time. */
function Approval({ userId }: { userId: string }) {
  const [params, setParams] = useSearchParams()
  const counts = useApprovalCounts(true)
  const { value, label, kind, title } =
    APPROVAL_KINDS.find((k) => k.value === params.get('kind')) ?? APPROVAL_KINDS[0]

  return (
    <>
      <div className="mb-4 overflow-x-auto *:w-fit max-sm:**:[button]:px-1.5">
        <Segmented
          label="Waiting for approval"
          options={APPROVAL_KINDS.map((k) => ({
            value: k.value,
            label: counts[k.value] ? `${k.label} (${counts[k.value]})` : k.label,
          }))}
          value={value}
          onChange={(v) => setParams({ tab: 'approvals', kind: v }, { replace: true })}
        />
      </div>
      {/* Both lists are empty when nothing is waiting, and the message shows instead. */}
      <div className="peer space-y-10">
        <ApprovalQueue key={kind} kind={kind} title={title} />
        {value !== 'events' && <ReviewRequests kind={value} userId={userId} />}
      </div>
      <div className="hidden peer-empty:block">
        <EmptyState title="Nothing waiting for approval">
          <p>{label} submissions and changes from members show up here first.</p>
        </EmptyState>
      </div>
    </>
  )
}

/** Runs an admin action, then refreshes everything: a ban or removal can change any page. */
function useAdminAction<T>(action: (input: T) => Promise<unknown>, done: string, onDone: () => void) {
  const toast = useToast()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: action,
    onSuccess: () => {
      onDone()
      toast(done)
      return queryClient.invalidateQueries()
    },
  })
}

function PagedList<T extends { id: string }>({
  query,
  empty,
  children,
}: {
  query: ReturnType<typeof usePaged<T>>
  empty: string
  children: (item: T) => ReactNode
}) {
  if (query.isPending) return <Spinner />
  if (query.isError && !query.items.length) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (!query.items.length) return <EmptyState title={empty} />
  return (
    <>
      <ul className="space-y-3">
        {query.items.map((item) => (
          <li key={item.id} className="card p-4">
            {children(item)}
          </li>
        ))}
      </ul>
      <LoadMore query={query} />
    </>
  )
}

// ---- Reports --------------------------------------------------------------

const TARGET_LABEL = { post: 'Post', comment: 'Comment', user: 'Member' }
const OUTCOME = { dismissed: 'Dismissed', content_removed: 'Content removed', account_banned: 'Account banned' }

function Reports() {
  const [view, setView] = useState<'open' | 'closed'>('open')
  const query = usePaged(['admin', 'reports', view], (page) => listReports(view === 'open', page))
  const queryClient = useQueryClient()
  useEffect(
    () => watchTables('reports', ['reports'], () => queryClient.invalidateQueries({ queryKey: ['admin', 'reports'] })),
    [queryClient],
  )
  const [pending, setPending] = useState<{ report: Report; action: ReportAction } | null>(null)

  return (
    <>
      <div className="mb-4 w-fit">
        <Segmented
          label="Show"
          options={[
            { value: 'open', label: 'Open' },
            { value: 'closed', label: 'Resolved' },
          ]}
          value={view}
          onChange={setView}
        />
      </div>
      <PagedList query={query} empty={view === 'open' ? 'No open reports' : 'Nothing resolved yet'}>
        {(r) => <ReportRow report={r} onAction={(action) => setPending({ report: r, action })} />}
      </PagedList>
      {pending && <ResolveModal {...pending} onClose={() => setPending(null)} />}
    </>
  )
}

function ReportRow({ report: r, onAction }: { report: Report; onAction: (action: ReportAction) => void }) {
  const link =
    r.target_type === 'user'
      ? r.reported_user_id && `/profile/${r.reported_user_id}`
      : r.event_id
        ? `/events/${r.event_id}`
        : r.post_id && `/post/${r.post_id}`
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="rounded bg-teal px-2 py-0.5 text-xs font-semibold text-deep">
          {TARGET_LABEL[r.target_type]}
        </span>
        <strong className="font-semibold">{REPORT_REASONS[r.reason] ?? r.reason}</strong>
        <time dateTime={r.created_at} title={fullDate(r.created_at)} className="text-sm text-muted">
          {timeAgo(r.created_at)}
        </time>
      </div>
      <blockquote className="mt-3 line-clamp-6 border-l-2 border-line pl-3 break-words whitespace-pre-wrap">
        {r.excerpt}
      </blockquote>
      {r.details && <p className="mt-3 text-sm break-words whitespace-pre-wrap">Note: {r.details}</p>}
      <p className="mt-3 text-sm text-muted">
        By {r.reported_name ?? 'a deleted account'}. Reported by {r.reporter_name ?? 'a deleted account'}.
        {link && r.status !== 'content_removed' && (
          <>
            {' '}
            <Link to={link} className="link">
              Open
            </Link>
          </>
        )}
      </p>
      {r.status === 'open' ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn-outline" onClick={() => onAction('dismissed')}>
            Dismiss
          </button>
          {(r.target_type === 'post' ? r.post_id : r.comment_id) && (
            <button type="button" className="btn-outline" onClick={() => onAction('content_removed')}>
              Remove {r.target_type}
            </button>
          )}
          {r.reported_user_id && !r.reported_is_admin && (
            <button type="button" className="btn-outline" onClick={() => onAction('account_banned')}>
              Ban account
            </button>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm font-medium">
          {OUTCOME[r.status]}
          {r.resolved_by_name && ` by ${r.resolved_by_name}`}
          {r.resolved_at && `, ${timeAgo(r.resolved_at)}`}
        </p>
      )}
    </>
  )
}

function ResolveModal({ report, action, onClose }: { report: Report; action: ReportAction; onClose: () => void }) {
  const toast = useToast()
  const run = useAdminAction(() => resolveReport(report, action), OUTCOME[action], onClose)
  const copy = {
    dismissed: {
      title: 'Dismiss report?',
      body: 'Nothing happens to what was reported.',
      confirm: 'Dismiss report',
    },
    content_removed: {
      title: `Remove this ${report.target_type}?`,
      body: `The ${report.target_type} is deleted for everyone, and other open reports about it are closed. This can't be undone.`,
      confirm: `Remove ${report.target_type}`,
    },
    account_banned: {
      title: `Ban ${report.reported_name}?`,
      body: 'They are signed out and can no longer log in. Everything they posted is hidden. You can unban them under Accounts.',
      confirm: 'Ban account',
    },
  }[action]
  return (
    <ConfirmModal
      title={copy.title}
      body={copy.body}
      confirmLabel={copy.confirm}
      busy={run.isPending}
      onClose={onClose}
      onConfirm={() =>
        run.mutate(undefined, {
          onError: (e) => {
            onClose()
            toast(errorMessage(e), 'error')
          },
        })
      }
    />
  )
}

// ---- Feedback -------------------------------------------------------------

/** Feedback and requests members sent to the super admin. Kept live by useNewFeedback. */
function FeedbackInbox() {
  const [view, setView] = useState<Feedback['status']>('new')
  const query = usePaged(['feedback', 'list', view], (page) => listFeedback(view, page))
  const toast = useToast()
  const queryClient = useQueryClient()
  const [deleting, setDeleting] = useState<Feedback | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['feedback'] })
  const mark = useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) => setFeedbackDone(id, done),
    onSuccess: (_, { done }) => {
      toast(done ? 'Marked done' : 'Moved back to New')
      return refresh()
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })
  const remove = useMutation({
    mutationFn: (id: string) => deleteFeedback(id),
    onSuccess: () => {
      setDeleting(null)
      toast('Deleted')
      return refresh()
    },
    onError: (e) => {
      setDeleting(null)
      toast(errorMessage(e), 'error')
    },
  })

  return (
    <>
      <div className="mb-4 w-fit">
        <Segmented
          label="Show"
          options={[
            { value: 'new', label: 'New' },
            { value: 'done', label: 'Done' },
          ]}
          value={view}
          onChange={setView}
        />
      </div>
      <PagedList query={query} empty={view === 'new' ? 'No new feedback or requests' : 'Nothing marked done yet'}>
        {(f) => (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span
                className={`rounded px-2 py-0.5 text-xs font-semibold text-deep ${f.kind === 'request' ? 'bg-gold' : 'bg-teal'}`}
              >
                {f.kind === 'request' ? 'Request' : 'Feedback'}
              </span>
              {f.author ? (
                <Link to={`/profile/${f.author.id}`} className="flex items-center gap-2 font-semibold hover:underline">
                  <Avatar src={f.author.avatar_url} name={f.author.username} className="size-6 text-xs" />
                  {f.author.username}
                </Link>
              ) : (
                <span className="text-muted">A deleted account</span>
              )}
              <time dateTime={f.created_at} title={fullDate(f.created_at)} className="text-sm text-muted">
                {timeAgo(f.created_at)}
              </time>
            </div>
            <p className="mt-3 break-words whitespace-pre-wrap">{f.message}</p>
            {f.page && (
              <p className="mt-2 text-sm text-muted">
                Sent from{' '}
                <Link to={f.page} className="link break-all">
                  {f.page}
                </Link>
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-outline"
                disabled={mark.isPending}
                onClick={() => mark.mutate({ id: f.id, done: f.status === 'new' })}
              >
                {f.status === 'new' ? 'Mark done' : 'Move back to New'}
              </button>
              <button type="button" className="btn-outline" onClick={() => setDeleting(f)}>
                Delete
              </button>
            </div>
          </>
        )}
      </PagedList>
      {deleting && (
        <ConfirmModal
          title={`Delete this ${deleting.kind}?`}
          body="It is gone for good. This can't be undone."
          confirmLabel="Delete"
          busy={remove.isPending}
          onClose={() => !remove.isPending && setDeleting(null)}
          onConfirm={() => remove.mutate(deleting.id)}
        />
      )}
    </>
  )
}

// ---- Accounts -------------------------------------------------------------

type AccountAction = 'lock' | 'unlock' | 'ban' | 'unban' | 'delete' | 'make-admin' | 'remove-admin'

function Accounts({ isSuper }: { isSuper: boolean }) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<AccountFilter>('all')
  const [pending, setPending] = useState<{ account: Account; action: AccountAction } | null>(null)
  const staff = useQuery({ queryKey: ['admin', 'staff', search], queryFn: () => listAdmins(search) })
  const query = usePaged(['admin', 'accounts', search, filter], (page) => listAccounts(search, filter, page))

  // Admins can't be locked or banned, so those filters only ever list members.
  const showStaff = filter === 'all' || filter === 'admins'
  const superAdmins = showStaff ? (staff.data ?? []).filter((a) => a.admin_role === 'super_admin') : []
  const admins = showStaff ? (staff.data ?? []).filter((a) => a.admin_role === 'co_admin') : []
  const members = query.items.filter((a) => !a.admin_role)
  const moreMembers = filter !== 'admins' && query.hasNextPage
  const failed = staff.isError && !staff.data ? staff : query.isError && !query.items.length ? query : null
  const ids = [...superAdmins, ...admins, ...members].map((a) => a.id)
  const changes = useQuery({
    queryKey: ['admin', 'username-changes', ids],
    queryFn: () => listUsernameChanges(ids),
    enabled: ids.length > 0,
  })
  const row = (a: Account) => (
    <AccountRow
      account={a}
      isSuper={isSuper}
      usernameChanges={changes.data?.[a.id]}
      onAction={(action) => setPending({ account: a, action })}
    />
  )

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
        <SearchBox label="Search username or email" value={search} onChange={setSearch} />
        <Segmented
          label="Filter"
          options={[
            { value: 'all', label: 'All' },
            { value: 'admins', label: 'Admins' },
            { value: 'locked', label: 'Locked' },
            { value: 'banned', label: 'Banned' },
          ]}
          value={filter}
          onChange={setFilter}
        />
      </div>
      {failed ? (
        <ErrorState error={failed.error} onRetry={() => failed.refetch()} />
      ) : staff.isPending || query.isPending ? (
        <Spinner />
      ) : !superAdmins.length && !admins.length && !members.length && !moreMembers ? (
        <EmptyState title="No accounts match" />
      ) : (
        <div className="space-y-10">
          <AccountSection title="Super Admin" accounts={superAdmins} row={row} />
          <AccountSection
            title="Admins"
            accounts={admins}
            row={row}
            empty={showStaff && !search ? 'No admins yet.' : undefined}
          />
          <AccountSection title="Members" accounts={members} row={row}>
            {moreMembers && <LoadMore query={query} />}
          </AccountSection>
        </div>
      )}
      {pending && <AccountModal {...pending} onClose={() => setPending(null)} />}
    </>
  )
}

/** Left out when it has nothing to show. */
function AccountSection({
  title,
  accounts,
  row,
  empty,
  children,
}: {
  title: string
  accounts: Account[]
  row: (account: Account) => ReactNode
  empty?: string
  children?: ReactNode
}) {
  if (!accounts.length && !empty && !children) return null
  return (
    <section aria-label={title}>
      <h2 className="mb-4 border-b border-line pb-2 text-2xl">{title}</h2>
      {accounts.length > 0 ? (
        <ul className="space-y-3">
          {accounts.map((a) => (
            <li key={a.id} className="card p-4">
              {row(a)}
            </li>
          ))}
        </ul>
      ) : (
        empty && <p className="text-muted">{empty}</p>
      )}
      {children}
    </section>
  )
}

function AccountRow({
  account: a,
  isSuper,
  usernameChanges,
  onAction,
}: {
  account: Account
  isSuper: boolean
  /** Undefined until it loads, or before the username_changes step of supabase/setup.sql has been run. */
  usernameChanges?: number
  onAction: (action: AccountAction) => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const resetName = useMutation({
    mutationFn: () => resetUsernameChanges(a.id),
    onSuccess: () => {
      toast(`${a.username} can change their username twice again`)
      return queryClient.invalidateQueries({ queryKey: ['admin', 'username-changes'] })
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })
  const actions: [AccountAction, string][] = a.admin_role
    ? isSuper && a.admin_role === 'co_admin'
      ? [['remove-admin', 'Remove admin']]
      : []
    : [
        a.locked ? ['unlock', 'Unlock'] : ['lock', 'Lock'],
        a.banned ? ['unban', 'Unban'] : ['ban', 'Ban'],
        ['delete', 'Delete'],
        ...(isSuper && !a.locked && !a.banned ? ([['make-admin', 'Make admin']] as [AccountAction, string][]) : []),
      ]
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
      <div className="flex min-w-0 flex-1 gap-3">
        <Avatar src={a.avatar_url} name={a.username} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {/* A banned member's public profile is hidden, so there is nothing to link to. */}
            {a.banned ? (
              <span className="font-semibold break-all">{a.username}</span>
            ) : (
              <Link to={`/profile/${a.id}`} className="font-semibold break-all hover:underline">
                {a.username}
              </Link>
            )}
            {a.locked && <Badge>Locked</Badge>}
            {a.banned && <Badge>Banned</Badge>}
          </div>
          <p className="text-sm break-all text-muted">{a.email}</p>
          <p className="text-sm text-muted">
            {plural(a.post_count, 'post')}, {plural(a.comment_count, 'comment')}. Joined {timeAgo(a.created_at)}.{' '}
            {a.last_sign_in_at ? `Last login ${timeAgo(a.last_sign_in_at)}.` : 'Never logged in.'}
          </p>
          {usernameChanges !== undefined && (
            <p className="text-sm text-muted">
              Username changed {usernameChanges} of 2 times.
              {usernameChanges >= 2 && <strong className="font-semibold text-ink"> No changes left.</strong>}
            </p>
          )}
          {(a.locked || a.banned) && a.reason && <p className="mt-1 text-sm break-words">Reason: {a.reason}</p>}
        </div>
      </div>
      {(actions.length > 0 || usernameChanges !== undefined) && (
        <div className="flex flex-wrap gap-2">
          {usernameChanges !== undefined && (
            <button
              type="button"
              className="btn-outline"
              aria-label={`Reset username changes for ${a.username}`}
              disabled={usernameChanges === 0 || resetName.isPending}
              title={usernameChanges === 0 ? 'Both changes are still left' : undefined}
              onClick={() => resetName.mutate()}
            >
              <RotateCcw className="size-4" aria-hidden /> Reset username
            </button>
          )}
          {actions.map(([action, label]) => (
            <button key={action} type="button" className="btn-outline" onClick={() => onAction(action)}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="rounded bg-gold px-2 py-0.5 text-xs font-semibold text-deep">{children}</span>
  )
}

function AccountModal({ account, action, onClose }: { account: Account; action: AccountAction; onClose: () => void }) {
  const { id, username } = account
  const [reason, setReason] = useState('')
  const [typed, setTyped] = useState('')
  const copy: Record<AccountAction, { title: string; body: string; confirm: string; done: string }> = {
    lock: {
      title: `Lock ${username}?`,
      body: "They can still log in and look around, but can't post, rate, comment or change anything. Their posts stay up.",
      confirm: 'Lock account',
      done: 'Account locked',
    },
    unlock: {
      title: `Unlock ${username}?`,
      body: 'They can post, rate and comment again.',
      confirm: 'Unlock account',
      done: 'Account unlocked',
    },
    ban: {
      title: `Ban ${username}?`,
      body: 'They are signed out and can no longer log in. Everything they posted is hidden until you unban them.',
      confirm: 'Ban account',
      done: 'Account banned',
    },
    unban: {
      title: `Unban ${username}?`,
      body: 'They can log in again, and their posts, ratings and comments come back.',
      confirm: 'Unban account',
      done: 'Account unbanned',
    },
    delete: {
      title: `Delete ${username}?`,
      body: "Their account, ratings and comments are erased. Their published posts and events stay, moved to the super admin. This can't be undone. To only hide them, ban the account instead.",
      confirm: 'Delete account',
      done: 'Account deleted',
    },
    'make-admin': {
      title: `Make ${username} an admin?`,
      body: 'They can handle reports, remove any post or comment, see email addresses, and lock, ban or delete members. They cannot add other admins.',
      confirm: 'Make admin',
      done: 'Admin added',
    },
    'remove-admin': {
      title: `Remove ${username} as admin?`,
      body: 'They become an ordinary member again.',
      confirm: 'Remove admin',
      done: 'Admin removed',
    },
  }
  const run = useAdminAction(
    () => {
      if (action === 'delete') return deleteAccount(id)
      if (action === 'make-admin') return setAdmin(id, true)
      if (action === 'remove-admin') return setAdmin(id, false)
      return moderateAccount(id, action, reason)
    },
    copy[action].done,
    onClose,
  )

  return (
    <Modal title={copy[action].title} onClose={() => !run.isPending && onClose()}>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault()
          run.mutate(undefined)
        }}
      >
        <p className="text-muted">{copy[action].body}</p>
        {(action === 'lock' || action === 'ban') && (
          <div>
            <label htmlFor="moderation-reason" className="label">
              Reason <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id="moderation-reason"
              className="field"
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <p className="mt-1.5 text-sm text-muted">
              {action === 'lock' ? 'The member sees this.' : 'Shown to admins in the accounts list.'}
            </p>
          </div>
        )}
        {action === 'delete' && (
          <div>
            <label htmlFor="delete-confirm" className="label">
              Type {username} to confirm
            </label>
            <input
              id="delete-confirm"
              className="field"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        )}
        <FormError message={run.isError ? errorMessage(run.error) : null} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={onClose} disabled={run.isPending}>
            Cancel
          </button>
          <button className="btn-primary" disabled={run.isPending || (action === 'delete' && typed !== username)}>
            {copy[action].confirm}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---- Posts ----------------------------------------------------------------

const SECTIONS = {
  ongoing: { label: 'Ongoing', empty: 'No series is airing right now' },
  completed: { label: 'Completed', empty: 'No series has ended yet' },
  soon: { label: 'Coming Soon', empty: 'Nothing is coming soon' },
  movies: { label: 'Movies', empty: 'No released movies' },
  hidden: { label: 'Hidden', empty: 'Nothing is hidden' },
}
type Section = keyof typeof SECTIONS

/** Coming Soon holds the Coming Soon posts and every title that hasn't come out yet. */
function sectionOf(post: Post): Section {
  if (post.visibility === 'hidden') return 'hidden'
  const status = statusOf(post)
  if (post.visibility === 'soon' || status === 'Upcoming') return 'soon'
  if (status === 'Ongoing') return 'ongoing'
  if (status === 'Completed') return 'completed'
  return 'movies'
}

/** Newest release first. Completed: the latest to end first. Coming Soon: the next to come out first. */
function bySection(section: Section) {
  return (a: Post, b: Post) => {
    if (section === 'soon') return firstDay(a).localeCompare(firstDay(b))
    if (section === 'completed') return (b.end_date ?? '').localeCompare(a.end_date ?? '')
    return firstDay(b).localeCompare(firstDay(a))
  }
}

function Posts() {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [section, setSection] = useState<Section>('ongoing')
  const [deleting, setDeleting] = useState<Post | null>(null)
  const query = useQuery({ queryKey: ['posts', 'admin', 'all', search], queryFn: () => listAllPosts(search) })
  const remove = useAdminAction(
    (post: Post) => deletePost(post),
    'Post deleted',
    () => setDeleting(null),
  )

  const groups = Object.fromEntries(Object.keys(SECTIONS).map((k) => [k, [] as Post[]])) as Record<Section, Post[]>
  for (const post of query.data ?? []) groups[sectionOf(post)].push(post)
  const shown = [...groups[section]].sort(bySection(section))

  return (
    <>
      <div className="mb-4 flex">
        <SearchBox label="Search titles" value={search} onChange={setSearch} />
      </div>
      <div className="mb-4 overflow-x-auto">
        <div className="w-max min-w-full sm:min-w-0">
          <Segmented
            label="Posts section"
            options={(Object.keys(SECTIONS) as Section[]).map((k) => ({
              value: k,
              label: query.data ? `${SECTIONS[k].label} ${groups[k].length}` : SECTIONS[k].label,
            }))}
            value={section}
            onChange={setSection}
          />
        </div>
      </div>
      {query.isPending ? (
        <Spinner />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : !shown.length ? (
        <EmptyState title={search ? 'No posts match here' : SECTIONS[section].empty} />
      ) : (
        <section aria-label={SECTIONS[section].label}>
          <ul className="space-y-3">
            {shown.map((p) => (
              <li key={p.id} className="card p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Link to={`/post/${p.id}`} className="font-semibold break-words hover:underline">
                      {p.title}
                    </Link>
                    <p className="text-sm text-muted">
                      {p.type}, {p.release_year}. Posted by {p.author.username} {timeAgo(p.created_at)}.
                      {p.visibility === 'hidden' && <strong className="font-semibold text-ink"> Hidden.</strong>}
                      {p.visibility === 'soon' && <strong className="font-semibold text-ink"> Only in Coming Soon.</strong>}
                      {p.visibility === 'public' && section === 'soon' && (
                        <strong className="font-semibold text-ink"> Upcoming, in the feed.</strong>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <VisibilityButtons post={p} />
                    <button
                      type="button"
                      className="btn-outline"
                      aria-label={`Delete ${p.title}`}
                      onClick={() => setDeleting(p)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {deleting && (
        <ConfirmModal
          title="Delete post?"
          body={`“${deleting.title}” will be removed along with its ratings and comments. This can't be undone.`}
          confirmLabel="Delete post"
          busy={remove.isPending}
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            remove.mutate(deleting, {
              onError: (e) => {
                setDeleting(null)
                toast(errorMessage(e), 'error')
              },
            })
          }
        />
      )}
    </>
  )
}
