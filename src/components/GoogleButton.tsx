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

const isLight = () => document.documentElement.dataset.theme === 'light'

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
  const [light, setLight] = useState(isLight)

  // Google draws the button once, so it is drawn again when the theme changes.
  useEffect(() => {
    const watch = new MutationObserver(() => setLight(isLight()))
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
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
          theme: light ? 'outline' : 'filled_black',
          size: 'large',
          text: signup ? 'signup_with' : 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'center',
          locale: 'en',
          width: Math.min(400, box.current.offsetWidth || 320),
        })
        setReady(true)
      } catch (e) {
        if (!stale) onError(e instanceof Error ? e.message : String(e))
      }
    })()
    return () => {
      stale = true
    }
  }, [signup, light, onError, onBusy])

  return (
    <div className="flex min-h-11 w-full justify-center" aria-busy={!ready}>
      {/* A dark page would otherwise paint the frame Google draws the button in white. */}
      <div ref={box} className="w-full max-w-[400px] [color-scheme:light] [&>div]:mx-auto" />
    </div>
  )
}
