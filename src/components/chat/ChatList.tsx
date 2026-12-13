import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Ellipsis, Search, SquarePen, Trash2 } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { useChat } from '../../context/ChatContext'
import { useToast } from '../../context/ToastContext'
import { searchMembers, updateConversation } from '../../lib/api'
import { chatTime, errorMessage } from '../../lib/format'
import { useDebounced } from '../../lib/hooks'
import type { Conversation } from '../../lib/types'
import { Avatar } from '../Images'
import { Chip, ErrorState, Spinner } from '../ui'

type Filter = 'all' | 'unread' | 'archived'
const FILTERS: Record<Filter, { label: string; empty: string }> = {
  all: { label: 'All', empty: 'No chats yet. Search for a member above to start one.' },
  unread: { label: 'Unread', empty: 'No unread chats.' },
  archived: { label: 'Archived', empty: 'No archived chats. Archived chats come back when a new message arrives.' },
}

export function ChatList({
  userId,
  query,
  activeId,
  controls,
}: {
  userId: string
  query: UseQueryResult<Conversation[]>
  activeId: string | null
  controls: ReactNode
}) {
  const { chatWith } = useChat()
  const searchBox = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const term = search.trim()
  const memberTerm = useDebounced(term)
  const members = useQuery({
    queryKey: ['members', memberTerm],
    queryFn: () => searchMembers(memberTerm, userId),
    enabled: Boolean(memberTerm),
  })

  const all = (query.data ?? []).filter((c) => !c.hidden)
  const chats = term
    ? all.filter((c) => `${c.other_username} ${c.last_message}`.toLowerCase().includes(term.toLowerCase()))
    : all.filter((c) => (filter === 'archived' ? c.archived : !c.archived && (filter === 'all' || c.unread)))
  // People already in the results above don't need a second row.
  const newPeople = term ? (members.data ?? []).filter((m) => !chats.some((c) => c.other_id === m.id)) : []

  return (
    <>
      <header className="flex min-h-14 items-center gap-1 pr-2 pl-4">
        <h2 className="text-3xl">Chats</h2>
        <button
          type="button"
          className="btn-icon"
          aria-label="New chat"
          title="New chat"
          onClick={() => searchBox.current?.focus()}
        >
          <SquarePen className="size-4.5" />
        </button>
        {controls}
      </header>
      <div className="relative px-3">
        <Search className="absolute top-1/2 left-6 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          ref={searchBox}
          type="search"
          aria-label="Search chats or members"
          placeholder="Search chats or members"
          className="field rounded-full pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {!term && (
        <div role="group" aria-label="Filter chats" className="flex gap-1.5 px-3 pt-3">
          {(Object.keys(FILTERS) as Filter[]).map((f) => (
            <Chip key={f} on={filter === f} onClick={() => setFilter(f)}>
              {FILTERS[f].label}
            </Chip>
          ))}
        </div>
      )}
      <div className="mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {query.isPending ? (
          <Spinner label="Loading chats" />
        ) : !query.data ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : (
          <>
            <ul>
              {chats.map((chat) => (
                <ChatRow
                  key={chat.id}
                  chat={chat}
                  mine={chat.last_sender_id === userId}
                  active={chat.id === activeId}
                />
              ))}
            </ul>
            {!term && chats.length === 0 && (
              <p className="px-4 py-10 text-center text-muted">{FILTERS[filter].empty}</p>
            )}
            {newPeople.length > 0 && (
              <>
                <h3 className="px-2.5 pt-3 pb-1 font-sans text-sm text-muted">Start a new chat</h3>
                <ul>
                  {newPeople.map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 rounded-lg p-2.5 text-left transition-colors hover:bg-accent/15"
                        onClick={() => chatWith(m.id)}
                      >
                        <Avatar src={m.avatar_url} name={m.username} className="size-11 text-xl" />
                        <span className="truncate font-semibold">{m.username}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {term && term === memberTerm && !members.isPending && chats.length + newPeople.length === 0 && (
              <p className="px-4 py-10 text-center break-words text-muted">
                {members.isError ? errorMessage(members.error) : `No chats or members match “${term}”.`}
              </p>
            )}
          </>
        )}
      </div>
    </>
  )
}

function ChatRow({ chat, mine, active }: { chat: Conversation; mine: boolean; active: boolean }) {
  const { openChat, showList } = useChat()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [actions, setActions] = useState<null | 'menu' | 'confirm'>(null)

  const update = useMutation({
    mutationFn: (action: 'archive' | 'unarchive' | 'delete') => updateConversation(chat.id, action),
    onSuccess: async (_data, action) => {
      setActions(null)
      if (action === 'delete') {
        if (active) showList()
        queryClient.invalidateQueries({ queryKey: ['notifications'] })
      }
      await queryClient.invalidateQueries({ queryKey: ['chats'] })
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })

  return (
    <li className={`rounded-lg transition-colors ${active ? 'bg-accent/25' : 'hover:bg-accent/15'}`}>
      <div className="flex items-center pr-1">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-2.5 text-left"
          aria-current={active || undefined}
          onClick={() => openChat(chat.id)}
        >
          <Avatar src={chat.other_avatar_url} name={chat.other_username} className="size-12 text-xl" />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className={`truncate ${chat.unread ? 'font-semibold' : 'font-medium'}`}>{chat.other_username}</span>
              {chat.last_message_at && (
                <time className={`shrink-0 text-xs ${chat.unread ? 'font-semibold text-sky' : 'text-muted'}`}>
                  {chatTime(chat.last_message_at)}
                </time>
              )}
            </span>
            <span className="flex items-center gap-2">
              <span className={`min-w-0 flex-1 truncate text-sm ${chat.unread ? 'font-semibold' : 'text-muted'}`}>
                {mine && 'You: '}
                {chat.last_message}
              </span>
              {chat.unread && (
                <span className="size-2.5 shrink-0 rounded-full bg-sky">
                  <span className="sr-only">Unread</span>
                </span>
              )}
            </span>
          </span>
        </button>
        <button
          type="button"
          className="btn-icon"
          aria-label={`Options for chat with ${chat.other_username}`}
          aria-expanded={actions !== null}
          onClick={() => setActions(actions ? null : 'menu')}
        >
          <Ellipsis className="size-5" />
        </button>
      </div>
      {actions && (
        <div className="px-2.5 pb-2.5">
          {actions === 'confirm' && (
            <p className="mb-2 text-sm">Delete this chat for you? {chat.other_username} keeps their copy.</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {actions === 'menu' ? (
              <>
                <button
                  type="button"
                  className="btn-outline"
                  disabled={update.isPending}
                  onClick={() => update.mutate(chat.archived ? 'unarchive' : 'archive')}
                >
                  {chat.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                  {chat.archived ? 'Unarchive' : 'Archive'}
                </button>
                <button type="button" className="btn-danger" onClick={() => setActions('confirm')}>
                  <Trash2 className="size-4" /> Delete
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn-outline" onClick={() => setActions(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-danger"
                  disabled={update.isPending}
                  onClick={() => update.mutate('delete')}
                >
                  Delete for me
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </li>
  )
}
