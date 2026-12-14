import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { Poster } from '../components/Images'
import { PopupLink } from '../components/PopupLink'
import { PostCard } from '../components/PostGrid'
import { EmptyState, ErrorState, Spinner } from '../components/ui'
import { listSchedule } from '../lib/api'
import { WEEKDAYS } from '../lib/constants'
import { airsNow, dateText, weekday } from '../lib/format'
import { useTitle, useToday } from '../lib/hooks'

/** The ongoing series an admin put on each day of the week. Today's come first. */
export function HomePage() {
  useTitle()
  const today = useToday()
  const [params] = useSearchParams()
  const { data, error, isPending, refetch } = useQuery({ queryKey: ['posts', 'schedule'], queryFn: listSchedule })

  // The feed used to be here, so older links to a search or genre still arrive at this address.
  if (['q', 'type', 'genre', 'year', 'sort'].some((key) => params.has(key))) {
    return <Navigate to={`/feed?${params}`} replace />
  }

  const day = weekday(today)
  const week = WEEKDAYS.map((name, i) => ({
    name,
    series: (data ?? []).filter((s) => s.weekday === i + 1 && airsNow(s.post)).map((s) => s.post),
  }))
  const airing = week.find((d) => d.name === day)!.series

  return (
    <>
      <h1 className="text-[1.75rem] leading-tight sm:text-5xl">Airing today</h1>
      <p className="mt-1 mb-6 text-muted">
        {day}, {dateText(today)}
      </p>
      {isPending ? (
        <Spinner label="Loading the schedule" />
      ) : !data ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <>
          {airing.length ? (
            <div className="card-grid">
              {airing.map((post) => (
                <PostCard key={post.id} post={post} />
              ))}
            </div>
          ) : (
            <EmptyState title={`No series on ${day}s right now`}>
              <Link to="/feed" className="btn-outline">
                Browse all movies and series
              </Link>
            </EmptyState>
          )}

          {week.some((d) => d.series.length) && (
            <section aria-labelledby="week-heading" className="mt-12">
              <h2 id="week-heading" className="text-3xl">
                Weekly schedule
              </h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 min-[90rem]:grid-cols-7">
                {week.map(({ name, series }) => (
                  <section
                    key={name}
                    aria-label={name}
                    className={`rounded-lg border p-3 ${name === day ? 'border-sky bg-panel' : 'border-line/50'}`}
                  >
                    <h3 className="flex items-center justify-between gap-2 text-xl">
                      {name}
                      {name === day && (
                        <span className="rounded bg-accent px-1.5 py-0.5 font-sans text-xs font-semibold text-white">
                          Today
                        </span>
                      )}
                    </h3>
                    {series.length ? (
                      <ul className="mt-3 space-y-3">
                        {series.map((post) => (
                          <li key={post.id}>
                            <PopupLink to={`/post/${post.id}`} className="group flex items-center gap-3">
                              <span aria-hidden className="block w-11 shrink-0 overflow-hidden rounded">
                                <Poster src={post.poster_url} title="" />
                              </span>
                              <span className="min-w-0 font-semibold break-words group-hover:underline">
                                {post.title}
                              </span>
                            </PopupLink>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-muted">No series</p>
                    )}
                  </section>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </>
  )
}
