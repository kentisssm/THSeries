import type { User } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { getMyAdminRole, getMyModeration, getProfile, watchMyModeration } from '../lib/api'
import { supabase } from '../lib/supabase'
import type { AdminRole, Moderation, Profile } from '../lib/types'
import { useToast } from './ToastContext'

interface AuthState {
  user: User | null
  profile: Profile | null
  /** True until we know whether there is a saved session. */
  loading: boolean
  /** null for ordinary members. Only decides what to show: the database enforces access. */
  adminRole: AdminRole | null
  roleLoading: boolean
  moderation: Moderation | null
}

const AuthContext = createContext<AuthState>({
  user: null,
  profile: null,
  loading: true,
  adminRole: null,
  roleLoading: false,
  moderation: null,
})
export const useAuth = () => useContext(AuthContext)

export function AuthProvider({ children }: { children: ReactNode }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const userId = user?.id

  useEffect(() => {
    // Fires once straight away with the saved session, then on every change.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      setLoading(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const { data: profile } = useQuery({
    queryKey: ['profile', userId],
    queryFn: () => getProfile(userId!),
    enabled: Boolean(userId),
  })
  const role = useQuery({
    queryKey: ['admin-role', userId],
    queryFn: getMyAdminRole,
    enabled: Boolean(userId),
  })
  const { data: moderation } = useQuery({
    queryKey: ['moderation', userId],
    queryFn: () => getMyModeration(userId!),
    enabled: Boolean(userId),
  })

  // A lock or ban reaches pages that are already open.
  useEffect(() => {
    if (!userId) return
    return watchMyModeration(userId, () => queryClient.invalidateQueries({ queryKey: ['moderation', userId] }))
  }, [userId, queryClient])

  const banned = Boolean(user && moderation?.banned)
  useEffect(() => {
    if (!banned) return
    toast('This account has been banned.', 'error')
    void supabase.auth.signOut({ scope: 'local' })
  }, [banned, toast])

  return (
    <AuthContext
      value={{
        user,
        profile: (user && profile) || null,
        loading,
        adminRole: (user && role.data) || null,
        roleLoading: Boolean(user) && role.isPending,
        moderation: (user && moderation) || null,
      }}
    >
      {children}
    </AuthContext>
  )
}
