/** G6 leave: applications with approval, balances and yearly allotment, the leave calendar, leave types and holidays. */
import { useMemo, useState } from 'react'
import { CalendarDays, CalendarHeart, CalendarRange, Palmtree, Scale } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { PageHeader, SearchInput } from '@/components/ui/Layout'
import { SortHead, Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { useSortedRows } from '@/lib/sort'
import { insert, list, rpc, update, type Row } from '@/erp/db'
import { ResourcePage, type ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, Loading, Panel, useAction, useLoad } from '@/erp/ui'
import { departmentTree } from './attendance'
import { col, CsvButton, downloadCsv, HR_GROUP, monthLabel, monthStart, num, refField, SelfRequestDecision, selfField, statusCol, text, usePeople, ymd } from './kit'

const leaveTypeField = () => refField('leave_type_id', 'Leave type', 'p2_g_13_leave_types', { required: true, ref: { table: 'p2_g_13_leave_types', companyOnly: true, label: (r) => `${r.name} (${r.code})${r.paid ? '' : ' · unpaid'}`, where: (r) => r.active } })

/* ------------------------------------------------------------------ applications */

function ApplicationExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const year = Number(String(record.from_date).slice(0, 4))
  const { data: left } = useLoad(() => rpc<number | null>('p2_g_leave_available', { p_employee: record.employee_id, p_type: record.leave_type_id, p_year: year }), [record.id, record.status])
  return (
    <>
      <Panel title="Leave days">
        <p className="text-sm text-navy-900"><b>{num(record.days)}</b> working day(s) requested{record.half_day ? ' (half day)' : ''}. Holidays and weekly offs of the employee's shift are not counted.</p>
        {left !== undefined ? <p className="mt-1 text-sm text-silver-600">{left === null ? 'This leave type has no yearly limit.' : `Balance left in ${year}: ${num(left)} day(s)${record.status === 'submitted' ? ' before this request' : ''}.`}</p> : null}
      </Panel>
      <SelfRequestDecision kind="leave" record={record} reload={reload} approve="hr.leave.approve" read="hr.leave.read" />
    </>
  )
}

export const APPLICATIONS: ResourceDef = {
  key: 'hr-leave-apps', table: 'p2_g_15_leave_applications', title: 'Leave applications', singular: 'Leave application', icon: Palmtree, group: HR_GROUP, companyOwned: true, order: 'from_date',
  create: '*', edit: '*', locked: (r) => r.status !== 'submitted', title_of: (r) => `Leave ${formatDay(r.from_date)}${r.to_date !== r.from_date ? ` – ${formatDay(r.to_date)}` : ''}`,
  columns: [{ key: 'employee_id', label: 'Employee', render: (r, n) => n('employee_id', r.employee_id) }, { key: 'leave_type_id', label: 'Type', render: (r, n) => n('leave_type_id', r.leave_type_id) },
    { key: 'from_date', label: 'From', render: (r) => formatDay(r.from_date) }, { key: 'to_date', label: 'To', render: (r) => formatDay(r.to_date) }, col('days', 'Days'), statusCol()],
  fields: [selfField(), leaveTypeField(), text('from_date', 'From', { type: 'date', required: true }), text('to_date', 'To', { type: 'date', required: true }),
    { key: 'half_day', label: 'Half day (from and to the same day)', type: 'checkbox' }, text('reason', 'Reason', { type: 'textarea', full: true, required: true })],
  defaults: { from_date: ymd(), to_date: ymd(), half_day: false },
  extra: ApplicationExtra,
}
export const LeaveApplicationsPage = () => <ResourcePage key="hr-leave-apps" def={APPLICATIONS} />

/* ------------------------------------------------------------------ balances */

