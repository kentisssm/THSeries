import { useQuery } from '@tanstack/react-query'
import { LogOut, Pencil } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Avatar } from '../components/Images'
import { PostGrid } from '../components/PostGrid'
import { ProfileForm } from '../components/ProfileForm'
import { ReportButton } from '../components/ReportButton'
import { EmptyState, ErrorState, Segmented, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { usePostModal } from '../context/PostModalContext'
import { getProfile, listPostsByUser, listRatedByUser } from '../lib/api'
import { monthYear } from '../lib/format'
import { useTitle } from '../lib/hooks'
import { supabase } from '../lib/supabase'
import { NotFoundPage } from './NotFoundPage'

export function ProfilePage() {
  const { id = '' } = useParams()
  const { user, adminRole } = useAuth()
  const navigate = useNavigate()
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

  async function logOut() {
    // 'local' ends only this device's session, not every device's.
    await supabase.auth.signOut({ scope: 'local' })
    navigate('/')
  }

  return (
    <>
      <header className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <Avatar src={profile.avatar_url} name={profile.username} className="size-28 text-6xl" />
        <div className="min-w-0 flex-1">
          <h1 className="text-4xl leading-none font-bold break-words sm:text-5xl">{profile.username}</h1>
          <p className="mt-2 text-muted">Joined {monthYear(profile.created_at)}</p>
          {profile.bio && <p className="mt-2 max-w-2xl break-words whitespace-pre-wrap">{profile.bio}</p>}
        </div>
        {mine ? (
          <div className="flex gap-2">
            <button type="button" className="btn-outline" onClick={() => setEditing(true)}>
              <Pencil className="size-4" aria-hidden /> Edit profile
            </button>
            <button type="button" className="btn-outline" onClick={logOut}>
              <LogOut className="size-4" aria-hidden /> Log out
            </button>
          </div>
        ) : (
          !adminRole && (
            <div>
              <ReportButton target="user" id={profile.id} />
            </div>
          )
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
