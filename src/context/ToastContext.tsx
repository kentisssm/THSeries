import { CircleAlert, CircleCheck } from 'lucide-react'
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

type Kind = 'success' | 'error'
interface Toast {
  id: number
  kind: Kind
  message: string
}

const ToastContext = createContext<(message: string, kind?: Kind) => void>(() => undefined)
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(0)

  const show = useCallback((message: string, kind: Kind = 'success') => {
    const id = nextId.current++
    setToasts((t) => [...t, { id, kind, message }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])

  // A popover can be lifted above an open window, which would hide the message otherwise.
  const ref = useRef<HTMLDivElement>(null)
  const last = toasts.at(-1)?.id
  useLayoutEffect(() => {
    const box = ref.current!
    if (!box.showPopover) return // older browsers show it as an ordinary box
    if (box.matches(':popover-open')) box.hidePopover()
    box.showPopover()
  }, [last])

  return (
    <ToastContext value={show}>
      {children}
      <div
        ref={ref}
        popover="manual"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 top-auto bottom-20 m-0 w-auto overflow-visible border-0 bg-transparent p-0 z-50 flex flex-col items-center gap-2 md:bottom-6"
      >
        {toasts.map(({ id, kind, message }) => (
          <div
            key={id}
            className="pointer-events-auto flex max-w-md items-start gap-2.5 rounded-md bg-cloud px-4 py-3 text-sm font-medium text-panel"
          >
            {kind === 'error' ? (
              <CircleAlert className="mt-px size-4.5 shrink-0" aria-label="Error" />
            ) : (
              <CircleCheck className="mt-px size-4.5 shrink-0" aria-hidden />
            )}
            {message}
          </div>
        ))}
      </div>
    </ToastContext>
  )
}