export function LeaveBalancesPage() {
  const { company, can } = useSession()
  const people = usePeople()
  const { run, busy } = useAction()
  const [year, setYear] = useState(new Date().getFullYear())
  const [term, setTerm] = useState('')
  const [editing, setEditing] = useState<Row | null>(null)
  const manage = can('hr.leave.manage')
  const { data, error, reload } = useLoad(async () => {
    const id = company!.id
    const [types, balances, apps] = await Promise.all([
      list('p2_g_13_leave_types', { company_id: id }, 'code'),
      list('p2_g_14_leave_balances', { company_id: id, year }),
      list('p2_g_15_leave_applications', { company_id: id, status: 'approved' }),
    ])
    return { types: types.filter((t) => t.active && t.annual_quota !== null), balances, apps: apps.filter((a) => Number(String(a.from_date).slice(0, 4)) === year) }
  }, [company?.id, year])
  const rows = useMemo(() => {
    if (!data || !people.data) return []
    const t = term.trim().toLowerCase()
    const ids = new Set([...data.balances.map((b) => b.employee_id), ...people.data.employees.filter((e) => e.status !== 'exited').map((e) => e.id)])
    return [...ids].filter((id) => people.employee(id)).map((id) => ({ id, name: people.who(id), code: people.employee(id)?.code ?? '', department: people.department(id) }))
      .filter((r) => !t || `${r.name} ${r.code} ${r.department}`.toLowerCase().includes(t))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, people.data, term])
  const sorted = useSortedRows(rows, { name: (r) => r.name, department: (r) => r.department })
  if (!data || !people.data) return <Loading error={error ?? people.error} />
  const cell = (emp: string, type: Row) => {
    const b = data.balances.find((x) => x.employee_id === emp && x.leave_type_id === type.id)
    const used = data.apps.filter((a) => a.employee_id === emp && a.leave_type_id === type.id).reduce((s, a) => s + Number(a.days), 0)
    const total = b ? Number(b.opening) + Number(b.allotted) + Number(b.adjustment) : 0
    return { b, used, total, left: total - used }
  }
  const allot = () => void run(async () => { const n = await rpc<number>('p2_g_leave_allot', { p_company: company!.id, p_year: year }); await reload(); return n }, `Leave allotted for ${year} (carry-forward included where the type allows it).`)
  const saveEdit = () => void run(async () => {
    const values = { opening: Number(editing!.opening || 0), allotted: Number(editing!.allotted || 0), adjustment: Number(editing!.adjustment || 0), note: editing!.note ?? '' }
    if (editing!.id) await update('p2_g_14_leave_balances', { id: editing!.id }, values, editing!.row_version)
    else await insert('p2_g_14_leave_balances', { company_id: company!.id, employee_id: editing!.employee_id, leave_type_id: editing!.leave_type_id, year, ...values })
    setEditing(null); await reload()
  }, 'Balance saved.')
  const exportCsv = () => downloadCsv(`leave-balances-${year}`, ['Code', 'Employee', 'Department', ...data.types.flatMap((t) => [`${t.code} total`, `${t.code} used`, `${t.code} left`])],
    sorted.rows.map((r) => [r.code, r.name, r.department, ...data.types.flatMap((t) => { const c = cell(r.id, t); return [c.total, c.used, c.left] })]))
  return (
    <>
      <PageHeader title="Leave balances" eyebrow={HR_GROUP} icon={<Scale className="h-5 w-5" />}
        actions={<><CsvButton onClick={exportCsv} />{manage ? <Button loading={busy} onClick={allot}>Allot leave for {year}</Button> : null}</>} />
      <div className="flex flex-wrap items-center gap-2">
        <Select className="w-32" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">{[-1, 0, 1].map((d) => { const y = new Date().getFullYear() + d; return <option key={y} value={y}>{y}</option> })}</Select>
        <SearchInput value={term} onChange={setTerm} placeholder="Search employee…" className="w-full sm:w-64" />
        <span className="text-xs text-silver-600">Each cell: days left of total (used). {manage ? 'Click a cell to set the opening balance or an adjustment.' : ''}</span>
      </div>
      {editing ? (
        <Panel title={`${people.who(editing.employee_id)} · ${data.types.find((t) => t.id === editing.leave_type_id)?.name} · ${year}`}>
          <div className="grid gap-2 sm:grid-cols-5">
            {(['opening', 'allotted', 'adjustment'] as const).map((k) => <label key={k} className="text-xs font-semibold text-silver-600">{k === 'opening' ? 'Opening / carried' : k === 'allotted' ? 'Allotted' : 'Adjustment (±)'}<Input type="number" step="0.5" value={editing[k] ?? 0} onChange={(e) => setEditing({ ...editing, [k]: e.target.value })} /></label>)}
            <label className="text-xs font-semibold text-silver-600 sm:col-span-2">Note<Input value={editing.note ?? ''} onChange={(e) => setEditing({ ...editing, note: e.target.value })} /></label>
          </div>
          <div className="mt-3 flex justify-end gap-2"><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button loading={busy} onClick={saveEdit}>Save</Button></div>
        </Panel>
      ) : null}
      {data.types.length === 0 ? <Panel><p className="text-sm text-silver-600">No leave type with a yearly quota. Add leave types first.</p></Panel> : (
        <TableShell><Table>
          <SortHead sort={sorted.sort} onSort={sorted.cycle} columns={[{ key: 'name', label: 'Employee' }, { key: 'department', label: 'Department' }, ...data.types.map((t) => ({ label: `${t.code}`, align: 'center' as const }))]} />
          <TBody>
            {sorted.rows.map((r) => (
              <TR key={r.id}>
                <Td className="font-semibold text-navy-900">{r.name} <span className="text-xs font-normal text-silver-600">{r.code}</span></Td><Td className="text-xs">{r.department}</Td>
                {data.types.map((t) => {
                  const c = cell(r.id, t)
                  return (
                    <Td key={t.id} align="center">
                      <button type="button" disabled={!manage} className={`rounded px-2 py-0.5 text-sm ${manage ? 'hover:bg-silver-100' : ''} ${c.left < 0 ? 'text-rose-700' : ''}`}
                        onClick={() => setEditing({ ...(c.b ?? { opening: 0, allotted: 0, adjustment: 0, note: '' }), employee_id: r.id, leave_type_id: t.id })}>
                        <b>{num(c.left)}</b><span className="text-xs text-silver-600"> / {num(c.total)} ({num(c.used)})</span>
                      </button>
                    </Td>
                  )
                })}
              </TR>
            ))}
          </TBody>
        </Table></TableShell>
      )}
    </>
  )
}

