/** G1 employee management, G11 employee documents, and the department teams shared with Sales (B) and Production (C). */
import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { BellRing, Factory, FileText, Handshake, Plus, Users } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { PageHeader, SearchInput } from '@/components/ui/Layout'
import { SortHead, Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { useSortedRows } from '@/lib/sort'
import { insert, list, rpc, update, type Row } from '@/erp/db'
import { ChildList, ResourcePage, type ChildDef, type ResourceDef } from '@/erp/resource'
import { RESOURCES } from '@/erp/resources'
import { EmployeePanels } from '@/erp/employees'
import { useSession } from '@/erp/session'
import { Fields, formatDay, label, Loading, Panel, Status, toValues, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { CsvButton, downloadCsv, EMPLOYMENT_TYPES, HR_GROUP, num, opts, person, text, usePeople, ymd } from './kit'

/* ------------------------------------------------------------------ the HR part of an employee's page */

const PROFILE: FieldDef[] = [
  { key: 'employment_type', label: 'Employment type', type: 'select', required: true, options: EMPLOYMENT_TYPES },
  { key: 'hr_status', label: 'HR status', type: 'select', required: true, options: opts('active', 'inactive') },
  text('probation_end_on', 'Probation ends', { type: 'date' }), text('confirmed_on', 'Confirmed on', { type: 'date' }),
  text('notice_days', 'Notice period (days)', { type: 'number' }), text('work_location', 'Work location'),
  text('remarks', 'Remarks', { type: 'textarea', full: true }),
]

export function HrProfilePanel({ employee }: { employee: Row }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(async () => (await list('p2_g_01_employee_profiles', { employee_id: employee.id }))[0] ?? null, [employee.id])
  const [draft, setDraft] = useState<Row | null>(null)
  if (data === undefined) return <Panel title="Employment"><Loading error={error} /></Panel>
  const left = data && ['resigned', 'terminated'].includes(data.hr_status)
  const editable = can('employee.update') && !left
  const shown = draft ?? data ?? { employment_type: 'permanent', hr_status: 'active' }
  const fields = left ? PROFILE.map((f) => (f.key === 'hr_status' ? { ...f, options: opts('resigned', 'terminated') } : f)) : PROFILE
  const save = async () => {
    const values = toValues(PROFILE, shown)
    const ok = await run(() => (data ? update('p2_g_01_employee_profiles', { employee_id: employee.id }, values, data.row_version) : insert('p2_g_01_employee_profiles', { ...values, employee_id: employee.id, company_id: employee.company_id })), 'Employment details saved.')
    if (ok) { setDraft(null); await reload() }
  }
  return (
    <Panel title={<span className="flex items-center gap-2">Employment {data ? <Status value={data.hr_status} /> : null}</span>} action={editable && draft ? <Button size="sm" loading={busy} onClick={() => void save()}>Save employment details</Button> : null}>
      <Fields fields={fields} draft={shown} onChange={setDraft} disabled={!editable} />
      {left ? <p className="mt-2 text-xs text-silver-600">This employee has left. Their record stays for history.</p> : <p className="mt-2 text-xs text-silver-600">Resigned and terminated are set by completing the exit in Onboarding &amp; Exit.</p>}
    </Panel>
  )
}

export const CONTACTS: ChildDef = {
  title: 'Emergency contacts', table: 'p2_g_02_employee_contacts', parentKey: 'employee_id', from: (e) => ({ company_id: e.company_id }), order: 'created_at',
  fields: [text('name', 'Name', { required: true }), text('relation', 'Relation'), text('phone', 'Phone', { required: true }), text('alt_phone', 'Other phone'), text('address', 'Address'), { key: 'is_primary', label: 'Primary', type: 'checkbox' }],
}

export function SkillsSummary({ employee }: { employee: Row }) {
  const { data } = useLoad(() => list('p2_g_24_employee_skills', { employee_id: employee.id }, 'name'), [employee.id])
  const { data: leave } = useLoad(async () => {
    const year = new Date().getFullYear()
    const [types, balances, apps] = await Promise.all([list('p2_g_13_leave_types', { company_id: employee.company_id }, 'code'), list('p2_g_14_leave_balances', { employee_id: employee.id, year }), list('p2_g_15_leave_applications', { employee_id: employee.id, status: 'approved' })])
    return types.filter((t) => t.active && t.annual_quota !== null).map((t) => {
      const b = balances.find((x) => x.leave_type_id === t.id)
      const used = apps.filter((a) => a.leave_type_id === t.id && a.from_date.startsWith(String(year))).reduce((s, a) => s + Number(a.days), 0)
      return { name: t.name, left: b ? Number(b.opening) + Number(b.allotted) + Number(b.adjustment) - used : null, used }
    })
  }, [employee.id])
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Skills and qualifications" action={<Link className="text-sm font-semibold text-sapphire-700 hover:underline" to="/hr/training/skills">Manage</Link>}>
        {!data ? <Loading /> : data.length === 0 ? <p className="text-sm text-silver-600">None recorded.</p> : (
          <ul className="flex flex-wrap gap-2">{data.map((s) => <li key={s.id} className="rounded-full bg-silver-100 px-3 py-1 text-xs font-semibold text-navy-800 ring-1 ring-silver-200">{s.name} · {label(s.level)}{s.verified ? ' ✓' : ''}</li>)}</ul>
        )}
      </Panel>
      <Panel title={`Leave balance ${new Date().getFullYear()}`} action={<Link className="text-sm font-semibold text-sapphire-700 hover:underline" to="/hr/leave/balances">All balances</Link>}>
        {!leave ? <Loading /> : leave.length === 0 ? <p className="text-sm text-silver-600">No leave types with a yearly quota.</p> : (
          <ul className="divide-y divide-silver-200 text-sm">{leave.map((l) => <li key={l.name} className="flex justify-between py-1.5"><span>{l.name}</span><span className="font-semibold text-navy-900">{l.left === null ? 'Not allotted' : `${num(l.left)} left`} <span className="font-normal text-silver-600">· {num(l.used)} used</span></span></li>)}</ul>
        )}
      </Panel>
    </div>
  )
}

function HrEmployeeExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can, userId } = useSession()
  return (
    <>
      <HrProfilePanel employee={record} />
      <EmployeePanels record={record} reload={reload} />
      {can('employee_private.read') || record.user_id === userId ? <ChildList def={CONTACTS} parent={record} editable={can('employee_private.update') || record.user_id === userId} /> : null}
      <SkillsSummary employee={record} />
    </>
  )
}

