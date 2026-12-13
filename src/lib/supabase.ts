import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && key && !url.includes('YOUR-PROJECT-REF'))

// Failed OAuth logins and expired email links come back as ?error_description=
// or #error_description=. Read it before the client gets to tidy up the URL.
function readAuthError() {
  for (const part of [window.location.hash.slice(1), window.location.search.slice(1)]) {
    const message = new URLSearchParams(part).get('error_description')
    if (message) return message
  }
  return null
}
export const authRedirectError = readAuthError()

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
