import type { Database } from '@/types'

type Check = { label: string; test: (db: Database, id: string) => boolean }

/** Which records still point at a record, keyed by collection. */
const CHECKS: Record<string, Check[]> = {
  branches: [{ label: 'departments or designations', test: (db, id) => db.departments.some((d) => d.branchId === id) || db.designations.some((d) => d.branchId === id) }],
  departments: [{ label: 'designations', test: (db, id) => db.designations.some((d) => d.departmentId === id) }],
  roles: [{ label: 'users', test: (db, id) => db.users.some((u) => u.roleId === id) }],
  organizations: [{ label: 'users', test: (db, id) => db.users.some((u) => u.orgId === id) }],
}

/** A human reason the record cannot be deleted, or null when it is free to go. */
export function inUse(db: Database, collection: string, id: string): string | null {
  for (const check of CHECKS[collection] ?? []) {
    if (check.test(db, id)) return `It is still used by ${check.label}.`
  }
  return null
}