const BASE = RESOURCES.find((r) => r.key === 'employees')!
export const HR_EMPLOYEE_DEF: ResourceDef = { ...BASE, key: 'hr-employees', title: 'Employees', group: HR_GROUP, extra: HrEmployeeExtra }

/* ------------------------------------------------------------------ directory */

function Directory() {
  const { can, company } = useSession()
  const people = usePeople()
  const [, setParams] = useSearchParams()
  const [term, setTerm] = useState('')
  const [dept, setDept] = useState('')
  const [status, setStatus] = useState('current')
  const [type, setType] = useState('')
  const [page, setPage] = useState(0)
  const { data: profiles } = useLoad(() => list('p2_g_01_employee_profiles', { company_id: company!.id }), [company?.id])
  const rows = useMemo(() => {
    if (!people.data) return []
    const prof = new Map((profiles ?? []).map((p) => [p.employee_id, p]))
    // A department filter includes its sub-departments.
    const under = (id: string) => { const out = new Set([id]); let grew = true; while (grew) { grew = false; for (const d of people.data!.departments) if (d.parent_id && out.has(d.parent_id) && !out.has(d.id)) { out.add(d.id); grew = true } } return out }
    const inDept = dept ? under(dept) : null
    const t = term.trim().toLowerCase()
    return people.data.employees.map((e): Row => {
      const p = prof.get(e.id)
      const hr = p?.hr_status ?? (e.status === 'exited' ? 'resigned' : e.status === 'on_leave' ? 'active' : 'active')
      return { ...e, name: person(e), department: people.department(e.id), designation: people.designation(e.id), manager: people.manager(e.id), employment_type: p?.employment_type ?? '', hr_status: hr, department_id: people.post(e.id)?.department_id }
    }).filter((r) => (status === 'all' || (status === 'current' ? r.status !== 'exited' : r.hr_status === status))
      && (!type || r.employment_type === type) && (!inDept || (r.department_id && inDept.has(r.department_id)))
      && (!t || `${r.name} ${r.code} ${r.work_email} ${r.work_phone} ${r.department} ${r.designation}`.toLowerCase().includes(t)))
  }, [people.data, profiles, term, dept, status, type])
  const sorted = useSortedRows(rows, { name: (r) => r.name, code: (r) => r.code, department: (r) => r.department, designation: (r) => r.designation, manager: (r) => r.manager, employment_type: (r) => r.employment_type, hr_status: (r) => r.hr_status, joining_date: (r) => r.joining_date }, { onChange: () => setPage(0) })
  if (!people.data) return <Loading error={people.error} />
  const size = 15
  const pages = Math.max(1, Math.ceil(sorted.rows.length / size))
  const at = Math.min(page, pages - 1)
  const shown = sorted.rows.slice(at * size, at * size + size)
  const exportCsv = () => downloadCsv('employees', ['Code', 'Name', 'Department', 'Designation', 'Reports to', 'Employment type', 'HR status', 'Joined', 'Work email', 'Work phone'],
    sorted.rows.map((r) => [r.code, r.name, r.department, r.designation, r.manager, label(r.employment_type || 'permanent'), label(r.hr_status), r.joining_date, r.work_email, r.work_phone]))
  return (
    <>
      <PageHeader title="Employees" eyebrow={HR_GROUP} icon={<Users className="h-5 w-5" />} actions={<><CsvButton onClick={exportCsv} />{can('employee.create') ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setParams({ new: '1' })}>Add employee</Button> : null}</>} />
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={term} onChange={(v) => { setTerm(v); setPage(0) }} placeholder="Search name, code, email, department…" className="w-full sm:w-72" />
        <Select className="w-56" aria-label="Department" value={dept} onChange={(e) => { setDept(e.target.value); setPage(0) }}><option value="">All departments</option>{people.data.departments.filter((d) => !d.archived_at).map((d) => <option key={d.id} value={d.id}>{d.parent_id ? '↳ ' : ''}{d.name}</option>)}</Select>
        <Select className="w-40" aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0) }}><option value="current">Current</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="resigned">Resigned</option><option value="terminated">Terminated</option><option value="all">All</option></Select>
        <Select className="w-40" aria-label="Employment type" value={type} onChange={(e) => { setType(e.target.value); setPage(0) }}><option value="">All types</option>{EMPLOYMENT_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
        <span className="ml-auto text-xs text-silver-600">{rows.length} of {people.data.employees.length}</span>
      </div>
      <TableShell><Table>
        <SortHead sort={sorted.sort} onSort={sorted.cycle} columns={[{ key: 'name', label: 'Name' }, { key: 'code', label: 'Code' }, { key: 'department', label: 'Department' }, { key: 'designation', label: 'Designation' }, { key: 'manager', label: 'Reports to' }, { key: 'employment_type', label: 'Type' }, { key: 'hr_status', label: 'Status' }, { key: 'joining_date', label: 'Joined' }]} />
        <TBody>
          {shown.map((r) => (
            <TR key={r.id} onClick={() => setParams({ id: r.id })}>
              <Td className="font-semibold text-navy-900">{r.name}</Td><Td>{r.code}</Td><Td>{r.department}</Td><Td>{r.designation}</Td><Td>{r.manager}</Td>
              <Td>{r.employment_type ? label(r.employment_type) : '—'}</Td><Td><Status value={r.hr_status} /></Td><Td className="whitespace-nowrap">{formatDay(r.joining_date)}</Td>
            </TR>
          ))}
          {shown.length === 0 ? <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-silver-600">No employees match.</td></tr> : null}
        </TBody>
      </Table></TableShell>
      {sorted.rows.length > size ? (
        <div className="flex items-center justify-end gap-2 text-sm text-silver-600">
          <Button size="sm" variant="outline" disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</Button>
          <span>Page {at + 1} of {pages}</span>
          <Button size="sm" variant="outline" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</Button>
        </div>
      ) : null}
    </>
  )
}

