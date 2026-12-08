/** The new screens inside the demo, using the demo's own login, roles and companies. */
import { useEffect, useMemo } from 'react'
import { Outlet } from 'react-router-dom'
import { SessionContext, type Session } from '@/erp/session'
import { onChange } from '@/erp/db'
import { useAuth } from '@/store/AuthContext'
import { useData } from '@/store/DataContext'
import { useCompany } from '@/hooks/useCompany'
import { ResourcePage } from '@/erp/resource'
import { RESOURCES } from '@/erp/resources'
import { SALES_RESOURCES } from '@/erp/sales'
import { label } from '@/erp/ui'

export function DemoSession() {
  const { user, logout } = useAuth()
  const { db, mutate } = useData()
  const { company } = useCompany()

  // Changes made on these screens also appear in the demo's Activity Log.
  useEffect(() => {
    onChange((action, table, row) => {
      if (table === 'notifications') return
      mutate(() => undefined, { action, entity: label(table).toLowerCase(), detail: String(row.name ?? row.title ?? row.code ?? row.first_name ?? ''), companyId: row.company_id ?? undefined })
    })
    return () => onChange(undefined)
  }, [mutate])

  const value = useMemo<Session>(() => {
    // Access is not limited in the demo: every login can use these screens.
    const can = () => true
    return {
      userId: user!.id,
      name: user!.name,
      email: user!.email,
      isAdmin: true,
      companies: db.companies,
      company,
      can,
      canAnywhere: can,
      switchCompany: async (id) => mutate((draft) => { const u = draft.users.find((x) => x.id === user!.id); if (u) u.companyId = id }),
      reload: async () => undefined,
      signOut: async () => logout(),
    }
  }, [user, db.companies, company, mutate, logout])

  return (
    <SessionContext.Provider value={value}>
      <Outlet />
    </SessionContext.Provider>
  )
}

export function Resource({ name }: { name: string }) {
  const def = [...RESOURCES, ...SALES_RESOURCES].find((r) => r.key === name)!
  return <ResourcePage key={name} def={def} />
}
