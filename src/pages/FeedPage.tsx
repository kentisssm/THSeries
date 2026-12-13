import { useSearchParams } from 'react-router-dom'
import { PostGrid } from '../components/PostGrid'
import { SearchBox } from '../components/SearchBox'
import { Chip, EmptyState, Segmented } from '../components/ui'
import { usePostModal } from '../context/PostModalContext'
import { listFeed, type FeedFilters } from '../lib/api'
import { GENRES } from '../lib/constants'
import { useTitle } from '../lib/hooks'

export function FeedPage() {
  useTitle()
  const openPostForm = usePostModal()
  // Filters live in the URL so a filtered feed can be shared and survives Back.
  const [params, setParams] = useSearchParams()
  const type = params.get('type')
  const genre = params.get('genre')
  const filters: FeedFilters = {
    search: params.get('q') ?? '',
    type: type === 'Movie' || type === 'Series' ? type : null,
    genre: genre && GENRES.includes(genre) ? genre : null,
    sort: params.get('sort') === 'top' ? 'top' : 'newest',
  }
  const filtered = Boolean(filters.search || filters.type || filters.genre)

  function set(key: string, value: string | null) {
    // Read the live URL: the search box reports late, after other filters may have changed.
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  return (
    <>
      <h1 className="text-3xl sm:text-5xl">What the community is watching</h1>

      {/* Wide screens: filters beside the posts. Otherwise above them. */}
      <div className="mt-4 grid items-start gap-x-8 gap-y-5 sm:mt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3 lg:sticky lg:top-22 lg:space-y-4">
          <SearchBox label="Search titles" value={filters.search} onChange={(v) => set('q', v)} />
          <div className="flex flex-col gap-3 min-[30rem]:flex-row min-[30rem]:*:flex-1 lg:flex-col">
            <Segmented
              label="Type"
              options={[
                { value: 'all', label: 'All' },
                { value: 'Movie', label: 'Movies' },
                { value: 'Series', label: 'Series' },
              ]}
              value={filters.type ?? 'all'}
              onChange={(v) => set('type', v === 'all' ? null : v)}
            />
            <Segmented
              label="Sort by"
              options={[
                { value: 'newest', label: 'Newest' },
                { value: 'top', label: 'Highest rated' },
              ]}
              value={filters.sort}
              onChange={(v) => set('sort', v === 'newest' ? null : v)}
            />
          </div>

          <div
            role="group"
            aria-label="Genre"
            className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
          >
            <Chip on={!filters.genre} onClick={() => set('genre', null)}>
              All&nbsp;genres
            </Chip>
            {GENRES.map((g) => (
              <Chip key={g} on={filters.genre === g} onClick={() => set('genre', filters.genre === g ? null : g)}>
                {g}
              </Chip>
            ))}
          </div>
        </div>

        <div className="min-w-0">
          <PostGrid
            queryKey={['feed', filters]}
            fetchPage={(page) => listFeed(filters, page)}
            empty={
              filtered ? (
                <EmptyState title="Nothing matches">
                  <p>Try another search, or clear the filters.</p>
                  <button type="button" className="btn-outline" onClick={() => setParams({}, { replace: true })}>
                    Clear filters
                  </button>
                </EmptyState>
              ) : (
                <EmptyState title="No posts yet">
                  <p>Be the first to post a movie or series.</p>
                  <button type="button" className="btn-primary" onClick={() => openPostForm()}>
                    New post
                  </button>
                </EmptyState>
              )
            }
          />
        </div>
      </div>
    </>
  )
}
