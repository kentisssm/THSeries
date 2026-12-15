import { Check, ExternalLink } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import { priceText } from '../lib/countries'
import type { EventPackage, PackageTier } from '../lib/types'

/** A color for each tier, from the top of the card. */
export const TIER_BORDER: Record<PackageTier, string> = {
  'Wish Package': 'border-t-pink',
  VIP: 'border-t-gold',
  Patron: 'border-t-violet',
  'Gen Ad': 'border-t-teal',
  'Watch Only': 'border-t-sky',
}

/** The lines of the perks, without the dashes or bullets they were typed with. */
const perkLines = (perks: string) =>
  perks
    .split('\n')
    .map((line) => line.replace(/^\s*[-•*·]\s*/, '').trim())
    .filter(Boolean)

/** The color of each tier, as the name of a theme color. */
const TIER_COLOR: Record<PackageTier, string> = {
  'Wish Package': 'pink',
  VIP: 'gold',
  Patron: 'violet',
  'Gen Ad': 'teal',
  'Watch Only': 'sky',
}

/** The ticket packages of an event, side by side. Plain-number prices take the currency of its country. */
export function TicketPackages({ packages, country }: { packages: EventPackage[]; country: string | null }) {
  return (
    <section aria-labelledby="event-packages" className="mt-8">
      <h2 id="event-packages" className="text-3xl">
        Ticket Packages
      </h2>
      {/* Wide enough that a perk breaks between words, not inside one. */}
      <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(14rem,100%),1fr))] gap-4">
        {packages.map((p) => {
          const perks = perkLines(p.perks)
          const price = priceText(p.price, country)
          // "PHP 20,420": the currency smaller, beside the amount.
          const [, code, amount] = price.match(/^([A-Z]{3}) (.+)$/) ?? [null, '', price]
          return (
            <li
              key={p.tier}
              style={{ '--kind': `var(--color-${TIER_COLOR[p.tier]})` } as CSSProperties}
              className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[color-mix(in_oklab,var(--kind)_40%,transparent)] bg-surface shadow-lg shadow-deep/20"
            >
              {p.image && <PackagePicture src={p.image} tier={p.tier} />}
              <div className="border-b-2 border-(--kind) bg-[color-mix(in_oklab,var(--kind)_16%,var(--color-surface))] px-5 pt-4 pb-3.5">
                <h3 className="flex items-center gap-2 font-sans text-sm font-semibold tracking-wider text-(--kind) uppercase">
                  <span aria-hidden className="size-2 rounded-full bg-(--kind)" />
                  {p.tier}
                </h3>
                {amount ? (
                  <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 font-display leading-none">
                    {code && <span className="text-lg font-semibold text-muted">{code}</span>}
                    <span className="text-4xl font-bold tracking-tight break-words">{amount}</span>
                  </p>
                ) : (
                  <p className="mt-2 text-sm text-muted">Price to be announced</p>
                )}
              </div>
              {perks.length > 0 ? (
                <ul aria-label={`${p.tier} perks`} className="flex-1 space-y-2.5 px-5 py-4 text-sm leading-snug">
                  {perks.map((line, i) => (
                    <li key={i} className="flex gap-2.5">
                      <span
                        aria-hidden
                        className="mt-px grid size-4.5 shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--kind)_22%,transparent)] text-(--kind)"
                      >
                        <Check className="size-3" strokeWidth={3} />
                      </span>
                      <span className="min-w-0 wrap-break-word">{line}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex-1 px-5 py-4 text-sm text-muted">Perks to be announced</p>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** The picture of a package, at the top of its card. Opens full size in a new tab, and is left out if it won't load. */
function PackagePicture({ src, tier }: { src: string; tier: PackageTier }) {
  const [broken, setBroken] = useState(false)
  if (broken) return null
  return (
    <a href={src} target="_blank" rel="noopener noreferrer nofollow" className="block">
      <img
        src={src}
        alt={`${tier} package`}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="aspect-[4/3] w-full bg-canvas object-cover hover:opacity-90"
      />
    </a>
  )
}

/** The picture of the stage and the seats. Opens full size in a new tab. */
export function StageSetup({ src, name }: { src: string; name: string }) {
  const [broken, setBroken] = useState(false)
  return (
    <section aria-labelledby="event-stage" className="mt-8">
      <h2 id="event-stage" className="text-3xl">
        Stage Setup
      </h2>
      <a href={src} target="_blank" rel="noopener noreferrer nofollow" className="group mt-4 block max-w-3xl">
        {broken ? (
          <span className="underline decoration-sky decoration-2 underline-offset-4">Open the stage setup</span>
        ) : (
          <img
            src={src}
            alt={`Stage setup of ${name}`}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setBroken(true)}
            className="w-full rounded-lg border border-line/50 bg-surface group-hover:border-sky"
          />
        )}
        <span className="mt-2 flex items-center gap-1 text-sm text-muted group-hover:text-ink">
          Open full size <ExternalLink className="size-3.5" aria-hidden />
        </span>
      </a>
    </section>
  )
}
