import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff, Rocket } from 'lucide-react'
import { useToast } from '../context/ToastContext'
import { setVisibility } from '../lib/api'
import { errorMessage } from '../lib/format'
import type { Post, Visibility } from '../lib/types'

const DONE: Record<Visibility, string> = {
  public: 'Everyone can see it now',
  soon: 'Now on Home, under Coming Soon',
  hidden: 'Hidden. Only admins can see it',
}

/** For admins: shows or hides a post, or puts it under Coming Soon. Offers what it isn't already. */
export function VisibilityButtons({ post }: { post: Pick<Post, 'id' | 'title' | 'visibility'> }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const change = useMutation({
    mutationFn: (to: Visibility) => setVisibility(post.id, to),
    onSuccess: (_data, to) => {
      toast(DONE[to])
      return queryClient.invalidateQueries({ queryKey: ['posts'] })
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  })
  const now = post.visibility ?? 'public'
  const button = (to: Visibility, label: string, Icon: typeof Eye, look = 'btn-outline') => (
    <button
      type="button"
      className={look}
      aria-label={`${label}: ${post.title}`}
      disabled={change.isPending}
      onClick={() => change.mutate(to)}
    >
      <Icon className="size-4" aria-hidden /> {label}
    </button>
  )
  if (now === 'public') return button('hidden', 'Hide', EyeOff)
  return (
    <>
      {now === 'hidden' && button('soon', 'Add to Coming Soon', Rocket)}
      {now === 'soon' && button('hidden', 'Hide', EyeOff)}
      {button('public', 'Show', Eye, 'btn-primary')}
    </>
  )
}

/** At the top of a post that isn't in the feed. Admins only. */
export function VisibilityBanner({ post }: { post: Post }) {
  if (!post.visibility || post.visibility === 'public') return null
  const hidden = post.visibility === 'hidden'
  return (
    <div
      role="status"
      className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-violet bg-violet/10 px-4 py-3"
    >
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-semibold">{hidden ? 'Hidden' : 'Coming Soon'}</p>
        <p className="text-sm">
          {hidden ? 'Only admins can see this.' : 'Everyone sees this on Home, under Coming Soon, but only admins can open it.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <VisibilityButtons post={post} />
      </div>
    </div>
  )
}
