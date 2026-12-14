import { useState } from 'react'

/** Remembers which URL failed, so a corrected URL gets a fresh attempt. */
function useImage(src: string | null) {
  const [failed, setFailed] = useState<string | null>(null)
  return { ok: Boolean(src) && failed !== src, onError: () => setFailed(src) }
}

export function Poster({ src, title, eager = false }: { src: string | null; title: string; eager?: boolean }) {
  const { ok, onError } = useImage(src)
  return (
    <div className="aspect-2/3 w-full overflow-hidden bg-surface">
      {ok ? (
        <img
          src={src!}
          alt={`Poster for ${title}`}
          loading={eager ? 'eager' : 'lazy'}
          onError={onError}
          className="size-full object-cover"
        />
      ) : (
        // No poster: set the title like one.
        <div aria-hidden className="flex size-full items-center bg-navy p-4 max-sm:[.card-grid_&]:p-2">
          <span className="line-clamp-5 font-display text-3xl leading-[0.95] font-bold break-words hyphens-auto text-white uppercase max-sm:[.card-grid_&]:text-xl">
            {title}
          </span>
        </div>
      )}
    </div>
  )
}

export function Avatar({
  src,
  name,
  className = 'size-9 text-base',
}: {
  src: string | null
  name: string
  className?: string
}) {
  const { ok, onError } = useImage(src)
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-navy font-display font-bold text-white uppercase ${className}`}
    >
      {ok ? <img src={src!} alt="" onError={onError} className="size-full object-cover" /> : name.charAt(0)}
    </span>
  )
}

/** A 500 by 750 frame. Square and wide photos fill it, trimmed evenly at the sides. */
export function ArtistPhoto({ src, name }: { src: string | null; name: string }) {
  const { ok, onError } = useImage(src)
  const initials = name
    .split(/\s+/)
    .map((w) => w.charAt(0))
    .slice(0, 2)
    .join('')
  return (
    <div className="aspect-2/3 w-full overflow-hidden bg-surface">
      {ok ? (
        <img src={src!} alt={`Photo of ${name}`} loading="lazy" onError={onError} className="size-full object-cover" />
      ) : (
        <div
          aria-hidden
          className="flex size-full items-center justify-center bg-navy font-display text-5xl font-bold text-white uppercase"
        >
          {initials}
        </div>
      )}
    </div>
  )
}
