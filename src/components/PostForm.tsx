import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../context/ToastContext'
import { savePost, saveWithImage, submitEdit, type ImageValue, type PostInput } from '../lib/api'
import { ACTING_PARTS, GENRES, MAX_EPISODES, MAX_GENRES, MAX_YEAR, MIN_YEAR, MONTHS, POST_TYPES, RELEASE_STATUSES } from '../lib/constants'
import { daysInMonth, errorMessage, today } from '../lib/format'
import type { CastMember, PostDetail, PostType, ReleaseStatus } from '../lib/types'
import { ArtistPicker } from './ArtistPicker'
import { ImageField } from './ImageField'
import { ConfirmModal, Modal } from './Modal'
import { Chip, FormError, Segmented } from './ui'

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
  const [year, setYear] = useState(String(post?.release_year ?? new Date().getFullYear()))
  const [month, setMonth] = useState(String(post?.release_month ?? ''))
  const [pickedDay, setPickedDay] = useState(String(post?.release_day ?? ''))
  const [status, setStatus] = useState<ReleaseStatus | ''>(post?.release_status ?? '')
  const [ends, setEnds] = useState(post?.end_date ?? '')
  const [episodes, setEpisodes] = useState(String(post?.episodes ?? ''))
  const [content, setContent] = useState(post?.content ?? '')
  const [poster, setPoster] = useState<ImageValue>({ url: post?.poster_url ?? '', file: null })
  const [artists, setArtists] = useState<CastMember[]>(post?.artists ?? [])
  const [discarding, setDiscarding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // The day goes blank if the month doesn't have it, such as February 30.
  const days = month ? daysInMonth(Number(year), Number(month)) : 0
  const day = Number(pickedDay) <= days ? pickedDay : ''

  const firstDay = `${year.padStart(4, '0')}-${(month || '1').padStart(2, '0')}-${(day || '1').padStart(2, '0')}`

  const snapshot = JSON.stringify([
    title, type, genres, year, month, day, ends, status, episodes, content, poster.url, poster.file?.name,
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
        release_year: Number(year),
        release_month: month ? Number(month) : null,
        release_day: day ? Number(day) : null,
        end_date: ends || null,
        release_status: (type === 'Series' && status) || null,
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
                <fieldset className="col-span-2 min-w-0">
                  <legend className="label">
                    Release date <span className="font-normal text-muted">(month and day are optional)</span>
                  </legend>
                  <div className="grid grid-cols-[1.5fr_1fr_1fr] gap-x-3">
                    <div>
                      <label htmlFor="post-month" className="mb-1 block text-sm text-muted">
                        Month
                      </label>
                      <select
                        id="post-month"
                        className="field"
                        value={month}
                        onChange={(e) => setMonth(e.target.value)}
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
                      <label htmlFor="post-day" className="mb-1 block text-sm text-muted">
                        Day
                      </label>
                      <select
                        id="post-day"
                        className="field disabled:opacity-50"
                        disabled={!month}
                        title={month ? undefined : 'Pick a month first'}
                        value={day}
                        onChange={(e) => setPickedDay(e.target.value)}
                      >
                        <option value="">{month ? 'Not set' : '–'}</option>
                        {Array.from({ length: days }, (_, i) => (
                          <option key={i}>{i + 1}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="post-year" className="mb-1 block text-sm text-muted">
                        Year
                      </label>
                      <input
                        id="post-year"
                        className="field"
                        type="number"
                        inputMode="numeric"
                        required
                        min={MIN_YEAR}
                        max={MAX_YEAR}
                        value={year}
                        onChange={(e) => setYear(e.target.value)}
                      />
                    </div>
                  </div>
                </fieldset>
                <div>
                  <label htmlFor="post-ends" className="label">
                    End date <span className="font-normal text-muted">(optional)</span>
                  </label>
                  <input
                    id="post-ends"
                    className="field"
                    type="date"
                    min={firstDay}
                    max={`${MAX_YEAR}-12-31`}
                    value={ends}
                    onChange={(e) => setEnds(e.target.value)}
                    aria-describedby="post-ends-hint"
                  />
                </div>
                {type === 'Series' && (
                  <div>
                    <label htmlFor="post-status" className="label">
                      Status <span className="font-normal text-muted">(optional)</span>
                    </label>
                    <select
                      id="post-status"
                      className="field"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as ReleaseStatus | '')}
                    >
                      <option value="">Not set</option>
                      {RELEASE_STATUSES.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                )}
                <p id="post-ends-hint" className="col-span-2 -mt-3 text-sm text-muted">
                  {ends && ends <= today()
                    ? 'The end date has come, so this shows as Completed.'
                    : 'It changes to Completed by itself on the end date.'}
                </p>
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
