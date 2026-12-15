import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { watchTables } from '../lib/api'

/** What to load again when a table changes. Keys match by prefix, and only what is on screen refetches. */
const AFFECTED: Record<string, string[]> = {
  posts: ['posts', 'approvals'],
  ratings: ['posts', 'my-rating'],
  comments: ['posts'],
  artists: ['artists', 'posts', 'approvals'],
  profiles: ['profile', 'posts', 'comments', 'admin'],
}

/** Keeps every open page in step with what other people do. */
export function LiveUpdates() {
  const queryClient = useQueryClient()
  const { user, adminRole } = useAuth()
  const userId = user?.id
  const isSuper = adminRole === 'super_admin'

  // Feedback and requests reach only the super admin. Watched here once: a second channel of the same name
  // would be handed this one, and adding to it after it has joined throws, which took down the admin page.
  useEffect(() => {
    if (!isSuper) return
    return watchTables('feedback', ['feedback'], () => queryClient.invalidateQueries({ queryKey: ['feedback'] }))
  }, [queryClient, isSuper])

  // Change requests are private: the database only sends members their own, and admins all of them.
  useEffect(() => {
    if (!userId) return
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['edits'] })
    // Separate, because one missing table would stop the other too.
    const stopPosts = watchTables('edits', ['post_edits'], refresh)
    const stopArtists = watchTables('artist-edits', ['artist_edits'], refresh)
    return () => {
      stopPosts()
      stopArtists()
    }
  }, [queryClient, userId])

  // On its own, because a missing table would stop the others: it needs the events step of supabase/setup.sql.
  useEffect(
    () =>
      watchTables('events', ['events'], () => {
        queryClient.invalidateQueries({ queryKey: ['events'] })
        queryClient.invalidateQueries({ queryKey: ['approvals'] })
      }),
    [queryClient],
  )

  // Likewise: it needs the weekly_schedule step of supabase/setup.sql.
  useEffect(
    () =>
      watchTables('schedule', ['weekly_schedule'], () =>
        queryClient.invalidateQueries({ queryKey: ['posts', 'schedule'] }),
      ),
    [queryClient],
  )

  useEffect(() => {
    const waiting = new Set<string>()
    let everything = false
    let timer: number | undefined

    const stop = watchTables('site', Object.keys(AFFECTED), (table) => {
      if (table) AFFECTED[table].forEach((key) => waiting.add(key))
      else everything = true
      // A burst of changes becomes one refresh.
      timer ??= window.setTimeout(() => {
        timer = undefined
        if (everything) queryClient.invalidateQueries()
        else waiting.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }))
        everything = false
        waiting.clear()
      }, 500)
    })
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [queryClient])
  return null
}
