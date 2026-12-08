import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ActivityEntry, CollectionKey, Database } from '@/types'
import { cloneDatabase, loadDatabase, resetDatabase, saveDatabase, mergeWithDefaults } from '@/lib/storage'
import { uid } from '@/lib/utils'
import { pruneFiles } from '@/lib/fileStore'
import { clearModuleData, storedFileKeys } from '@/erp/local'
import { companyOfRecord } from '@/lib/scope'
import { ensureDepartments } from '@/lib/departments'
import { CODE_FORMATS, nextCode } from '@/lib/codeGenerator'

type Row = { id: string }
export interface Audit {
  action: ActivityEntry['action']
  entity: string
  detail: string
  companyId?: string
}

interface DataContextValue {
  db: Database
  /** Apply a change to a cloned draft, persist it, and optionally write an audit entry. */
  mutate: <T>(recipe: (draft: Database) => T, audit?: Audit) => T
  upsert: <K extends CollectionKey>(collection: K, record: Database[K][number], label: string) => void
  remove: <K extends CollectionKey>(collection: K, id: string, label: string, entity: string) => void
  /** Puts a deleted record back; returns why it could not, or null when done. */
  restore: (trashId: string) => string | null
  purge: (trashId: string) => void
  setActor: (name: string) => void
  reset: () => void
  exportJSON: () => void
  importJSON: (file: File) => Promise<{ ok: boolean; error?: string }>
}

const DataContext = createContext<DataContextValue | null>(null)

