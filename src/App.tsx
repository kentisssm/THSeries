import { lazy, Suspense, useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { Popup } from './components/Popup'
import { popupOf } from './components/PopupLink'
import { Spinner } from './components/ui'
import { useToast } from './context/ToastContext'
import { authRedirectError, authRedirectMessage } from './lib/supabase'
import { ArtistPage } from './pages/ArtistPage'
import { ArtistsPage } from './pages/ArtistsPage'
import { ForgotPasswordPage, LoginPage, ResetPasswordPage } from './pages/AuthPages'
import { EditsPage } from './pages/EditsPage'
import { EventPage } from './pages/EventPage'
import { EventsPage } from './pages/EventsPage'
import { FeedPage } from './pages/FeedPage'
import { HomePage } from './pages/HomePage'
import { FavoritesPage, SavedEventsPage, WatchlistPage } from './pages/ListPages'
import { NotFoundPage } from './pages/NotFoundPage'
import { PostPage } from './pages/PostPage'
import { ProfilePage } from './pages/ProfilePage'

// Loaded on demand: most visits never open them.
const AdminPage = lazy(() => import('./pages/AdminPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))

export function App() {
  const location = useLocation()
  // With a pop-up open, the page stays the one it was opened from.
  const popup = popupOf(location)
  const page = popup?.background ?? location
  const { pathname } = page
  const toast = useToast()

  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would treat as a cleanup.
    window.scrollTo(0, 0)
  }, [pathname])
  useEffect(() => {
    if (authRedirectError) toast(authRedirectError, 'error')
    else if (authRedirectMessage) toast(authRedirectMessage)
  }, [toast])

  return (
    <>
      <Routes location={page}>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="feed" element={<FeedPage />} />
          <Route path="post/:id" element={<PostPage />} />
          <Route path="artists" element={<ArtistsPage />} />
          <Route path="artists/:id" element={<ArtistPage />} />
          <Route path="events" element={<EventsPage />} />
          <Route path="events/:id" element={<EventPage />} />
          <Route path="favorites" element={<FavoritesPage />} />
          <Route path="saved-events" element={<SavedEventsPage />} />
          <Route path="watchlist" element={<WatchlistPage />} />
          <Route path="edits" element={<EditsPage />} />
          <Route path="profile/:id" element={<ProfilePage />} />
          <Route
            path="admin"
            element={
              <Suspense fallback={<Spinner />}>
                <AdminPage />
              </Suspense>
            }
          />
          <Route
            path="settings/:section?/:item?"
            element={
              <Suspense fallback={<Spinner />}>
                <SettingsPage />
              </Suspense>
            }
          />
          <Route path="login" element={<LoginPage key="login" mode="login" />} />
          <Route path="signup" element={<LoginPage key="signup" mode="signup" />} />
          <Route path="forgot-password" element={<ForgotPasswordPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
      {popup && <Popup depth={popup.depth} />}
    </>
  )
}

/** Shown instead of the app until .env.local is filled in. */
export function SetupNeeded() {
  return (
    <main className="mx-auto max-w-xl px-6 py-24">
      <h1 className="text-5xl">Connect Supabase to start</h1>
      <p className="mt-4 text-muted">
        Copy <code className="text-ink">.env.example</code> to <code className="text-ink">.env.local</code>, fill in
        your project URL and anon key, then restart the dev server. The README walks through every step.
      </p>
    </main>
  )
}
