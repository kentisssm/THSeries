import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ImagePlus, SendHorizontal, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import {
  getChatPhotoUrl,
  IMAGE_TYPES,
  listMessages,
  MAX_IMAGE_BYTES,
  sendMessage,
  updateConversation,
} from '../../lib/api'
import { chatDivider, chatTime, fullDate } from '../../lib/format'
import type { Conversation, Message } from '../../lib/types'
import { Avatar } from '../Images'
import { ReportButton } from '../ReportButton'
import { ErrorState, Spinner } from '../ui'

const PAGE = 50
const GROUP_GAP = 5 * 60_000
const DIVIDER_GAP = 30 * 60_000

/** A message shown before the server has it. */
interface Outgoing extends Message {
  photo: File | null
  photoUrl: string | null
  failed: boolean
}

const gap = (a: Message, b: Message) => Date.parse(b.created_at) - Date.parse(a.created_at)

/** Up to three emoji and nothing else are shown large, without a bubble. */
function isEmojiOnly(text: string) {
  return (
    /^(\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|‍|️|\s)+$/u.test(text) &&
    [...new Intl.Segmenter().segment(text.replace(/\s/g, ''))].length <= 3
  )
}

export function ChatThread({
  userId,
  chat,
  controls,
  onBack,
}: {
  userId: string
  chat: Conversation
  controls: ReactNode
  onBack: () => void
}) {
  const { adminRole } = useAuth()
  const queryClient = useQueryClient()
  const [limit, setLimit] = useState(PAGE)
  const [outgoing, setOutgoing] = useState<Outgoing[]>([])

  const query = useQuery({
    queryKey: ['messages', chat.id, chat.cleared_at, limit],
    queryFn: () => listMessages(chat.id, chat.cleared_at, limit),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000, // in case the live connection drops
  })
  const saved = query.data ?? []
  const savedIds = new Set(saved.map((m) => m.id))
  const messages: (Message | Outgoing)[] = [...saved, ...outgoing.filter((m) => !savedIds.has(m.id))]
  const lastMine = messages.findLast((m) => m.sender_id === userId)?.id

  // Having the chat open marks it read, unless this tab is in the background.
  const { mutate: markRead } = useMutation({
    mutationFn: () => updateConversation(chat.id, 'read'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['chats'] })
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
  useEffect(() => {
    if (!chat.unread) return
    const read = () => {
      if (document.visibilityState === 'visible') markRead()
    }
    read()
    document.addEventListener('visibilitychange', read)
    return () => document.removeEventListener('visibilitychange', read)
  }, [chat.unread, chat.last_message_at, markRead])

  // Follow new messages while at the bottom. Otherwise, when older ones are added
  // above, keep the same messages in view.
  const scroller = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const drawn = useRef({ count: 0, firstId: '', height: 0 })
  function keepPlace() {
    const el = scroller.current
    if (!el) return
    const firstId = messages[0]?.id ?? ''
    if (atBottom.current) el.scrollTop = el.scrollHeight
    else if (firstId !== drawn.current.firstId && messages.length > drawn.current.count) {
      el.scrollTop += el.scrollHeight - drawn.current.height
    }
    drawn.current = { count: messages.length, firstId, height: el.scrollHeight }
  }
  useLayoutEffect(keepPlace)
  useEffect(() => {
    // The phone's keyboard shrinks the thread without rendering anything.
    const observer = new ResizeObserver(([entry]) => {
      if (atBottom.current) entry.target.scrollTop = entry.target.scrollHeight
    })
    observer.observe(scroller.current!)
    return () => observer.disconnect()
  }, [])

  async function deliver(message: Outgoing) {
    setOutgoing((list) => [...list.filter((m) => m.id !== message.id), { ...message, failed: false }])
    try {
      const { id, conversation_id, sender_id, body } = message
      await sendMessage({ id, conversation_id, sender_id, body }, message.photo)
    } catch {
      setOutgoing((list) => list.map((m) => (m.id === message.id ? { ...m, failed: true } : m)))
      return
    }
    queryClient.invalidateQueries({ queryKey: ['chats'] })
    await queryClient.invalidateQueries({ queryKey: ['messages', chat.id] })
    setOutgoing((list) => list.filter((m) => m.id !== message.id))
    if (message.photoUrl) URL.revokeObjectURL(message.photoUrl)
  }

  function send(body: string, photo: File | null) {
    atBottom.current = true
    void deliver({
      id: crypto.randomUUID(),
      conversation_id: chat.id,
      sender_id: userId,
      body,
      image_path: null,
      created_at: new Date().toISOString(),
      photo,
      photoUrl: photo && URL.createObjectURL(photo),
      failed: false,
    })
  }

  return (
    <>
      <header className="flex min-h-14 items-center gap-1 border-b border-line/50 px-2">
        <button type="button" className="btn-icon" aria-label="Back to chats" onClick={onBack}>
          <ArrowLeft className="size-5" />
        </button>
        <Link to={`/profile/${chat.other_id}`} className="flex min-w-0 items-center gap-2.5 hover:underline">
          <Avatar src={chat.other_avatar_url} name={chat.other_username} />
          <span className="truncate font-semibold">{chat.other_username}</span>
        </Link>
        <div className="ml-auto flex">
          {!adminRole && <ReportButton target="user" id={chat.other_id} iconOnly />}
          {controls}
        </div>
      </header>

      <div
        ref={scroller}
        role="log"
        aria-label={`Messages with ${chat.other_username}`}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-canvas px-3 py-2 [overflow-anchor:none]"
        onScroll={(e) => {
          const el = e.currentTarget
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
      >
        {query.isPending ? (
          <Spinner label="Loading messages" />
        ) : !query.data ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : messages.length === 0 ? (
          <div className="flex min-h-full flex-col items-center justify-center text-center">
            <Avatar src={chat.other_avatar_url} name={chat.other_username} className="size-18 text-4xl" />
            <p className="mt-3 text-lg font-semibold">{chat.other_username}</p>
            <p className="text-muted">Say hello to start the conversation.</p>
          </div>
        ) : (
          <>
            {saved.length >= limit && (
              <div className="flex justify-center py-2">
                <button type="button" className="btn-outline" onClick={() => setLimit(limit + PAGE)}>
                  Earlier messages
                </button>
              </div>
            )}
            {query.isPlaceholderData && (
              <p className="py-2 text-center text-sm text-muted">Loading earlier messages…</p>
            )}
            {messages.map((message, i) => {
              const previous = messages[i - 1]
              const next = messages[i + 1]
              const mine = message.sender_id === userId
              const outgoing = 'failed' in message ? message : null
              const joinsPrevious = previous?.sender_id === message.sender_id && gap(previous, message) < GROUP_GAP
              const joinsNext = next?.sender_id === message.sender_id && gap(message, next) < GROUP_GAP
              // Bubbles in a group have tight corners where they meet.
              const corners = mine
                ? `${joinsPrevious ? 'rounded-tr-sm' : ''} ${joinsNext ? 'rounded-br-sm' : ''}`
                : `${joinsPrevious ? 'rounded-tl-sm' : ''} ${joinsNext ? 'rounded-bl-sm' : ''}`
              return (
                <div key={message.id}>
                  {(!previous || gap(previous, message) >= DIVIDER_GAP) && (
                    <p className="my-3 text-center text-xs font-medium text-muted">{chatDivider(message.created_at)}</p>
                  )}
                  <div
                    className={`flex items-end gap-2 ${mine ? 'justify-end' : ''} ${joinsPrevious ? 'mt-0.5' : 'mt-2.5'}`}
                  >
                    {!mine &&
                      (joinsNext ? (
                        <span className="w-7 shrink-0" />
                      ) : (
                        <Avatar src={chat.other_avatar_url} name={chat.other_username} className="size-7 text-sm" />
                      ))}
                    <div
                      title={fullDate(message.created_at)}
                      className={`flex max-w-[78%] flex-col gap-0.5 ${mine ? 'items-end' : 'items-start'} ${
                        outgoing && !outgoing.failed ? 'opacity-70' : ''
                      }`}
                    >
                      {(message.image_path || outgoing?.photoUrl) && (
                        <ChatPhoto
                          path={message.image_path}
                          localUrl={outgoing?.photoUrl ?? null}
                          corners={corners}
                          onLoad={keepPlace}
                        />
                      )}
                      {message.body.trim() && <Bubble body={message.body.trim()} mine={mine} corners={corners} />}
                    </div>
                  </div>
                  {outgoing?.failed ? (
                    <p className="mt-0.5 text-right text-xs font-medium text-danger">
                      Not sent.{' '}
                      <button type="button" className="min-h-6 underline" onClick={() => deliver(outgoing)}>
                        Try again
                      </button>
                    </p>
                  ) : (
                    message.id === lastMine && (
                      <p className="mt-0.5 text-right text-xs text-muted">
                        {outgoing ? 'Sending…' : `Sent ${chatTime(message.created_at)}`}
                      </p>
                    )
                  )}
                </div>
              )
            })}
          </>
        )}
      </div>

      <Composer onSend={send} />
    </>
  )
}

function Bubble({ body, mine, corners }: { body: string; mine: boolean; corners: string }) {
  if (isEmojiOnly(body)) return <p className="px-1 text-4xl leading-tight">{body}</p>
  return (
    <p
      className={`rounded-2xl px-3.5 py-2 leading-snug [overflow-wrap:anywhere] whitespace-pre-wrap ${corners} ${
        mine ? 'bg-accent text-white' : 'border border-line/50 bg-surface'
      }`}
    >
      {body}
    </p>
  )
}

function ChatPhoto({
  path,
  localUrl,
  corners,
  onLoad,
}: {
  path: string | null
  localUrl: string | null
  corners: string
  onLoad: () => void
}) {
  const query = useQuery({
    queryKey: ['chat-photo', path],
    queryFn: () => getChatPhotoUrl(path!),
    enabled: Boolean(path),
    staleTime: 50 * 60_000, // the link lasts an hour
    gcTime: 50 * 60_000,
  })
  const url = localUrl ?? query.data
  if (query.isError) {
    return <p className="rounded-2xl border border-line/50 px-3.5 py-2 text-sm text-muted">Photo unavailable</p>
  }
  if (!url) return <span className="block h-40 w-48 rounded-2xl bg-surface" />
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={`overflow-hidden rounded-2xl ${corners}`}>
      <img src={url} alt="Photo" onLoad={onLoad} className="max-h-72 max-w-full object-cover" />
    </a>
  )
}

function Composer({ onSend }: { onSend: (body: string, photo: File | null) => void }) {
  const toast = useToast()
  const [body, setBody] = useState('')
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const like = !body.trim() && !photo

  useEffect(() => {
    // On phones this would pop the keyboard up over the messages.
    if (window.matchMedia('(min-width: 48rem) and (pointer: fine)').matches) textarea.current?.focus()
  }, [])
  useLayoutEffect(() => {
    // Grow with the text, up to about five lines. 2px for the border.
    const el = textarea.current!
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight + 2, 128)}px`
  }, [body])

  function clearPhoto() {
    if (photo) URL.revokeObjectURL(photo.url)
    setPhoto(null)
  }
  function pick(file: File | undefined) {
    if (!file) return
    if (!(file.type in IMAGE_TYPES)) return toast('Choose a JPG, PNG, WebP or GIF photo.', 'error')
    if (file.size > MAX_IMAGE_BYTES) return toast('That photo is over 5 MB. Choose a smaller one.', 'error')
    clearPhoto()
    setPhoto({ file, url: URL.createObjectURL(file) })
    textarea.current?.focus()
  }
  function submit(e?: FormEvent) {
    e?.preventDefault()
    onSend(like ? '👍' : body.trim(), photo?.file ?? null)
    setBody('')
    clearPhoto()
  }

  return (
    <form onSubmit={submit} className="border-t border-line/50 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {photo && (
        <div className="mb-2 flex items-center gap-3 rounded-lg border border-line/50 bg-canvas p-2">
          <img src={photo.url} alt="" className="size-14 rounded-md object-cover" />
          <span className="min-w-0 flex-1 truncate text-sm text-muted">{photo.file.name}</span>
          <button type="button" className="btn-icon" aria-label="Remove photo" onClick={clearPhoto}>
            <X className="size-4" />
          </button>
        </div>
      )}
      <div className="flex items-end gap-1">
        <button
          type="button"
          className="btn-icon text-sky"
          aria-label="Add a photo"
          onClick={() => fileInput.current?.click()}
        >
          <ImagePlus className="size-5" />
        </button>
        <input
          ref={fileInput}
          type="file"
          hidden
          accept={Object.keys(IMAGE_TYPES).join(',')}
          onChange={(e) => {
            pick(e.target.files?.[0])
            e.target.value = '' // so the same file can be chosen again
          }}
        />
        <textarea
          ref={textarea}
          aria-label="Message"
          placeholder="Message"
          rows={1}
          maxLength={2000}
          enterKeyHint="send"
          className="field resize-none rounded-[1.25rem] px-4"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onPaste={(e) => {
            const file = e.clipboardData.files[0]
            if (!file) return
            e.preventDefault()
            pick(file)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (!like) submit() // only the button sends a like
          }}
        />
        <button
          className="btn-icon text-sky"
          aria-label={like ? 'Send a like' : 'Send message'}
          // Keeps the cursor in the box, and the phone's keyboard open.
          onMouseDown={(e) => e.preventDefault()}
        >
          {like ? <span className="text-2xl leading-none">👍</span> : <SendHorizontal className="size-5" />}
        </button>
      </div>
    </form>
  )
}
