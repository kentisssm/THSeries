import { Clapperboard, LogIn, Plus, UserRound, UsersRound } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { usePostModal } from '../context/PostModalContext'
import { Avatar } from './Images'

const topLink = ({ isActive }: { isActive: boolean }) =>
  `flex h-full items-center border-b-2 px-1 pt-0.5 font-semibold transition-colors ${
    isActive ? 'border-accent text-ink' : 'border-transparent text-ink/70 hover:text-ink'
  }`

const bottomLink = ({ isActive }: { isActive: boolean }) =>
  `flex flex-1 flex-col items-center gap-1 border-t-2 py-2 text-xs font-medium ${
    isActive ? 'border-accent text-ink' : 'border-transparent text-ink/70'
  }`

export function Layout() {
  const { user, profile, loading } = useAuth()
  const openPostForm = usePostModal()
  const { pathname, search } = useLocation()
  // Where to return after logging in, unless we are already on an auth page.
  const isAuthPage = /^\/(login|signup|forgot-password|reset-password)/.test(pathname)
  const from = isAuthPage ? undefined : pathname + search

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only rounded bg-coral px-4 py-2 font-semibold text-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-30 border-b border-accent/60 bg-canvas">
        <div className="mx-auto flex h-15 max-w-7xl items-center gap-8 px-4 sm:px-6">
          <Link to="/" className="font-display text-3xl font-bold tracking-tight">
            TH<span className="ml-0.5 rounded bg-coral px-1.5">Series</span>
          </Link>
          <nav aria-label="Main" className="hidden h-full gap-6 md:flex">
            <NavLink to="/" end className={topLink}>
              Feed
            </NavLink>
            <NavLink to="/artists" className={topLink}>
              Artists
            </NavLink>
          </nav>
          {!loading && (
            <div className="ml-auto hidden items-center gap-3 md:flex">
              <button type="button" className="btn-primary" onClick={() => openPostForm()}>
                <Plus className="size-4" aria-hidden /> New post
              </button>
              {user ? (
                <Link to={`/profile/${user.id}`} aria-label="Your profile" className="flex rounded-full">
                  <Avatar src={profile?.avatar_url ?? null} name={profile?.username ?? ' '} />
                </Link>
              ) : (
                !isAuthPage && (
                  <Link to="/login" state={{ from }} className="btn-outline">
                    Log in
                  </Link>
                )
              )}
            </div>
          )}
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-28 sm:px-6 md:pt-8 md:pb-16">
        <Outlet />
      </main>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-accent/60 bg-canvas pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <NavLink to="/" end className={bottomLink}>
          <Clapperboard className="size-5.5" aria-hidden /> Feed
        </NavLink>
        <NavLink to="/artists" className={bottomLink}>
          <UsersRound className="size-5.5" aria-hidden /> Artists
        </NavLink>
        <button type="button" className={bottomLink({ isActive: false })} onClick={() => openPostForm()}>
          <Plus className="size-5.5" aria-hidden /> New post
        </button>
        {user ? (
          <NavLink to={`/profile/${user.id}`} className={bottomLink}>
            <UserRound className="size-5.5" aria-hidden /> Profile
          </NavLink>
        ) : (
          <NavLink to="/login" state={{ from }} className={bottomLink}>
            <LogIn className="size-5.5" aria-hidden /> Log in
          </NavLink>
        )}
      </nav>
    </div>
  )
}
