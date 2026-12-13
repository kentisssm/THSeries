import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import { createArtist, listArtists } from '../lib/api'
import { ARTIST_ROLES } from '../lib/constants'
import { errorMessage } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import type { Artist, ArtistRole } from '../lib/types'

/** Search the directory, tag artists, or add a missing one without leaving the post form. */
export function ArtistPicker({
  userId,
  value,
  onChange,
}: {
  userId: string
  value: Artist[]
  onChange: (artists: Artist[]) => void
}) {
  const id = useId()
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

  function add(artist: Artist) {
    onChange([...value, artist])
    setTerm('')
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
      <label htmlFor={id} className="label">
        Cast and artists
      </label>
      {value.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {value.map((a) => (
            <li key={a.id} className="flex items-center rounded-full bg-coral pl-3 text-sm font-medium text-ink">
              {a.name}, {a.role.toLowerCase()}
              <button
                type="button"
                className="rounded-full p-2"
                aria-label={`Remove ${a.name}`}
                onClick={() => onChange(value.filter((v) => v.id !== a.id))}
              >
                <X className="size-4" />
              </button>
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
        <div className="mt-2 rounded-md border border-accent/60">
          {search === name && options.length > 0 && (
            <ul>
              {options.map((a) => (
                <li key={a.id} className="border-b border-accent/60">
                  <button
                    type="button"
                    onClick={() => add(a)}
                    className="flex min-h-10 w-full items-center justify-between gap-3 px-3 text-left text-sm hover:bg-accent/25"
                  >
                    <span className="truncate font-medium">{a.name}</span>
                    <span className="text-ink/70">{a.role}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2 p-3 text-sm">
            <span className="min-w-0 flex-1 basis-40 break-words text-ink/70">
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
              {ARTIST_ROLES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <button type="button" className="btn-outline" disabled={create.isPending} onClick={() => create.mutate()}>
              <Plus className="size-4" aria-hidden /> Add artist
            </button>
            {create.isError && (
              <p role="alert" className="basis-full font-medium">
                {errorMessage(create.error, `${name} is already listed as ${role}.`)}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
