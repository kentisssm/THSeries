import { Maximize2, Minimize2, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useChat, useConversations } from '../../context/ChatContext'
import { ErrorState, Spinner } from '../ui'
import { ChatList } from './ChatList'
import { ChatThread } from './ChatThread'

/** Keeps the phone's full-screen chat above the on-screen keyboard (iOS draws the keyboard over the page). */
function useVisibleArea() {
  const [area, setArea] = useState<{ top: number; height: number } | null>(null)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const update = () => setArea({ top: viewport.offsetTop, height: viewport.height })
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [])
  return area
}

/** A window under the header on computers, the whole screen on phones. */
export default function ChatPanel({ userId }: { userId: string }) {
  const { view, openChat, showList, close } = useChat()
  const chats = useConversations(userId)
  const area = useVisibleArea()
  const [expanded, setExpanded] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const active = chats.data?.find((c) => c.id === view)
  const inThread = view !== 'list'

  useEffect(() => {
    panel.current?.focus({ preventScroll: true })
    if (!window.matchMedia('(max-width: 47.99rem)').matches) return
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  const controls = (
    <div className="ml-auto flex">
      <button
        type="button"
        className="btn-icon hidden lg:inline-flex"
        aria-label={expanded ? 'Make chats smaller' : 'Make chats larger'}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <Minimize2 className="size-4.5" /> : <Maximize2 className="size-4.5" />}
      </button>
      <button type="button" className="btn-icon" aria-label="Close chats" onClick={close}>
        <X className="size-5" />
      </button>
    </div>
  )

  return (
    <section
      ref={panel}
      tabIndex={-1}
      role="dialog"
      aria-label="Chats"
      onKeyDown={(e) => {
        // Escape inside the report window closes that window, not the chat.
        if (e.key === 'Escape' && !(e.target as Element).closest('dialog')) close()
      }}
      style={area ? ({ '--top': `${area.top}px`, '--height': `${area.height}px` } as CSSProperties) : undefined}
      className={`fixed z-40 flex overflow-hidden bg-panel outline-none max-md:inset-x-0 max-md:top-(--top,0px) max-md:h-(--height,100dvh) md:right-page md:top-16 md:h-[min(44rem,calc(100dvh-5rem))] md:w-96 md:rounded-xl md:border md:border-line/50 md:shadow-xl md:shadow-deep/30 ${
        expanded ? 'lg:w-[min(60rem,calc(100vw-var(--gutter)-1rem))]' : ''
      }`}
    >
      <div
        className={`min-w-0 flex-1 flex-col ${inThread ? 'hidden' : 'flex'} ${
          expanded ? 'lg:flex lg:max-w-80 lg:border-r lg:border-line/50' : ''
        }`}
      >
        <ChatList
          userId={userId}
          query={chats}
          activeId={view}
          // Side by side, the conversation's header has the buttons.
          controls={<div className={`ml-auto flex ${expanded ? 'lg:hidden' : ''}`}>{controls}</div>}
        />
      </div>
      <div className={`min-w-0 flex-1 flex-col ${inThread ? 'flex' : 'hidden'} ${expanded ? 'lg:flex' : ''}`}>
        {active ? (
          <ChatThread key={active.id} userId={userId} chat={active} controls={controls} onBack={showList} />
        ) : (
          <>
            <header className="flex min-h-14 items-center border-b border-line/50 px-2">{controls}</header>
            {chats.isPending ? (
              <Spinner label="Loading chat" />
            ) : !chats.data ? (
              <div className="p-4">
                <ErrorState error={chats.error} onRetry={() => chats.refetch()} />
              </div>
            ) : (
              <div className="m-auto p-6 text-center text-muted">
                {inThread ? (
                  <>
                    <p>That chat is no longer here.</p>
                    <button type="button" className="btn-outline mt-4" onClick={() => openChat('list')}>
                      See all chats
                    </button>
                  </>
                ) : (
                  <p>Choose a chat to read it here.</p>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
