import { useQuery } from '@tanstack/react-query'
import { Bookmark, CalendarHeart, FilePen, Heart, LogOut, Settings } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { getAccountDetails } from '../lib/api'
import { useDismiss } from '../lib/hooks'
import { supabase } from '../lib/supabase'
import { Avatar } from './Images'

export function ProfileMenu({ userId }: { userId: string }) {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const ref = useDismiss<HTMLDivElement>(open, close)
  const { data: details } = useQuery({
    queryKey: ['account-details', userId],
    queryFn: () => getAccountDetails(userId),
  })
  const username = profile?.username ?? ' '
  const fullName = [details?.first_name, details?.last_name].filter(Boolean).join(' ')
  const avatar = profile?.avatar_url ?? null

  async function logOut() {
    close()
    // 'local' ends only this device's session, not every device's.
    await supabase.auth.signOut({ scope: 'local' })
    navigate('/')
  }

  return (
    <div ref={ref}>
      <button
        type="button"
        className="flex size-10 items-center justify-center rounded-full"
        aria-label="Your account"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Avatar src={avatar} name={username} />
      </button>
      {open && (
        <nav aria-label="Your account" className="menu w-[min(19rem,calc(100vw-1rem))] p-2">
          <Link
            to={`/profile/${userId}`}
            onClick={close}
            className="flex items-center gap-3 rounded-lg border border-line/50 bg-canvas p-3 transition-colors hover:border-sky"
          >
            <Avatar src={avatar} name={username} className="size-11 text-xl" />
            <span className="min-w-0">
              <span className="block truncate text-lg leading-tight font-semibold">{fullName || username}</span>
              <span className="block truncate text-sm text-muted">{fullName ? `@${username}` : 'View profile'}</span>
            </span>
          </Link>
          <div className="mt-2 space-y-1.5 border-t border-line/50 pt-2">
            <Link to="/watchlist" onClick={close} className="menu-item">
              <Bookmark className="size-5 text-muted" aria-hidden /> My Watchlist
            </Link>
            <Link to="/favorites" onClick={close} className="menu-item">
              <Heart className="size-5 text-muted" aria-hidden /> Favorites
            </Link>
            <Link to="/saved-events" onClick={close} className="menu-item">
              <CalendarHeart className="size-5 text-muted" aria-hidden /> Saved Events
            </Link>
            <Link to="/edits" onClick={close} className="menu-item">
              <FilePen className="size-5 text-muted" aria-hidden /> Requests
            </Link>
            <Link to="/settings" onClick={close} className="menu-item">
              <Settings className="size-5 text-muted" aria-hidden /> Settings
            </Link>
            <button type="button" onClick={logOut} className="menu-item bg-danger/10 text-danger hover:bg-danger/20">
              <LogOut className="size-5" aria-hidden /> Log out
            </button>
          </div>
        </nav>
      )}
    </div>
  )
}
