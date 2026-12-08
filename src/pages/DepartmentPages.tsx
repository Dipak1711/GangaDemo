import { Link } from 'react-router-dom'
import { Network, UserRoundCheck } from 'lucide-react'
import { useData } from '@/store/DataContext'
import { CrudPage, opts } from '@/components/Crud'
import { nameOf, uid } from '@/lib/utils'
import { strong } from '@/pages/common'
import { dropdownOptions, sameLabel } from '@/lib/dropdowns'
import { useCompany } from '@/hooks/useCompany'
import { DocumentManagerWithHistory } from '@/components/common/DocumentManagerWithHistory'
import { Checkbox } from '@/components/ui/Form'

export function DepartmentsPage() {
  const { company, branches } = useCompany()
  const branchNames = (ids: string[]) => ids.map((id) => nameOf(branches, id)).join(', ') || '—'
  return (
    <CrudPage
      collection="departments" entity="Department" title="Departments" icon={<Network className="h-5 w-5" />} eyebrow="Company Profile"
      scope={(r) => r.companyId === company.id}
      blank={() => ({ id: uid('dp'), companyId: company.id, code: '', branchIds: [], name: '', documents: [] })}
      columns={[
        { key: 'code', label: 'Code', render: (r) => r.code || '—' },
        { key: 'name', label: 'Department', render: (r) => strong(r.name) },
        { key: 'branchIds', label: 'Branches', render: (r) => branchNames(r.branchIds ?? []), text: (r) => branchNames(r.branchIds ?? []), hideBelow: 'md' },
        {
          key: 'designations', label: 'Designations', align: 'right',
          render: (r, db) => {
            const count = db.designations.filter((x) => x.departmentId === r.id).length
            return (
              <Link
                to="/company/designations"
                state={{ filters: { department: r.id } }}
                title={`View designations in ${r.name}`}
                className={count > 0
                  ? 'tnum inline-flex min-w-7 items-center justify-center rounded-full bg-sapphire-50 px-2 py-0.5 text-xs font-bold text-sapphire-700 ring-1 ring-sapphire-200 transition-colors hover:bg-sapphire-100 hover:underline'
                  : 'tnum inline-flex min-w-7 items-center justify-center rounded-full bg-silver-100 px-2 py-0.5 text-xs font-semibold text-silver-600 ring-1 ring-silver-200 transition-colors hover:bg-silver-200 hover:underline'}
              >
                {count}
              </Link>
            )
          },
        },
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
            <DocumentManagerWithHistory
              value={d.documents}
              onChange={(next) => set('documents', next)}
              onPendingChange={(pending) => set('_pendingDocument', pending)}
            />
          ),
        },
      ]}
      filters={[{ key: 'branch', label: 'Branch', options: () => opts(branches), test: (r, v) => (r.branchIds ?? []).includes(v) }]}
      validate={(d, db) => {
        const e: Record<string, string> = {}
        if (!String(d.name ?? '').trim()) e.name = 'Department name is required.'
        else if (db.departments.some((x) => x.id !== d.id && x.companyId === d.companyId && sameLabel(x.name, String(d.name)))) e.name = 'This company already has this department.'
        const code = String(d.code ?? '').trim().toUpperCase()
        if (code && db.departments.some((x) => x.id !== d.id && x.companyId === d.companyId && x.code === code)) e.code = 'This code is already used.'
        if (d._pendingDocument) e.documents = 'A file is chosen but not added yet. Click “+ Add Document” (or “Save new version”), or clear the file, then save.'
        return e
      }}
      prepare={({ _pendingDocument: _ignored, ...d }) => ({ ...d, name: String(d.name ?? '').trim(), code: String(d.code ?? '').trim().toUpperCase() })}
      modalSize="lg"
    />
  )
}

export function DesignationsPage() {
  const { company, branches, departments } = useCompany()
  return (
    <CrudPage
      collection="designations" entity="Designation" title="Designations" icon={<UserRoundCheck className="h-5 w-5" />} eyebrow="Company Profile"
      scope={(r) => branches.some((b) => b.id === r.branchId)}
      blank={() => ({ id: uid('ds'), branchId: branches[0]?.id ?? '', departmentId: '', name: '', salutation: '', person: '', contact: '' })}
      columns={[
        { key: 'branchId', label: 'Branch', render: (r, db) => nameOf(db.branches, r.branchId), text: (r, db) => nameOf(db.branches, r.branchId), hideBelow: 'md' },
        { key: 'departmentId', label: 'Department', render: (r, db) => nameOf(db.departments, r.departmentId), text: (r, db) => nameOf(db.departments, r.departmentId) },
        { key: 'name', label: 'Designation', render: (r) => strong(r.name) },
        { key: 'person', label: 'Person', render: (r) => (r.person ? [r.salutation, r.person].filter(Boolean).join(' ') : '—'), text: (r) => [r.salutation, r.person].filter(Boolean).join(' ') },
        { key: 'contact', label: 'Contact', hideBelow: 'md' },
      ]}
      fields={[
        { key: 'branchId', label: 'Branch', type: 'select', required: true, options: () => opts(branches) },
        { key: 'departmentId', label: 'Department', type: 'select', required: true, options: () => opts(departments) },
        { key: 'name', label: 'Designation', type: 'select', required: true, options: (db, d) => dropdownOptions(db, 'designations', d.name), hint: 'Manage this list under Admin / Security → Drop-down Lists' },
        { key: 'salutation', label: 'Salutation', type: 'select', options: (db, d) => dropdownOptions(db, 'salutations', d.salutation) }, { key: 'person', label: 'Person name' },
        { key: 'contact', label: 'Contact', type: 'tel' },
      ]}
      filters={[
        { key: 'branch', label: 'Branch', options: () => opts(branches), test: (r, v) => r.branchId === v },
        { key: 'department', label: 'Department', options: () => opts(departments), test: (r, v) => r.departmentId === v },
      ]}
      modalSize="md"
    />
  )
}
