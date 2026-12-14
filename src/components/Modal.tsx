import { ArrowLeft, X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react'

/** Native <dialog>: the browser handles the focus trap, Esc and inert background. */
export function Modal({
  title,
  onClose,
  children,
  wide = false,
  size = wide ? 'wide' : 'small',
  page,
  onBack,
}: {
  title: string
  /** Called for Esc and the close button. The parent decides whether to unmount. */
  onClose: () => void
  children: ReactNode
  wide?: boolean
  /** 'page' is for reading: it also closes with a press beside it, and never fills a phone's screen. */
  size?: 'small' | 'wide' | 'page'
  /** For a window whose content is replaced: it scrolls back to the top when this changes. */
  page?: string
  /** Adds a Back button. */
  onBack?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const pressedBeside = useRef(false)

  // A layout effect, so closing happens while the dialog is still on the page and focus returns to where it was.
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useLayoutEffect(() => {
    ref.current!.scrollTop = 0
  }, [page])

  /** Whether a press was on the dimmed page, not in the window or on its scrollbar. */
  function isBeside(e: MouseEvent) {
    if (e.target !== e.currentTarget) return false
    const box = e.currentTarget.getBoundingClientRect()
    return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Handled as a key press because Chrome lets a repeated Esc close a dialog without asking.
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        e.preventDefault()
        e.stopPropagation() // this window may be inside another one
        onClose()
      }}
      // Both the press and the release, so selecting text and letting go outside doesn't close it.
      onPointerDown={(e) => {
        pressedBeside.current = isBeside(e)
      }}
      onClick={(e) => {
        if (size === 'page' && pressedBeside.current && isBeside(e)) onClose()
      }}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return // a file picker was dismissed, not the dialog
        e.preventDefault()
        onClose()
      }}
      className={`m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] overflow-x-hidden overflow-y-auto overscroll-contain rounded-lg border border-line/50 bg-panel text-ink ${
        size === 'page'
          ? 'min-h-[50dvh] max-w-6xl sm:max-h-[calc(100dvh-4rem)] sm:w-[calc(100%-4rem)]'
          : size === 'wide'
            ? 'max-w-6xl max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0'
            : 'max-w-md'
      }`}
    >
      <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-line/50 bg-panel py-2 pr-2 pl-4 sm:py-3 sm:pr-3 sm:pl-5">
        <div className="flex min-w-0 items-center gap-1">
          {onBack && (
            <button type="button" className="btn-icon -ml-2" onClick={onBack} aria-label="Back">
              <ArrowLeft className="size-5" />
            </button>
          )}
          <h2 id={titleId} className="text-2xl">
            {title}
          </h2>
        </div>
        <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
          <X className="size-5" />
        </button>
      </header>
      <div className="p-4 sm:p-5">{children}</div>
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
      <p className="text-muted">{body}</p>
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
