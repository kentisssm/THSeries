import { useInfiniteQuery, type QueryKey } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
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

export function useTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} · THSeries` : 'THSeries'
  }, [title])
}
