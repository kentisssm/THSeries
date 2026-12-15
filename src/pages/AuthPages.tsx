import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { GoogleButton, googleClientId } from '../components/GoogleButton'
import { FormError, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { isUsernameTaken } from '../lib/api'
import { MIN_PASSWORD, USERNAME_HINT, USERNAME_PATTERN } from '../lib/constants'
import { errorMessage } from '../lib/format'
import { useTitle } from '../lib/hooks'
import { oauthProviders, supabase, type OAuthProvider } from '../lib/supabase'

const PROVIDER_NAMES: Record<OAuthProvider, string> = { google: 'Google', github: 'GitHub' }

function Shell({ title, children }: { title: string; children: ReactNode }) {
  useTitle(title)
  return (
    <div className="mx-auto w-full max-w-sm py-6 sm:py-12">
      <h1 className="mb-6 text-4xl sm:text-5xl">{title}</h1>
      {children}
    </div>
  )
}

/** Shared busy and error state for the auth requests on a page. */
function useRequest() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run(action: () => Promise<void>, event?: FormEvent) {
    event?.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run, setBusy, setError }
}

function EmailField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor="email" className="label">
        Email
      </label>
      <input
        id="email"
        type="email"
        autoComplete="email"
        required
        className="field"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

function PasswordField({
  value,
  onChange,
  isNew,
  label = 'Password',
}: {
  value: string
  onChange: (v: string) => void
  isNew: boolean
  label?: string
}) {
  return (
    <div>
      <label htmlFor="password" className="label">
        {label}
      </label>
      <input
        id="password"
        type="password"
        autoComplete={isNew ? 'new-password' : 'current-password'}
        required
        minLength={isNew ? MIN_PASSWORD : undefined}
        className="field"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {isNew && <p className="mt-1.5 text-sm text-muted">At least {MIN_PASSWORD} characters</p>}
    </div>
  )
}

export function LoginPage({ mode }: { mode: 'login' | 'signup' }) {
  const { user, loading, adminRole, roleLoading } = useAuth()
  const location = useLocation()
  const { busy, error, run, setBusy, setError } = useRequest()
  const from = (location.state as { from?: string } | null)?.from ?? '/'
  const redirectTo = window.location.origin + from
  const signup = mode === 'signup'

  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [sent, setSent] = useState(false)

  async function logIn() {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error?.code === 'user_banned') throw new Error('This account has been banned.')
    if (error) throw error
    // The auth listener now sets the user, which redirects below.
  }

  async function signUp() {
    if (await isUsernameTaken(username)) throw new Error('That username is taken.')
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { username }, emailRedirectTo: redirectTo },
    })
    if (error) throw error
    if (!data.session) setSent(true) // email confirmation is on
  }

  async function continueWith(provider: OAuthProvider) {
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo } })
    if (error) throw error
  }

  if (loading) return <Spinner />
  if (roleLoading) return <Spinner />
  // Admins land on their dashboard unless they were on their way somewhere.
  if (user) return <Navigate to={adminRole && from === '/' ? '/admin' : from} replace />
  if (sent) {
    return (
      <Shell title="Check your email">
        <p className="text-muted">
          We sent a link to <strong className="font-semibold break-words text-ink">{email}</strong>. Open it to confirm
          your account.
        </p>
      </Shell>
    )
  }

  return (
    <Shell title={signup ? 'Create your account' : 'Log in'}>
      {oauthProviders.length > 0 && (
        <>
          <div className="space-y-2">
            {oauthProviders.map((p) =>
              p === 'google' && googleClientId ? (
                <GoogleButton key={p} signup={signup} onError={setError} onBusy={setBusy} />
              ) : (
                <button
                  key={p}
                  type="button"
                  className="btn-outline w-full"
                  disabled={busy}
                  onClick={() => run(() => continueWith(p))}
                >
                  Continue with {PROVIDER_NAMES[p]}
                </button>
              ),
            )}
          </div>
          <div className="my-5 flex items-center gap-3 text-sm text-muted">
            <span className="h-px flex-1 bg-line/50" />
            or use your email
            <span className="h-px flex-1 bg-line/50" />
          </div>
        </>
      )}
      <form onSubmit={(e) => run(signup ? signUp : logIn, e)} className="space-y-4">
        {signup && (
          <div>
            <label htmlFor="username" className="label">
              Username
            </label>
            <input
              id="username"
              autoComplete="username"
              required
              pattern={USERNAME_PATTERN}
              title={USERNAME_HINT}
              className="field"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <p className="mt-1.5 text-sm text-muted">{USERNAME_HINT}. Shown on your posts.</p>
          </div>
        )}
        <EmailField value={email} onChange={setEmail} />
        <PasswordField value={password} onChange={setPassword} isNew={signup} />
        <FormError message={error} />
        <button className="btn-primary w-full" disabled={busy}>
          {signup ? 'Create account' : 'Log in'}
        </button>
      </form>
      <div className="mt-6 space-y-2 text-sm text-muted">
        {signup ? (
          <p>
            Already have an account?{' '}
            <Link to="/login" state={location.state} className="link">
              Log in
            </Link>
          </p>
        ) : (
          <>
            <p>
              New here?{' '}
              <Link to="/signup" state={location.state} className="link">
                Create an account
              </Link>
            </p>
            <p>
              <Link to="/forgot-password" className="link">
                Forgot your password?
              </Link>
            </p>
          </>
        )}
      </div>
    </Shell>
  )
}

export function ForgotPasswordPage() {
  const { busy, error, run } = useRequest()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)

  async function sendLink() {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    if (error) throw error
    setSent(true)
  }

  if (sent) {
    return (
      <Shell title="Check your email">
        <p className="text-muted">If there is an account for {email}, a link to set a new password is on its way.</p>
      </Shell>
    )
  }
  return (
    <Shell title="Reset your password">
      <form onSubmit={(e) => run(sendLink, e)} className="space-y-4">
        <EmailField value={email} onChange={setEmail} />
        <FormError message={error} />
        <button className="btn-primary w-full" disabled={busy}>
          Email me a reset link
        </button>
      </form>
    </Shell>
  )
}

/** The emailed link signs the user in, so a session is all this page needs. */
export function ResetPasswordPage() {
  const { user, loading } = useAuth()
  const { busy, error, run } = useRequest()
  const toast = useToast()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')

  async function savePassword() {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) throw error
    toast('Password updated')
    navigate('/')
  }

  if (loading) return <Spinner />
  if (!user) {
    return (
      <Shell title="That link has expired">
        <p className="mb-5 text-muted">Reset links work once and only for a short time.</p>
        <Link to="/forgot-password" className="btn-primary">
          Get a new link
        </Link>
      </Shell>
    )
  }
  return (
    <Shell title="Set a new password">
      <form onSubmit={(e) => run(savePassword, e)} className="space-y-4">
        <PasswordField label="New password" value={password} onChange={setPassword} isNew />
        <FormError message={error} />
        <button className="btn-primary w-full" disabled={busy}>
          Save password
        </button>
      </form>
    </Shell>
  )
}
