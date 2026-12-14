import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../context/ToastContext'
import { addToSchedule, listRunningSeries, listSchedule, removeFromSchedule } from '../lib/api'
import { WEEKDAYS } from '../lib/constants'
import { airsNow, errorMessage, statusOf } from '../lib/format'
import type { Post, ScheduledPost } from '../lib/types'
import { Poster } from './Images'
import { ErrorState, Spinner } from './ui'

/** The admin's side of the Home page: which series is on which day. */
export function ScheduleEditor() {
  const schedule = useQuery({ queryKey: ['posts', 'schedule'], queryFn: listSchedule })
  const running = useQuery({ queryKey: ['posts', 'running'], queryFn: listRunningSeries })
  const failed = [schedule, running].find((q) => q.isError && !q.data)

  if (failed) return <ErrorState error={failed.error} onRetry={() => failed.refetch()} />
  if (!schedule.data || !running.data) return <Spinner />
  return (
    <>
      <p className="mb-5 max-w-3xl text-muted">
        Add each series to the day it airs. It shows on Home every week on that day while it is ongoing, and stops by
        itself after its end date.
      </p>
      <div className="grid items-start gap-4 md:grid-cols-2 min-[85rem]:grid-cols-3">
        {WEEKDAYS.map((name, i) => (
          <Day
            key={name}
            name={name}
            weekday={i + 1}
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
  scheduled,
  running,
}: {
  name: string
  weekday: number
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
    <section aria-label={name} className="card p-4">
      <h2 className="text-2xl">{name}</h2>
      {scheduled.length ? (
        <ul className="mt-3 divide-y divide-line/50">
          {scheduled.map(({ post }) => (
            <li key={post.id} className="flex items-center gap-3 py-2">
              <span aria-hidden className="block w-9 shrink-0 overflow-hidden rounded">
                <Poster src={post.poster_url} title="" />
              </span>
              <div className="min-w-0 flex-1">
                <Link to={`/post/${post.id}`} className="font-semibold break-words hover:underline">
                  {post.title}
                </Link>
                {!airsNow(post) && (
                  <p className="text-sm text-muted">
                    {statusOf(post) === 'Upcoming' ? 'Upcoming. Shows on Home once it starts.' : 'Ended. Not on Home.'}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="btn-icon shrink-0"
                aria-label={`Remove ${post.title} from ${name}`}
                title="Remove"
                disabled={change.isPending}
                onClick={() => change.mutate({ id: post.id, on: false })}
              >
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted">No series yet.</p>
      )}
      <form
        className="mt-3 flex gap-2"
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
          <option value="">Choose a series</option>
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
        <button className="btn-primary shrink-0" aria-label={`Add to ${name}`} disabled={!picked || change.isPending}>
          <Plus className="size-4" aria-hidden /> Add
        </button>
      </form>
    </section>
  )
}
