import { useCallback, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { Company } from '@/types'
import { useData } from '@/store/DataContext'
import { useAuth } from '@/store/AuthContext'
import { useToast } from '@/store/ToastContext'
import { companyScope } from '@/lib/scope'

/** The company the signed-in user is working in, with its branches, departments and designations. */
export function useCompany() {
  const { db } = useData()
  const { user } = useAuth()
  const company = db.companies.find((c) => c.id === user?.companyId) ?? db.companies[0]
  const scope = useMemo(() => companyScope(db, company.id), [db, company.id])
  return { company, ...scope }
}

/** Change the company the signed-in user is working in. */
export function useSwitchCompany() {
  const { mutate } = useData()
  const { user } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  return useCallback(
    (target: Company) => {
      if (!user) return
      mutate(
        (draft) => { const u = draft.users.find((x) => x.id === user.id); if (u) u.companyId = target.id },
        { action: 'Updated', entity: 'users', detail: `${user.username} switched to ${target.name}`, companyId: target.id },
      )
      // Filters and open records belong to the company being left.
      const keep = new URLSearchParams(search).get('id') === target.id ? search : ''
      navigate({ pathname, search: keep }, { replace: true, state: null })
      toast.success(`Now working in ${target.name}.`)
    },
    [mutate, user, toast, navigate, pathname, search],
  )
}
