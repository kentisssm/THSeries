import { CalendarDays, Clapperboard, House, Lock, LogIn, MessageCircle, Plus, ShieldCheck, UserRound, UsersRound } from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useChat } from '../context/ChatContext'
import { usePostModal } from '../context/PostModalContext'
import { useApprovalCounts } from './Approvals'
import { NotificationBell } from './NotificationBell'
import { ProfileMenu } from './ProfileMenu'
import { ThemeToggle } from './ThemeToggle'
import { CountBadge } from './ui'

const topLink = ({ isActive }: { isActive: boolean }) =>
  `flex h-full items-center border-b-2 px-1 pt-0.5 font-semibold transition-colors ${
    isActive ? 'border-sky text-ink' : 'border-transparent text-muted hover:text-ink'
  }`

const bottomLink = ({ isActive }: { isActive: boolean }) =>
  `flex flex-1 flex-col items-center gap-1 border-t-2 py-2 text-xs font-medium ${
    isActive ? 'border-sky text-ink' : 'border-transparent text-muted'
  }`

export function Layout() {
  const { user, loading, adminRole, moderation } = useAuth()
  const openPostForm = usePostModal()
  const chat = useChat()
  const waiting = useApprovalCounts(Boolean(adminRole)).total
  // A page can put its own controls in the header: see HeaderToolbar.
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null)
  const { pathname, search } = useLocation()
  // Where to return after logging in, unless we are already on an auth page.
  const isAuthPage = /^\/(login|signup|forgot-password|reset-password)/.test(pathname)
  const onAdmin = pathname.startsWith('/admin')
  const from = isAuthPage ? undefined : pathname + search

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only rounded bg-teal px-4 py-2 font-semibold text-deep focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-30 border-b border-line/50 bg-panel">
        <div className="flex flex-wrap items-center gap-x-3 md:gap-x-8 px-page min-[85rem]:flex-nowrap min-[85rem]:gap-x-4 min-[100rem]:gap-x-6">
          <Link to="/" className="font-display text-3xl max-[22rem]:text-2xl font-bold tracking-tight">
            <span className="thai-flag">Sawadee</span>
            <span className="text-sky">Hub</span>
          </Link>
          <nav aria-label="Main" className="hidden h-15 gap-6 md:flex min-[85rem]:max-[100rem]:gap-3">
            <NavLink to="/" end className={topLink}>
              Home
            </NavLink>
            <NavLink to="/feed" className={topLink}>
              Feed
            </NavLink>
            <NavLink to="/artists" className={topLink}>
              Artists
            </NavLink>
            <NavLink to="/events" className={topLink}>
              FanMeet/Event
            </NavLink>
          </nav>
          {/* Beside the links on computers, on its own line below them on tablets and phones. */}
          <div
            ref={setHeaderSlot}
            className="order-last w-full pb-3 empty:hidden min-[85rem]:order-none min-[85rem]:w-auto min-[85rem]:min-w-0 min-[85rem]:flex-1 min-[85rem]:pb-0"
          />
          <div className="ml-auto flex h-15 items-center sm:gap-1 min-[85rem]:max-[100rem]:gap-0">
            {adminRole && (
              // Works like the theme button: one press opens the admin page, another leaves it.
              <Link
                to={onAdmin ? '/' : '/admin'}
                className={`btn-icon relative max-md:hidden ${onAdmin ? 'bg-accent text-white' : ''}`}
                aria-label={onAdmin ? 'Leave admin' : waiting ? `Admin, ${waiting} waiting for approval` : 'Admin'}
                title={onAdmin ? 'Leave admin' : 'Admin'}
              >
                <ShieldCheck className="size-5" aria-hidden />
                {!onAdmin && <CountBadge count={waiting} />}
              </Link>
            )}
            <ThemeToggle />
            {user && (
              <>
                <button
                  type="button"
                  className="btn-icon relative"
                  aria-label={chat.unread ? `Chats, ${chat.unread} unread` : 'Chats'}
                  aria-expanded={chat.view !== null}
                  title="Chats"
                  onClick={() => (chat.view ? chat.close() : chat.openChat())}
                >
                  <MessageCircle className="size-5" aria-hidden />
                  <CountBadge count={chat.unread} />
                </button>
                <NotificationBell userId={user.id} />
                <ProfileMenu userId={user.id} />
              </>
            )}
            {!loading && !user && !isAuthPage && (
              <Link to="/login" state={{ from }} className="btn-outline ml-2 max-md:hidden">
                Log in
              </Link>
            )}
          </div>
        </div>
      </header>

      {moderation?.locked && (
        <p
          role="status"
          className="border-b border-line/50 bg-navy px-4 py-3 text-center text-sm font-medium text-white"
        >
          <Lock className="mr-2 inline size-4 align-[-3px]" aria-hidden />
          Your account is locked. You can look around, but you can't post, rate, comment or chat.
          {moderation.reason && ` Reason: ${moderation.reason}`}
        </p>
      )}

      <main id="main" className="w-full flex-1 px-page pt-4 pb-28 md:pt-7 md:pb-16">
        <Outlet context={headerSlot} />
      </main>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line/50 bg-panel pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] md:hidden"
      >
        <NavLink to="/" end className={bottomLink}>
          <House className="size-5.5" aria-hidden /> Home
        </NavLink>
        <NavLink to="/feed" className={bottomLink}>
          <Clapperboard className="size-5.5" aria-hidden /> Feed
        </NavLink>
        <NavLink to="/artists" className={bottomLink}>
          <UsersRound className="size-5.5" aria-hidden /> Artists
        </NavLink>
        <NavLink to="/events" className={bottomLink}>
          <CalendarDays className="size-5.5" aria-hidden /> Events
        </NavLink>
        <button type="button" className={bottomLink({ isActive: false })} onClick={() => openPostForm()}>
          <Plus className="h-5.5 w-9 rounded-full bg-accent p-0.5 text-white" aria-hidden /> New post
        </button>
        {adminRole && (
          <NavLink to="/admin" className={bottomLink}>
            <span className="relative block">
              <ShieldCheck className="size-5.5" aria-hidden />
              <span className="absolute -top-2 -right-3 size-6">
                <CountBadge count={waiting} />
              </span>
            </span>
            Admin
          </NavLink>
        )}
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
