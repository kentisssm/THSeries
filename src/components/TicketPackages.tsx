import { Check, ExternalLink } from 'lucide-react'
import { useState } from 'react'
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

/** The ticket packages of an event, side by side. Plain-number prices take the currency of its country. */
export function TicketPackages({ packages, country }: { packages: EventPackage[]; country: string | null }) {
  return (
    <section aria-labelledby="event-packages" className="mt-8">
      <h2 id="event-packages" className="text-3xl">
        Ticket Packages
      </h2>
      <ul className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-3">
        {packages.map((p) => (
          <li
            key={p.tier}
            className={`min-w-0 overflow-hidden rounded-xl border border-t-4 border-line/50 bg-surface p-4 ${TIER_BORDER[p.tier]}`}
          >
            {p.image && <PackagePicture src={p.image} tier={p.tier} />}
            <h3 className="font-display text-xl leading-tight font-semibold">{p.tier}</h3>
            <p className={`mt-1 break-words ${p.price ? 'text-lg font-semibold' : 'text-sm text-muted'}`}>
              {priceText(p.price, country) || 'Price to be announced'}
            </p>
            {perkLines(p.perks).length > 0 && (
              <ul aria-label={`${p.tier} perks`} className="mt-3 space-y-1.5 border-t border-line/40 pt-3 text-sm">
                {perkLines(p.perks).map((line, i) => (
                  <li key={i} className="flex gap-1.5 break-words">
                    <Check className="mt-0.5 size-4 shrink-0 text-teal" aria-hidden />
                    <span className="min-w-0">{line}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The picture of a package, at the top of its card. Opens full size in a new tab, and is left out if it won't load. */
function PackagePicture({ src, tier }: { src: string; tier: PackageTier }) {
  const [broken, setBroken] = useState(false)
  if (broken) return null
  return (
    <a href={src} target="_blank" rel="noopener noreferrer nofollow" className="-mx-4 -mt-4 mb-3 block">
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
