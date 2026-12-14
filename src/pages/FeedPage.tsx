import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { HeaderToolbar } from '../components/HeaderToolbar'
import { PostGrid } from '../components/PostGrid'
import { SearchBox } from '../components/SearchBox'
import { Chip, EmptyState, Segmented } from '../components/ui'
import { usePostModal } from '../context/PostModalContext'
import { listFeed, listPostFilters, type FeedFilters } from '../lib/api'
import { GENRES, MAX_YEAR, MIN_YEAR } from '../lib/constants'
import { useTitle } from '../lib/hooks'

const SORTS: Record<FeedFilters['sort'], string> = {
  newest: 'Newest',
  top: 'Highest rated',
  rated: 'Most rated',
  visited: 'Most visited',
}

/** How many genres show before the More button. */
const TOP_GENRES = 12

export function FeedPage() {
  useTitle('Feed')
  const openPostForm = usePostModal()
  // Filters live in the URL so a filtered feed can be shared and survives Back.
  const [params, setParams] = useSearchParams()
  const type = params.get('type')
  const genre = params.get('genre')
  const year = Number(params.get('year'))
  const sort = params.get('sort') ?? ''
  const filters: FeedFilters = {
    search: params.get('q') ?? '',
    type: type === 'Movie' || type === 'Series' ? type : null,
    genre: genre && GENRES.includes(genre) ? genre : null,
    year: Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR ? year : null,
    sort: Object.hasOwn(SORTS, sort) ? (sort as FeedFilters['sort']) : 'newest',
  }
  const filtered = Boolean(filters.search || filters.type || filters.genre || filters.year)

  // Starts with 'posts' so it refreshes whenever posts change.
  const { data } = useQuery({ queryKey: ['posts', 'filters'], queryFn: listPostFilters })
  const years = data?.years ?? []
  // Only genres that have posts, so none of them leads to an empty page.
  const [allGenres, setAllGenres] = useState(false)
  const used = data?.genres ?? []
  const genreOptions = allGenres ? [...used] : used.slice(0, TOP_GENRES)
  if (filters.genre && !genreOptions.includes(filters.genre)) genreOptions.push(filters.genre)
  genreOptions.sort((a, b) => a.localeCompare(b))
  // A shared link can hold a year that has no posts (any more).
  const yearOptions = filters.year && !years.includes(filters.year) ? [filters.year, ...years] : years

  function set(key: string, value: string | null) {
    // Read the live URL: the search box reports late, after other filters may have changed.
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[1.75rem] leading-tight sm:text-5xl">What the community is watching</h1>
        {/* Phones have this button in the bottom bar. */}
        <button type="button" className="btn-primary max-md:hidden" onClick={() => openPostForm()}>
          <Plus className="size-4" aria-hidden /> New post
        </button>
      </div>

      <HeaderToolbar
        search={<SearchBox label="Search titles" value={filters.search} onChange={(v) => set('q', v)} />}
        active={[filters.type, filters.year, filters.sort !== 'newest'].filter(Boolean).length}
      >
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
        <div className="grid flex-1 grid-cols-2 gap-3 md:grid-cols-[7rem_9rem] min-[85rem]:max-[95rem]:grid-cols-[6rem_8.25rem] min-[85rem]:max-[95rem]:gap-2">
          <select
            aria-label="Year"
            className="field"
            value={filters.year ?? ''}
            onChange={(e) => set('year', e.target.value || null)}
          >
            <option value="">All years</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <select
            aria-label="Sort by"
            className="field"
            value={filters.sort}
            onChange={(e) => set('sort', e.target.value === 'newest' ? null : e.target.value)}
          >
            {Object.entries(SORTS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </HeaderToolbar>

      <div
        role="group"
        aria-label="Genre"
        className="-mx-4 mt-2 mb-3 flex gap-2 sm:mt-4 sm:mb-6 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
      >
        <Chip on={!filters.genre} onClick={() => set('genre', null)}>
          All&nbsp;genres
        </Chip>
        {genreOptions.map((g) => (
          <Chip key={g} on={filters.genre === g} onClick={() => set('genre', filters.genre === g ? null : g)}>
            {g}
          </Chip>
        ))}
        {used.length > TOP_GENRES && (
          <button
            type="button"
            className="shrink-0 px-2 text-sm font-semibold whitespace-nowrap underline decoration-sky decoration-2 underline-offset-4"
            aria-expanded={allGenres}
            onClick={() => setAllGenres(!allGenres)}
          >
            {allGenres ? 'Fewer genres' : 'More genres'}
          </button>
        )}
      </div>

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
    </>
  )
}
