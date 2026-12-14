import { SlidersHorizontal } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useOutletContext } from 'react-router-dom'
import { useDismiss } from '../lib/hooks'
import { CountBadge } from './ui'

/**
 * A page's search and filters, shown in the site header.
 * Phones show the search and one button that opens the filters; larger screens show them all in a line.
 */
export function HeaderToolbar({
  search,
  active,
  children,
}: {
  search: ReactNode
  /** How many filters are on, for the button that hides them on phones. */
  active: number
  children: ReactNode
}) {
  const slot = useOutletContext<HTMLElement | null>()
  const [open, setOpen] = useState(false)
  const ref = useDismiss<HTMLDivElement>(open, () => setOpen(false))
  if (!slot) return null

  return createPortal(
    <div ref={ref} className="flex items-center gap-2 md:gap-3">
      {search}
      <button
        type="button"
        className={`relative flex w-10.5 shrink-0 items-center justify-center self-stretch rounded-md border transition-colors md:hidden ${
          open ? 'border-accent bg-accent text-white' : 'border-line/50 bg-surface text-muted'
        }`}
        aria-label={active ? `Filters, ${active} on` : 'Filters'}
        aria-expanded={open}
        aria-controls="header-filters"
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal className="size-5" aria-hidden />
        <span className="absolute -top-2 -right-2 size-6">
          <CountBadge count={active} />
        </span>
      </button>
      {/* On phones this drops down over the page, so opening it doesn't move what is below. */}
      <div
        id="header-filters"
        className={`shrink-0 gap-3 max-md:absolute max-md:inset-x-0 max-md:top-full max-md:flex-col max-md:border-y max-md:border-line/50 max-md:bg-panel max-md:px-page max-md:py-3 max-md:shadow-lg max-md:shadow-deep/30 md:flex min-[85rem]:max-[95rem]:gap-2 min-[85rem]:max-[95rem]:[&_[role=group]_button]:px-2 ${
          open ? 'flex' : 'hidden'
        }`}
      >
        {children}
      </div>
    </div>,
    slot,
  )
}
