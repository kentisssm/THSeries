import { ImagePlus, Upload, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { IMAGE_TYPES, MAX_IMAGE_BYTES, type ImageValue } from '../lib/api'

/** Paste a link, or also upload a file unless `linkOnly` is set. Files are only uploaded when the form is saved. */
export function ImageField({
  label,
  value,
  onChange,
  linkOnly = false,
  showPreview = true,
}: {
  label: string
  value: ImageValue
  onChange: (value: ImageValue) => void
  linkOnly?: boolean
  /** Off when the form shows the image larger itself. The link is still checked. */
  showPreview?: boolean
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [broken, setBroken] = useState<string | null>(null)

  useEffect(() => {
    if (!value.file) return setPreview(/^https?:\/\/\S+$/i.test(value.url) ? value.url : null)
    const url = URL.createObjectURL(value.file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [value.file, value.url])

  function pick(file: File | undefined) {
    if (!file) return
    if (!(file.type in IMAGE_TYPES)) return setError('Choose a JPG, PNG, WebP or GIF image.')
    if (file.size > MAX_IMAGE_BYTES) return setError('That image is over 5 MB. Choose a smaller one.')
    setError(null)
    onChange({ url: '', file })
  }

  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <div className="flex items-start gap-3">
        {preview && preview !== broken && (
          <img
            src={preview}
            alt=""
            onError={() => setBroken(preview)}
            className={showPreview ? 'size-22 shrink-0 rounded-md bg-surface object-cover' : 'hidden'}
          />
        )}
        <div className="min-w-0 flex-1 space-y-2">
          {value.file ? (
            <div className="field flex items-center gap-2 py-0 pr-0">
              <span className="min-w-0 flex-1 truncate">{value.file.name}</span>
              <button
                type="button"
                className="btn-icon"
                aria-label="Remove image"
                onClick={() => onChange({ url: '', file: null })}
              >
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <input
              id={id}
              type="url"
              pattern="https?://.*"
              title="A link starting with http:// or https://"
              className="field"
              placeholder="Paste an image link"
              value={value.url}
              onChange={(e) => onChange({ url: e.target.value, file: null })}
            />
          )}
          {preview && preview === broken && (
            <p role="status" className="text-sm text-muted">
              No image opens from this link. Use the link of the image itself, not of the page it is on.
            </p>
          )}
          {!linkOnly && (
            <button type="button" className="btn-outline" onClick={() => input.current?.click()}>
              <Upload className="size-4" aria-hidden /> Upload image
            </button>
          )}
          {!linkOnly && (
            <input
              ref={input}
              type="file"
              hidden
              accept={Object.keys(IMAGE_TYPES).join(',')}
              onChange={(e) => {
                pick(e.target.files?.[0])
                e.target.value = '' // so the same file can be chosen again
              }}
            />
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm font-medium">
          {error}
        </p>
      )}
    </div>
  )
}

/** A poster as it will look, or a blank frame until there is one that opens. */
export function PosterPreview({ url }: { url: string }) {
  const [broken, setBroken] = useState<string | null>(null)
  const src = /^https?:\/\/\S+$/i.test(url.trim()) ? url.trim() : null
  return (
    <div className="aspect-[2/3] w-24 shrink-0 overflow-hidden rounded-lg border border-line/50 bg-surface shadow-md sm:w-28">
      {src && src !== broken ? (
        <img
          src={src}
          alt="Poster preview"
          referrerPolicy="no-referrer"
          onError={() => setBroken(src)}
          className="size-full object-cover"
        />
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-muted">
          <ImagePlus className="size-6" aria-hidden />
          Poster preview
        </div>
      )}
    </div>
  )
}
