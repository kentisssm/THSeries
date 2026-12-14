import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, CircleCheck, CircleX, Hourglass, MessageCircle, MessageSquareText, Pencil, Star } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useChat } from '../context/ChatContext'
import { listNotifications, markNotificationsRead } from '../lib/api'
import { timeAgo } from '../lib/format'
import { useDismiss } from '../lib/hooks'
import type { Notification } from '../lib/types'
import { Avatar } from './Images'
import { CountBadge, ErrorState, Spinner } from './ui'

const ICONS = {
  comment: MessageSquareText,
  rating: Star,
  message: MessageCircle,
  edit_request: Pencil,
  edit_approved: Pencil,
  edit_rejected: Pencil,
  artist_request: Pencil,
  artist_approved: Pencil,
  artist_rejected: Pencil,
  review_request: Hourglass,
  review_approved: CircleCheck,
  review_rejected: CircleX,
}

function summary(n: Notification) {
  if (n.kind === 'message') return `: ${n.excerpt}`
  if (n.kind === 'rating') return ` rated ${n.post?.title ?? 'your post'} ${n.excerpt} out of 5`
  if (n.kind === 'edit_request') {
    return ` requested a change to ${n.post?.title ?? 'your post'}${n.excerpt && `: ${n.excerpt}`}`
  }
  if (n.kind === 'edit_approved') return ` approved your change to ${n.post?.title ?? 'their post'}`
  if (n.kind === 'edit_rejected') return ` didn't approve your change to ${n.post?.title ?? 'their post'}`
  if (n.kind === 'artist_request') return ` requested a change to ${n.excerpt}`
  if (n.kind === 'artist_approved') return ` approved your change to ${n.excerpt}`
  if (n.kind === 'artist_rejected') return ` didn't approve your change to ${n.excerpt}`
  if (n.kind === 'review_request') return ` added ${n.excerpt}, which is waiting for approval`
  if (n.kind === 'review_approved') return ` approved ${n.excerpt}. Everyone can see it now`
  if (n.kind === 'review_rejected') return ` didn't approve ${n.excerpt}`
  return ` commented on ${n.post?.title ?? (n.event_id ? 'your event' : 'your post')}: ${n.excerpt}`
}

export function NotificationBell({ userId }: { userId: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { openChat } = useChat()
  const [open, setOpen] = useState(false)
  const ref = useDismiss<HTMLDivElement>(open, () => setOpen(false))
  const query = useQuery({
    queryKey: ['notifications', userId],
    queryFn: listNotifications,
    refetchInterval: 60_000, // in case the live connection drops
  })
  const items = query.data ?? []
  const unread = items.filter((n) => !n.read_at).length

  const markRead = useMutation({
    mutationFn: (id?: string) => markNotificationsRead(userId, id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  })

  function follow(n: Notification) {
    setOpen(false)
    if (!n.read_at) markRead.mutate(n.id)
    if (n.conversation_id) openChat(n.conversation_id)
    else if (n.kind === 'edit_request') navigate('/edits?kind=posts')
    else if (n.kind === 'artist_request') navigate('/edits?kind=artists')
    else if (n.event_id) navigate(`/events/${n.event_id}`)
    else if (n.artist_id) navigate(`/artists/${n.artist_id}`)
    else if (n.post_id) navigate(`/post/${n.post_id}`)
  }

  return (
    <div ref={ref}>
      <button
        type="button"
        className="btn-icon relative"
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        title="Notifications"
        onClick={() => setOpen(!open)}
      >
        <Bell className="size-5" aria-hidden />
        <CountBadge count={unread} />
      </button>
      {open && (
        <section
          aria-label="Notifications"
          className="menu flex max-h-[min(34rem,calc(100dvh-9rem))] w-[min(24rem,calc(100vw-1rem))] flex-col md:max-h-[min(40rem,calc(100dvh-5rem))]"
        >
          <header className="flex min-h-14 items-center justify-between gap-3 border-b border-line/50 pr-2 pl-4">
            <h2 className="text-2xl">Notifications</h2>
            {unread > 0 && (
              <button
                type="button"
                className="min-h-10 rounded-md px-2.5 text-sm font-semibold text-sky hover:underline"
                onClick={() => markRead.mutate(undefined)}
              >
                Mark all read
              </button>
            )}
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
            {query.isPending ? (
              <Spinner label="Loading notifications" />
            ) : !query.data ? (
              <ErrorState error={query.error} onRetry={() => query.refetch()} />
            ) : items.length === 0 ? (
              <p className="px-4 py-10 text-center text-muted">
                Nothing yet. Comments, ratings, approvals and change requests show up here.
              </p>
            ) : (
              <ul>
                {items.map((n) => {
                  const Icon = ICONS[n.kind]
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        className="flex w-full gap-3 rounded-lg p-2.5 text-left transition-colors hover:bg-accent/15"
                        onClick={() => follow(n)}
                      >
                        <span className="relative h-fit">
                          <Avatar src={n.actor.avatar_url} name={n.actor.username} className="size-11 text-xl" />
                          <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-accent text-white">
                            <Icon className="size-3" aria-hidden />
                          </span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`line-clamp-3 text-sm break-words ${n.read_at ? 'text-muted' : ''}`}>
                            <strong className="font-semibold">{n.actor.username}</strong>
                            {summary(n)}
                          </span>
                          <span className="text-xs text-muted">{timeAgo(n.created_at)}</span>
                        </span>
                        {!n.read_at && (
                          <span className="mt-2 size-2.5 shrink-0 rounded-full bg-sky">
                            <span className="sr-only">Unread</span>
                          </span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          <footer className="border-t border-line/50 p-2 text-center">
            <Link
              to="/settings/notifications"
              className="text-sm font-semibold hover:underline"
              onClick={() => setOpen(false)}
            >
              Notification settings
            </Link>
          </footer>
        </section>
      )}
    </div>
  )
}
