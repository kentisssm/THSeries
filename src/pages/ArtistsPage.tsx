import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArtistForm } from '../components/ArtistForm'
import { ArtistPhoto } from '../components/Images'
import { LoadMore } from '../components/PostGrid'
import { SearchBox } from '../components/SearchBox'
import { EmptyState, ErrorState, Segmented, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { listArtists } from '../lib/api'
import { ARTIST_ROLES } from '../lib/constants'
import { usePaged, useTitle } from '../lib/hooks'
import type { Artist, ArtistRole } from '../lib/types'

export function ArtistsPage() {
  useTitle('Artists')
  const { user } = useAuth()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [role, setRole] = useState<ArtistRole | 'all'>('all')
  const [adding, setAdding] = useState(false)

  const query = usePaged(['artists', 'list', search, role], (page) =>
    listArtists(search, role === 'all' ? null : role, page),
  )

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl sm:text-5xl">Artists</h1>
        <button
          type="button"
          className="btn-primary"
          onClick={() => (user ? setAdding(true) : navigate('/login', { state: { from: '/artists' } }))}
        >
          <Plus className="size-4" aria-hidden /> Add artist
        </button>
      </div>

      <div className="mt-6 mb-6 flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchBox label="Search artists" value={search} onChange={setSearch} />
        <div className="overflow-x-auto">
          <Segmented
            label="Role"
            options={[
              { value: 'all' as const, label: 'All' },
              ...ARTIST_ROLES.map((r) => ({ value: r, label: `${r}s` })),
            ]}
            value={role}
            onChange={setRole}
          />
        </div>
      </div>

      {query.isPending ? (
        <Spinner label="Loading artists" />
      ) : query.isError && !query.items.length ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : query.items.length === 0 ? (
        <EmptyState title={search || role !== 'all' ? 'No artists match' : 'No artists yet'}>
          <p>Add actors, directors, writers and creators so posts can link to them.</p>
        </EmptyState>
      ) : (
        <>
          <div className="card-grid">
            {query.items.map((a) => (
              <ArtistCard key={a.id} artist={a} />
            ))}
          </div>
          <LoadMore query={query} />
        </>
      )}

      {adding && user && (
        <ArtistForm userId={user.id} onClose={() => setAdding(false)} onSaved={(a) => navigate(`/artists/${a.id}`)} />
      )}
    </>
  )
}

function ArtistCard({ artist }: { artist: Artist }) {
  return (
    <Link
      to={`/artists/${artist.id}`}
      className="card flex flex-col overflow-hidden transition-colors hover:border-sky"
    >
      <ArtistPhoto src={artist.photo_url} name={artist.name} />
      <div className="p-3">
        <h2 className="text-xl leading-tight break-words">{artist.name}</h2>
        {artist.native_name && <p className="text-sm break-words">{artist.native_name}</p>}
        <p className="text-sm font-medium text-muted">{artist.role}</p>
        {artist.bio && <p className="mt-1.5 line-clamp-3 text-sm">{artist.bio}</p>}
      </div>
    </Link>
  )
}
