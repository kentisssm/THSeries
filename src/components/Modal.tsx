import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'

/** Native <dialog>: the browser handles the focus trap, Esc and inert background. */
export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string
  /** Called for Esc and the close button. The parent decides whether to unmount. */
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = ''
    }
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return // a file picker was dismissed, not the dialog
        e.preventDefault()
        onClose()
      }}
      className={`m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] overflow-y-auto overscroll-contain rounded-lg border border-accent/60 bg-canvas text-ink ${
        wide ? 'max-w-2xl' : 'max-w-md'
      }`}
    >
      <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-accent/60 bg-canvas py-3 pr-3 pl-5">
        <h2 id={titleId} className="text-2xl">
          {title}
        </h2>
        <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
          <X className="size-5" />
        </button>
      </header>
      <div className="p-5">{children}</div>
    </dialog>
  )
}

export function ConfirmModal({
  title,
  body,
  confirmLabel,
  busy,
  onConfirm,
  onClose,
}: {
  title: string
  body: string
  confirmLabel: string
  busy: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="text-ink/70">{body}</p>
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className="btn-outline" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn-primary" disabled={busy} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  )
}
