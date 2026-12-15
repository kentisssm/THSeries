import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Bell, ChevronRight, CircleUserRound, ShieldCheck, UserRound } from 'lucide-react'
import { useRef, useState, type FormEvent, type HTMLInputTypeAttribute, type ReactNode } from 'react'
import { Link, Navigate, NavLink, useNavigate, useParams } from 'react-router-dom'
import { ConfirmModal, Modal } from '../components/Modal'
import { ErrorState, FormError, PasswordInput, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import {
  changePassword,
  deleteExtraEmail,
  deleteMyAccount,
  getAccountDetails,
  getNotificationPreferences,
  listExtraEmails,
  saveAccountDetails,
  saveNotificationPreferences,
  setLoginEmail,
  updateProfile,
} from '../lib/api'
import { MIN_PASSWORD, USERNAME_HINT, USERNAME_PATTERN } from '../lib/constants'
import { errorMessage } from '../lib/format'
import { useTitle } from '../lib/hooks'
import { supabase } from '../lib/supabase'
import type { AccountDetails, NotificationPreferences, Profile } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

const SECTIONS = {
  personal: { title: 'Personal Details', note: 'Your first, middle and last name', icon: UserRound },
  security: { title: 'Login and Security', note: 'Your username, emails and password', icon: ShieldCheck },
  notifications: { title: 'Notifications', note: 'What you hear about in the app', icon: Bell },
  account: { title: 'Manage Account', note: 'Delete your account', icon: CircleUserRound },
}
type Section = keyof typeof SECTIONS

/** Login and Security is a list of these. Each opens on its own at /settings/security/<item>. */
const SECURITY_ITEMS = {
  username: { title: 'Username', note: 'The name everyone sees.' },
  emails: { title: 'Emails', note: 'You log in with your login email. Password resets go there too.' },
  password: { title: 'Change password', note: 'Changing it logs you out on your other devices.' },
}
type SecurityItem = keyof typeof SECURITY_ITEMS

/** Computers show the menu beside the section. Phones show the menu first, then one section at a time. */
export default function SettingsPage() {
  const { section, item } = useParams()
  const { user, profile, loading } = useAuth()
  useTitle('Settings')
  const wasLoggedIn = useRef(false)
  if (user) wasLoggedIn.current = true

  if (loading) return <Spinner />
  // Logged out, or deleted the account, while on this page.
  if (!user && wasLoggedIn.current) return <Navigate to="/" replace />
  if (!user) {
    const from = ['/settings', section, item].filter(Boolean).join('/')
    return <Navigate to="/login" state={{ from }} replace />
  }
  if (section && !(section in SECTIONS)) return <NotFoundPage what="page" />
  if (item && !(section === 'security' && item in SECURITY_ITEMS)) return <NotFoundPage what="page" />
  if (!profile) return <Spinner />
  const current = (section ?? 'personal') as Section
  const heading = item ? SECURITY_ITEMS[item as SecurityItem] : SECTIONS[current]

  return (
    <div className="mx-auto max-w-6xl">
      <header className={section ? 'max-md:hidden' : ''}>
        <h1 className="text-4xl sm:text-5xl">Settings</h1>
        <p className="mt-1 text-muted">Manage your personal details, login and account.</p>
      </header>
      <div className="grid items-start max-md:mt-4 md:mt-6 md:grid-cols-[16rem_minmax(0,1fr)] md:border-t md:border-line/50">
        <nav aria-label="Settings" className={`space-y-2 md:sticky md:top-16 md:py-6 md:pr-6 ${section ? 'max-md:hidden' : ''}`}>
          {(Object.keys(SECTIONS) as Section[]).map((key) => {
            const { title, note, icon: Icon } = SECTIONS[key]
            return (
              <NavLink
                key={key}
                to={`/settings/${key}`}
                // Below md nothing is selected until a section is opened.
                className={`flex min-h-14 items-center gap-3 rounded-lg border border-line/50 bg-surface px-3.5 py-2 transition-colors md:min-h-11 md:border-transparent ${
                  key === current ? 'md:bg-accent/15 md:text-sky' : 'hover:border-sky md:bg-line/10 md:hover:border-line/50'
                }`}
              >
                <Icon className="size-5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{title}</span>
                  <span className="block text-sm text-muted md:hidden">{note}</span>
                </span>
                <ChevronRight className="size-4.5 text-muted md:hidden" aria-hidden />
              </NavLink>
            )
          })}
        </nav>

        <section
          aria-labelledby="settings-heading"
          className={`min-w-0 md:min-h-96 md:border-l md:border-line/50 md:py-6 md:pl-8 ${section ? '' : 'max-md:hidden'}`}
        >
          <Link
            to={item ? '/settings/security' : '/settings'}
            className={`mb-3 inline-flex min-h-10 items-center gap-2 font-semibold text-muted hover:text-ink ${item ? '' : 'md:hidden'}`}
          >
            <ArrowLeft className="size-4.5" aria-hidden /> {item ? SECTIONS.security.title : 'Settings'}
          </Link>
          <h2 id="settings-heading" className="text-3xl">
            {heading.title}
          </h2>
          <p className="mt-1 mb-5 text-muted">{heading.note}</p>
          {current === 'personal' && <PersonalDetails userId={user.id} />}
          {current === 'security' && !item && (
            <SecurityList username={profile.username} email={user.email ?? ''} pendingEmail={user.new_email} />
          )}
          {item === 'username' && <Username profile={profile} />}
          {item === 'emails' && <Emails userId={user.id} email={user.email ?? ''} pendingEmail={user.new_email} />}
          {item === 'password' && (
            <Password email={user.email ?? ''} withCurrent={user.app_metadata?.provider === 'email'} />
          )}
          {current === 'notifications' && <Notifications userId={user.id} />}
          {current === 'account' && <ManageAccount userId={user.id} />}
        </section>
      </div>
    </div>
  )
}

function Card({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  return (
    <div className="card p-4 sm:p-6">
      {title && <h3 className="text-2xl">{title}</h3>}
      {note && <p className={`text-sm text-muted ${title ? 'mt-1' : ''}`}>{note}</p>}
      <div className={title || note ? 'mt-4' : ''}>{children}</div>
    </div>
  )
}

function Field({
  id,
  label,
  hint,
  type = 'text',
  value,
  onChange,
  ...rest
}: {
  id: string
  label: string
  hint?: string
  type?: HTMLInputTypeAttribute
  value: string
  onChange: (value: string) => void
  autoComplete: string
  required?: boolean
  minLength?: number
  maxLength?: number
  pattern?: string
  title?: string
}) {
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {type === 'password' ? (
        <PasswordInput id={id} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
      ) : (
        <input id={id} type={type} className="field" value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
      )}
      {hint && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
    </div>
  )
}

// ---- Personal Details -----------------------------------------------------

function PersonalDetails({ userId }: { userId: string }) {
  const query = useQuery({ queryKey: ['account-details', userId], queryFn: () => getAccountDetails(userId) })
  if (query.isPending) return <Spinner />
  if (!query.data) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  return <PersonalForm userId={userId} details={query.data} />
}

function PersonalForm({ userId, details }: { userId: string; details: AccountDetails }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState(details)
  const set = (key: keyof AccountDetails) => (value: string) => setDraft({ ...draft, [key]: value })
  const save = useMutation({
    mutationFn: async () => {
      const clean = {
        first_name: draft.first_name.trim(),
        middle_name: draft.middle_name.trim(),
        last_name: draft.last_name.trim(),
      }
      await saveAccountDetails(userId, clean)
      return clean
    },
    onSuccess: (clean) => {
      setDraft(clean)
      queryClient.setQueryData(['account-details', userId], clean)
      toast('Personal details saved')
    },
  })

  return (
    <Card note="Only you see your real name. Posts, comments and chats show your username.">
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          <Field
            id="first-name"
            label="First name"
            autoComplete="given-name"
            required
            maxLength={60}
            value={draft.first_name}
            onChange={set('first_name')}
          />
          <Field
            id="middle-name"
            label="Middle name (optional)"
            autoComplete="additional-name"
            maxLength={60}
            value={draft.middle_name}
            onChange={set('middle_name')}
          />
          <Field
            id="last-name"
            label="Last name"
            autoComplete="family-name"
            required
            maxLength={60}
            value={draft.last_name}
            onChange={set('last_name')}
          />
        </div>
        <FormError message={save.isError ? errorMessage(save.error) : null} />
        <button className="btn-primary" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save details'}
        </button>
      </form>
    </Card>
  )
}

// ---- Login and Security ---------------------------------------------------

function SecurityList({ username, email, pendingEmail }: { username: string; email: string; pendingEmail?: string }) {
  const values: Record<SecurityItem, string> = {
    username,
    emails: pendingEmail ? `${email} · ${pendingEmail} (not confirmed yet)` : email,
    password: "Use a strong password you don't use anywhere else",
  }
  return (
    <ul className="card divide-y divide-line/50 overflow-hidden">
      {(Object.keys(SECURITY_ITEMS) as SecurityItem[]).map((key) => (
        <li key={key}>
          <Link
            to={`/settings/security/${key}`}
            className="flex min-h-18 items-center gap-4 px-4 py-3 -outline-offset-2 transition-colors hover:bg-line/10 sm:px-5"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{SECURITY_ITEMS[key].title}</span>
              <span className="block text-sm break-words text-muted">{values[key]}</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  )
}

const MAX_USERNAME_CHANGES = 2

function Username({ profile }: { profile: Profile }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [username, setUsername] = useState(profile.username)
  // Missing until the username_changes step of supabase/setup.sql has been run: no limit then.
  const left = profile.username_changes === undefined ? null : Math.max(0, MAX_USERNAME_CHANGES - profile.username_changes)
  const save = useMutation({
    mutationFn: () => updateProfile(profile.id, { username }),
    onSuccess: () => {
      queryClient.invalidateQueries() // the name also appears on posts and comments
      toast('Username changed')
      navigate('/settings/security', { replace: true })
    },
  })
  return (
    <Card>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <Field
          id="settings-username"
          label="Username"
          hint={USERNAME_HINT}
          autoComplete="username"
          required
          pattern={USERNAME_PATTERN}
          title={USERNAME_HINT}
          value={username}
          onChange={setUsername}
        />
        {left !== null && (
          <p className={`text-sm ${left ? 'text-muted' : 'font-semibold text-ink'}`}>
            {left
              ? `You can change your username ${left === 1 ? 'one more time' : 'twice'}.`
              : "You've changed your username twice. Ask an admin to reset it if you need another change."}
          </p>
        )}
        <FormError message={save.isError ? errorMessage(save.error, 'That username is taken.') : null} />
        <button className="btn-primary" disabled={save.isPending || username === profile.username || left === 0}>
          {save.isPending ? 'Saving…' : 'Change username'}
        </button>
      </form>
    </Card>
  )
}

function Emails({ userId, email, pendingEmail }: { userId: string; email: string; pendingEmail?: string }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  // Keyed by the login email too: confirming a new one changes this list.
  const query = useQuery({ queryKey: ['account-emails', userId, email], queryFn: () => listExtraEmails(userId) })
  const [address, setAddress] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const [promoting, setPromoting] = useState<string | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['account-emails'] })

  const add = useMutation({
    mutationFn: async () => {
      const next = address.trim().toLowerCase()
      if (next === email.toLowerCase() || query.data?.some((e) => e.toLowerCase() === next)) {
        throw new Error('That email is already on your account.')
      }
      const { error } = await supabase.auth.updateUser(
        { email: next },
        { emailRedirectTo: `${window.location.origin}/settings/security` },
      )
      if (error) throw error
    },
    onSuccess: () => {
      setAddress('')
      toast('Check your email to confirm the new address')
    },
  })
  const remove = useMutation({
    mutationFn: (value: string) => deleteExtraEmail(userId, value),
    onSuccess: async () => {
      await refresh()
      toast('Email deleted')
    },
    onError: (e) => toast(errorMessage(e), 'error'),
    onSettled: () => setDeleting(null),
  })

  return (
    <Card>
      <ul className="divide-y divide-line/50 rounded-md border border-line/50">
        <li className="p-3">
          <p className="font-medium break-all">{email}</p>
          <p className="text-sm text-muted">Login email. To delete it, make another email your login email first.</p>
        </li>
        {query.data?.map((value) => (
          <li key={value} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
            <p className="min-w-0 flex-1 basis-40 font-medium break-all">{value}</p>
            <div className="flex gap-2">
              <button type="button" className="btn-outline" onClick={() => setPromoting(value)}>
                Use for login
              </button>
              <button
                type="button"
                className="btn-danger"
                aria-label={`Delete ${value}`}
                onClick={() => setDeleting(value)}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
        {pendingEmail && (
          <li className="p-3">
            <p className="font-medium break-all">{pendingEmail}</p>
            <p className="text-sm text-muted">
              Waiting for you to confirm. Open the link we sent to this address, and the one sent to {email}.
            </p>
          </li>
        )}
      </ul>
      {query.isError && <p className="mt-2 text-sm text-danger">{errorMessage(query.error)}</p>}

      <form
        className="mt-5 space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          add.mutate()
        }}
      >
        <Field
          id="new-email"
          label="Add an email"
          type="email"
          autoComplete="email"
          required
          hint="Once confirmed, it becomes your login email. Your current one stays here so you can switch back or delete it."
          value={address}
          onChange={setAddress}
        />
        <FormError message={add.isError ? errorMessage(add.error) : null} />
        <button className="btn-primary" disabled={add.isPending}>
          {add.isPending ? 'Sending…' : 'Add email'}
        </button>
      </form>

      {deleting && (
        <ConfirmModal
          title="Delete this email?"
          body={`${deleting} will be removed from your account.`}
          confirmLabel="Delete email"
          busy={remove.isPending}
          onConfirm={() => remove.mutate(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
      {promoting && (
        <PasswordModal
          title="Change login email?"
          body={`You will log in with ${promoting} from now on.`}
          confirmLabel="Use for login"
          onConfirm={async (password) => {
            await setLoginEmail(promoting, password)
            await refresh()
            setPromoting(null)
            toast('Login email changed')
          }}
          onClose={() => setPromoting(null)}
        />
      )}
    </Card>
  )
}

/** Accounts made with Google never typed a password, so they only choose a new one. */
function Password({ email, withCurrent }: { email: string; withCurrent: boolean }) {
  const toast = useToast()
  const navigate = useNavigate()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const save = useMutation({
    mutationFn: async () => {
      if (next !== again) throw new Error('The new passwords do not match.')
      await changePassword(email, withCurrent ? current : null, next)
    },
    onSuccess: () => {
      toast('Password changed')
      navigate('/settings/security', { replace: true })
    },
  })
  return (
    <Card>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        {withCurrent && (
          <Field
            id="current-password"
            label="Current password"
            type="password"
            autoComplete="current-password"
            required
            value={current}
            onChange={setCurrent}
          />
        )}
        <Field
          id="new-password"
          label="New password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD}
          hint={`At least ${MIN_PASSWORD} characters`}
          value={next}
          onChange={setNext}
        />
        <Field
          id="confirm-password"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          required
          value={again}
          onChange={setAgain}
        />
        <FormError message={save.isError ? errorMessage(save.error) : null} />
        <button className="btn-primary" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </Card>
  )
}

// ---- Notifications --------------------------------------------------------

const SWITCHES: { key: keyof NotificationPreferences; label: string; note: string }[] = [
  { key: 'comments', label: 'Comments', note: 'When someone comments on your post or event' },
  { key: 'ratings', label: 'Ratings', note: 'When someone rates your post' },
  {
    key: 'messages',
    label: 'Chat messages',
    note: 'When someone sends you a message. Unread chats are still counted on the chat button.',
  },
  { key: 'edits', label: 'Approvals and change requests', note: 'When something is waiting for you to review, or yours is answered' },
]

function Notifications({ userId }: { userId: string }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const key = ['notification-preferences', userId]
  const query = useQuery({ queryKey: key, queryFn: () => getNotificationPreferences(userId) })
  const save = useMutation({
    mutationFn: (change: Partial<NotificationPreferences>) => saveNotificationPreferences(userId, change),
    onMutate: (change) =>
      queryClient.setQueryData<NotificationPreferences>(key, (prefs) => prefs && { ...prefs, ...change }),
    onError: (e) => {
      toast(errorMessage(e), 'error')
      queryClient.invalidateQueries({ queryKey: key })
    },
  })
  if (query.isPending) return <Spinner />
  if (!query.data) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  const prefs = query.data

  return (
    <Card note="These appear under the bell at the top of the page. We don't send them by email.">
      <div className="divide-y divide-line/50">
        {SWITCHES.map(({ key, label, note }) => (
          <label key={key} className="flex min-h-16 cursor-pointer items-center justify-between gap-4 py-3">
            <span>
              <span className="block font-semibold">{label}</span>
              <span className="block text-sm text-muted">{note}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={prefs[key] ?? true}
              onChange={(e) => save.mutate({ [key]: e.target.checked })}
              className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-line transition-colors before:absolute before:top-1 before:left-1 before:size-5 before:rounded-full before:bg-white before:transition-transform checked:bg-accent checked:before:translate-x-5"
            />
          </label>
        ))}
      </div>
    </Card>
  )
}

// ---- Manage Account -------------------------------------------------------

function ManageAccount({ userId }: { userId: string }) {
  const toast = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  return (
    <Card
      title="Delete account"
      note="Permanently deletes your login, profile, ratings and comments. Your chats disappear for the other person too. Your published posts and events stay on SawadeeHub, and so do the artists you added."
    >
      <button type="button" className="btn-danger" onClick={() => setOpen(true)}>
        Delete account
      </button>
      {open && (
        <PasswordModal
          title="Delete your account?"
          body="This can't be undone. Enter your password to confirm."
          confirmLabel="Delete account"
          onConfirm={async (password) => {
            await deleteMyAccount(userId, password)
            await supabase.auth.signOut({ scope: 'local' })
            queryClient.clear()
            navigate('/')
            toast('Your account was deleted')
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </Card>
  )
}

/** Confirms something important. onConfirm throws if the password is wrong. */
function PasswordModal({
  title,
  body,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string
  body: string
  confirmLabel: string
  onConfirm: (password: string) => Promise<void>
  onClose: () => void
}) {
  const [password, setPassword] = useState('')
  const confirm = useMutation({ mutationFn: () => onConfirm(password) })
  function submit(e: FormEvent) {
    e.preventDefault()
    confirm.mutate()
  }
  return (
    <Modal title={title} onClose={() => !confirm.isPending && onClose()}>
      <form onSubmit={submit} className="space-y-5">
        <p className="break-words text-muted">{body}</p>
        <Field
          id="confirm-with-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={setPassword}
        />
        <FormError message={confirm.isError ? errorMessage(confirm.error) : null} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={onClose} disabled={confirm.isPending}>
            Cancel
          </button>
          <button className="btn-danger" disabled={confirm.isPending}>
            {confirm.isPending ? 'Working…' : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  )
}
