import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bookmark } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { isEventSaved, setEventSaved } from '../lib/api'
import { errorMessage } from '../lib/format'

/** Keeps an event under Saved Events in the profile menu. */
export function SaveEventButton({ eventId }: { eventId: string }) {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const key = ['event-saved', eventId, user?.id]
  const { data: saved } = useQuery({
    queryKey: key,
    queryFn: () => isEventSaved(eventId, user!.id),
    enabled: Boolean(user),
  })

  const save = useMutation({
    mutationFn: (on: boolean) => setEventSaved(eventId, user!.id, on),
    onMutate: (on) => queryClient.setQueryData(key, on),
    onSuccess: (_data, on) =>
      toast(on ? 'Saved. Find it under Saved Events in your profile menu' : 'Removed from your saved events'),
    onError: (e) => toast(errorMessage(e), 'error'),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: key })
      queryClient.invalidateQueries({ queryKey: ['events', 'saved'] })
    },
  })

  if (loading) return null
  return (
    <button
      type="button"
      className="btn-outline"
      aria-pressed={saved ?? false}
      disabled={save.isPending || (Boolean(user) && saved === undefined)}
      onClick={() => (user ? save.mutate(!saved) : navigate('/login', { state: { from: pathname } }))}
    >
      <Bookmark className={`size-4 ${saved ? 'fill-sky text-sky' : ''}`} aria-hidden />
      {saved ? 'Saved' : 'Save'}
    </button>
  )
}
