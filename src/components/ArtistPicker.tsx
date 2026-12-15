import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Search, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { createArtist, listArtists } from '../lib/api'
import { ACTING_PARTS, CAST_PARTS, rolesText, shownPart } from '../lib/constants'
import { errorMessage } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import type { Artist, ArtistRole, CastMember, CastPart } from '../lib/types'
import { ArtistPhoto } from './Images'

/** What a missing artist can be added as. What they did in the title is picked after that. */
const NEW_ARTIST_ROLES: ArtistRole[] = ['Actor', 'Actress', 'Director', 'Writer']

/** The name is always written next to it, so screen readers skip the photo. */
function Thumb({ artist }: { artist: Artist }) {
  return (
    <span aria-hidden className="block w-10 shrink-0 self-start overflow-hidden rounded-md [&_div_div]:text-base">
      <ArtistPhoto src={artist.photo_url} name={artist.name} />
    </span>
  )
}

/** Search the directory, tag artists, or add a missing one without leaving the post form. */
export function ArtistPicker({
  userId,
  value,
  onChange,
  namesOnly = false,
}: {
  userId: string
  value: CastMember[]
  onChange: (artists: CastMember[]) => void
  /** Leaves out what each artist does and who they play. */
  namesOnly?: boolean
}) {
  const id = useId()
  const searchBox = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()
  const [term, setTerm] = useState('')
  const [role, setRole] = useState<ArtistRole>('Actor')
  const name = term.trim()
  const search = useDebounced(name, 200)

  const { data: matches = [], isFetching } = useQuery({
    queryKey: ['artists', 'picker', search],
    queryFn: () => listArtists(search, null, 0),
    enabled: Boolean(search),
  })
  const options = matches.filter((a) => !value.some((v) => v.id === a.id)).slice(0, 6)

  // Keeps the results in sight: below a long cast they would open past the bottom of the form.
  const searching = Boolean(name)
  const found = options.length > 0
  useEffect(() => {
    if (searching) searchBox.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [searching, found])

  function add(artist: Artist) {
    onChange([...value, { ...artist, part: shownPart(artist.role), character: '' }])
    setTerm('')
    searchBox.current?.focus() // ready for the next name
  }

  const change = (artistId: string, changes: Partial<CastMember>) =>
    onChange(value.map((v) => (v.id === artistId ? { ...v, ...changes } : v)))

  const create = useMutation({
    mutationFn: () => createArtist({ name, role, photo_url: null, bio: null }, userId),
    onSuccess: (artist) => {
      queryClient.invalidateQueries({ queryKey: ['artists'] })
      add(artist)
    },
  })

  /** One artist in the cast, with what they did and who they play. */
  const item = (a: CastMember) => (
    <li key={a.id} className="flex gap-3 p-3">
      <Thumb artist={a} />
      <div className="min-w-0 flex-1">
        <div className={`flex justify-between gap-3 ${namesOnly ? 'h-full items-center' : 'items-start'}`}>
          <span className="min-w-0 font-semibold break-words">{a.name}</span>
          <button
            type="button"
            className="-my-2 -mr-2 inline-flex min-h-10 shrink-0 items-center gap-1 rounded-md px-2 text-sm text-muted hover:bg-accent/25 hover:text-ink"
            aria-label={`Remove ${a.name}`}
            onClick={() => onChange(value.filter((v) => v.id !== a.id))}
          >
            <X className="size-4" aria-hidden /> Remove
          </button>
        </div>
        {!namesOnly && (
          <div className="mt-2 grid gap-x-3 gap-y-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <label className="block text-sm text-muted">
              Role
              <select
                id={`${id}-part-${a.id}`}
                aria-label={`Role of ${a.name}`}
                className="field mt-1"
                value={a.part}
                onChange={(e) => {
                  change(a.id, { part: e.target.value as CastPart })
                  // The artist moves to the section of their new part: keep the focus on their role.
                  requestAnimationFrame(() => document.getElementById(`${id}-part-${a.id}`)?.focus())
                }}
              >
                {/* Include the artist's own role, even if it is not in the list. */}
                {[...new Set([...CAST_PARTS, shownPart(a.role), a.part])].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            {ACTING_PARTS.includes(a.part) && (
              <label className="block text-sm text-muted">
                Character (optional)
                <input
                  aria-label={`Character of ${a.name}`}
                  className="field mt-1"
                  placeholder="Who do they play?"
                  autoComplete="off"
                  maxLength={120}
                  value={a.character}
                  onChange={(e) => change(a.id, { character: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.preventDefault() // don't submit the post
                  }}
                />
              </label>
            )}
          </div>
        )}
      </div>
    </li>
  )

  // Titles list their cast by part, so the form does too. Events only name the artists.
  const groups = namesOnly
    ? [{ part: null, list: value }]
    : [...new Set([...CAST_PARTS, ...value.map((a) => a.part)])]
        .map((part) => ({ part, list: value.filter((a) => a.part === part) }))
        .filter((g) => g.list.length > 0)

  return (
    <div role="group" aria-labelledby={`${id}-title`}>
      <span id={`${id}-title`} className="label">
        Cast and Artist {value.length > 0 && <span className="font-normal text-muted">({value.length} added)</span>}
      </span>
      {value.length > 0 && (
        <div className="mb-4 overflow-hidden rounded-md border border-line/50">
          {groups.map(({ part, list }) => (
            <section
              key={part ?? 'all'}
              aria-label={part ?? undefined}
              className="border-b border-line/50 last:border-b-0"
            >
              {part && (
                <h4 className="flex items-baseline gap-2 border-b border-line/50 bg-accent/10 px-3 py-2 font-sans text-sm font-semibold tracking-normal">
                  {part} <span className="font-normal text-muted">({list.length})</span>
                </h4>
              )}
              <ul className="divide-y divide-line/50">{list.map(item)}</ul>
            </section>
          ))}
        </div>
      )}
      <label htmlFor={id} className="mb-1.5 block text-sm text-muted">
        {value.length > 0 ? 'Add another artist' : 'Add an artist'}
      </label>
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
          aria-hidden
        />
        <input
          ref={searchBox}
          id={id}
          className="field scroll-mt-28 pl-9"
          placeholder="Type a name"
          autoComplete="off"
          maxLength={120}
          value={term}
          onChange={(e) => {
            setTerm(e.target.value)
            create.reset()
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault() // don't submit the post
            if (search === name && options[0]) add(options[0])
          }}
        />
      </div>
      {name && (
        <div className="mt-2 rounded-md border border-line/50">
          {search === name && options.length > 0 && (
            <ul>
              {options.map((a) => (
                <li key={a.id} className="border-b border-line/50">
                  <button
                    type="button"
                    onClick={() => add(a)}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent/25"
                  >
                    <Thumb artist={a} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium break-words">{a.name}</span>
                      <span className="text-muted">{rolesText(a)}</span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 font-medium">
                      <Plus className="size-4" aria-hidden /> Add
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2 p-3 text-sm">
            <span className="min-w-0 flex-1 basis-40 break-words text-muted">
              {isFetching ? 'Searching…' : `Not listed? Add “${name}” as`}
            </span>
            <select
              aria-label="Role for the new artist"
              className="field w-auto"
              value={role}
              onChange={(e) => {
                setRole(e.target.value as ArtistRole)
                create.reset()
              }}
            >
              {NEW_ARTIST_ROLES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <button type="button" className="btn-outline" disabled={create.isPending} onClick={() => create.mutate()}>
              <Plus className="size-4" aria-hidden /> Add artist
            </button>
            {create.isError && (
              <p role="alert" className="basis-full font-medium">
                {errorMessage(create.error, `${name} is already listed as ${role}, or waiting for approval.`)}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
