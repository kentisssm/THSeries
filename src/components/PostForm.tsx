import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Clapperboard, ImageIcon, ImagePlus, NotebookPen, Tags, UsersRound } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { savePost, saveWithImage, setPostLink, submitEdit, type ImageValue, type PostInput } from '../lib/api'
import { ACTING_PARTS, MAX_EPISODES, POST_TYPES, shownPart, storedPart } from '../lib/constants'
import { errorMessage, firstDay, statusOf } from '../lib/format'
import type { CastMember, PostDetail, PostType, Visibility } from '../lib/types'
import { ApprovalNote } from './Approvals'
import { ArtistPicker } from './ArtistPicker'
import { DateFields, dayOf, partsOf, type DateParts } from './DateFields'
import { GenrePicker } from './GenrePicker'
import { ImageField } from './ImageField'
import { ConfirmModal, Modal } from './Modal'
import { FormError, FormSection, Segmented } from './ui'

const AUDIENCE: Record<Visibility, string> = {
  public: 'Shows in the feed and everywhere else.',
  soon: 'Shows only on Home, under Coming Soon. Only admins can open it.',
  hidden: 'Only admins can see it.',
}

/** Creates or edits a post, or requests a change. Admins edit any post; members request changes to published ones, their own too. */
export function PostForm({
  post,
  startAs = 'public',
  userId,
  onClose,
}: {
  post?: PostDetail
  /** Who can see a new post, until the admin picks something else. */
  startAs?: Visibility
  userId: string
  onClose: () => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()

  const { adminRole } = useAuth()
  const suggesting = post !== undefined && !adminRole && (post.user_id !== userId || post.review === 'approved')
  // Only for admins, and not for what still waits for approval.
  const choosesAudience = Boolean(adminRole) && (!post?.review || post.review === 'approved')
  const before = post?.visibility ?? 'public'
  const [visibility, setVisibility] = useState<Visibility>(post ? before : startAs)
  const [note, setNote] = useState('')
  const [title, setTitle] = useState(post?.title ?? '')
  const [type, setType] = useState<PostType>(post?.type ?? 'Movie')
  const [genres, setGenres] = useState<string[]>(post?.genres ?? [])
  const [release, setRelease] = useState<DateParts>({
    year: String(post?.release_year ?? new Date().getFullYear()),
    month: String(post?.release_month ?? ''),
    day: String(post?.release_day ?? ''),
  })
  const [end, setEnd] = useState<DateParts>(
    post?.end_date ? partsOf(post.end_date) : { year: '', month: '', day: '' },
  )
  const [episodes, setEpisodes] = useState(String(post?.episodes ?? ''))
  const [content, setContent] = useState(post?.content ?? '')
  const [link, setLink] = useState(post?.watch_url ?? '')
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
    title, type, visibility, genres, release.year, month, dayOf(release), end.year, endMonth, dayOf(end), episodes, content, link.trim(), poster.url, poster.file?.name,
    artists.map((a) => [a.id, a.part, a.character]),
  ])
  const [initial] = useState(snapshot)

  const usualParts = artists.every(
    (a) => a.part === shownPart(a.role) && a.part === (post?.artists.find((p) => p.id === a.id)?.part ?? a.part),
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
        artistParts: usualParts ? null : artists.map((a) => storedPart(a.part, a.role)),
        artistCharacters: anyCharacter ? characters : null,
      })
      if (suggesting) {
        // null: the post keeps using its current poster until an admin approves.
        return saveWithImage('posters', userId, poster, null, async (url) => {
          await submitEdit(post.id, input(url), note)
          return post.id
        })
      }
      return saveWithImage('posters', userId, poster, post?.poster_url ?? null, (url) =>
        savePost(input(url), choosesAudience && visibility !== before ? visibility : undefined),
      ).then(async (id) => {
        // The post is saved by now, so a failed link only warns: saving again would post it twice.
        if (link.trim() !== (post?.watch_url ?? ''))
          await setPostLink(id, link).catch((e) => toast(errorMessage(e), 'error'))
        return id
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [suggesting ? 'edits' : 'posts'] })
      queryClient.invalidateQueries({ queryKey: ['approvals'] })
      toast(
        suggesting
          ? 'Change request sent'
          : !adminRole
            ? 'Sent to the admins for approval'
            : post
              ? 'Changes saved'
              : visibility === 'public'
                ? 'Post published'
                : visibility === 'soon'
                  ? 'Added to Coming Soon'
                  : 'Saved as hidden',
      )
      onClose()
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
      return setError('Pick the month, day and year of the end date, or set its month to â€œNot setâ€.')
    }
    if (dates.end_date && dates.end_date < firstDay(dates)) {
      return setError("The end date can't be before the release date.")
    }
    save.mutate()
  }

  return (
    <>
      <Modal title={suggesting ? 'Request a change' : post ? 'Edit post' : 'New post'} onClose={close} wide>
        <form onSubmit={submit} className="space-y-5">
          {suggesting && (
            <p className="text-muted">
              Change what needs fixing. The post stays as it is until an admin approves your request.
            </p>
          )}
          {!suggesting && <ApprovalNote />}
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className="min-w-0 space-y-5">
              <FormSection
                icon={Clapperboard}
                title="Basics"
                hint="Title, type and dates"
                tone={type === 'Series' ? 'teal' : 'orange'}
              >
                <div className="space-y-5">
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

                  {choosesAudience && (
                    <div>
                      <span className="label">Who can see this</span>
                      <div className="w-fit">
                        <Segmented
                          label="Who can see this"
                          options={[
                            { value: 'public', label: 'Everyone' },
                            { value: 'soon', label: 'Coming Soon' },
                            { value: 'hidden', label: 'Hidden' },
                          ]}
                          value={visibility}
                          onChange={setVisibility}
                        />
                      </div>
                      <p className="mt-2 text-sm text-muted">{AUDIENCE[visibility]}</p>
                    </div>
                  )}
                </div>
              </FormSection>

              <FormSection
                icon={NotebookPen}
                title="Synopsis or review"
                hint="What it is about, or what you thought"
                tone="sky"
                aside={content.length > 0 && `${content.length.toLocaleString()} / 10,000`}
              >
                <label htmlFor="post-content" className="sr-only">
                  Synopsis or review
                </label>
                <textarea
                  id="post-content"
                  className="field"
                  required
                  rows={10}
                  maxLength={10000}
                  placeholder="Write a few lines about the story, without spoilers."
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                />
              </FormSection>
            </div>

            <div className="min-w-0 space-y-5">
              <FormSection
                icon={Tags}
                title="Genres"
                hint="Pick all that fit"
                tone="gold"
                aside={genres.length > 0 && `${genres.length} picked`}
              >
                <GenrePicker bare value={genres} saved={post?.genres ?? []} onChange={setGenres} />
              </FormSection>

              <FormSection
                icon={ImageIcon}
                title={suggesting ? 'Poster' : 'Poster and link'}
                hint="Paste the link of the image itself"
                tone="pink"
              >
                <div className="flex gap-4">
                  <PosterPreview url={poster.url} />
                  <div className="min-w-0 flex-1 space-y-4">
                    <ImageField linkOnly showPreview={false} label="Image link" value={poster} onChange={setPoster} />
                    {!suggesting && (
                      <div>
                        <label htmlFor="post-link" className="label">
                          Watch link <span className="font-normal text-muted">(optional)</span>
                        </label>
                        <input
                          id="post-link"
                          type="url"
                          className="field"
                          placeholder="https://"
                          maxLength={500}
                          pattern="https?://\S+"
                          title="Starts with http:// or https://"
                          value={link}
                          onChange={(e) => setLink(e.target.value)}
                        />
                        <p className="mt-1 text-sm text-muted">
                          Where to watch it. Shown as an Open Link button on the post.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </FormSection>
            </div>
          </div>

          <FormSection
            icon={UsersRound}
            title="Cast and Artist"
            hint="Choose the parts, then add who is in each"
            tone="violet"
            aside={artists.length > 0 && `${artists.length} added`}
          >
            <ArtistPicker bare userId={userId} value={artists} onChange={setArtists} />
          </FormSection>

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
                {save.isPending
                  ? 'Savingâ€¦'
                  : suggesting
                    ? 'Send request'
                    : !adminRole
                      ? 'Send for approval'
                      : post
                        ? 'Save changes'
                        : visibility === 'public'
                          ? 'Publish post'
                          : visibility === 'soon'
                            ? 'Add to Coming Soon'
                            : 'Save as hidden'}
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

/** The poster as it will look on the post, or a blank frame until there is one that opens. */
function PosterPreview({ url }: { url: string }) {
  const [broken, setBroken] = useState<string | null>(null)
  const src = /^https?:\/\/\S+$/i.test(url.trim()) ? url.trim() : null
  return (
    <div className="aspect-[2/3] w-24 shrink-0 overflow-hidden rounded-lg border border-line/50 bg-surface shadow-md sm:w-28">
      {src && src !== broken ? (
        <img
          src={src}
          alt="Poster preview"
          referrerPolicy="no-referrer"
          onError={() => setBroken(src)}
          className="size-full object-cover"
        />
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-muted">
          <ImagePlus className="size-6" aria-hidden />
          Poster preview
        </div>
      )}
    </div>
  )
}
