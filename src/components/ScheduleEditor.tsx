import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../context/ToastContext'
import { addToSchedule, listRunningSeries, listSchedule, removeFromSchedule } from '../lib/api'
import { WEEKDAYS } from '../lib/constants'
import { airsNow, errorMessage, statusOf, weekday } from '../lib/format'
import { useToday } from '../lib/hooks'
import type { Post, ScheduledPost } from '../lib/types'
import { Poster } from './Images'
import { ErrorState, Spinner } from './ui'

/** The admin's side of the Home page: which series is on which day. */
export function ScheduleEditor() {
  const today = weekday(useToday())
  const schedule = useQuery({ queryKey: ['posts', 'schedule'], queryFn: listSchedule })
  const running = useQuery({ queryKey: ['posts', 'running'], queryFn: listRunningSeries })
  const failed = [schedule, running].find((q) => q.isError && !q.data)

  if (failed) return <ErrorState error={failed.error} onRetry={() => failed.refetch()} />
  if (!schedule.data || !running.data) return <Spinner />
  return (
    <>
      {/* Laid out like the week on Home. The note fills the place of an eighth day where there is one. */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 min-[90rem]:grid-cols-7">
        <div className="flex items-center gap-4 rounded-lg border border-dashed border-teal/60 bg-teal/5 p-4 max-sm:col-span-full sm:max-[90rem]:order-last min-[90rem]:col-span-full">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-teal text-deep">
            <CalendarDays className="size-6" aria-hidden />
          </span>
          <p className="min-w-0 text-sm text-muted">
            Add each series to the day it airs. It shows on Home every week while it is ongoing, and stops by itself
            after its end date.
          </p>
        </div>
        {WEEKDAYS.map((name, i) => (
          <Day
            key={name}
            name={name}
            weekday={i + 1}
            isToday={name === today}
            scheduled={schedule.data.filter((s) => s.weekday === i + 1)}
            running={running.data}
          />
        ))}
      </div>
    </>
  )
}

function Day({
  name,
  weekday,
  isToday,
  scheduled,
  running,
}: {
  name: string
  weekday: number
  isToday: boolean
  scheduled: ScheduledPost[]
  running: Post[]
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [picked, setPicked] = useState('')
  const change = useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) =>
      on ? addToSchedule(id, weekday) : removeFromSchedule(id, weekday),
    onSuccess: (_, { on }) => {
      if (on) setPicked('')
      toast(on ? `Added to ${name}` : `Removed from ${name}`)
      return queryClient.invalidateQueries({ queryKey: ['posts', 'schedule'] })
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })
  const choices = running.filter((p) => !scheduled.some((s) => s.post.id === p.id))
  const groups = [
    { label: 'Ongoing', posts: choices.filter(airsNow) },
    { label: 'Upcoming', posts: choices.filter((p) => !airsNow(p)) },
  ]

  return (
    <section
      aria-label={name}
      className={`flex flex-col overflow-hidden rounded-lg border bg-surface ${
        isToday ? 'border-accent ring-1 ring-accent' : 'border-line/50'
      }`}
    >
      <h2
        className={`flex items-center justify-between gap-2 px-3 py-2 text-xl ${
          isToday ? 'bg-accent text-white' : 'border-b border-line/50 bg-teal/15'
        }`}
      >
        {name}
        {isToday && <span className="font-sans text-sm font-semibold">Today</span>}
      </h2>
      {scheduled.length ? (
        <ul className="flex-1 divide-y divide-line/50 px-3">
          {scheduled.map(({ post }) => {
            const status = airsNow(post) ? null : statusOf(post) === 'Upcoming' ? 'Upcoming' : 'Ended'
            return (
              <li key={post.id} className="flex items-center gap-3 py-3">
                <span aria-hidden className="block w-14 shrink-0 overflow-hidden rounded">
                  <Poster src={post.poster_url} title="" />
                </span>
                <div className="min-w-0 flex-1">
                  <Link to={`/post/${post.id}`} className="leading-snug font-semibold break-words hover:underline">
                    {post.title}
                  </Link>
                  {status && (
                    <p className="mt-1 text-xs text-muted">
                      <span
                        className={`mb-1 block w-fit rounded px-1.5 py-0.5 font-semibold ${
                          status === 'Upcoming' ? 'bg-gold text-deep' : 'border border-line/50'
                        }`}
                      >
                        {status}
                      </span>
                      {status === 'Upcoming' ? 'On Home once it starts' : 'Not on Home'}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  className="btn-icon -mr-2 size-9 self-start"
                  aria-label={`Remove ${post.title} from ${name}`}
                  title="Remove"
                  disabled={change.isPending}
                  onClick={() => change.mutate({ id: post.id, on: false })}
                >
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="flex flex-1 items-center justify-center px-3 py-6 text-sm text-muted">No series yet</p>
      )}
      <form
        className="flex gap-2 border-t border-line/50 bg-canvas/40 p-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (picked) change.mutate({ id: picked, on: true })
        }}
      >
        <select
          aria-label={`Series to add to ${name}`}
          className="field min-w-0 flex-1"
          value={picked}
          onChange={(e) => setPicked(e.target.value)}
        >
          <option value="">Add a series</option>
          {groups.map(
            (g) =>
              g.posts.length > 0 && (
                <optgroup key={g.label} label={g.label}>
                  {g.posts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </optgroup>
              ),
          )}
        </select>
        <button
          className="btn-primary w-10 shrink-0 px-0"
          aria-label={`Add to ${name}`}
          title="Add"
          disabled={!picked || change.isPending}
        >
          <Plus className="size-5" aria-hidden />
        </button>
      </form>
    </section>
  )
}
