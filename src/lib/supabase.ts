import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && key && !url.includes('YOUR-PROJECT-REF'))

// Email links come back with #message= ("now confirm the other address") or, like failed
// OAuth logins, error_description=. Read it before the client gets to tidy up the URL.
function readRedirect(key: string) {
  for (const part of [window.location.hash.slice(1), window.location.search.slice(1)]) {
    const message = new URLSearchParams(part).get(key)
    if (message) return message
  }
  return null
}
export const authRedirectError = readRedirect('error_description')
export const authRedirectMessage = readRedirect('message')

// The fallback only stops createClient throwing; App shows setup help instead.
export const supabase = createClient(
  isConfigured ? url! : 'http://localhost:54321',
  isConfigured ? key! : 'not-configured',
)

export type OAuthProvider = 'google' | 'github'
export const oauthProviders = ((import.meta.env.VITE_OAUTH_PROVIDERS as string | undefined) ?? '')
  .split(',')
  .map((p) => p.trim().toLowerCase())
  .filter((p): p is OAuthProvider => p === 'google' || p === 'github')
