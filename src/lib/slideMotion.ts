const EASE = 'cubic-bezier(0.3, 0.7, 0.15, 1)'
const TIME = 750

const find = (slide: Element, name: string) => slide.querySelector<HTMLElement>(`[data-slide="${name}"]`)
const thumbs = (slide: Element) =>
  new Map(
    [...slide.querySelectorAll<HTMLElement>('[data-thumb]')]
      .filter((el) => el.offsetWidth > 0)
      .map((el) => [el.dataset.thumb!, { el, box: el.getBoundingClientRect() }]),
  )
const moved = (from: DOMRect, to: DOMRect) =>
  `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`

/**
 * Changes slides where the next posters are in view: the chosen one grows into the big poster, the others move up
 * one place, and the old slide fades out underneath. `jump` puts the new slide in place, with no motion of its own.
 * Returns a function that ends it early, or null when the next posters are hidden.
 */
export function growNext(
  from: HTMLElement,
  to: HTMLElement,
  id: string,
  ghost: HTMLElement,
  jump: () => void,
): (() => void) | null {
  const before = thumbs(from)
  if (!before.size) return null

  // A still copy of the old slide, behind the new one.
  const old = document.createElement('div')
  old.className = from.className
  old.append(...[...from.childNodes].map((n) => n.cloneNode(true)))
  ghost.replaceChildren(old)
  jump()

  const running: Animation[] = []
  const play = (el: HTMLElement | null, frames: Keyframe[], duration = TIME, delay = 0) => {
    if (el) running.push(el.animate(frames, { duration, delay, easing: EASE, fill: 'backwards' }))
  }

  play(find(old, 'text'), [{ opacity: 1 }, { opacity: 0 }], 200)
  play(find(old, 'next'), [{ opacity: 1 }, { opacity: 0 }], 1)
  play(find(old, 'poster'), [{ opacity: 1 }, { opacity: 0, transform: 'translateX(-15%) scale(0.85)' }], 450)
  // Once faded they stay away until the copy is removed.
  for (const a of running) a.effect?.updateTiming({ fill: 'both' })

  play(find(to, 'back'), [{ opacity: 0 }, { opacity: 1 }])
  const poster = find(to, 'poster')
  if (poster) {
    const box = poster.getBoundingClientRect()
    const start = before.get(id)
    play(poster, [
      start
        ? { transformOrigin: '0 0', transform: moved(start.box, box), zIndex: 2 }
        : { transformOrigin: '50% 50%', transform: 'scale(0.6)', opacity: 0, zIndex: 2 },
      { transformOrigin: start ? '0 0' : '50% 50%', transform: 'none', opacity: 1, zIndex: 2 },
    ])
  }
  play(find(to, 'text'), [{ opacity: 0, transform: 'translateX(2.5rem)' }, { opacity: 1, transform: 'none' }], 500, 250)
  for (const [key, { el, box }] of thumbs(to)) {
    const start = before.get(key)
    play(
      el,
      start
        ? [{ transformOrigin: '0 0', transform: moved(start.box, box) }, { transformOrigin: '0 0', transform: 'none' }]
        : [{ opacity: 0, transform: 'translateX(40%) scale(0.8)' }, { opacity: 1, transform: 'none' }],
    )
  }

  const finish = () => {
    running.forEach((a) => a.cancel())
    ghost.replaceChildren()
  }
  // Ending it early rejects these, and has already cleaned up.
  Promise.all(running.map((a) => a.finished)).then(finish, () => {})
  return finish
}
