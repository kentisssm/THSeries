import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquarePlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useToast } from '../context/ToastContext'
import { countNewFeedback, sendFeedback, watchTables } from '../lib/api'
import { errorMessage } from '../lib/format'
import type { FeedbackKind } from '../lib/types'
import { Modal } from './Modal'
import { FormError, Segmented } from './ui'

const MAX = 2000

/** For members: sends feedback or a request to the super admin. */
export function FeedbackButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="btn-icon"
        aria-label="Feedback and requests"
        title="Feedback and requests"
        onClick={() => setOpen(true)}
      >
        <MessageSquarePlus className="size-5" aria-hidden />
      </button>
      {open && <FeedbackModal onClose={() => setOpen(false)} />}
    </>
  )
}

function FeedbackModal({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const { pathname, search } = useLocation()
  const [kind, setKind] = useState<FeedbackKind>('feedback')
  const [message, setMessage] = useState('')

  const send = useMutation({
    mutationFn: () => sendFeedback(kind, message, (pathname + search).slice(0, 300)),
    onSuccess: () => {
      onClose()
      toast(kind === 'request' ? 'Request sent to the super admin.' : 'Thanks! Your feedback was sent to the super admin.')
    },
  })

  return (
    <Modal title="Feedback and requests" onClose={() => !send.isPending && onClose()}>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (message.trim()) send.mutate()
        }}
      >
        <Segmented
          label="What are you sending?"
          options={[
            { value: 'feedback', label: 'Feedback' },
            { value: 'request', label: 'Request' },
          ]}
          value={kind}
          onChange={setKind}
        />
        <div>
          <label htmlFor="feedback-message" className="label">
            {kind === 'request' ? 'What would you like added or changed?' : 'What do you think?'}
          </label>
          <textarea
            id="feedback-message"
            className="field"
            rows={6}
            required
            maxLength={MAX}
            placeholder={
              kind === 'request'
                ? 'e.g. Please add a series, or fix the date of an event.'
                : 'What you like, what is broken, what could be better.'
            }
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <p className="mt-1.5 text-sm text-muted">Only the super admin sees this.</p>
        </div>
        <FormError message={send.isError ? errorMessage(send.error) : null} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={onClose} disabled={send.isPending}>
            Cancel
          </button>
          <button className="btn-primary" disabled={send.isPending || !message.trim()}>
            {send.isPending ? 'Sending…' : kind === 'request' ? 'Send request' : 'Send feedback'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** How many feedback and requests the super admin hasn't marked done. Kept live. */
export function useNewFeedback(enabled: boolean) {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ['feedback', 'count'], queryFn: countNewFeedback, enabled })
  useEffect(() => {
    if (!enabled) return
    return watchTables('feedback', ['feedback'], () => queryClient.invalidateQueries({ queryKey: ['feedback'] }))
  }, [enabled, queryClient])
  return enabled ? (query.data ?? 0) : 0
}
