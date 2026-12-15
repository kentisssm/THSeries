import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArtistForm } from '../components/ArtistForm'
import { HeaderToolbar } from '../components/HeaderToolbar'
import { ArtistPhoto } from '../components/Images'
import { PopupLink } from '../components/PopupLink'
import { LoadMore } from '../components/PostGrid'
import { SearchBox } from '../components/SearchBox'
import { SocialLinks } from '../components/SocialLinks'
import { EmptyState, ErrorState, Segmented, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { listArtists } from '../lib/api'
import { ARTIST_ROLES, rolesOf } from '../lib/constants'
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
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 sm:mb-6">
        <h1 className="text-4xl sm:text-5xl">Artists</h1>
        <button
          type="button"
          className="btn-primary"
          onClick={() => (user ? setAdding(true) : navigate('/login', { state: { from: '/artists' } }))}
        >
          <Plus className="size-4" aria-hidden /> Add artist
        </button>
      </div>

      <HeaderToolbar
        search={<SearchBox label="Search artists" value={search} onChange={setSearch} />}
        active={role === 'all' ? 0 : 1}
      >
        {/* Two rows on phones, where all seven don't fit in one. Closer together on laptops, to leave room for the search. */}
        <div className="max-sm:*:grid max-sm:*:grid-cols-4 max-sm:**:[button]:px-1 min-[85rem]:max-[100rem]:**:[button]:px-1.5">
          <Segmented
            label="Role"
            options={[
              { value: 'all' as const, label: 'All' },
              ...ARTIST_ROLES.map((r) => ({ value: r, label: r === 'Actress' ? 'Actresses' : `${r}s` })),
            ]}
            value={role}
            onChange={setRole}
          />
        </div>
      </HeaderToolbar>

      {query.isPending ? (
        <Spinner label="Loading artists" />
      ) : query.isError && !query.items.length ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : query.items.length === 0 ? (
        <EmptyState title={search || role !== 'all' ? 'No artists match' : 'No artists yet'}>
          <p>Add actors, actresses, directors, writers, creators and mascots so posts can link to them.</p>
        </EmptyState>
      ) : (
        <>
          {/* The cards space themselves, so their lines can share rows without gaps between them. */}
          <div className="card-grid gap-y-0!">
            {query.items.map((a) => (
              <ArtistCard key={a.id} artist={a} />
            ))}
          </div>
          <LoadMore query={query} />
        </>
      )}

      {adding && user && (
        <ArtistForm userId={user.id} onClose={() => setAdding(false)} />
      )}
    </>
  )
}

function ArtistCard({ artist }: { artist: Artist }) {
  return (
    <article
      // Six shared rows, so names, roles, bios and social icons line up across the cards beside each other.
      className="card-kind kind-artist row-span-6 mb-2 grid grid-cols-1 grid-rows-subgrid pb-2 sm:mb-4 sm:pb-3"
    >
      <ArtistPhoto src={artist.photo_url} name={artist.name} />
      <h2 className="px-2 pt-2 text-base leading-tight sm:px-3 sm:pt-3 sm:text-lg break-words">
        {/* Stretched over the whole card. The social links sit above it. */}
        <PopupLink
          to={`/artists/${artist.id}`}
          className="outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-sky"
        >
          {artist.name}
        </PopupLink>
      </h2>
      {/* The line is on every card, so cards without a native name still match the others. */}
      <p className="mx-2 mt-1.5 border-t border-violet/50 pt-1.5 text-xs sm:mx-3 sm:mt-2 sm:text-sm break-words">{artist.native_name}</p>
      <p className="flex flex-wrap gap-1 px-2 pt-1 sm:px-3">
        {rolesOf(artist).map((r) => (
          <span
            key={r}
            className="inline-block rounded-full bg-violet px-2 py-0.5 text-[0.6875rem] font-semibold text-deep sm:px-2.5 sm:text-xs"
          >
            {r}
          </span>
        ))}
      </p>
      {/* The inner text is cut to three lines; the row itself can be taller. */}
      <div className="px-2 pt-1.5 sm:px-3">
        <p className="line-clamp-3 text-xs break-words sm:text-sm">{artist.bio}</p>
      </div>
      <div className="px-0.5 sm:px-1.5">
        <SocialLinks artist={artist} compact className="relative z-1 mt-1.5 -mb-1.5 w-fit" />
      </div>
    </article>
  )
}
