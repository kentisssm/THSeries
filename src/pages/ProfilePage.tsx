import { useQuery } from '@tanstack/react-query'
import { MessageCircle, Pencil } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Avatar } from '../components/Images'
import { PostGrid } from '../components/PostGrid'
import { ProfileForm } from '../components/ProfileForm'
import { ReportButton } from '../components/ReportButton'
import { EmptyState, ErrorState, Segmented, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useChat } from '../context/ChatContext'
import { usePostModal } from '../context/PostModalContext'
import { getProfile, listPostsByUser, listRatedByUser } from '../lib/api'
import { monthYear } from '../lib/format'
import { useTitle } from '../lib/hooks'
import { NotFoundPage } from './NotFoundPage'

export function ProfilePage() {
  const { id = '' } = useParams()
  const { user, adminRole } = useAuth()
  const { chatWith } = useChat()
  const openPostForm = usePostModal()
  const [tab, setTab] = useState<'posts' | 'rated'>('posts')
  const [editing, setEditing] = useState(false)
  const query = useQuery({ queryKey: ['profile', id], queryFn: () => getProfile(id) })
  const profile = query.data
  useTitle(profile?.username)

  if (query.isPending) return <Spinner label="Loading profile" />
  if (profile === undefined) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (profile === null) return <NotFoundPage what="profile" />
  const mine = user?.id === profile.id

  return (
    <>
      <header className="flex flex-wrap items-center gap-4 sm:gap-6">
        <Avatar src={profile.avatar_url} name={profile.username} className="size-20 text-4xl sm:size-28 sm:text-6xl" />
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl leading-none font-bold break-words sm:text-5xl">{profile.username}</h1>
          <p className="mt-2 text-muted">Joined {monthYear(profile.created_at)}</p>
          {profile.bio && <p className="mt-2 max-w-2xl break-words whitespace-pre-wrap">{profile.bio}</p>}
        </div>
        {mine ? (
          <button type="button" className="btn-outline max-sm:w-full" onClick={() => setEditing(true)}>
            <Pencil className="size-4" aria-hidden /> Edit profile
          </button>
        ) : (
          <div className="flex gap-2 max-sm:w-full max-sm:*:flex-1">
            <button type="button" className="btn-primary" onClick={() => chatWith(profile.id)}>
              <MessageCircle className="size-4" aria-hidden /> Message
            </button>
            {!adminRole && <ReportButton target="user" id={profile.id} />}
          </div>
        )}
      </header>

      <div className="mt-8 mb-6 w-fit">
        <Segmented
          label="Show"
          options={[
            { value: 'posts', label: 'Posts' },
            { value: 'rated', label: 'Rated titles' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'posts' ? (
        <PostGrid
          key="posts"
          queryKey={['user', id]}
          fetchPage={(page) => listPostsByUser(id, page)}
          empty={
            <EmptyState title="No posts yet">
              {mine && (
                <button type="button" className="btn-primary" onClick={() => openPostForm()}>
                  New post
                </button>
              )}
            </EmptyState>
          }
        />
      ) : (
        <PostGrid
          key="rated"
          queryKey={['rated', id]}
          fetchPage={(page) => listRatedByUser(id, page)}
          empty={
            <EmptyState title="No ratings yet">
              {mine && <p>Titles you rate will be listed here with your score.</p>}
            </EmptyState>
          }
        />
      )}

      {editing && <ProfileForm profile={profile} onClose={() => setEditing(false)} />}
    </>
  )
}
