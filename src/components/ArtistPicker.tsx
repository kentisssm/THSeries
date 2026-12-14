import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import { createArtist, listArtists } from '../lib/api'
import { ACTING_PARTS, CAST_PARTS } from '../lib/constants'
import { errorMessage } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import type { Artist, ArtistRole, CastMember, CastPart } from '../lib/types'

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
  const queryClient = useQueryClient()
  const [term, setTerm] = useState('')
  const [newPart, setNewPart] = useState<CastPart>('Actor')
  // The directory has no support or guest role: those people are actors.
  const role: ArtistRole = newPart === 'Support Role' || newPart === 'Guest Role' ? 'Actor' : newPart
  const name = term.trim()
  const search = useDebounced(name, 200)

  const { data: matches = [], isFetching } = useQuery({
    queryKey: ['artists', 'picker', search],
    queryFn: () => listArtists(search, null, 0, true),
    enabled: Boolean(search),
  })
  const options = matches.filter((a) => !value.some((v) => v.id === a.id)).slice(0, 6)

  function add(artist: Artist, part: CastPart = artist.role) {
    onChange([...value, { ...artist, part, character: '' }])
    setTerm('')
  }

  const change = (artistId: string, changes: Partial<CastMember>) =>
    onChange(value.map((v) => (v.id === artistId ? { ...v, ...changes } : v)))

  const create = useMutation({
    mutationFn: () => createArtist({ name, role, photo_url: null, bio: null }, userId),
    onSuccess: (artist) => {
      queryClient.invalidateQueries({ queryKey: ['artists'] })
      add(artist, newPart)
    },
  })

  return (
    <div>
      <label htmlFor={id} className="label">
        Cast and Artist
      </label>
      {value.length > 0 && (
        <ul className="mb-2 space-y-2">
          {value.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-2 rounded-md border border-line/50 pl-3">
              <span className="min-w-0 flex-1 py-1 text-sm font-medium break-words">{a.name}</span>
              {!namesOnly && (
                <select
                  aria-label={`Role of ${a.name}`}
                  className="field my-1 w-36 shrink-0"
                  value={a.part}
                  onChange={(e) => change(a.id, { part: e.target.value as CastPart })}
                >
                  {/* Include the artist's own role, even if it is not in the list. */}
                  {[...new Set([...CAST_PARTS, a.role, a.part])].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="btn-icon"
                aria-label={`Remove ${a.name}`}
                onClick={() => onChange(value.filter((v) => v.id !== a.id))}
              >
                <X className="size-4" />
              </button>
              {!namesOnly && ACTING_PARTS.includes(a.part) && (
                <div className="basis-full pr-3 pb-2.5">
                  <input
                    aria-label={`Character of ${a.name}`}
                    className="field"
                    placeholder="Character name (optional)"
                    autoComplete="off"
                    maxLength={120}
                    value={a.character}
                    onChange={(e) => change(a.id, { character: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.preventDefault() // don't submit the post
                    }}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <input
        id={id}
        className="field"
        placeholder="Search by name, or type a new one"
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
      {name && (
        <div className="mt-2 rounded-md border border-line/50">
          {search === name && options.length > 0 && (
            <ul>
              {options.map((a) => (
                <li key={a.id} className="border-b border-line/50">
                  <button
                    type="button"
                    onClick={() => add(a)}
                    className="flex min-h-10 w-full items-center justify-between gap-3 px-3 text-left text-sm hover:bg-accent/25"
                  >
                    <span className="truncate font-medium">{a.name}</span>
                    <span className="text-muted">{a.role}</span>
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
              value={newPart}
              onChange={(e) => {
                setNewPart(e.target.value as CastPart)
                create.reset()
              }}
            >
              {CAST_PARTS.map((r) => (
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
