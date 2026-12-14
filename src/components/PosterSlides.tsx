import { ChevronLeft, ChevronRight, Star } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { plural, releaseDate } from '../lib/format'
import { growNext } from '../lib/slideMotion'
import type { Post } from '../lib/types'
import { Poster } from './Images'
import { PopupLink } from './PopupLink'
import { PostBadges } from './PostBadges'

const SECONDS = 5
const COMING = {
  gold: { border: 'border-gold/60', date: 'bg-gold' },
  violet: { border: 'border-violet/60', date: 'bg-violet' },
}
const lessMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** One series at a time. Moves on by itself, and by swiping, the arrows or the dots. Looks the same in both themes. */
export function PosterSlides({
  posts,
  label,
  coming,
  locked = false,
}: {
  posts: Post[]
  label: string
  /** Not out yet, so the date is when they start. The colour of its section. */
  coming?: 'gold' | 'violet'
  /** Only to look at: the posts can't be opened. */
  locked?: boolean
}) {
  const track = useRef<HTMLUListElement>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const endMotion = useRef<(() => void) | null>(null)
  const [index, setIndex] = useState(0)
  // Someone is pointing at it, or moving through it with the keyboard.
  const [busy, setBusy] = useState(false)
  const many = posts.length > 1

  function go(to: number) {
    const el = track.current
    if (!el || !ghost.current) return
    const next = (to + posts.length) % posts.length
    if (next === index) return
    const scroll = (behavior: ScrollBehavior) => el.scrollTo({ left: next * el.clientWidth, behavior })
    if (lessMotion()) return scroll('instant')
    endMotion.current?.()
    endMotion.current = growNext(
      el.children[index] as HTMLElement,
      el.children[next] as HTMLElement,
      posts[next].id,
      ghost.current,
      () => scroll('instant'),
    )
    // Phones and tablets have no next posters to grow. There the poster grows as its slide comes in: see index.css.
    if (!endMotion.current) scroll('smooth')
  }
  const latest = useRef(go)
  latest.current = go

  useEffect(() => {
    if (!many || busy || lessMotion()) return
    const timer = setInterval(() => {
      // Waits while the tab is hidden or a pop-up covers the page.
      if (!document.hidden && !document.querySelector('dialog[open]')) latest.current(index + 1)
    }, SECONDS * 1000)
    return () => clearInterval(timer)
  }, [many, busy, index])

  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label={label}
      className={`relative overflow-hidden rounded-xl border bg-deep text-white ${coming ? COMING[coming].border : 'border-line/50'}`}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setBusy(true)}
      onPointerLeave={() => setBusy(false)}
      onFocus={(e) => e.target.matches(':focus-visible') && setBusy(true)}
      onBlur={() => setBusy(false)}
    >
      <div ref={ghost} aria-hidden inert className="absolute inset-0 overflow-hidden" />
      <ul
        ref={track}
        className="relative flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
      >
        {posts.map((post, i) => (
          <li
            key={post.id}
            inert={i !== index}
            aria-label={`${i + 1} of ${posts.length}`}
            className="slide relative w-full shrink-0 snap-center snap-always overflow-clip"
          >
            {/* The poster again, blurred, so the width beside it isn't empty. */}
            <div data-slide="back" className="absolute inset-0 overflow-hidden bg-deep">
              {post.poster_url && (
                <img src={post.poster_url} alt="" className="size-full scale-110 object-cover opacity-25 blur-2xl" />
              )}
            </div>
            <div
              className={`relative flex items-center gap-4 p-4 sm:gap-8 sm:p-6 lg:gap-12 lg:px-16 ${many ? 'pb-16 sm:pb-16 lg:pb-16' : ''}`}
            >
              <div
                data-slide="poster"
                className="slide-poster w-[44%] max-w-70 shrink-0 overflow-hidden rounded-lg shadow-xl shadow-deep/60"
              >
                <Poster src={post.poster_url} title={post.title} eager />
              </div>
              <div data-slide="text" className="min-w-0 flex-1 space-y-2 sm:space-y-4">
                <div className="flex flex-wrap gap-1.5">
                  <PostBadges post={post} className="px-1.5 py-0.5 text-xs sm:px-2.5 sm:py-1 sm:text-sm" />
                </div>
                <h3 className="text-2xl leading-tight break-words sm:text-5xl">
                  {locked ? (
                    post.title
                  ) : (
                    <PopupLink to={`/post/${post.id}`} className="after:absolute after:inset-0">
                      {post.title}
                    </PopupLink>
                  )}
                </h3>
                {coming ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium sm:text-base">
                    <span className={`rounded px-2 py-0.5 font-semibold text-deep ${COMING[coming].date}`}>
                      Coming {releaseDate(post, true)}
                    </span>
                    {post.episodes && plural(post.episodes, 'episode')}
                  </div>
                ) : (
                  <p className="text-sm font-medium sm:text-base">
                    Since {releaseDate(post, true)}
                    {post.episodes && ` · ${plural(post.episodes, 'episode')}`}
                  </p>
                )}
                <p className="line-clamp-3 text-sm sm:text-base">{post.genres.join(', ')}</p>
                {post.avg_rating !== null && (
                  <p className="flex items-center gap-1.5 text-sm font-semibold sm:text-base">
                    <Star className="size-4 fill-gold text-gold" aria-hidden />
                    {post.avg_rating.toFixed(1)} out of 5
                  </p>
                )}
                <p className="line-clamp-3 max-w-4xl text-white/85 max-sm:hidden lg:line-clamp-5 min-[100rem]:text-lg">
                  {post.content}
                </p>
              </div>
              {many && <NextPosters posts={posts} index={i} onPick={go} />}
            </div>
          </li>
        ))}
      </ul>

      {many && (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 pb-2 [&_button]:flex [&_button]:size-10 [&_button]:items-center [&_button]:justify-center [&_button]:rounded-full [&_button:hover]:bg-white/20 [&_button:focus-visible]:outline-white">
          <button type="button" aria-label="Previous series" onClick={() => go(index - 1)}>
            <ChevronLeft className="size-6" aria-hidden />
          </button>
          {/* Too many dots wouldn't fit on a phone. */}
          {posts.length <= 6 ? (
            posts.map((post, i) => (
              <button
                key={post.id}
                type="button"
                className="w-6!"
                aria-label={`Show ${post.title}`}
                aria-current={i === index}
                onClick={() => go(i)}
              >
                <span className={`size-2.5 rounded-full transition-colors ${i === index ? 'bg-white' : 'bg-white/40'}`} />
              </button>
            ))
          ) : (
            <span className="px-2 text-sm font-semibold">
              {index + 1} / {posts.length}
            </span>
          )}
          <button type="button" aria-label="Next series" onClick={() => go(index + 1)}>
            <ChevronRight className="size-6" aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}

/** The series that slide in after this one. Only where the screen is wide enough to have room beside the text. */
function NextPosters({ posts, index, onPick }: { posts: Post[]; index: number; onPick: (index: number) => void }) {
  const next = [1, 2, 3].slice(0, posts.length - 1).map((n) => (index + n) % posts.length)
  return (
    <div data-slide="next" className="relative z-1 shrink-0 max-[80rem]:hidden">
      <p aria-hidden className="mb-2 text-sm font-semibold text-white/85">
        Next
      </p>
      <div className="flex gap-4">
        {next.map((i, n) => (
          <button
            key={posts[i].id}
            type="button"
            data-thumb={posts[i].id}
            aria-label={`Show ${posts[i].title}`}
            className={`group w-36 text-left focus-visible:outline-white min-[100rem]:w-44 ${n === 2 ? 'max-[100rem]:hidden' : ''}`}
            onClick={() => onPick(i)}
          >
            <span className="block overflow-hidden rounded-lg opacity-75 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              <Poster src={posts[i].poster_url} title={posts[i].title} />
            </span>
            <span className="mt-2 line-clamp-1 text-sm font-semibold">{posts[i].title}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
