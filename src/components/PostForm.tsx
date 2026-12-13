import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../context/ToastContext'
import { savePost, saveWithImage, submitEdit, type ImageValue, type PostInput } from '../lib/api'
import { GENRES, MAX_EPISODES, MAX_GENRES, MAX_YEAR, MIN_YEAR, POST_TYPES } from '../lib/constants'
import { errorMessage } from '../lib/format'
import type { Artist, PostDetail, PostType } from '../lib/types'
import { ArtistPicker } from './ArtistPicker'
import { ImageField } from './ImageField'
import { Modal } from './Modal'
import { Chip, FormError, Segmented } from './ui'

/** Creates a post, edits your own, or suggests an edit to someone else's. */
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
  const [episodes, setEpisodes] = useState(String(post?.episodes ?? ''))
  const [content, setContent] = useState(post?.content ?? '')
  const [poster, setPoster] = useState<ImageValue>({ url: post?.poster_url ?? '', file: null })
  const [artists, setArtists] = useState<Artist[]>(post?.artists ?? [])
  const [error, setError] = useState<string | null>(null)

  const snapshot = JSON.stringify([
    title, type, genres, year, episodes, content, poster.url, poster.file?.name, artists.map((a) => a.id),
  ])
  const [initial] = useState(snapshot)

  const save = useMutation({
    mutationFn: () => {
      const input = (poster_url: string | null): PostInput => ({
        id: post?.id,
        title: title.trim(),
        type,
        genres,
        release_year: Number(year),
        episodes: type === 'Series' && episodes ? Number(episodes) : null,
        content: content.trim(),
        poster_url,
        artistIds: artists.map((a) => a.id),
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
      toast(suggesting ? `Sent to ${post.author.username} to review` : post ? 'Changes saved' : 'Post published')
      onClose()
      navigate(`/post/${id}`)
    },
    onError: (e) => setError(errorMessage(e)),
  })

  function close() {
    if (save.isPending) return
    if (snapshot !== initial && !window.confirm('Discard what you have written?')) return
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
    <Modal title={suggesting ? 'Suggest an edit' : post ? 'Edit post' : 'New post'} onClose={close} wide>
      <form onSubmit={submit} className="space-y-5">
        {suggesting && (
          <p className="text-muted">
            Change what needs fixing. The post stays as it is until {post.author.username} approves your edit.
          </p>
        )}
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

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <span className="label">Type</span>
            <Segmented
              label="Type"
              options={POST_TYPES.map((t) => ({ value: t, label: t }))}
              value={type}
              onChange={setType}
            />
          </div>
          <div>
            <label htmlFor="post-year" className="label">
              Release year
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

        <div>
          <label htmlFor="post-content" className="label">
            Synopsis or review
          </label>
          <textarea
            id="post-content"
            className="field"
            required
            rows={6}
            maxLength={10000}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
        </div>

        <ImageField label="Poster" value={poster} onChange={setPoster} />
        <ArtistPicker userId={userId} value={artists} onChange={setArtists} />

        {suggesting && (
          <div>
            <label htmlFor="edit-note" className="label">
              Message to {post.author.username} <span className="font-normal text-muted">(optional)</span>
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

        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={close} disabled={save.isPending}>
            Cancel
          </button>
          <button className="btn-primary" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : suggesting ? 'Send edit' : post ? 'Save changes' : 'Publish post'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
