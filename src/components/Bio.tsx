import { useLayoutEffect, useRef, useState } from 'react'

/** An artist's bio. A long one starts cut short, with a button that shows the rest. */
export function Bio({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    const box = ref.current!
    // How tall the text is depends on the screen, so this is worked out again when the width changes.
    const measure = () => {
      const limit = parseFloat(getComputedStyle(box).getPropertyValue('--bio-height')) * 16
      // Hiding only a line or two isn't worth a button.
      setLong(box.scrollHeight > limit + 80)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [text])

  const cut = long && !open
  return (
    <div className="mt-5">
      <div
        ref={ref}
        id="artist-bio-text"
        className={`space-y-4 leading-relaxed break-words [--bio-height:22rem] sm:text-justify lg:text-lg lg:leading-loose ${
          cut ? 'max-h-(--bio-height) overflow-hidden mask-b-from-60%' : ''
        }`}
      >
        {text
          .split(/\n\s*\n/)
          .filter((part) => part.trim())
          .map((part, i) => (
            <p key={i} className="whitespace-pre-line">
              {part.trim()}
            </p>
          ))}
      </div>
      {long && (
        <button
          type="button"
          className="mt-2 py-1 font-semibold underline decoration-sky decoration-2 underline-offset-4"
          aria-expanded={open}
          aria-controls="artist-bio-text"
          onClick={() => {
            setOpen(!open)
            // Closing from the end of a long bio would leave the reader far down the page.
            if (open) requestAnimationFrame(() => ref.current?.parentElement?.scrollIntoView({ block: 'center' }))
          }}
        >
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  )
}
