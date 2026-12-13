import { CircleAlert, CircleCheck } from 'lucide-react'
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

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

  return (
    <ToastContext value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-20 z-50 flex flex-col items-center gap-2 md:bottom-6"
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
