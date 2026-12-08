import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Access, Role, User } from '@/types'
import { useData } from '@/store/DataContext'
import { readSession, writeSession } from '@/lib/storage'
import { uid } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { readAccount, signIn, type Account } from '@/lib/supabaseAuth'

interface AuthValue {
  user: User | null
  role: Role | null
  /** False while a saved sign-in is still being checked with the server. */
  ready: boolean
  login: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>
  logout: () => void
  accessFor: (group: string) => Access
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const { db, mutate, setActor } = useData()
  const [userId, setUserId] = useState<string | null>(() => readSession())

  const user = useMemo(() => db.users.find((u) => u.id === userId && u.status === 'Active') ?? null, [db.users, userId])
  const role = useMemo(() => db.roles.find((r) => r.id === user?.roleId) ?? null, [db.roles, user])

  useEffect(() => {
    setActor(user?.name ?? 'System')
  }, [user, setActor])

  const [ready, setReady] = useState(!supabase)

  /** The screens still read users from browser data, so a server account gets a matching entry there. */
  const mirror = useCallback(
    (account: Account) => {
      mutate((draft) => {
        const known = draft.users.find((u) => u.id === account.id)
        const details = { username: account.email, name: account.name, email: account.email, status: 'Active' as const, roleId: draft.roles[0].id }
        if (known) Object.assign(known, details)
        else draft.users.push({ id: account.id, password: '', companyId: draft.companies[0].id, ...details })
      })
    },
    [mutate],
  )

  const start = useCallback(
    (id: string, name: string, username: string) => {
      writeSession(id)
      setUserId(id)
      setActor(name)
      mutate((draft) => {
        draft.activity.unshift({ id: uid('act'), at: new Date().toISOString(), user: name, action: 'Login', entity: 'session', detail: `${username} signed in` })
      })
    },
    [mutate, setActor],
  )

  const login = useCallback<AuthValue['login']>(
    async (username, password) => {
      if (supabase) {
        const result = await signIn(supabase, username, password)
        if (!result.ok) return result
        mirror(result.account)
        start(result.account.id, result.account.name, result.account.email)
        return { ok: true }
      }
      const found = db.users.find((u) => u.username.toLowerCase() === username.trim().toLowerCase())
      // Entries mirrored from the server have no password here and cannot be used.
      if (!found || !found.password || found.password !== password) return { ok: false, error: 'Invalid username or password.' }
      if (found.status !== 'Active') return { ok: false, error: 'This account is disabled. Contact an administrator.' }
      start(found.id, found.name, found.username)
      return { ok: true }
    },
    [db.users, mirror, start],
  )

  // A saved sign-in counts only if the server still accepts it.
  useEffect(() => {
    if (!supabase) return
    const client = supabase
    const end = () => {
      writeSession(null)
      setUserId(null)
    }
    void (async () => {
      const { data } = await client.auth.getSession()
      const result = data.session ? await readAccount(client, data.session.user.id) : null
      if (result?.ok) {
        mirror(result.account)
        writeSession(result.account.id)
        setUserId(result.account.id)
      } else end()
      setReady(true)
    })()
    const { data } = client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') end()
    })
    return () => data.subscription.unsubscribe()
  }, [mirror])

  const logout = useCallback(() => {
    if (user) {
      mutate((draft) => {
        draft.activity.unshift({ id: uid('act'), at: new Date().toISOString(), user: user.name, action: 'Logout', entity: 'session', detail: `${user.username} signed out` })
      })
    }
    writeSession(null)
    setUserId(null)
    void supabase?.auth.signOut({ scope: 'local' })
  }, [mutate, user])

  const accessFor = useCallback((group: string): Access => role?.access[group] ?? 'none', [role])

  const value = useMemo(() => ({ user: ready ? user : null, role, ready, login, logout, accessFor }), [user, role, ready, login, logout, accessFor])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside an AuthProvider')
  return ctx
}
