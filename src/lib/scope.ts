import type { CollectionKey, Database } from '@/types'

/**
 * Which company a piece of data belongs to. Companies, branches, departments and
 * designations are per company; everything else is common to all of them.
 */
export function companyOfRecord(db: Database, collection: CollectionKey, record: object): string | undefined {
  const r = record as { id?: string; companyId?: string; branchId?: string }
  if (collection === 'companies') return r.id
  if (collection === 'branches' || collection === 'departments') return r.companyId
  if (collection === 'designations') return db.branches.find((b) => b.id === r.branchId)?.companyId
  return undefined
}

/**
 * Whether an activity or recycle-bin entry shows while working in a company:
 * its own entries, common ones, and those of a company that no longer exists
 * (otherwise they could never be seen again).
 */
export function visibleIn(db: Database, companyId: string, entry: { companyId?: string }): boolean {
  return !entry.companyId || entry.companyId === companyId || !db.companies.some((c) => c.id === entry.companyId)
}

/** The branches, departments and designations of one company. */
export function companyScope(db: Database, companyId: string) {
  const branches = db.branches.filter((b) => b.companyId === companyId)
  const ids = new Set(branches.map((b) => b.id))
  return {
    branches,
    departments: db.departments.filter((d) => d.companyId === companyId),
    designations: db.designations.filter((d) => !d.branchId || ids.has(d.branchId)),
  }
}
