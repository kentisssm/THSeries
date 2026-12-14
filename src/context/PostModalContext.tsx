import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { PostForm } from '../components/PostForm'
import type { PostDetail } from '../lib/types'
import { useAuth } from './AuthContext'

/** Opens the create form, or the edit form when given a post (a change request if it is someone else's). */
const PostModalContext = createContext<(post?: PostDetail) => void>(() => undefined)
export const usePostModal = () => useContext(PostModalContext)

export function PostModalProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [state, setState] = useState<{ post?: PostDetail } | null>(null)

  const open = useCallback(
    (post?: PostDetail) => {
      if (user) setState({ post })
      else navigate('/login', { state: { from: location.pathname + location.search } })
    },
    [user, navigate, location],
  )

  return (
    <PostModalContext value={open}>
      {children}
      {state && user && <PostForm post={state.post} userId={user.id} onClose={() => setState(null)} />}
    </PostModalContext>
  )
}
