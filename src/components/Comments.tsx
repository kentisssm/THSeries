import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { addComment, deleteComment, listComments, updateComment, watchComments } from '../lib/api'
import { errorMessage, fullDate, timeAgo } from '../lib/format'
import type { Comment } from '../lib/types'
import { Avatar } from './Images'
import { ConfirmModal } from './Modal'
import { ErrorState, Spinner } from './ui'

const MAX_LENGTH = 2000

export function Comments({ postId }: { postId: string }) {
  const { user } = useAuth()
  const location = useLocation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [body, setBody] = useState('')

  const comments = useQuery({ queryKey: ['comments', postId], queryFn: () => listComments(postId) })

  useEffect(() => {
    const key = ['comments', postId]
    return watchComments(
      postId,
      () => queryClient.invalidateQueries({ queryKey: key }),
      (id) => queryClient.setQueryData<Comment[]>(key, (list) => list?.filter((c) => c.id !== id)),
    )
  }, [postId, queryClient])

  const add = useMutation({
    mutationFn: () => addComment(postId, user!.id, body.trim()),
    onSuccess: () => {
      setBody('')
      queryClient.invalidateQueries({ queryKey: ['posts'] }) // comment counts on cards
      return queryClient.invalidateQueries({ queryKey: ['comments', postId] })
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (body.trim()) add.mutate()
  }

  return (
    <section aria-labelledby="comments-heading">
      <h2 id="comments-heading" className="text-3xl">
        Comments{' '}
        {comments.data && <span className="text-ink/70">{comments.data.length.toLocaleString()}</span>}
      </h2>

      {user ? (
        <form onSubmit={submit} className="mt-4">
          <textarea
            aria-label="Write a comment"
            placeholder="What did you think?"
            className="field"
            rows={3}
            maxLength={MAX_LENGTH}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <div className="mt-2 flex justify-end">
            <button className="btn-primary" disabled={!body.trim() || add.isPending}>
              {add.isPending ? 'Posting…' : 'Post comment'}
            </button>
          </div>
        </form>
      ) : (
        <p className="mt-3 text-ink/70">
          <Link to="/login" state={{ from: location.pathname }} className="link">
            Log in
          </Link>{' '}
          to join the discussion.
        </p>
      )}

      <div className="mt-6">
        {comments.isPending ? (
          <Spinner label="Loading comments" />
        ) : !comments.data ? (
          <ErrorState error={comments.error} onRetry={() => comments.refetch()} />
        ) : comments.data.length === 0 ? (
          <p className="text-ink/70">No comments yet.</p>
        ) : (
          <ul className="space-y-3">
            {comments.data.map((c) => (
              <CommentItem key={c.id} comment={c} mine={c.user_id === user?.id} />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function CommentItem({ comment, mine }: { comment: Comment; mine: boolean }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['comments', comment.post_id] })

  const update = useMutation({
    mutationFn: (body: string) => updateComment(comment.id, body),
    onSuccess: async () => {
      await refresh()
      setDraft(null)
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })
  const remove = useMutation({
    mutationFn: () => deleteComment(comment.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['posts'] })
      return refresh()
    },
    onError: (e) => {
      setConfirming(false)
      toast(errorMessage(e), 'error')
    },
  })

  return (
    <li className="card flex gap-3 p-4">
      <Link to={`/profile/${comment.author.id}`} tabIndex={-1} aria-hidden className="h-fit">
        <Avatar src={comment.author.avatar_url} name={comment.author.username} />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 pt-1.5">
            <Link to={`/profile/${comment.author.id}`} className="truncate font-semibold hover:underline">
              {comment.author.username}
            </Link>
            <time dateTime={comment.created_at} title={fullDate(comment.created_at)} className="text-sm text-ink/70">
              {timeAgo(comment.created_at)}
            </time>
          </div>
          {mine && draft === null && (
            <div className="-mt-1 -mr-2 flex">
              <button type="button" className="btn-icon" aria-label="Edit comment" onClick={() => setDraft(comment.body)}>
                <Pencil className="size-4" />
              </button>
              <button type="button" className="btn-icon" aria-label="Delete comment" onClick={() => setConfirming(true)}>
                <Trash2 className="size-4" />
              </button>
            </div>
          )}
        </div>
        {draft === null ? (
          <p className="mt-1 break-words whitespace-pre-wrap">{comment.body}</p>
        ) : (
          <form
            className="mt-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (draft.trim()) update.mutate(draft.trim())
            }}
          >
            <textarea
              aria-label="Edit comment"
              autoFocus
              className="field bg-canvas"
              rows={3}
              maxLength={MAX_LENGTH}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className="btn-outline" onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button className="btn-primary" disabled={!draft.trim() || update.isPending}>
                Save
              </button>
            </div>
          </form>
        )}
      </div>
      {confirming && (
        <ConfirmModal
          title="Delete comment?"
          body="It will be removed for everyone. This can't be undone."
          confirmLabel="Delete comment"
          busy={remove.isPending}
          onConfirm={() => remove.mutate()}
          onClose={() => setConfirming(false)}
        />
      )}
    </li>
  )
}
