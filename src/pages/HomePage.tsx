import { useQuery } from '@tanstack/react-query'
import { CalendarDays, Hourglass, Rocket, Tv, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { Poster } from '../components/Images'
import { PopupLink } from '../components/PopupLink'
import { PosterSlides } from '../components/PosterSlides'
import { ErrorState, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { listComingSoon, listRunningSeries, listSchedule } from '../lib/api'
import { WEEKDAYS } from '../lib/constants'
import { airsNow, dateText, firstDay, statusOf, weekday } from '../lib/format'
import { useTitle, useToday } from '../lib/hooks'

/** Each part of the page has its own colour, so it is clear where one ends and the next begins. */
function Section({
  title,
  note,
  icon: Icon,
  colour,
  children,
}: {
  title: string
  note: string
  icon: LucideIcon
  colour: string
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="[section+&]:mt-10 [section+&]:border-t [section+&]:border-line/50 [section+&]:pt-8">
      <div className="mb-5 flex items-center gap-3">
        <span className={`flex size-11 shrink-0 items-center justify-center rounded-lg ${colour}`}>
          <Icon className="size-6" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-[1.75rem] leading-tight sm:text-4xl">{title}</h2>
          <p className="text-sm text-muted sm:text-base">{note}</p>
        </div>
      </div>
      {children}
    </section>
  )
}

/** Today's series, every series still to come, what the admins announced early, and the whole week as the admins set it. */
export function HomePage() {
  useTitle()
  const today = useToday()
  const { adminRole } = useAuth()
  const [params] = useSearchParams()
  const { data, error, isPending, refetch } = useQuery({ queryKey: ['posts', 'schedule'], queryFn: listSchedule })
  const running = useQuery({ queryKey: ['posts', 'running'], queryFn: listRunningSeries })
  const { data: soon = [] } = useQuery({ queryKey: ['posts', 'soon'], queryFn: listComingSoon })

  // The feed used to be here, so older links to a search or genre still arrive at this address.
  if (['q', 'type', 'genre', 'year', 'sort'].some((key) => params.has(key))) {
    return <Navigate to={`/feed?${params}`} replace />
  }

  const day = weekday(today)
  const week = WEEKDAYS.map((name, i) => ({
    name,
    series: (data ?? []).filter((s) => s.weekday === i + 1 && airsNow(s.post)).map((s) => s.post),
  }))
  const upcoming = (running.data ?? [])
    .filter((p) => statusOf(p) === 'Upcoming')
    .sort((a, b) => firstDay(a).localeCompare(firstDay(b)))
  const airing = week.find((d) => d.name === day)!.series

  return (
    <>
      <h1 className="sr-only">Home</h1>
      <Section title="Airing Today" note={`${day}, ${dateText(today)}`} icon={Tv} colour="bg-accent text-white">
        {isPending ? (
          <Spinner label="Loading the schedule" />
        ) : !data ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : airing.length ? (
          // A new day brings other series, so it starts again from the first.
          <PosterSlides key={airing.map((p) => p.id).join()} posts={airing} label="Series airing today" />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-line/50 p-4">
            <p className="font-medium">No series on {day}s right now.</p>
            <Link to="/feed" className="btn-outline">
              Browse all movies and series
            </Link>
          </div>
        )}
      </Section>

      {upcoming.length > 0 && (
        <Section title="Upcoming" note="New series on the way" icon={Hourglass} colour="bg-gold text-deep">
          <PosterSlides
            key={upcoming.map((p) => p.id).join()}
            posts={upcoming}
            label="Upcoming series"
            coming="gold"
          />
        </Section>
      )}

      {soon.length > 0 && (
        <Section title="Coming Soon" note="Something to look forward to" icon={Rocket} colour="bg-violet text-deep">
          <PosterSlides key={soon.map((p) => p.id).join()} posts={soon} label="Coming soon" coming="violet" locked={!adminRole} />
        </Section>
      )}

      {week.some((d) => d.series.length) && (
        <Section
          title="Weekly Schedule"
          note="Ongoing series and the day they air"
          icon={CalendarDays}
          colour="bg-teal text-deep"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 min-[90rem]:grid-cols-7">
            {week.map(({ name, series }) => (
              <section
                key={name}
                aria-label={name}
                className={`overflow-hidden rounded-lg border bg-surface ${
                  name === day ? 'border-accent ring-1 ring-accent' : 'border-line/50'
                }`}
              >
                <h3
                  className={`flex items-center justify-between gap-2 px-3 py-2 text-xl ${
                    name === day ? 'bg-accent text-white' : 'border-b border-line/50 bg-teal/15'
                  }`}
                >
                  {name}
                  {name === day && <span className="font-sans text-sm font-semibold">Today</span>}
                </h3>
                {series.length ? (
                  <ul className="divide-y divide-line/50 px-3">
                    {series.map((post) => (
                      <li key={post.id} className="py-3">
                        <PopupLink to={`/post/${post.id}`} className="group flex items-center gap-3">
                          <span aria-hidden className="block w-14 shrink-0 overflow-hidden rounded">
                            <Poster src={post.poster_url} title="" />
                          </span>
                          <span className="min-w-0 font-semibold break-words group-hover:underline">{post.title}</span>
                        </PopupLink>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="p-3 text-sm text-muted">No series</p>
                )}
              </section>
            ))}
          </div>
        </Section>
      )}
    </>
  )
}
