import { useInfiniteQuery, type QueryKey } from '@tanstack/react-query'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { PAGE_SIZE } from './constants'

/** "Load more" pagination over any fetcher that returns PAGE_SIZE rows per page. */
export function usePaged<T extends { id: string }>(queryKey: QueryKey, fetchPage: (page: number) => Promise<T[]>) {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, _all, page) => (last.length === PAGE_SIZE ? page + 1 : undefined),
  })
  // Rows can shift between pages if something is posted while browsing.
  const items = [...new Map(query.data?.pages.flat().map((item) => [item.id, item])).values()]
  return { ...query, items }
}

export function useDebounced<T>(value: T, ms = 300) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
  )
}

export function useTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} · THSeries` : 'THSeries'
  }, [title])
}

/** For menus: closes on Escape (returning focus to the button) or a press outside. Put the ref around both. */
export function useDismiss<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null)
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) latest.current()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      latest.current()
      ref.current?.querySelector('button')?.focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return ref
}
