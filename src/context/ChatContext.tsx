import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, lazy, Suspense, useContext, useEffect, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { listConversations, startConversation, watchInbox } from '../lib/api'
import { errorMessage } from '../lib/format'
import { useAuth } from './AuthContext'
import { useToast } from './ToastContext'

const ChatPanel = lazy(() => import('../components/chat/ChatPanel'))

interface ChatState {
  /** null: closed. 'list': the chat list. Otherwise the open chat's id. */
  view: string | null
  openChat: (id?: string) => void
  /** Finds or creates the chat with a member, then opens it. */
  chatWith: (userId: string) => Promise<void>
  showList: () => void
  close: () => void
  unread: number
}

const ChatContext = createContext<ChatState>(null!)
export const useChat = () => useContext(ChatContext)

export function useConversations(userId: string | undefined) {
  return useQuery({
    queryKey: ['chats', userId],
    queryFn: listConversations,
    enabled: Boolean(userId),
    refetchInterval: 60_000, // in case the live connection drops
  })
}

/**
 * The open chat lives in the URL as ?chat=, so a phone's Back button goes from a chat to the
 * list to the page. `chatDepth` in the history state counts the steps to undo when closing.
 */
export function ChatProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userId = user?.id
  const toast = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { pathname, search, state } = useLocation()
  const chats = useConversations(userId)
  const depth = (state as { chatDepth?: number } | null)?.chatDepth ?? 0
  const view = new URLSearchParams(search).get('chat')

  useEffect(() => {
    if (!userId) return
    return watchInbox(
      userId,
      (message) => {
        queryClient.invalidateQueries({ queryKey: ['chats'] })
        queryClient.invalidateQueries({ queryKey: ['messages', message.conversation_id] })
      },
      () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    )
  }, [userId, queryClient])

  function go(next: string | null, nextDepth: number, replace: boolean) {
    const params = new URLSearchParams(window.location.search)
    if (next) params.set('chat', next)
    else params.delete('chat')
    navigate({ pathname, search: params.toString() }, { replace, state: nextDepth ? { chatDepth: nextDepth } : null })
  }

  function openChat(id = 'list') {
    if (!userId) return navigate('/login', { state: { from: pathname + search } })
    if (id === view) return
    // Switching between chats on a wide screen shouldn't pile up history.
    const switching = view !== null && view !== 'list'
    go(id, switching ? depth : depth + 1, switching)
  }

  async function chatWith(otherId: string) {
    if (!userId) return navigate('/login', { state: { from: pathname + search } })
    try {
      const id = await startConversation(otherId)
      await queryClient.invalidateQueries({ queryKey: ['chats'] })
      openChat(id)
    } catch (error) {
      toast(errorMessage(error), 'error')
    }
  }

  function showList() {
    if (depth > 1) navigate(-1)
    else go('list', depth, true)
  }

  function close() {
    if (depth) navigate(-depth)
    else go(null, 0, true)
  }

  return (
    <ChatContext
      value={{
        view,
        openChat,
        chatWith,
        showList,
        close,
        unread: chats.data?.filter((c) => c.unread && !c.archived && !c.hidden).length ?? 0,
      }}
    >
      {children}
      {view && userId && (
        <Suspense fallback={null}>
          <ChatPanel userId={userId} />
        </Suspense>
      )}
    </ChatContext>
  )
}
