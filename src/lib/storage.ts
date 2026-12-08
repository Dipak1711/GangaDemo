import type { Database } from '@/types'
import { createSeedDatabase, DB_VERSION } from '@/lib/seed'
import { ensureDepartments, upgradeDepartments } from '@/lib/departments'
import { blankCompany } from '@/lib/company'
import { CODE_FORMATS, formatCode } from '@/lib/codeGenerator'

export const STORAGE_KEY = 'ganga_erp_db'
export const SESSION_KEY = 'ganga_erp_session'

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage
  } catch {
    return null
  }
}

export function saveDatabase(db: Database): void {
  const store = storage()
  if (!store) return
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(db))
  } catch (error) {
    console.error('[ganga] Failed to persist data', error)
  }
}

/**
 * The sample branches (BR01–BR04) gained descriptions, contacts and full
 * addresses. Saved copies get only the fields they don't have yet, and only
 * while their address is still the sample one, so user edits are never replaced.
 */
function fillSampleBranchDetails(db: Database, seed: Database): void {
  for (const branch of db.branches ?? []) {
    const sample = seed.branches.find((b) => b.id === branch.id)
    if (!sample || 'country' in branch || branch.address !== sample.address) continue
    for (const [key, value] of Object.entries(sample)) {
      if (!(key in branch)) (branch as unknown as Record<string, unknown>)[key] = value
    }
  }
}

type Loose = Record<string, any>

/**
 * Data saved when there was one company profile (`company`) plus a basic list of
 * `organizations`. The profile becomes the first company and keeps every branch;
 * the other organisations become companies of their own.
 */
function upgradeSingleCompany(saved: Loose): Loose {
  if (saved.companies || !saved.company) return saved
  const { company, organizations = [], ...rest } = saved
  const { financialYearStart, ...profile } = company as Loose
  const main = (organizations as Loose[]).find((o) => o.name === profile.name) ?? organizations[0]
  const mainId: string = main?.id ?? 'org1'
  const companies = [
    blankCompany({ ...(profile as { name: string }), id: mainId, code: formatCode(1, CODE_FORMATS.company) }),
    ...(organizations as Loose[])
      .filter((o) => o !== main)
      .map((o, i) => blankCompany({ id: o.id, code: formatCode(i + 2, CODE_FORMATS.company), name: o.name, gstin: o.gstin ?? '', city: o.city ?? '', state: o.state ?? '' })),
  ]
  const toUser = ({ orgId, ...user }: Loose) => ({ ...user, companyId: companies.some((c) => c.id === orgId) ? orgId : mainId })
  const toBranch = (branch: Loose) => ({ ...branch, companyId: branch.companyId ?? mainId })
  return {
    ...rest,
    companies,
    financialYearStart,
    users: rest.users?.map(toUser),
    branches: rest.branches?.map(toBranch),
    trash: rest.trash?.map((entry: Loose) => {
      if (entry.collection === 'users') return { ...entry, record: toUser(entry.record) }
      if (entry.collection === 'branches') return { ...entry, companyId: mainId, record: toBranch(entry.record) }
      if (entry.collection === 'departments' || entry.collection === 'designations') return { ...entry, companyId: mainId }
      return entry
    }),
  }
}

/** Employee posts, tasks and documents of the newer screens point at departments too. */
function relinkModuleData(moved: Map<string, string>): void {
  const store = storage()
  const raw = store?.getItem('ganga_erp_m1')
  if (!store || !raw || !moved.size) return
  try {
    const data = JSON.parse(raw) as { tables: Record<string, Array<{ department_id?: string }>> }
    for (const rows of Object.values(data.tables)) {
      for (const row of rows) if (row.department_id) row.department_id = moved.get(row.department_id) ?? row.department_id
    }
    store.setItem('ganga_erp_m1', JSON.stringify(data))
  } catch (error) {
    console.warn('[ganga] Could not move department links', error)
  }
}

/** Fill any collection missing from an older / partial payload with seed defaults; unknown ones are dropped. */
export function mergeWithDefaults(saved: Partial<Database>): Database {
  const parsed = upgradeSingleCompany(saved as Loose) as Partial<Database>
  const seed = createSeedDatabase()
  const merged = { ...seed } as Record<string, unknown>
  for (const key of Object.keys(seed) as Array<keyof Database>) {
    const value = parsed[key]
    if (value === undefined || value === null) continue
    if (Array.isArray(seed[key])) {
      if (Array.isArray(value)) merged[key] = value
    } else if (typeof seed[key] === 'object') {
      merged[key] = { ...(seed[key] as object), ...(value as object) }
    } else {
      merged[key] = value
    }
  }
  const out = merged as unknown as Database
  out.version = DB_VERSION
  // The app always needs a company to work in.
  if (out.companies.length === 0) out.companies = seed.companies
  // Recycle-bin entries of modules that no longer exist could never be restored.
  out.trash = out.trash.filter((entry) => Array.isArray(merged[entry.collection]))
  fillSampleBranchDetails(out, seed)
  // Data saved before departments became one A–K list per company.
  relinkModuleData(upgradeDepartments(out))
  ensureDepartments(out)
  return out
}

export function loadDatabase(): Database {
  const store = storage()
  if (!store) return createSeedDatabase()
  let raw: string | null = null
  try {
    raw = store.getItem(STORAGE_KEY)
  } catch {
    raw = null
  }
  if (!raw) {
    const seed = createSeedDatabase()
    saveDatabase(seed)
    return seed
  }
  try {
    const parsed = JSON.parse(raw) as Partial<Database>
    if (!parsed || typeof parsed !== 'object') throw new Error('Invalid payload')
    if (parsed.version !== DB_VERSION) {
      const seed = createSeedDatabase()
      saveDatabase(seed)
      return seed
    }
    return mergeWithDefaults(parsed)
  } catch (error) {
    console.warn('[ganga] Corrupt stored data detected, recreating defaults.', error)
    const seed = createSeedDatabase()
    saveDatabase(seed)
    return seed
  }
}

export function resetDatabase(): Database {
  const seed = createSeedDatabase()
  saveDatabase(seed)
  return seed
}

export function cloneDatabase(db: Database): Database {
  if (typeof structuredClone === 'function') return structuredClone(db)
  return JSON.parse(JSON.stringify(db)) as Database
}

export function readSession(): string | null {
  try {
    return storage()?.getItem(SESSION_KEY) ?? null
  } catch {
    return null
  }
}
export function writeSession(userId: string | null): void {
  try {
    const store = storage()
    if (!store) return
    if (userId) store.setItem(SESSION_KEY, userId)
    else store.removeItem(SESSION_KEY)
  } catch {
    /* session just won't persist */
  }
}
