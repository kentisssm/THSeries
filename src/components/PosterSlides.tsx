import { ChevronLeft, ChevronRight, Pause, Play, Star } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { plural, releaseDate } from '../lib/format'
import type { Post } from '../lib/types'
import { Poster } from './Images'
import { PopupLink } from './PopupLink'
import { PostBadges } from './PostBadges'

const SECONDS = 5
const lessMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** One series at a time. Moves on by itself, and by swiping, the arrows or the dots. Looks the same in both themes. */
export function PosterSlides({ posts }: { posts: Post[] }) {
  const track = useRef<HTMLUListElement>(null)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(() => !lessMotion())
  // Someone is pointing at it, or moving through it with the keyboard.
  const [busy, setBusy] = useState(false)
  const many = posts.length > 1

  function go(to: number) {
    const el = track.current
    if (!el) return
    const next = (to + posts.length) % posts.length
    el.scrollTo({ left: next * el.clientWidth, behavior: lessMotion() ? 'instant' : 'smooth' })
  }
  const latest = useRef(go)
  latest.current = go

  useEffect(() => {
    if (!many || !playing || busy) return
    const timer = setInterval(() => {
      // Waits while the tab is hidden or a pop-up covers the page.
      if (!document.hidden && !document.querySelector('dialog[open]')) latest.current(index + 1)
    }, SECONDS * 1000)
    return () => clearInterval(timer)
  }, [many, playing, busy, index])

  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label="Series airing today"
      className="relative overflow-hidden rounded-xl border border-line/50 bg-deep text-white"
      onPointerEnter={(e) => e.pointerType === 'mouse' && setBusy(true)}
      onPointerLeave={() => setBusy(false)}
      onFocus={(e) => e.target.matches(':focus-visible') && setBusy(true)}
      onBlur={() => setBusy(false)}
    >
      <ul
        ref={track}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
      >
        {posts.map((post, i) => (
          <li
            key={post.id}
            inert={i !== index}
            aria-label={`${i + 1} of ${posts.length}`}
            className="relative w-full shrink-0 snap-center snap-always overflow-hidden"
          >
            {/* The poster again, blurred, so the width beside it isn't empty. */}
            {post.poster_url && (
              <img src={post.poster_url} alt="" className="absolute inset-0 size-full scale-110 object-cover blur-2xl" />
            )}
            <div className="absolute inset-0 bg-deep/75" />
            <div
              className={`relative flex items-center gap-4 p-4 sm:gap-8 sm:p-6 lg:gap-12 lg:px-16 ${many ? 'pb-16 sm:pb-16 lg:pb-16' : ''}`}
            >
              <div className="w-[44%] max-w-70 shrink-0 overflow-hidden rounded-lg shadow-xl shadow-deep/60">
                <Poster src={post.poster_url} title={post.title} eager />
              </div>
              <div className="min-w-0 max-w-3xl flex-1 space-y-2 sm:space-y-4">
                <div className="flex flex-wrap gap-1.5">
                  <PostBadges post={post} className="px-1.5 py-0.5 text-xs sm:px-2.5 sm:py-1 sm:text-sm" />
                </div>
                <h3 className="text-2xl leading-tight break-words sm:text-5xl">
                  <PopupLink to={`/post/${post.id}`} className="after:absolute after:inset-0">
                    {post.title}
                  </PopupLink>
                </h3>
                <p className="text-sm font-medium sm:text-base">
                  Since {releaseDate(post, true)}
                  {post.episodes && ` · ${plural(post.episodes, 'episode')}`}
                </p>
                <p className="line-clamp-3 text-sm sm:text-base">{post.genres.join(', ')}</p>
                {post.avg_rating !== null && (
                  <p className="flex items-center gap-1.5 text-sm font-semibold sm:text-base">
                    <Star className="size-4 fill-gold text-gold" aria-hidden />
                    {post.avg_rating.toFixed(1)} out of 5
                  </p>
                )}
                <p className="line-clamp-3 max-w-prose text-white/85 max-sm:hidden">{post.content}</p>
              </div>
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
          <button
            type="button"
            aria-label={playing ? 'Stop sliding' : 'Start sliding'}
            title={playing ? 'Stop sliding' : 'Start sliding'}
            onClick={() => setPlaying(!playing)}
          >
            {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
          </button>
        </div>
      )}
    </div>
  )
}
