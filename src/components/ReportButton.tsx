import { useMutation } from '@tanstack/react-query'
import { Flag } from 'lucide-react'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { submitReport } from '../lib/api'
import { REPORT_REASONS } from '../lib/constants'
import { errorMessage } from '../lib/format'
import type { ReportTarget } from '../lib/types'
import { Modal } from './Modal'
import { FormError } from './ui'

const NOUN: Record<ReportTarget, string> = { post: 'post', comment: 'comment', user: 'member' }

export function ReportButton({ target, id, iconOnly = false }: { target: ReportTarget; id: string; iconOnly?: boolean }) {
  const { user } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')

  const send = useMutation({
    mutationFn: () => submitReport(target, id, reason, details),
    onSuccess: () => {
      setOpen(false)
      setReason('')
      setDetails('')
      toast('Report sent. An admin will review it.')
    },
  })

  return (
    <>
      <button
        type="button"
        className={iconOnly ? 'btn-icon' : 'btn-outline'}
        aria-label={iconOnly ? `Report ${NOUN[target]}` : undefined}
        onClick={() => {
          send.reset()
          if (user) setOpen(true)
          else navigate('/login', { state: { from: pathname } })
        }}
      >
        <Flag className="size-4" aria-hidden /> {!iconOnly && 'Report'}
      </button>
      {open && (
        <Modal title={`Report this ${NOUN[target]}`} onClose={() => !send.isPending && setOpen(false)}>
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault()
              send.mutate()
            }}
          >
            <fieldset>
              <legend className="label">What's wrong with it?</legend>
              {Object.entries(REPORT_REASONS).map(([value, label]) => (
                <label key={value} className="flex min-h-9 items-center gap-2.5">
                  <input
                    type="radio"
                    name="reason"
                    required
                    className="size-4 accent-accent"
                    checked={reason === value}
                    onChange={() => setReason(value)}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <div>
              <label htmlFor="report-details" className="label">
                Details <span className="font-normal text-muted">(optional)</span>
              </label>
              <textarea
                id="report-details"
                className="field"
                rows={3}
                maxLength={1000}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
              />
              <p className="mt-1.5 text-sm text-muted">Only admins see this report.</p>
            </div>
            <FormError message={send.isError ? errorMessage(send.error) : null} />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-outline" onClick={() => setOpen(false)} disabled={send.isPending}>
                Cancel
              </button>
              <button className="btn-primary" disabled={send.isPending}>
                {send.isPending ? 'Sending…' : 'Send report'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