/* ------------------------------------------------------------------ leave calendar */

export function LeaveCalendarPage() {
  const { company } = useSession()
  const people = usePeople()
  const [month, setMonth] = useState(monthStart().slice(0, 7))
  const [dept, setDept] = useState('')
  const { data, error } = useLoad(async () => {
    const id = company!.id
    const [apps, holidays, types] = await Promise.all([list('p2_g_15_leave_applications', { company_id: id }), list('p2_g_16_holidays', { company_id: id }, 'holiday_date'), list('p2_g_13_leave_types', { company_id: id })])
    return { apps: apps.filter((a) => ['approved', 'submitted'].includes(a.status)), holidays, types }
  }, [company?.id])
  if (!data || !people.data) return <Loading error={error ?? people.error} />
  const first = new Date(`${month}-01T00:00:00`)
  const days = Array.from({ length: new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate() }, (_, i) => ymd(new Date(first.getFullYear(), first.getMonth(), i + 1)))
  const inDept = dept ? departmentTree(people.data.departments, dept) : null
  const apps = data.apps.filter((a) => a.to_date >= days[0] && a.from_date <= days.at(-1)! && (!inDept || inDept.has(people.post(a.employee_id)?.department_id)))
  const who = [...new Set(apps.map((a) => a.employee_id))].sort((a, b) => people.who(a).localeCompare(people.who(b)))
  const holiday = (d: string) => data.holidays.find((h) => h.holiday_date === d)
  const typeCode = (id: string) => data.types.find((t) => t.id === id)?.code ?? '·'
  return (
    <>
      <PageHeader title="Leave calendar" eyebrow={HR_GROUP} icon={<CalendarRange className="h-5 w-5" />} />
      <div className="flex flex-wrap items-center gap-2">
        <Input type="month" className="w-44" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
        <Select className="w-56" value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department"><option value="">All departments</option>{people.data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        <span className="text-sm text-silver-600">{monthLabel(`${month}-01`)} · <span className="rounded bg-emerald-100 px-1">approved</span> <span className="rounded bg-amber-100 px-1">waiting</span> <span className="rounded bg-sky-100 px-1">holiday</span></span>
      </div>
      <div className="overflow-x-auto rounded-xl bg-surface ring-1 ring-silver-200">
        <table className="text-xs">
          <thead><tr><th className="sticky left-0 bg-surface px-2 py-1.5 text-left">Employee</th>{days.map((d) => { const h = holiday(d); const wd = new Date(`${d}T00:00:00`).getDay(); return <th key={d} title={h?.name} className={`w-7 px-0.5 py-1.5 text-center ${h ? 'bg-sky-100' : wd === 0 ? 'bg-silver-100' : ''}`}>{Number(d.slice(8))}</th> })}</tr></thead>
          <tbody className="divide-y divide-silver-200">
            {who.map((e) => (
              <tr key={e}>
                <td className="sticky left-0 bg-surface px-2 py-1 whitespace-nowrap">{people.who(e)}</td>
                {days.map((d) => {
                  const a = apps.find((x) => x.employee_id === e && x.from_date <= d && x.to_date >= d)
                  return <td key={d} title={a ? `${typeCode(a.leave_type_id)} · ${a.status}` : undefined} className={`text-center ${a ? (a.status === 'approved' ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900') : holiday(d) ? 'bg-sky-50' : ''}`}>{a ? (a.half_day ? '½' : typeCode(a.leave_type_id)) : ''}</td>
                })}
              </tr>
            ))}
            {who.length === 0 ? <tr><td colSpan={days.length + 1} className="px-4 py-8 text-center text-sm text-silver-600">Nobody is on leave this month.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ leave types and holidays */

export const LEAVE_TYPES: ResourceDef = {
  key: 'hr-leave-types', table: 'p2_g_13_leave_types', title: 'Leave types', singular: 'Leave type', icon: CalendarDays, group: HR_GROUP, companyOwned: true, order: 'code',
  create: 'hr.leave.manage', edit: 'hr.leave.manage', title_of: (r) => `${r.name} (${r.code})`,
  columns: [col('code', 'Code'), col('name', 'Leave type'), { key: 'annual_quota', label: 'Days a year', render: (r) => (r.annual_quota === null ? 'No limit' : num(r.annual_quota)) },
    { key: 'paid', label: 'Paid', render: (r) => (r.paid ? 'Yes' : 'No') }, { key: 'carry_forward', label: 'Carry forward', render: (r) => (r.carry_forward ? `Up to ${num(r.max_carry)}` : 'No') }, { key: 'active', label: 'Active', render: (r) => (r.active ? 'Yes' : 'No') }],
  fields: [text('code', 'Code', { required: true }), text('name', 'Name', { required: true }), text('annual_quota', 'Days a year (empty: no limit)', { type: 'number' }), text('max_carry', 'Most days carried to next year', { type: 'number' }),
    { key: 'paid', label: 'Paid leave', type: 'checkbox' }, { key: 'carry_forward', label: 'Unused days carry forward', type: 'checkbox' }, { key: 'allow_half_day', label: 'Half day allowed', type: 'checkbox' },
    { key: 'needs_document', label: 'Needs a supporting document', type: 'checkbox' }, { key: 'active', label: 'Active', type: 'checkbox' }],
  defaults: { paid: true, allow_half_day: true, active: true, max_carry: 0 },
}
export const LeaveTypesPage = () => <ResourcePage key="hr-leave-types" def={LEAVE_TYPES} />

export const HOLIDAYS: ResourceDef = {
  key: 'hr-holidays', table: 'p2_g_16_holidays', title: 'Holidays', singular: 'Holiday', icon: CalendarHeart, group: HR_GROUP, companyOwned: true, order: 'holiday_date',
  create: 'hr.leave.manage', edit: 'hr.leave.manage', title_of: (r) => `${r.name} · ${formatDay(r.holiday_date)}`,
  columns: [{ key: 'holiday_date', label: 'Date', render: (r) => formatDay(r.holiday_date), sortValue: (r) => r.holiday_date }, col('name', 'Holiday'), { key: 'branch_id', label: 'Branch', render: (r, n) => (r.branch_id ? n('branch_id', r.branch_id) : 'All branches') },
    { key: 'optional', label: 'Optional', render: (r) => (r.optional ? 'Yes' : '') }, { key: 'notified_at', label: 'Announced', render: (r) => (r.notified_at ? formatDay(r.notified_at) : '—') }],
  fields: [text('holiday_date', 'Date', { type: 'date', required: true }), text('name', 'Name', { required: true }), { ...refField('branch_id', 'Branch (empty: all branches)', 'branches'), nullable: true }, { key: 'optional', label: 'Optional holiday', type: 'checkbox' }],
}

export function HolidaysPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const year = new Date().getFullYear()
  const announce = (y: number) => void run(() => rpc('p2_g_holidays_announce', { p_company: company!.id, p_year: y }), `Holidays of ${y} announced to everyone in the company.`)
  return (
    <>
      <ResourcePage key="hr-holidays" def={HOLIDAYS} />
      {can('hr.leave.manage') ? (
        <Panel title="Announce the holiday list">
          <p className="mb-2 text-sm text-silver-600">Sends every member of the company a notification with a link to the holiday list. Holidays are left out of leave days and attendance counts on their own.</p>
          <div className="flex gap-2"><Button variant="outline" loading={busy} onClick={() => announce(year)}>Announce {year}</Button><Button variant="ghost" disabled={busy} onClick={() => announce(year + 1)}>Announce {year + 1}</Button></div>
        </Panel>
      ) : null}
    </>
  )
}
