/**
 * Main departments and their sub-departments (departments.parent_id).
 * Used by Company Profile → Department, Management → Organisation and Responsibilities, so all three show the same tree.
 */
export interface DeptLike { id: string; code?: string | null; name: string; parent_id?: string | null }

/** The eleven standard departments and their letters; a main department picked from this list gets its letter. */
export const STANDARD_DEPARTMENTS: Array<[string, string]> = [
  ['A', 'Management & Administration'], ['B', 'Sales & Marketing'], ['C', 'Engineering, Design & Production'],
  ['D', 'Purchase, Supply Chain & Warehouse'], ['E', 'Finance & Accounts'], ['F', 'Legal & Compliance'], ['G', 'HR & Administration'],
  ['H', 'Assets & Maintenance'], ['I', 'IT, ERP & Digital Systems'],
  ['J', 'Business Extensions (Export, Import, Tender, Exhibition & After-Sales Service)'], ['K', 'Government Information & Compliance Centre'],
]

const byCode = (a: DeptLike, b: DeptLike) => String(a.code ?? '').localeCompare(String(b.code ?? ''), undefined, { numeric: true }) || a.name.localeCompare(b.name)

/** Main departments in code order, each followed by its sub-departments. A sub whose parent is not in the list is shown as a main one. */
export function departmentTree<T extends DeptLike>(all: T[]): Array<T & { depth: 0 | 1; parentName: string }> {
  const ids = new Set(all.map((d) => d.id))
  const isMain = (d: T) => !d.parent_id || !ids.has(d.parent_id)
  const out: Array<T & { depth: 0 | 1; parentName: string }> = []
  for (const main of all.filter(isMain).sort(byCode)) {
    out.push({ ...main, depth: 0, parentName: '' })
    for (const sub of all.filter((d) => d.parent_id === main.id).sort(byCode)) out.push({ ...sub, depth: 1, parentName: main.name })
  }
  return out
}

/** "A · Management & Administration" */
export const deptName = (d: DeptLike) => [d.code, d.name].filter(Boolean).join(' · ')

/** The department and, for a sub-department, its main department. */
export function deptPath(all: DeptLike[], id: string | null | undefined): { main: DeptLike | undefined; sub: DeptLike | undefined } {
  const d = all.find((x) => x.id === id)
  if (!d) return { main: undefined, sub: undefined }
  const parent = d.parent_id ? all.find((x) => x.id === d.parent_id) : undefined
  return parent ? { main: parent, sub: d } : { main: d, sub: undefined }
}

/** True when the department is the chosen main department or one of its sub-departments. */
export const inDepartment = (all: DeptLike[], id: string | null | undefined, chosen: string) => {
  if (!chosen) return true
  const d = all.find((x) => x.id === id)
  return Boolean(d) && (d!.id === chosen || d!.parent_id === chosen)
}

/** Next free code for a new main department: its standard letter if free, otherwise the next unused letter. */
export function mainCodeFor(name: string, taken: string[]): string {
  const used = new Set(taken.map((c) => c.toUpperCase()))
  const standard = STANDARD_DEPARTMENTS.find(([, n]) => n.toLowerCase() === name.trim().toLowerCase())?.[0]
  if (standard && !used.has(standard)) return standard
  for (let i = 0; i < 26; i++) { const c = String.fromCharCode(65 + i); if (!used.has(c)) return c }
  return ''
}

/** Next code for a sub-department of `parentCode`: A.1, A.2, … skipping codes already used. */
export function subCodeFor(parentCode: string, taken: string[]): string {
  if (!parentCode) return ''
  const used = new Set(taken.map((c) => c.toUpperCase()))
  let n = 1
  while (used.has(`${parentCode}.${n}`.toUpperCase())) n += 1
  return `${parentCode}.${n}`
}
