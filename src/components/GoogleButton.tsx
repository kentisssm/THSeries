import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

/** Public: Google shows it to every visitor. Set in .env.local. */
export const googleClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || ''

interface GoogleId {
  initialize(options: {
    client_id: string
    callback: (response: { credential: string }) => void
    nonce: string
    ux_mode: 'popup'
    context: 'signin' | 'signup'
    use_fedcm_for_button?: boolean
  }): void
  renderButton(element: HTMLElement, options: Record<string, string | number>): void
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } }
  }
}

let script: Promise<GoogleId> | null = null
function loadGoogle() {
  script ??= new Promise((resolve, reject) => {
    const tag = document.createElement('script')
    tag.src = 'https://accounts.google.com/gsi/client'
    tag.async = true
    tag.onload = () => (window.google ? resolve(window.google.accounts.id) : reject(new Error('Google sign-in did not load.')))
    tag.onerror = () => {
      script = null
      tag.remove()
      reject(new Error("Google sign-in couldn't load. Check your connection and try again."))
    }
    document.head.append(tag)
  })
  return script
}

async function sha256(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Google's own button. Google signs the person in on this site's address and hands back a
 * token, so its window names SawadeeHub's site instead of the Supabase project.
 */
export function GoogleButton({
  signup,
  onError,
  onBusy,
}: {
  signup: boolean
  onError: (message: string | null) => void
  onBusy: (busy: boolean) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const [stretch, setStretch] = useState(1)

  // Google's button is at most 400px wide: on a wider form it is stretched to cover ours.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const watch = new ResizeObserver(() => setStretch(Math.max(1, el.offsetWidth / 400)))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  useEffect(() => {
    let stale = false
    ;(async () => {
      try {
        const google = await loadGoogle()
        // Google gets the hashed nonce and Supabase the plain one, so a token can't be replayed.
        const nonce = crypto.randomUUID()
        const hashed = await sha256(nonce)
        if (stale || !box.current) return
        google.initialize({
          client_id: googleClientId,
          nonce: hashed,
          ux_mode: 'popup',
          context: signup ? 'signup' : 'signin',
          use_fedcm_for_button: true,
          callback: async ({ credential }) => {
            onBusy(true)
            onError(null)
            const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: credential, nonce })
            onBusy(false)
            // On success the auth listener sets the user, and the page moves on.
            if (error) onError(error.message)
          },
        })
        box.current.replaceChildren()
        google.renderButton(box.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: signup ? 'signup_with' : 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'center',
          locale: 'en',
          width: 400, // the widest Google allows; the box clips what's left over
        })
        setReady(true)
      } catch (e) {
        if (!stale) onError(e instanceof Error ? e.message : String(e))
      }
    })()
    return () => {
      stale = true
    }
  }, [signup, onError, onBusy])

  // Google's button can't be restyled, so ours is drawn underneath and Google's lies on top,
  // nearly invisible: the click, and the keyboard focus, still go to Google.
  return (
    <div
      className="group relative h-12 w-full overflow-hidden rounded-xl border border-line/50 transition-colors hover:border-sky hover:bg-accent/15 has-[iframe:focus-visible]:outline-2 has-[iframe:focus-visible]:outline-offset-2 has-[iframe:focus-visible]:outline-sky"
      aria-busy={!ready}
    >
      <div aria-hidden className="pointer-events-none flex h-full items-center justify-center gap-3 font-semibold">
        <GoogleLogo />
        Continue with Google
      </div>
      <div
        ref={box}
        className="absolute inset-0 flex origin-left items-center opacity-[0.01] [color-scheme:light] [&_iframe]:!m-0"
        style={{ transform: `scale(${stretch}, 1.25)` }}
      />
    </div>
  )
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}
