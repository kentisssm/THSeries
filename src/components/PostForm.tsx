import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../context/ToastContext'
import { savePost, saveWithImage, submitEdit, type ImageValue, type PostInput } from '../lib/api'
import { ACTING_PARTS, GENRES, MAX_EPISODES, MAX_GENRES, MAX_YEAR, MIN_YEAR, MONTHS, POST_TYPES } from '../lib/constants'
import { daysInMonth, errorMessage, firstDay, statusOf } from '../lib/format'
import type { CastMember, PostDetail, PostType } from '../lib/types'
import { ArtistPicker } from './ArtistPicker'
import { ImageField } from './ImageField'
import { ConfirmModal, Modal } from './Modal'
import { Chip, FormError, Segmented } from './ui'

/** As typed in the form: '' when not set. */
interface DateParts {
  year: string
  month: string
  day: string
}

// Without a year yet, February offers 29 days.
const daysIn = ({ year, month }: DateParts) => (month ? daysInMonth(Number(year) || 2024, Number(month)) : 0)
/** The day goes blank if the month doesn't have it, such as February 30. */
const dayOf = (date: DateParts) => (Number(date.day) <= daysIn(date) ? date.day : '')

function DateFields({
  id,
  legend,
  hint,
  labelPrefix = '',
  value,
  onChange,
  yearRequired = false,
}: {
  id: string
  legend: string
  hint: string
  /** Tells screen readers which date a box belongs to. */
  labelPrefix?: string
  value: DateParts
  onChange: (value: DateParts) => void
  yearRequired?: boolean
}) {
  const name = (part: string) => (labelPrefix ? labelPrefix + part.toLowerCase() : undefined)
  return (
    <fieldset className="col-span-2 min-w-0">
      <legend className="label">
        {legend} <span className="font-normal text-muted">{hint}</span>
      </legend>
      <div className="grid grid-cols-[1.5fr_1fr_1fr] gap-x-3">
        <div>
          <label htmlFor={`${id}-month`} className="mb-1 block text-sm text-muted">
            Month
          </label>
          <select
            id={`${id}-month`}
            aria-label={name('Month')}
            className="field"
            value={value.month}
            onChange={(e) => onChange({ ...value, month: e.target.value })}
          >
            <option value="">Not set</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-day`} className="mb-1 block text-sm text-muted">
            Day
          </label>
          <select
            id={`${id}-day`}
            aria-label={name('Day')}
            className="field disabled:opacity-50"
            disabled={!value.month}
            title={value.month ? undefined : 'Pick a month first'}
            value={dayOf(value)}
            onChange={(e) => onChange({ ...value, day: e.target.value })}
          >
            <option value="">{value.month ? 'Not set' : '–'}</option>
            {Array.from({ length: daysIn(value) }, (_, i) => (
              <option key={i}>{i + 1}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-year`} className="mb-1 block text-sm text-muted">
            Year
          </label>
          <input
            id={`${id}-year`}
            aria-label={name('Year')}
            className="field"
            type="number"
            inputMode="numeric"
            required={yearRequired}
            min={MIN_YEAR}
            max={MAX_YEAR}
            value={value.year}
            onChange={(e) => onChange({ ...value, year: e.target.value })}
          />
        </div>
      </div>
    </fieldset>
  )
}

