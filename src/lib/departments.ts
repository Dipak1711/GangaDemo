/** One A–K department list per company, and the move from the older per-branch departments. */
import type { Database, Department } from '@/types'

export const DEPARTMENTS: Array<[code: string, name: string]> = [
  ['A', 'Management & Administration'],
  ['B', 'Sales & Marketing'],
  ['C', 'Engineering, Design & Production'],
  ['D', 'Purchase, Supply Chain & Warehouse'],
  ['E', 'Finance & Accounts'],
  ['F', 'Legal & Compliance'],
  ['G', 'HR & Administration'],
  ['H', 'Assets & Maintenance'],
  ['I', 'IT, ERP & Digital Systems'],
  ['J', 'Business Extensions'],
  ['K', 'Government Information & Compliance Centre'],
]

// Which letter an older, free-named department belongs to. The first match wins.
const MATCH: Array<[RegExp, string]> = [
  [/export|import|tender|exhibition|after.?sales|service|extension/i, 'J'],
  [/government/i, 'K'],
  [/\bit\b|digital|erp|software/i, 'I'],
  [/asset|maintenance/i, 'H'],
  [/\bhr\b|human|personnel/i, 'G'],
  [/legal|compliance/i, 'F'],
  [/finance|account/i, 'E'],
  [/purchase|store|inventory|warehouse|supply|dispatch/i, 'D'],
  [/engineer|design|production|manufactur|quality|works/i, 'C'],
  [/sales|marketing/i, 'B'],
  [/management|admin|director/i, 'A'],
]

export function departmentsFor(companyId: string): Department[] {
  return DEPARTMENTS.map(([code, name]) => ({ id: `dep-${companyId}-${code}`, companyId, code, name, branchIds: [], documents: [] }))
}

/** Every company gets the A–K list when it has no department at all. */
export function ensureDepartments(db: Database): void {
  for (const company of db.companies) {
    if (!db.departments.some((d) => d.companyId === company.id)) db.departments.push(...departmentsFor(company.id))
  }
}

type Old = { id: string; branchId?: string; name: string; documents?: Department['documents']; companyId?: string }

/**
 * Turns per-branch departments into the company's A–K list. A name that matches
 * no letter is kept as an extra department, so nothing is lost. Returns old id → new id.
 */
export function upgradeDepartments(db: Database): Map<string, string> {
  const old = (db.departments as unknown as Old[]).filter((d) => !d.companyId)
  const moved = new Map<string, string>()
  if (!old.length) return moved

  const next = (db.departments as Department[]).filter((d) => d.companyId)
  for (const company of db.companies) if (!next.some((d) => d.companyId === company.id)) next.push(...departmentsFor(company.id))
  const claimed = new Set<Department>()

  for (const record of old) {
    const branch = db.branches.find((b) => b.id === record.branchId)
    const companyId = branch?.companyId ?? db.companies[0].id
    const code = MATCH.find(([pattern]) => pattern.test(record.name))?.[1]
    let target = code ? next.find((d) => d.companyId === companyId && d.code === code) : undefined
    if (!target) {
      target = { id: record.id, companyId, code: '', name: record.name, branchIds: [], documents: [] }
      next.push(target)
    }
    // The first old department of a letter keeps its id, so most links stay as they are.
    if (!claimed.has(target)) {
      claimed.add(target)
      target.id = record.id
    }
    moved.set(record.id, target.id)
    if (record.branchId && !target.branchIds.includes(record.branchId)) target.branchIds.push(record.branchId)
    target.documents = [...(target.documents ?? []), ...(record.documents ?? [])]
  }

  db.departments = next
  const relink = (r: { departmentId?: string }) => {
    if (r.departmentId) r.departmentId = moved.get(r.departmentId) ?? r.departmentId
  }
  db.designations.forEach(relink)
  // Deleted records waiting in the recycle bin follow the same move.
  db.trash = db.trash.filter((t) => t.collection !== 'departments')
  db.trash.filter((t) => t.collection === 'designations').forEach((t) => relink(t.record as { departmentId?: string }))
  return moved
}
