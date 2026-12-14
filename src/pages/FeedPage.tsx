import { useQuery } from '@tanstack/react-query'
import { Plus, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { PostGrid } from '../components/PostGrid'
import { SearchBox } from '../components/SearchBox'
import { Chip, CountBadge, EmptyState, Segmented } from '../components/ui'
import { usePostModal } from '../context/PostModalContext'
import { listFeed, listPostYears, type FeedFilters } from '../lib/api'
import { GENRES, MAX_YEAR, MIN_YEAR } from '../lib/constants'
import { useDismiss, useTitle } from '../lib/hooks'

const SORTS: Record<FeedFilters['sort'], string> = {
  newest: 'Newest',
  top: 'Highest rated',
  rated: 'Most rated',
  visited: 'Most visited',
}

export function FeedPage() {
  useTitle()
  const openPostForm = usePostModal()
  // Phones show the search and one button that opens the filters; larger screens show them all in a line.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const toolbarRef = useDismiss<HTMLDivElement>(filtersOpen, () => setFiltersOpen(false))
  const headerSlot = useOutletContext<HTMLElement | null>()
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

  // What the closed filter panel hides on phones.
  const active = [filters.type, filters.year, filters.sort !== 'newest'].filter(Boolean).length

  // Starts with 'posts' so it refreshes whenever posts change.
  const { data: years = [] } = useQuery({ queryKey: ['posts', 'years'], queryFn: listPostYears })
  // A shared link can hold a year that has no posts (any more).
  const yearOptions = filters.year && !years.includes(filters.year) ? [filters.year, ...years] : years

  function set(key: string, value: string | null) {
    // Read the live URL: the search box reports late, after other filters may have changed.
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const toolbar = (
    <div ref={toolbarRef} className="flex items-center gap-2 md:gap-3">
      <SearchBox label="Search titles" value={filters.search} onChange={(v) => set('q', v)} />
      <button
        type="button"
        className={`relative flex w-10.5 shrink-0 items-center self-stretch justify-center rounded-md border transition-colors md:hidden ${
          filtersOpen ? 'border-accent bg-accent text-white' : 'border-line/50 bg-surface text-muted'
        }`}
        aria-label={active ? `Filters, ${active} on` : 'Filters'}
        aria-expanded={filtersOpen}
        aria-controls="feed-filters"
        onClick={() => setFiltersOpen(!filtersOpen)}
      >
        <SlidersHorizontal className="size-5" aria-hidden />
        <span className="absolute -top-2 -right-2 size-6">
          <CountBadge count={active} />
        </span>
      </button>
      {/* On phones this drops down over the page, so opening it doesn't move the posts. */}
      <div
        id="feed-filters"
        className={`shrink-0 gap-3 max-md:absolute max-md:inset-x-0 max-md:top-full max-md:flex-col max-md:border-y max-md:border-line/50 max-md:bg-panel max-md:px-page max-md:py-3 max-md:shadow-lg max-md:shadow-deep/30 md:flex ${
          filtersOpen ? 'flex' : 'hidden'
        }`}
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
        <div className="grid flex-1 grid-cols-2 gap-3 md:grid-cols-[7rem_9rem]">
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
      </div>
    </div>
  )

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[1.75rem] leading-tight sm:text-5xl">What the community is watching</h1>
        {/* Phones have this button in the bottom bar. */}
        <button type="button" className="btn-primary max-md:hidden" onClick={() => openPostForm()}>
          <Plus className="size-4" aria-hidden /> New post
        </button>
      </div>

      {headerSlot && createPortal(toolbar, headerSlot)}

      <div
        role="group"
        aria-label="Genre"
        className="-mx-4 mt-2 mb-3 flex gap-2 sm:mt-4 sm:mb-6 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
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