/** Creates a post, edits your own, or requests a change to someone else's. */
export function PostForm({ post, userId, onClose }: { post?: PostDetail; userId: string; onClose: () => void }) {
  const toast = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const suggesting = post !== undefined && post.user_id !== userId
  const [note, setNote] = useState('')
  const [title, setTitle] = useState(post?.title ?? '')
  const [type, setType] = useState<PostType>(post?.type ?? 'Movie')
  const [genres, setGenres] = useState<string[]>(post?.genres ?? [])
  const [release, setRelease] = useState<DateParts>({
    year: String(post?.release_year ?? new Date().getFullYear()),
    month: String(post?.release_month ?? ''),
    day: String(post?.release_day ?? ''),
  })
  const [end, setEnd] = useState<DateParts>(() => {
    const [year = '', month = '', day = ''] = post?.end_date?.split('-') ?? []
    return { year, month: month && String(Number(month)), day: day && String(Number(day)) }
  })
  const [episodes, setEpisodes] = useState(String(post?.episodes ?? ''))
  const [content, setContent] = useState(post?.content ?? '')
  const [poster, setPoster] = useState<ImageValue>({ url: post?.poster_url ?? '', file: null })
  const [artists, setArtists] = useState<CastMember[]>(post?.artists ?? [])
  const [discarding, setDiscarding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const month = Number(release.month) || null
  const endMonth = Number(end.month) || null
  const endDay = Number(dayOf(end)) || null
  const endYear = Number(end.year) || null
  const dates = {
    release_year: Number(release.year),
    release_month: month,
    release_day: Number(dayOf(release)) || null,
    end_date:
      type === 'Series' && endYear && endMonth && endDay
        ? firstDay({ release_year: endYear, release_month: endMonth, release_day: endDay })
        : null,
  }
  const status = statusOf({ type, ...dates })

  const snapshot = JSON.stringify([
    title, type, genres, release.year, month, dayOf(release), end.year, endMonth, dayOf(end), episodes, content, poster.url, poster.file?.name,
    artists.map((a) => [a.id, a.part, a.character]),
  ])
  const [initial] = useState(snapshot)

  const usualParts = artists.every(
    (a) => a.part === a.role && a.part === (post?.artists.find((p) => p.id === a.id)?.part ?? a.part),
  )

  // A director or writer plays nobody, even if a character was typed before their part was changed.
  const characters = artists.map((a) => (ACTING_PARTS.includes(a.part) ? a.character.trim() : ''))
  const anyCharacter = characters.some(Boolean) || Boolean(post?.artists.some((a) => a.character))

  const save = useMutation({
    mutationFn: () => {
      const input = (poster_url: string | null): PostInput => ({
        id: post?.id,
        title: title.trim(),
        type,
        genres,
        ...dates,
        oldStatus: post?.release_status ?? null,
        episodes: type === 'Series' && episodes ? Number(episodes) : null,
        content: content.trim(),
        poster_url,
        artistIds: artists.map((a) => a.id),
        artistParts: usualParts ? null : artists.map((a) => a.part),
        artistCharacters: anyCharacter ? characters : null,
      })
      if (suggesting) {
        // null: the post keeps using its current poster until the publisher approves.
        return saveWithImage('posters', userId, poster, null, async (url) => {
          await submitEdit(post.id, input(url), note)
          return post.id
        })
      }
      return saveWithImage('posters', userId, poster, post?.poster_url ?? null, (url) => savePost(input(url)))
    },
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: [suggesting ? 'edits' : 'posts'] })
      toast(suggesting ? 'Change request sent' : post ? 'Changes saved' : 'Post published')
      onClose()
      navigate(`/post/${id}`)
    },
    onError: (e) => setError(errorMessage(e)),
  })

  function close() {
    if (save.isPending) return
    if (snapshot !== initial) return setDiscarding(true)
    onClose()
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (suggesting && snapshot === initial) return setError('Change something before sending.')
    if (!title.trim()) return setError('Add a title.')
    if (!genres.length) return setError('Pick at least one genre.')
    if (!content.trim()) return setError('Write a synopsis or review.')
    if (type === 'Series' && !dates.end_date && (end.month || end.year)) {
      return setError('Pick the month, day and year of the end date, or set its month to “Not set”.')
    }
    if (dates.end_date && dates.end_date < firstDay(dates)) {
      return setError("The end date can't be before the release date.")
    }
    save.mutate()
  }

  function toggleGenre(genre: string) {
    setGenres((g) => (g.includes(genre) ? g.filter((x) => x !== genre) : g.length < MAX_GENRES ? [...g, genre] : g))
  }

  return (
    <>
      <Modal title={suggesting ? 'Request a change' : post ? 'Edit post' : 'New post'} onClose={close} wide>
        <form onSubmit={submit} className="space-y-5">
          {suggesting && (
            <p className="text-muted">
              Change what needs fixing. The post stays as it is until {post.author.username} or an admin approves your request.
            </p>
          )}
          <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
            <div className="min-w-0 space-y-5">
              <div>
                <label htmlFor="post-title" className="label">
                  Title
                </label>
                <input
                  id="post-title"
                  className="field"
                  required
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 items-end gap-x-3 gap-y-5 sm:gap-x-5">
                <div className="col-span-2 sm:w-1/2">
                  <span className="label">Type</span>
                  <Segmented
                    label="Type"
                    options={POST_TYPES.map((t) => ({ value: t, label: t }))}
                    value={type}
                    onChange={setType}
                  />
                </div>
                <DateFields
                  id="post"
                  legend="Release date"
                  hint="(month and day are optional)"
                  value={release}
                  onChange={setRelease}
                  yearRequired
                />
                {type === 'Series' && (
                  <div className="col-span-2">
                    <DateFields
                      id="post-end"
                      legend="End date"
                      hint="(optional)"
                      labelPrefix="End "
                      value={end}
                      onChange={(next) => {
                        // Picking a month starts with the release year; taking it away clears the date.
                        if (next.month !== end.month) next = { ...next, year: next.month && (end.year || release.year) }
                        setEnd(next)
                      }}
                    />
                    <p className="mt-2 text-sm text-muted">
                      Shows as {status} today. The status follows the release and
                      end dates.
                    </p>
                  </div>
                )}
                {type === 'Series' && (
                  <div>
                    <label htmlFor="post-episodes" className="label">
                      Number of episodes <span className="font-normal text-muted">(optional)</span>
                    </label>
                    <input
                      id="post-episodes"
                      className="field"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={MAX_EPISODES}
                      value={episodes}
                      onChange={(e) => setEpisodes(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="post-content" className="label">
                  Synopsis or review
                </label>
                <textarea
                  id="post-content"
                  className="field"
                  required
                  rows={9}
                  maxLength={10000}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                />
              </div>
            </div>

            <div className="min-w-0 space-y-5">
              <div role="group" aria-labelledby="post-genres">
                <span id="post-genres" className="label">
                  Genres{' '}
                  <span className="font-normal text-muted">
                    ({genres.length} of {MAX_GENRES})
                  </span>
                </span>
                <div className="flex flex-wrap gap-2">
                  {/* Include any genre already on the post, even if it is no longer in the list. */}
                  {[...new Set([...GENRES, ...(post?.genres ?? [])])].map((g) => (
                    <Chip key={g} on={genres.includes(g)} onClick={() => toggleGenre(g)}>
                      {g}
                    </Chip>
                  ))}
                </div>
              </div>

              <ImageField linkOnly label="Poster" value={poster} onChange={setPoster} />
              <ArtistPicker userId={userId} value={artists} onChange={setArtists} />
            </div>
          </div>

          {suggesting && (
            <div>
              <label htmlFor="edit-note" className="label">
                Message <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id="edit-note"
                className="field"
                placeholder="What did you change, and why?"
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          )}

          <div className="form-actions">
            <FormError message={error} />
            <div className="flex justify-end gap-2 max-sm:*:flex-1 not-first:mt-3">
              <button type="button" className="btn-outline" onClick={close} disabled={save.isPending}>
                Cancel
              </button>
              <button className="btn-primary" disabled={save.isPending}>
                {save.isPending ? 'Saving…' : suggesting ? 'Send request' : post ? 'Save changes' : 'Publish post'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
      {discarding && (
        <ConfirmModal
          title="Discard what you have written?"
          body="Your changes haven't been saved and will be lost."
          confirmLabel="Discard"
          busy={false}
          onConfirm={onClose}
          onClose={() => setDiscarding(false)}
        />
      )}
    </>
  )
}
