import { useEffect, useRef } from 'react'
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ArtistPage } from '../pages/ArtistPage'
import { EventPage } from '../pages/EventPage'
import { PostPage } from '../pages/PostPage'
import { Modal } from './Modal'
import { PopupCloseContext } from './PopupLink'

const TITLE: Record<string, string> = { post: 'Movie/Series', artists: 'Artist', events: 'FanMeet/Event' }

/** The post, artist or event in the address, shown over the page it was opened from. */
export function Popup({ depth }: { depth: number }) {
  const { pathname, key } = useLocation()
  const navigate = useNavigate()
  // Going back takes a moment, and a second press in that time would go back too far.
  const leaving = useRef(false)
  useEffect(() => {
    leaving.current = false
  }, [key])

  function back(steps: number) {
    if (leaving.current) return
    leaving.current = true
    navigate(-steps)
  }
  const close = () => back(depth)

  return (
    <Modal
      title={TITLE[pathname.split('/')[1]] ?? 'Details'}
      size="page"
      page={key}
      onClose={close}
      onBack={depth > 1 ? () => back(1) : undefined}
    >
      <PopupCloseContext value={close}>
        <Routes key={key}>
          <Route path="post/:id" element={<PostPage />} />
          <Route path="artists/:id" element={<ArtistPage />} />
          <Route path="events/:id" element={<EventPage />} />
        </Routes>
      </PopupCloseContext>
    </Modal>
  )
}
