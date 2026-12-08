/** Parts of an employee's page: private details, posts held over time, and documents. */
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { insert, list, rpc, update, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { Fields, formatDay, Loading, missing, Panel, toValues, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { DocumentPanel } from '@/erp/documents'

const PRIVATE: FieldDef[] = [
  { key: 'birth_date', label: 'Birth date', type: 'date' },
  { key: 'personal_email', label: 'Personal email', type: 'email' },
  { key: 'personal_phone', label: 'Personal phone' },
  { key: 'home_address', label: 'Home address', type: 'textarea', full: true },
]

function PrivatePanel({ employee }: { employee: Row }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(async () => (await list('employee_private', { employee_id: employee.id }))[0] ?? null, [employee.id])
  const [draft, setDraft] = useState<Row | null>(null)
  const editable = can('employee_private.update')
  if (data === undefined) return <Panel title="Private details"><Loading error={error} /></Panel>
  const shown = draft ?? data ?? {}
  const save = async () => {
    const values = toValues(PRIVATE, shown)
    const ok = await run(
      () => (data ? update('employee_private', { employee_id: employee.id }, values, data.row_version) : insert('employee_private', { ...values, employee_id: employee.id, company_id: employee.company_id })),
      'Private details saved.',
    )
    if (ok) { setDraft(null); await reload() }
  }
  return (
    <Panel title="Private details" action={editable && draft ? <Button size="sm" loading={busy} onClick={() => void save()}>Save private details</Button> : null}>
      <Fields fields={PRIVATE} draft={shown} onChange={setDraft} disabled={!editable} />
    </Panel>
  )
}

function Posts({ employee }: { employee: Row }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const company = employee.company_id
  const { data, error, reload } = useLoad(async () => {
    const [posts, branches, departments, designations, employees] = await Promise.all([
      list('employee_assignments', { employee_id: employee.id }, '-effective_from'),
      list('branches', { company_id: company }, 'code'),
      list('departments', { company_id: company }, 'code'),
      list('designations', { company_id: company }, 'name'),
      list('employees', { company_id: company }, 'code'),
    ])
    return { posts, branches, departments, designations, employees }
  }, [employee.id])
  const [draft, setDraft] = useState<Row | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  if (!data) return <Panel title="Posts"><Loading error={error} /></Panel>

  const person = (r: Row) => `${r.first_name} ${r.last_name}`.trim()
  const name = (rows: Row[], id: string) => rows.find((r) => r.id === id)?.name ?? '—'
  const choices = (rows: Row[]): Array<[string, string]> => rows.filter((r) => !r.archived_at).map((r) => [r.id, r.name])
  const fields: FieldDef[] = [
    { key: 'branch_id', label: 'Branch', type: 'select', required: true, options: choices(data.branches) },
    { key: 'department_id', label: 'Department', type: 'select', required: true, options: choices(data.departments.filter((d) => !d.branch_ids?.length || d.branch_ids.includes(draft?.branch_id))) },
    { key: 'designation_id', label: 'Designation', type: 'select', required: true, options: choices(data.designations.filter((d) => !d.department_id || d.department_id === draft?.department_id)) },
    { key: 'reporting_manager_id', label: 'Reporting manager', type: 'select', options: data.employees.filter((e) => e.id !== employee.id && e.status !== 'exited').map((e) => [e.id, person(e)]) },
    { key: 'effective_from', label: 'From date', type: 'date', required: true },
    { key: 'reason', label: 'Reason' },
  ]
  const current = data.posts.find((p) => p.is_primary && !p.effective_to)
  const allowed = data.posts.length ? can('employee.update') : can('employee.create')

  const save = async () => {
    if (!draft) return
    const found = missing(fields, draft)
    setErrors(found)
    if (Object.keys(found).length) return
    const ok = await run(
      () => data.posts.length
        ? rpc('transfer_employee', { p_employee: employee.id, p_branch: draft.branch_id, p_department: draft.department_id, p_designation: draft.designation_id, p_manager: draft.reporting_manager_id || null, p_effective_from: draft.effective_from, p_reason: draft.reason ?? '' })
        : insert('employee_assignments', { company_id: company, employee_id: employee.id, branch_id: draft.branch_id, department_id: draft.department_id, designation_id: draft.designation_id, reporting_manager_id: draft.reporting_manager_id || null, effective_from: draft.effective_from, reason: draft.reason ?? '' }),
      data.posts.length ? 'Transfer recorded.' : 'Post assigned.',
    )
    if (ok) { setDraft(null); await reload() }
  }

  return (
    <Panel
      title="Posts and transfer history"
      action={allowed && !draft ? <Button size="sm" variant="outline" onClick={() => { setErrors({}); setDraft({ branch_id: current?.branch_id, department_id: current?.department_id, designation_id: current?.designation_id, reporting_manager_id: current?.reporting_manager_id, effective_from: new Date().toISOString().slice(0, 10) }) }}>{data.posts.length ? 'Transfer / change post' : 'Assign post'}</Button> : null}
    >
      {data.posts.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr>{['From', 'To', 'Branch', 'Department', 'Designation', 'Reports to', 'Reason'].map((h) => <th key={h} className="px-2 py-1.5 text-left text-[11px] font-bold tracking-wide text-silver-600 uppercase">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-silver-200">
              {data.posts.map((p) => {
                const boss = data.employees.find((e) => e.id === p.reporting_manager_id)
                return (
                  <tr key={p.id}>
                    <td className="px-2 py-1.5 whitespace-nowrap">{formatDay(p.effective_from)}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{p.effective_to ? formatDay(p.effective_to) : 'Current'}</td>
                    <td className="px-2 py-1.5">{name(data.branches, p.branch_id)}</td>
                    <td className="px-2 py-1.5">{name(data.departments, p.department_id)}</td>
                    <td className="px-2 py-1.5">{name(data.designations, p.designation_id)}</td>
                    <td className="px-2 py-1.5">{boss ? person(boss) : '—'}</td>
                    <td className="px-2 py-1.5">{p.reason || '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : !draft ? <p className="text-sm text-silver-600">No post assigned yet.</p> : null}
      {draft ? (
        <div className="mt-3 rounded-lg bg-silver-50 p-3 ring-1 ring-silver-200">
          <Fields fields={fields} draft={draft} onChange={setDraft} errors={errors} />
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
            <Button size="sm" loading={busy} onClick={() => void save()}>Save post</Button>
          </div>
        </div>
      ) : null}
    </Panel>
  )
}

export function EmployeePanels({ record }: { record: Row; reload: () => Promise<void> }) {
  const { can, userId } = useSession()
  return (
    <>
      <Posts employee={record} />
      {can('employee_private.read') ? <PrivatePanel employee={record} /> : null}
      {can('document.read') || record.user_id === userId ? <DocumentPanel companyId={record.company_id} entityType="employee" entityId={record.id} /> : null}
    </>
  )
}