export function HrEmployeesPage() {
  const [params] = useSearchParams()
  return params.get('id') || params.has('new') ? <ResourcePage key="hr-employees" def={HR_EMPLOYEE_DEF} /> : <Directory />
}

/* ------------------------------------------------------------------ G11 employee documents and expiry */

export function HrDocumentsPage() {
  const { company, can } = useSession()
  const people = usePeople()
  const { run, busy } = useAction()
  const navigate = useNavigate()
  const [term, setTerm] = useState('')
  const [kind, setKind] = useState('')
  const [window_, setWindow] = useState('all')
  const { data, error } = useLoad(() => list('documents', { company_id: company!.id, entity_type: 'employee' }, 'expiry_date'), [company?.id])
  const today = ymd()
  const daysTo = (d: string) => Math.round((new Date(`${d}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / 86_400_000)
  const rows = useMemo(() => (data ?? []).filter((d) => !d.archived_at).map((d): Row => ({ ...d, employee: people.who(d.entity_id), left: d.expiry_date ? daysTo(d.expiry_date) : null }))
    .filter((d) => (!kind || d.category === kind) && (window_ === 'all' || (d.left !== null && (window_ === 'expired' ? d.left < 0 : d.left >= 0 && d.left <= Number(window_))))
      && (!term.trim() || `${d.title} ${d.code} ${d.employee} ${d.number}`.toLowerCase().includes(term.trim().toLowerCase()))),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [data, people.data, term, kind, window_])
  const sorted = useSortedRows(rows, { employee: (r) => r.employee, title: (r) => r.title, category: (r) => r.category, expiry_date: (r) => r.expiry_date })
  if (!data || !people.data) return <Loading error={error ?? people.error} />
  const kinds = [...new Set(data.map((d) => d.category).filter(Boolean))].sort()
  const remind = () => void run(async () => { const n = await rpc<number>('p2_g_document_reminders', { p_company: company!.id, p_days: 30 }); if (!n) throw new Error('No employee documents expire in the next 30 days.') }, 'Reminders sent to the employees and HR.')
  return (
    <>
      <PageHeader title="Employee documents" eyebrow={HR_GROUP} icon={<FileText className="h-5 w-5" />}
        actions={<><CsvButton onClick={() => downloadCsv('employee-documents', ['Employee', 'Document', 'Type', 'Number', 'Expiry', 'Days left', 'Confidentiality'], sorted.rows.map((d) => [d.employee, d.title, d.category, d.number, d.expiry_date, d.left, d.confidentiality]))} />
          {can('document.upload') ? <Button variant="outline" size="sm" loading={busy} icon={<BellRing className="h-4 w-4" />} onClick={remind}>Send renewal reminders</Button> : null}</>} />
      <p className="text-sm text-silver-600">Identity, qualification, experience, agreement, declaration and training papers of employees. Add or renew them on the employee's page; confidential papers are visible only to people allowed to see them.</p>
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={term} onChange={setTerm} placeholder="Search employee or document…" className="w-full sm:w-72" />
        <Select className="w-52" aria-label="Document type" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option>{kinds.map((k) => <option key={k}>{k}</option>)}</Select>
        <Select className="w-48" aria-label="Expiry" value={window_} onChange={(e) => setWindow(e.target.value)}><option value="all">Any expiry</option><option value="expired">Expired</option><option value="30">Expiring in 30 days</option><option value="90">Expiring in 90 days</option></Select>
        <span className="ml-auto text-xs text-silver-600">{rows.length} documents</span>
      </div>
      <TableShell><Table>
        <SortHead sort={sorted.sort} onSort={sorted.cycle} columns={[{ key: 'employee', label: 'Employee' }, { key: 'title', label: 'Document' }, { key: 'category', label: 'Type' }, { label: 'Number' }, { key: 'expiry_date', label: 'Expiry' }, { label: 'Access' }]} />
        <TBody>
          {sorted.rows.map((d) => (
            <TR key={d.id} onClick={() => navigate(`/hr/employees?id=${d.entity_id}`)}>
              <Td className="font-semibold text-navy-900">{d.employee}</Td><Td>{d.title} <span className="text-xs text-silver-600">{d.code}</span></Td><Td>{d.category || '—'}</Td><Td>{d.number || '—'}</Td>
              <Td className="whitespace-nowrap">{d.expiry_date ? <span className="flex items-center gap-2">{formatDay(d.expiry_date)} {d.left! < 0 ? <Status value="expired" /> : d.left! <= 30 ? <span className="text-xs font-bold text-amber-700">{d.left} days</span> : null}</span> : '—'}</Td>
              <Td><Status value={d.confidentiality === 'confidential' ? 'confidential' : 'internal'} /></Td>
            </TR>
          ))}
          {sorted.rows.length === 0 ? <tr><td colSpan={6} className="px-4 py-10 text-center text-sm text-silver-600">No documents.</td></tr> : null}
        </TBody>
      </Table></TableShell>
    </>
  )
}

/* ------------------------------------------------------------------ teams for Sales (B) and Production (C) */

function SalesTeam() {
  const { company } = useSession()
  const { data, error } = useLoad(() => rpc<Row[]>('p2_g_sales_team', { p_company: company!.id }), [company?.id])
  const sorted = useSortedRows(data ?? [], { name: (r) => r.name, department_name: (r) => r.department_code, designation: (r) => r.designation, manager_name: (r) => r.manager_name, branch: (r) => r.branch })
  if (!data) return <Loading error={error} />
  return (
    <Panel title={<span className="flex items-center gap-2"><Handshake className="h-4 w-4" /> Sales team by vertical</span>} action={<CsvButton onClick={() => downloadCsv('sales-team', ['Code', 'Name', 'Vertical', 'Designation', 'Reports to', 'Branch', 'Email', 'Phone', 'ERP login'], sorted.rows.map((r) => [r.code, r.name, `${r.department_code} ${r.department_name}`, r.designation, r.manager_name, r.branch, r.work_email, r.work_phone, r.user_id ? 'Yes' : 'No']))} />}>
      <p className="mb-2 text-sm text-silver-600">Employees posted in Sales &amp; Marketing (B) and its verticals. People with an ERP login can be made owners of leads, enquiries and customers in Sales.</p>
      <TableShell><Table>
        <SortHead sort={sorted.sort} onSort={sorted.cycle} columns={[{ key: 'name', label: 'Name' }, { key: 'department_name', label: 'Vertical' }, { key: 'designation', label: 'Designation' }, { key: 'manager_name', label: 'Reports to' }, { key: 'branch', label: 'Branch' }, { label: 'ERP login' }]} />
        <TBody>
          {sorted.rows.map((r) => <TR key={r.employee_id}><Td className="font-semibold text-navy-900"><Link className="hover:underline" to={`/hr/employees?id=${r.employee_id}`}>{r.name}</Link> <span className="text-xs text-silver-600">{r.code}</span></Td><Td>{r.department_code} · {r.department_name}</Td><Td>{r.designation ?? '—'}</Td><Td>{r.manager_name || '—'}</Td><Td>{r.branch ?? '—'}</Td><Td>{r.user_id ? 'Yes' : 'No'}</Td></TR>)}
          {sorted.rows.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-silver-600">Nobody is posted in Sales yet.</td></tr> : null}
        </TBody>
      </Table></TableShell>
    </Panel>
  )
}

/** Production and engineering staff on a day: shift, attendance and skills. Also shown in Engineering & Production. */
export function WorkforceTable() {
  const { company } = useSession()
  const [day, setDay] = useState(ymd())
  const { data, error } = useLoad(() => rpc<Row[]>('p2_g_production_workforce', { p_company: company!.id, p_day: day }), [company?.id, day])
  const sorted = useSortedRows(data ?? [], { name: (r) => r.name, department_name: (r) => r.department_code, designation: (r) => r.designation, shift_code: (r) => r.shift_code, attendance: (r) => r.attendance ?? (r.on_leave ? 'on_leave' : '') })
  const counts = (data ?? []).reduce<Record<string, number>>((m, r) => { const k = r.attendance ?? (r.on_leave ? 'on_leave' : 'unmarked'); m[k] = (m[k] ?? 0) + 1; return m }, {})
  return (
    <Panel title={<span className="flex items-center gap-2"><Factory className="h-4 w-4" /> Production workforce</span>} action={<div className="flex items-center gap-2"><Input type="date" className="w-40" value={day} max={ymd()} onChange={(e) => setDay(e.target.value || ymd())} aria-label="Day" /><CsvButton onClick={() => downloadCsv(`workforce-${day}`, ['Code', 'Name', 'Department', 'Designation', 'Shift', 'Attendance', 'In', 'Out', 'Skills'], sorted.rows.map((r) => [r.code, r.name, r.department_name, r.designation, r.shift_code ? `${r.shift_code} ${r.shift_time}` : '', r.attendance ?? (r.on_leave ? 'on leave' : 'unmarked'), r.in_time, r.out_time, r.skills]))} /></div>}>
      {!data ? <Loading error={error} /> : (
        <>
          <p className="mb-2 flex flex-wrap gap-3 text-sm text-silver-600"><span>{data.length} people in Engineering, Design &amp; Production</span>{Object.entries(counts).map(([k, n]) => <span key={k}><strong className="text-navy-900">{n}</strong> {label(k)}</span>)}</p>
          <TableShell><Table>
            <SortHead sort={sorted.sort} onSort={sorted.cycle} columns={[{ key: 'name', label: 'Name' }, { key: 'department_name', label: 'Department' }, { key: 'designation', label: 'Designation' }, { key: 'shift_code', label: 'Shift' }, { key: 'attendance', label: 'Attendance' }, { label: 'Skills' }]} />
            <TBody>
              {sorted.rows.map((r) => (
                <TR key={r.employee_id}>
                  <Td className="font-semibold text-navy-900">{r.name} <span className="text-xs text-silver-600">{r.code}</span></Td><Td>{r.department_name}</Td><Td>{r.designation ?? '—'}</Td>
                  <Td className="whitespace-nowrap">{r.shift_code ? `${r.shift_code} · ${r.shift_time}` : '—'}</Td>
                  <Td>{r.attendance ? <span className="flex items-center gap-2"><Status value={r.attendance} />{r.in_time ? <span className="text-xs text-silver-600">{r.in_time.slice(0, 5)}–{r.out_time?.slice(0, 5) ?? ''}</span> : null}</span> : r.on_leave ? <Status value="on_leave" /> : <span className="text-xs text-silver-600">Not marked</span>}</Td>
                  <Td className="text-xs">{r.skills || '—'}</Td>
                </TR>
              ))}
              {sorted.rows.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-silver-600">Nobody is posted in Engineering, Design &amp; Production.</td></tr> : null}
            </TBody>
          </Table></TableShell>
        </>
      )}
    </Panel>
  )
}

export function TeamsPage() {
  const { can, canAnywhere } = useSession()
  const sales = can('employee.read') || can('crm.assign') || can('sales.dashboard.read') || canAnywhere('crm.customer.read')
  const production = can('employee.read') || can('prod.read') || can('hr.attendance.read')
  return (
    <>
      <PageHeader title="Department teams" eyebrow={HR_GROUP} icon={<Users className="h-5 w-5" />} />
      <p className="text-sm text-silver-600">HR information that other departments use, read straight from the employee records (nothing is copied).</p>
      {sales ? <SalesTeam /> : null}
      {production ? <WorkforceTable /> : null}
    </>
  )
}

/** The Engineering & Production tab (Department C) showing the same workforce table. */
export function WorkforcePage() {
  return (
    <>
      <PageHeader title="Workforce" eyebrow="Engineering & Production" icon={<Factory className="h-5 w-5" />} />
      <WorkforceTable />
    </>
  )
}
