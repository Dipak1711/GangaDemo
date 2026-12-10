/** Departments and Designations on Supabase, in the look of the old pages. */
import { Network, UserRoundCheck } from 'lucide-react'
import type { Database, PartyDocument } from '@/types'
import { CrudPage, type Row } from '@/components/Crud'
import { DocumentManagerWithHistory } from '@/components/common/DocumentManagerWithHistory'
import { Checkbox } from '@/components/ui/Form'
import { insert, list, remove, update } from '@/erp/db'
import { useSession } from '@/erp/session'
import { Loading, useLoad } from '@/erp/ui'
import { nameOf } from '@/lib/utils'
import { strong } from '@/pages/common'
import { loadDepartmentPapers, saveDepartmentPapers } from './papers'

const noDb = {} as Database
const sameLabel = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ')

/* ================================================================== departments */

export function DepartmentsPage() {
  const { company, can, userId } = useSession()
  const companyId = company!.id
  const { data, error, reload } = useLoad(async () => {
    const [departments, branches, links, papers] = await Promise.all([
      list('departments', { company_id: companyId, archived_at: null }, 'code'), list('branches', { company_id: companyId, archived_at: null }, 'code'),
      list('branch_departments', { company_id: companyId }), loadDepartmentPapers({ userId, companyId }, companyId),
    ])
    return { departments, branches, links, papers }
  }, [companyId])
  if (!data) return <Loading error={error} />
  const branches = data.branches.map((b) => ({ id: b.id as string, name: b.name as string }))
  const branchNames = (ids: string[]) => ids.map((id) => nameOf(branches, id)).join(', ') || '—'
  const rows: Row[] = data.departments.map((d) => ({
    id: d.id, code: d.code, name: d.name, row_version: d.row_version,
    branchIds: data.links.filter((l) => l.department_id === d.id).map((l) => l.branch_id as string), documents: data.papers[d.id] ?? [],
  }))

  return (
    <CrudPage
      collection="departments" entity="Department" title="Departments" icon={<Network className="h-5 w-5" />} eyebrow="Company Profile"
      source={{
        db: noDb, rows, canEdit: can('department.manage'),
        save: async (record, isNew) => {
          const values = { name: String(record.name).trim(), code: String(record.code ?? '').trim().toUpperCase() }
          let id = record.id as string
          if (isNew) id = (await insert('departments', { ...values, company_id: companyId })).id
          else await update('departments', { id }, values, record.row_version)
          const chosen = (record.branchIds ?? []) as string[]
          const before = rows.find((r) => r.id === id)?.branchIds as string[] | undefined ?? []
          for (const b of before) if (!chosen.includes(b)) await remove('branch_departments', { branch_id: b, department_id: id })
          for (const b of chosen) if (!before.includes(b)) await insert('branch_departments', { company_id: companyId, branch_id: b, department_id: id })
          await saveDepartmentPapers(companyId, id, (rows.find((r) => r.id === id)?.documents ?? []) as PartyDocument[], (record.documents ?? []) as PartyDocument[])
          await reload()
        },
        remove: async (row) => { await update('departments', { id: row.id }, { archived_at: new Date().toISOString() }, row.row_version); await reload() },
      }}
      blank={() => ({ id: 'new', code: '', name: '', branchIds: [], documents: [] })}
      columns={[
        { key: 'code', label: 'Code', render: (r) => r.code || '—' },
        { key: 'name', label: 'Department', render: (r) => strong(r.name) },
        { key: 'branchIds', label: 'Branches', render: (r) => branchNames(r.branchIds ?? []), text: (r) => branchNames(r.branchIds ?? []), hideBelow: 'md' },
      ]}
      fields={[
        { key: 'code', label: 'Code (A–K)' },
        { key: 'name', label: 'Department name', required: true },
        {
          key: 'branchIds', label: 'Branches where it works', full: true,
          render: (d, set) => {
            const chosen = (d.branchIds ?? []) as string[]
            return (
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {branches.map((b) => (
                  <Checkbox key={b.id} label={b.name} checked={chosen.includes(b.id)} onChange={(e) => set('branchIds', e.target.checked ? [...chosen, b.id] : chosen.filter((id) => id !== b.id))} />
                ))}
              </div>
            )
          },
        },
        {
          key: 'documents', label: 'Department documents', section: 'Documents', full: true,
          render: (d, set) => (
            <DocumentManagerWithHistory section="department" value={d.documents} onChange={(next) => set('documents', next)} readOnly={!can('department.manage')} onPendingChange={(pending) => set('_pendingDocument', pending)} />
          ),
        },
      ]}
      filters={[{ key: 'branch', label: 'Branch', options: () => branches.map((b) => ({ value: b.id, label: b.name })), test: (r, v) => (r.branchIds ?? []).includes(v) }]}
      validate={(d) => {
        const e: Record<string, string> = {}
        if (!String(d.name ?? '').trim()) e.name = 'Department name is required.'
        else if (rows.some((x) => x.id !== d.id && sameLabel(x.name, String(d.name)))) e.name = 'This company already has this department.'
        const code = String(d.code ?? '').trim().toUpperCase()
        if (code && rows.some((x) => x.id !== d.id && x.code === code)) e.code = 'This code is already used.'
        if (d._pendingDocument) e.documents = 'A file is chosen but not added yet. Click “+ Add Document” (or “Save new version”), or clear the file, then save.'
        return e
      }}
      prepare={({ _pendingDocument: _ignored, ...d }) => ({ ...d, name: String(d.name ?? '').trim(), code: String(d.code ?? '').trim().toUpperCase() })}
      modalSize="lg"
    />
  )
}

/* ================================================================== designations (titles only) */

export function DesignationsPage() {
  const { company, can } = useSession()
  const companyId = company!.id
  const { data, error, reload } = useLoad(() => list('designations', { company_id: companyId, archived_at: null }, 'level'), [companyId])
  if (!data) return <Loading error={error} />
  const rows: Row[] = data.map((d) => ({ id: d.id, name: d.name, level: d.level, row_version: d.row_version }))
  return (
    <CrudPage
      collection="designations" entity="Designation" title="Designations" icon={<UserRoundCheck className="h-5 w-5" />} eyebrow="Company Profile"
      source={{
        db: noDb, rows, canEdit: can('designation.manage'),
        save: async (record, isNew) => {
          const values = { name: String(record.name).trim(), level: Number(record.level) }
          if (isNew) await insert('designations', { ...values, company_id: companyId })
          else await update('designations', { id: record.id }, values, record.row_version)
          await reload()
        },
        remove: async (row) => { await update('designations', { id: row.id }, { archived_at: new Date().toISOString() }, row.row_version); await reload() },
      }}
      blank={() => ({ id: 'new', name: '', level: 5 })}
      columns={[
        { key: 'name', label: 'Designation', render: (r) => strong(r.name) },
        { key: 'level', label: 'Level', align: 'right' },
      ]}
      fields={[
        { key: 'name', label: 'Designation', required: true },
        { key: 'level', label: 'Level (smaller is senior)', type: 'number', required: true, min: 0 },
      ]}
      validate={(d) => {
        const e: Record<string, string> = {}
        if (!String(d.name ?? '').trim()) e.name = 'Designation is required.'
        else if (rows.some((x) => x.id !== d.id && sameLabel(x.name, String(d.name)))) e.name = 'This designation already exists.'
        return e
      }}
      modalSize="md"
    />
  )
}
