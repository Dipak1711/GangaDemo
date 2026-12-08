import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { client, list, update, type Row } from '@/erp/db'

export interface Session {
  userId: string
  name: string
  email: string
  isAdmin: boolean
  companies: Row[]
  company: Row | undefined
  /** Whether the permission is held in the current company. Display only; the database decides. */
  can: (permission: string) => boolean
  /** Held in any company, for records shared by all of them. */
  canAnywhere: (permission: string) => boolean
  switchCompany: (id: string) => Promise<void>
  reload: () => Promise<void>
  signOut: () => Promise<void>
}

type State =
  | { status: 'loading' }
  | { status: 'signedOut'; message?: string }
  | { status: 'recovery' }
  | { status: 'ready'; userId: string; profile: Row; isAdmin: boolean; companies: Row[]; grants: Row[] }

export const SessionContext = createContext<Session | null>(null)

export function useSession(): Session {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession outside SessionProvider')
  return ctx
}

async function loadFor(userId: string): Promise<State> {
  const [profiles, admins, companies, assignments, rolePermissions] = await Promise.all([
    list('user_profiles', { id: userId }),
    list('system_admins', { user_id: userId }),
    list('companies', {}, 'code'),
    list('user_role_assignments', { user_id: userId, revoked_at: null }),
    list('role_permissions'),
  ])
  const profile = profiles[0]
  if (!profile || profile.status !== 'active') return { status: 'signedOut', message: 'This account is disabled. Contact an administrator.' }
  const today = new Date().toISOString().slice(0, 10)
  const grants = assignments
    .filter((a) => a.valid_from <= today && (!a.valid_to || a.valid_to >= today))
    .flatMap((a) => rolePermissions.filter((p) => p.role_id === a.role_id).map((p) => ({ company_id: a.company_id, key: p.permission_key })))
  return { status: 'ready', userId, profile, isAdmin: admins.length > 0, companies: companies.filter((c) => !c.archived_at), grants }
}

export function SessionProvider({ children, fallback }: { children: ReactNode; fallback: (state: { status: string; message?: string }, done: () => void) => ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' })

  const refresh = useCallback(async () => {
    try {
      const { data } = await client().auth.getSession()
      if (!data.session) return setState({ status: 'signedOut' })
      const next = await loadFor(data.session.user.id)
      if (next.status === 'signedOut') await client().auth.signOut({ scope: 'local' })
      setState((current) => (current.status === 'recovery' ? current : next))
    } catch (error) {
      setState({ status: 'signedOut', message: error instanceof Error ? error.message : 'Could not sign in.' })
    }
  }, [])

  useEffect(() => {
    // Calls to Supabase must not be made inside this callback, so they are deferred.
    const { data } = client().auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setState({ status: 'recovery' })
      else if (event === 'SIGNED_OUT') setState((s) => (s.status === 'signedOut' ? s : { status: 'signedOut' }))
      else if (event === 'SIGNED_IN') window.setTimeout(() => void refresh(), 0)
    })
    void refresh()
    return () => data.subscription.unsubscribe()
  }, [refresh])

  const value = useMemo<Session | null>(() => {
    if (state.status !== 'ready') return null
    const { userId, profile, isAdmin, companies, grants } = state
    const company = companies.find((c) => c.id === profile.active_company_id) ?? companies[0]
    return {
      userId,
      name: profile.display_name || profile.email,
      email: profile.email,
      isAdmin,
      companies,
      company,
      can: (key) => isAdmin || grants.some((g) => g.key === key && g.company_id === company?.id),
      canAnywhere: (key) => isAdmin || grants.some((g) => g.key === key),
      switchCompany: async (id) => {
        await update('user_profiles', { id: userId }, { active_company_id: id })
        await refresh()
      },
      reload: refresh,
      signOut: async () => {
        await client().auth.signOut({ scope: 'local' })
        setState({ status: 'signedOut' })
      },
    }
  }, [state, refresh])

  if (!value) return <>{fallback(state, () => { setState({ status: 'loading' }); void refresh() })}</>
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}
