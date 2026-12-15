import { Eye, EyeOff, LoaderCircle, type LucideIcon } from 'lucide-react'
import { useId, useState, type CSSProperties, type InputHTMLAttributes, type ReactNode } from 'react'
import { errorMessage } from '../lib/format'

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex justify-center py-16">
      <LoaderCircle className="size-7 animate-spin text-sky" aria-hidden />
      <span className="sr-only">{label}</span>
    </div>
  )
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line/50 px-6 py-14 text-center">
      <h2 className="text-2xl">{title}</h2>
      {children && <div className="mt-2 flex flex-col items-center gap-5 text-muted">{children}</div>}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <EmptyState title="This didn't load">
      <p>{errorMessage(error)}</p>
      <button type="button" className="btn-outline" onClick={onRetry}>
        Try again
      </button>
    </EmptyState>
  )
}

/** An error inside a form, announced to screen readers when it appears. */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p role="alert" className="rounded-md border border-ink bg-accent/25 px-3 py-2.5 text-sm font-medium text-ink">
      {message}
    </p>
  )
}

/** A titled, color-tinted part of a long form. */
export function FormSection({
  icon: Icon,
  title,
  hint,
  tone,
  aside,
  className = '',
  children,
}: {
  icon: LucideIcon
  title: string
  hint?: string
  tone: 'sky' | 'teal' | 'orange' | 'violet' | 'pink' | 'gold'
  /** Shown at the right of the heading, such as a count. */
  aside?: ReactNode
  className?: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <section
      aria-labelledby={id}
      className={`form-section min-w-0 ${className}`}
      style={{ '--kind': `var(--color-${tone})` } as CSSProperties}
    >
      <header className="mb-4 flex items-center gap-3">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-(--kind) text-deep shadow-sm">
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={id} className="text-xl leading-tight">
            {title}
          </h3>
          {hint && <p className="text-sm text-muted">{hint}</p>}
        </div>
        {aside && <span className="shrink-0 text-sm font-medium text-muted">{aside}</span>}
      </header>
      {children}
    </section>
  )
}

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`chip ${on ? 'chip-on' : ''}`}>
      {children}
    </button>
  )
}

/** Single-choice tabs/filters. The active one uses the accent fill. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-md border border-line/50 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`min-h-8 flex-1 rounded px-2.5 text-sm sm:px-3.5 font-semibold whitespace-nowrap transition-colors ${
            o.value === value ? 'bg-accent text-white' : 'text-muted hover:text-ink'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Unread count on the corner of an icon button. The button's label should say it too. */
export function CountBadge({ count }: { count: number }) {
  if (!count) return null
  return (
    <span
      aria-hidden
      className="absolute top-0.5 right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-accent px-1 text-[0.6875rem] leading-none font-semibold text-white ring-2 ring-panel"
    >
      {count > 9 ? '9+' : count}
    </span>
  )
}

/** A password box with an eye button that shows or hides what was typed. */
export function PasswordInput({ className = 'field', ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [shown, setShown] = useState(false)
  return (
    <div className="relative">
      <input {...props} type={shown ? 'text' : 'password'} className={`${className} pr-11`} />
      <button
        type="button"
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-md text-muted hover:text-ink"
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
        aria-controls={props.id}
        onClick={() => setShown(!shown)}
      >
        {shown ? <EyeOff className="size-4.5" aria-hidden /> : <Eye className="size-4.5" aria-hidden />}
      </button>
    </div>
  )
}
