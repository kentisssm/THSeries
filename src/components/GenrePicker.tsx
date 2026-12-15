import { useState } from 'react'
import { GENRES, GENRE_SHORT } from '../lib/constants'
import { Chip } from './ui'

const nameOf = (genre: string) => (GENRE_SHORT[genre] ? `${genre} (${GENRE_SHORT[genre]})` : genre)
/** "scifi" finds Sci-Fi. */
const plain = (text: string) => text.toLowerCase().replace(/[^a-z]/g, '')

/** Every genre as a chip, in a box of its own that scrolls, with a search to get to one quickly. */
export function GenrePicker({
  value,
  saved,
  onChange,
  bare = false,
}: {
  value: string[]
  /** Its heading is shown around it, so the label is only for screen readers. */
  bare?: boolean
  /** Genres already on the post. They stay on offer even if they are no longer in the list. */
  saved: string[]
  onChange: (genres: string[]) => void
}) {
  const [search, setSearch] = useState('')
  const found = [...new Set([...GENRES, ...saved])].filter((g) => plain(nameOf(g)).includes(plain(search)))

  return (
    <div role="group" aria-labelledby="post-genres">
      <span id="post-genres" className={bare ? 'sr-only' : 'label'}>
        Genres <span className="font-normal text-muted">(pick all that fit)</span>
      </span>
      <input
        type="search"
        className="field"
        aria-label="Find a genre"
        placeholder="Find a genre"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        // Enter would send the whole form.
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      />
      <div className="mt-2 flex max-h-60 flex-wrap content-start gap-2 overflow-y-auto rounded-md border border-line/50 p-2">
        {found.map((g) => (
          <Chip
            key={g}
            on={value.includes(g)}
            onClick={() => onChange(value.includes(g) ? value.filter((x) => x !== g) : [...value, g])}
          >
            {nameOf(g)}
          </Chip>
        ))}
        {!found.length && <p className="text-sm text-muted">No genre by that name.</p>}
      </div>
      <p className="mt-2 text-sm">
        <span className="text-muted">Picked: </span>
        {value.length ? value.join(', ') : 'none yet'}
      </p>
    </div>
  )
}
