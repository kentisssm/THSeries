import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { PostForm } from '../components/PostForm'
import type { PostDetail, Visibility } from '../lib/types'
import { useAuth } from './AuthContext'

/** Opens the create form, or the edit form when given a post (a change request if it is someone else's). Admins can start a new post as Coming Soon or Hidden. */
const PostModalContext = createContext<(post?: PostDetail, visibility?: Visibility) => void>(() => undefined)
export const usePostModal = () => useContext(PostModalContext)

export function PostModalProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [state, setState] = useState<{ post?: PostDetail; visibility?: Visibility } | null>(null)

  const open = useCallback(
    (post?: PostDetail, visibility?: Visibility) => {
      if (user) setState({ post, visibility })
      else navigate('/login', { state: { from: location.pathname + location.search } })
    },
    [user, navigate, location],
  )

  return (
    <PostModalContext value={open}>
      {children}
      {state && user && (
        <PostForm post={state.post} startAs={state.visibility} userId={user.id} onClose={() => setState(null)} />
      )}
    </PostModalContext>
  )
}