export function DataProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<Database>(() => loadDatabase())
  const dbRef = useRef(db)
  const actorRef = useRef('System')

  const apply = useCallback((next: Database) => {
    dbRef.current = next
    setDb(next)
  }, [])

  useEffect(() => {
    saveDatabase(db)
  }, [db])

  // Once per visit, drop stored files no record (or recycle-bin entry) points at any more.
  useEffect(() => {
    const keep = new Set<string>()
    const collect = (docs: unknown) => {
      if (!Array.isArray(docs)) return
      for (const d of docs as Array<{ id?: unknown; history?: unknown }>) {
        if (!d || typeof d !== 'object') continue
        if (typeof d.id === 'string') keep.add(d.id)
        // Earlier versions keep their files too.
        if (Array.isArray(d.history)) for (const h of d.history as Array<{ id?: unknown }>) if (typeof h?.id === 'string') keep.add(h.id)
      }
    }
    const collectCompany = (c: { documents?: unknown; registrations?: unknown; owners?: unknown }) => {
      collect(c.documents)
      collect(c.registrations)
      if (Array.isArray(c.owners)) c.owners.forEach((o: { documents?: unknown }) => collect(o.documents))
    }
    dbRef.current.companies.forEach(collectCompany)
    dbRef.current.branches.forEach((b) => collect(b.documents))
    dbRef.current.departments.forEach((d) => collect(d.documents))
    dbRef.current.trash.forEach((t) => collectCompany(t.record))
    storedFileKeys().forEach((key) => keep.add(key))
    pruneFiles(keep).catch(() => { /* file storage unavailable; nothing to clean */ })
  }, [])

  const pushAudit = (draft: Database, audit: Audit) => {
    draft.activity.unshift({ id: uid('act'), at: new Date().toISOString(), user: actorRef.current, ...audit })
    if (draft.activity.length > 400) draft.activity.length = 400
  }

  const mutate = useCallback(
    <T,>(recipe: (draft: Database) => T, audit?: Audit): T => {
      const draft = cloneDatabase(dbRef.current)
      const result = recipe(draft)
      ensureDepartments(draft) // a company added just now gets its A–K list
      if (audit) pushAudit(draft, audit)
      apply(draft)
      return result
    },
    [apply],
  )

  const upsert = useCallback<DataContextValue['upsert']>(
    (collection, record, label) => {
      mutate(
        (draft) => {
          const list = draft[collection] as unknown as Row[]
          const index = list.findIndex((r) => r.id === (record as Row).id)
          const created = index < 0
          if (created) list.push(record as Row)
          else list[index] = record as Row
          return created
        },
        { action: dbRef.current[collection].some((r) => (r as Row).id === (record as Row).id) ? 'Updated' : 'Created', entity: String(collection), detail: label, companyId: companyOfRecord(dbRef.current, collection, record as object) },
      )
    },
    [mutate],
  )

  const remove = useCallback<DataContextValue['remove']>(
    (collection, id, label, entity) => {
      const target = (dbRef.current[collection] as unknown as Row[]).find((r) => r.id === id)
      const companyId = target ? companyOfRecord(dbRef.current, collection, target) : undefined
      mutate(
        (draft) => {
          const list = draft[collection] as unknown as Row[]
          const index = list.findIndex((r) => r.id === id)
          if (index < 0) return
          const [record] = list.splice(index, 1)
          draft.trash.unshift({
            id: uid('trash'), collection: String(collection), label, deletedAt: new Date().toISOString(),
            deletedBy: actorRef.current, companyId, record: record as unknown as Record<string, unknown>,
          })
        },
        { action: 'Deleted', entity, detail: label, companyId },
      )
    },
    [mutate],
  )

  const restore = useCallback(
    (trashId: string) => {
      const current = dbRef.current
      const entry = current.trash.find((t) => t.id === trashId)
      if (!entry || !Array.isArray((current as unknown as Record<string, unknown>)[entry.collection])) return 'Could not restore this record.'
      const record = { ...entry.record } as Record<string, unknown>
      // A record can only go back under a parent that still exists.
      if (entry.collection === 'branches' && !current.companies.some((c) => c.id === record.companyId)) return 'Restore its company first.'
      if (entry.collection === 'departments' && !current.companies.some((c) => c.id === record.companyId)) return 'Restore its company first.'
      if (entry.collection === 'designations' && !current.departments.some((d) => d.id === record.departmentId)) return 'Restore its department first.'
      // Its ID may have been given to a newer record since it was deleted.
      if (entry.collection === 'companies' && current.companies.some((c) => c.code === record.code)) record.code = nextCode(current.companies.map((c) => c.code), CODE_FORMATS.company)
      if (entry.collection === 'branches') {
        const siblings = current.branches.filter((b) => b.companyId === record.companyId)
        if (siblings.some((b) => b.code === record.code)) record.code = nextCode(siblings.map((b) => b.code), CODE_FORMATS.branch)
      }
      if (entry.collection === 'users' && !current.companies.some((c) => c.id === record.companyId)) record.companyId = current.companies[0]?.id
      mutate(
        (draft) => {
          ;((draft as unknown as Record<string, unknown>)[entry.collection] as unknown[]).push(record)
          draft.trash = draft.trash.filter((t) => t.id !== trashId)
        },
        { action: 'Restored', entity: 'recycle bin', detail: entry.label, companyId: entry.companyId },
      )
      return null
    },
    [mutate],
  )

  const purge = useCallback(
    (trashId: string) => {
      mutate((draft) => {
        draft.trash = draft.trash.filter((t) => t.id !== trashId)
      })
    },
    [mutate],
  )

  const setActor = useCallback((name: string) => {
    actorRef.current = name
  }, [])

  const reset = useCallback(() => {
    clearModuleData()
    apply(resetDatabase())
  }, [apply])

  const exportJSON = useCallback(() => {
    const blob = new Blob([JSON.stringify(dbRef.current, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `ganga-erp-backup-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }, [])

  const importJSON = useCallback(
    async (file: File) => {
      try {
        const parsed = JSON.parse(await file.text()) as Database
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.branches) || !Array.isArray(parsed.users)) {
          return { ok: false, error: 'That file does not look like a Ganga ERP backup.' }
        }
        apply(mergeWithDefaults(parsed))
        return { ok: true }
      } catch {
        return { ok: false, error: 'Could not read that file. Please choose a valid JSON backup.' }
      }
    },
    [apply],
  )

  const value = useMemo<DataContextValue>(
    () => ({ db, mutate, upsert, remove, restore, purge, setActor, reset, exportJSON, importJSON }),
    [db, mutate, upsert, remove, restore, purge, setActor, reset, exportJSON, importJSON],
  )
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData(): DataContextValue {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used inside a DataProvider')
  return ctx
}
