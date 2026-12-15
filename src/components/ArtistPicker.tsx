import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Search, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { createArtist, listArtists } from '../lib/api'
import { ACTING_PARTS, CAST_PARTS, rolesText, shownPart } from '../lib/constants'
import { errorMessage } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import type { Artist, ArtistRole, CastMember, CastPart } from '../lib/types'
import { ArtistPhoto } from './Images'

/** What a missing artist can be added as. What they did in the title comes from the part they are added under. */
const NEW_ARTIST_ROLES: ArtistRole[] = ['Actor', 'Actress', 'Director', 'Writer']

/** The name is always written next to it, so screen readers skip the photo. */
function Thumb({ artist }: { artist: Artist }) {
  return (
    <span aria-hidden className="block w-10 shrink-0 self-start overflow-hidden rounded-md [&_div_div]:text-base">
      <ArtistPhoto src={artist.photo_url} name={artist.name} />
    </span>
  )
}

/** Search the directory, tag artists, or add a missing one without leaving the form. */
export function ArtistPicker({
  userId,
  value,
  onChange,
  namesOnly = false,
  bare = false,
}: {
  userId: string
  value: CastMember[]
  onChange: (artists: CastMember[]) => void
  /** Leaves out what each artist does and who they play. */
  namesOnly?: boolean
  /** Its heading is shown around it, so the title is only for screen readers. */
  bare?: boolean
}) {
  const id = useId()
  // The parts this title has. Starts with the ones its cast already fills, or Main Role for a new one.
  const [chosen, setChosen] = useState<CastPart[]>(() => {
    const filled = new Set(value.map((a) => a.part))
    return filled.size ? [...filled] : ['Main Role']
  })
  // Every part on offer, with any odd one a saved cast has (such as Creator).
  const allParts = [...new Set([...CAST_PARTS, ...value.map((a) => a.part)])]
  const shown = allParts.filter((p) => chosen.includes(p) || value.some((a) => a.part === p))

  const change = (artistId: string, changes: Partial<CastMember>) =>
    onChange(value.map((v) => (v.id === artistId ? { ...v, ...changes } : v)))
  const remove = (artistId: string) => onChange(value.filter((v) => v.id !== artistId))
  const add = (artist: Artist, part: CastPart) => onChange([...value, { ...artist, part, character: '' }])

  /** One artist, with who they play when the part has a character. */
  const item = (a: CastMember) => (
    <li key={a.id} className="flex gap-3 p-3">
      <Thumb artist={a} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 flex-1 basis-40 font-semibold break-words">{a.name}</span>
        {!namesOnly && ACTING_PARTS.includes(a.part) && (
          <label className="flex min-w-0 flex-1 basis-48 items-center gap-2 text-sm text-muted">
            as
            <input
              aria-label={`Character of ${a.name}`}
              className="field"
              placeholder="Character (optional)"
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
        <button
          type="button"
          className="-my-2 -mr-2 inline-flex min-h-10 shrink-0 items-center gap-1 rounded-md px-2 text-sm text-muted hover:bg-accent/25 hover:text-ink"
          aria-label={`Remove ${a.name}`}
          onClick={() => remove(a.id)}
        >
          <X className="size-4" aria-hidden /> Remove
        </button>
      </div>
    </li>
  )

  if (namesOnly) {
    return (
      <div role="group" aria-labelledby={`${id}-title`}>
        <span id={`${id}-title`} className={bare ? 'sr-only' : 'label'}>
          Cast and Artist {value.length > 0 && <span className="font-normal text-muted">({value.length} added)</span>}
        </span>
        {value.length > 0 && (
          <ul className="mb-4 divide-y divide-line/50 overflow-hidden rounded-md border border-line/50">
            {value.map(item)}
          </ul>
        )}
        <AddArtist
          userId={userId}
          taken={value}
          label={value.length ? 'Add another artist' : 'Add an artist'}
          onAdd={(a) => add(a, shownPart(a.role))}
        />
      </div>
    )
  }

  return (
    <div role="group" aria-labelledby={`${id}-title`}>
      <span id={`${id}-title`} className={bare ? 'sr-only' : 'label'}>
        Cast and Artist {value.length > 0 && <span className="font-normal text-muted">({value.length} added)</span>}
      </span>
      <fieldset className="mb-4">
        <legend className="mb-1.5 text-sm text-muted">Choose the applicable parts</legend>
        <div className="flex flex-wrap gap-2">
          {allParts.map((p) => {
            const count = value.filter((a) => a.part === p).length
            const on = shown.includes(p)
            return (
              <label
                key={p}
                title={count ? 'Remove its artists first' : undefined}
                className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors ${
                  on ? 'border-sky bg-accent/15 text-ink' : 'border-line/50 text-muted hover:border-sky hover:text-ink'
                } ${count ? 'cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  checked={on}
                  // A part with artists stays until they are removed, so nobody is dropped by accident.
                  disabled={count > 0}
                  onChange={(e) =>
                    setChosen((list) => (e.target.checked ? [...list, p] : list.filter((x) => x !== p)))
                  }
                />
                {p}
                {count > 0 && <span className="text-muted">({count})</span>}
              </label>
            )
          })}
        </div>
      </fieldset>
      {shown.length === 0 && <p className="text-sm text-muted">Choose a part above to add its artists.</p>}
      <div className="space-y-4">
        {shown.map((part) => {
          const list = value.filter((a) => a.part === part)
          return (
            <section key={part} aria-label={part} className="overflow-hidden rounded-md border border-line/50">
              <h4 className="flex items-baseline gap-2 border-b border-line/50 bg-accent/10 px-3 py-2 font-sans text-sm font-semibold tracking-normal">
                {part} {list.length > 0 && <span className="font-normal text-muted">({list.length})</span>}
              </h4>
              {list.length > 0 && <ul className="divide-y divide-line/50 border-b border-line/50">{list.map(item)}</ul>}
              <div className="p-3">
                <AddArtist
                  userId={userId}
                  taken={value}
                  label={list.length ? 'Add another artist' : 'Add an artist'}
                  newRole={part === 'Director' || part === 'Writer' ? part : 'Actor'}
                  onAdd={(a) => add(a, part)}
                />
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

/** A search box that finds an approved artist, or adds a missing one, and hands them over. */
function AddArtist({
  userId,
  taken,
  label,
  newRole = 'Actor',
  onAdd,
}: {
  userId: string
  /** Already in the cast, so left out of the results. */
  taken: CastMember[]
  label: string
  /** What a missing artist is added as, until changed. */
  newRole?: ArtistRole
  onAdd: (artist: Artist) => void
}) {
  const id = useId()
  const searchBox = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()
  const [term, setTerm] = useState('')
  const [role, setRole] = useState<ArtistRole>(newRole)
  const name = term.trim()
  const search = useDebounced(name, 200)

  const { data: matches = [], isFetching } = useQuery({
    queryKey: ['artists', 'picker', search],
    queryFn: () => listArtists(search, null, 0),
    enabled: Boolean(search),
  })
  const options = matches.filter((a) => !taken.some((v) => v.id === a.id)).slice(0, 6)

  // Keeps the results in sight: below a long cast they would open past the bottom of the form.
  const searching = Boolean(name)
  const found = options.length > 0
  useEffect(() => {
    if (searching) searchBox.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [searching, found])

  function add(artist: Artist) {
    onAdd(artist)
    setTerm('')
    searchBox.current?.focus() // ready for the next name
  }

  const create = useMutation({
    mutationFn: () => createArtist({ name, role, photo_url: null, bio: null }, userId),
    onSuccess: (artist) => {
      queryClient.invalidateQueries({ queryKey: ['artists'] })
      add(artist)
    },
  })

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 flex items-center gap-1 text-sm text-muted">
        <Plus className="size-4" aria-hidden /> {label}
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
