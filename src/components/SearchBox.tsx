import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

/** Reports the trimmed text once typing pauses. */
export function SearchBox({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const [text, setText] = useState(value)
  const timer = useRef<number>(undefined)

  useEffect(() => {
    // Follow outside changes such as "Clear filters", without eating typed spaces.
    setText((t) => (t.trim() === value ? t : value))
  }, [value])
  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <div className="relative flex-1">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4.5 -translate-y-1/2 text-ink/70" aria-hidden />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        className="field pl-10"
        value={text}
        onChange={(e) => {
          const next = e.target.value
          setText(next)
          clearTimeout(timer.current)
          timer.current = window.setTimeout(() => onChange(next.trim()), 300)
        }}
      />
    </div>
  )
}
