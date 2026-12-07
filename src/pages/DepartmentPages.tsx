import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Network, UserRoundCheck } from 'lucide-react'
import { useData } from '@/store/DataContext'
import { CrudPage, opts } from '@/components/Crud'
import { nameOf, uid } from '@/lib/utils'
import { strong } from '@/pages/common'
import { activeLabels, dropdownOptions, sameLabel } from '@/lib/dropdowns'
import { useCompany } from '@/hooks/useCompany'
import { DocumentManagerWithHistory } from '@/components/common/DocumentManagerWithHistory'
import { SelectOrOther } from '@/components/common/SelectOrOther'

export function DepartmentsPage() {
  const { db } = useData()
  const { company, branches } = useCompany()
  const departmentOptions = useMemo(() => activeLabels(db, 'departments').map((label) => ({ value: label, label })), [db])
  return (
    <CrudPage
      collection="departments" entity="Department" title="Departments" icon={<Network className="h-5 w-5" />} eyebrow="Company Profile"
      description={`Departments under each branch of ${company.name}.`}
      scope={(r) => branches.some((b) => b.id === r.branchId)}
      blank={() => ({ id: uid('dp'), branchId: branches[0]?.id ?? '', name: '', documents: [] })}
      columns={[
        { key: 'branchId', label: 'Branch', render: (r, db) => nameOf(db.branches, r.branchId), text: (r, db) => nameOf(db.branches, r.branchId) },
        { key: 'name', label: 'Department', render: (r) => strong(r.name) },
        {
          key: 'designations', label: 'Designations', align: 'right',
          render: (r, db) => {
            const count = db.designations.filter((x) => x.departmentId === r.id).length
            return (
              <Link
                to="/company/designations"
                state={{ filters: { branch: r.branchId, department: r.id } }}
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
        { key: 'branchId', label: 'Branch', type: 'select', required: true, options: () => opts(branches) },
        {
          key: 'name', label: 'Department name', required: true, hint: 'Manage this list under Admin / Security → Drop-down Lists',
          render: (d, set, error) => (
            <SelectOrOther
              value={String(d.name ?? '')}
              onChange={(v) => set('name', v)}
              options={departmentOptions}
              placeholder="Select department…"
              invalid={Boolean(error)}
            />
          ),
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
      filters={[{ key: 'branch', label: 'Branch', options: () => opts(branches), test: (r, v) => r.branchId === v }]}
      validate={(d, db) => {
        const e: Record<string, string> = {}
        if (!String(d.name ?? '').trim()) e.name = 'Department name is required.'
        else if (db.departments.some((x) => x.id !== d.id && x.branchId === d.branchId && sameLabel(x.name, String(d.name)))) e.name = 'This branch already has this department.'
        if (d._pendingDocument) e.documents = 'A file is chosen but not added yet. Click “+ Add Document” (or “Save new version”), or clear the file, then save.'
        return e
      }}
      prepare={({ _pendingDocument: _ignored, ...d }) => ({ ...d, name: String(d.name ?? '').trim() })}
      modalSize="lg"
    />
  )
}

export function DesignationsPage() {
  const { company, branches, departments } = useCompany()
  return (
    <CrudPage
      collection="designations" entity="Designation" title="Designations" icon={<UserRoundCheck className="h-5 w-5" />} eyebrow="Company Profile"
      description={`Designations in ${company.name}, with the person responsible.`}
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
        { key: 'departmentId', label: 'Department', type: 'select', required: true, options: (db, d) => opts(db.departments.filter((x) => x.branchId === d.branchId)), hint: 'Departments of the chosen branch' },
        { key: 'name', label: 'Designation', type: 'select', required: true, options: (db, d) => dropdownOptions(db, 'designations', d.name), hint: 'Manage this list under Admin / Security → Drop-down Lists' },
        { key: 'salutation', label: 'Salutation', type: 'select', options: (db, d) => dropdownOptions(db, 'salutations', d.salutation) }, { key: 'person', label: 'Person name' },
        { key: 'contact', label: 'Contact', type: 'tel' },
      ]}
      filters={[
        { key: 'branch', label: 'Branch', options: () => opts(branches), test: (r, v) => r.branchId === v },
        { key: 'department', label: 'Department', options: () => departments.map((d) => ({ value: d.id, label: `${d.name} — ${nameOf(branches, d.branchId)}` })), test: (r, v) => r.departmentId === v },
      ]}
      modalSize="md"
    />
  )
}
