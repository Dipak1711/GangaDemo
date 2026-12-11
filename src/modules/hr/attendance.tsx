/** G4 attendance and G5 shifts: the daily register, monthly summary, corrections, overtime (G7 claims), shift master and shift assignments. */
import { useEffect, useMemo, useState } from 'react'
import { CalendarCheck, CalendarClock, Clock, Hourglass, Repeat, Save } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Checkbox, Input, Select } from '@/components/ui/Form'
import { PageHeader, SearchInput } from '@/components/ui/Layout'
import { SortHead, Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { useSortedRows } from '@/lib/sort'
import { list, rpc, update, type Row } from '@/erp/db'
import { ResourcePage, type ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, label, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'
import { col, CsvButton, downloadCsv, employeeField, HR_GROUP, hhmm, monthLabel, monthStart, num, opts, refField, SelfRequestDecision, selfField, statusCol, text, usePeople, ymd } from './kit'

const DAY_STATUS = ['present', 'absent', 'half_day', 'weekly_off', 'holiday', 'on_leave'] as const
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The department and everything under it. */
export function departmentTree(departments: Row[], top: string): Set<string> {
  const out = new Set([top])
  let grew = true
  while (grew) { grew = false; for (const d of departments) if (d.parent_id && out.has(d.parent_id) && !out.has(d.id)) { out.add(d.id); grew = true } }
  return out
}

/* ------------------------------------------------------------------ daily register */

interface Entry { status: string; in_time: string; out_time: string; note: string }

export function AttendanceRegisterPage() {
  const { company, can } = useSession()
  const people = usePeople()
  const { run, busy } = useAction()
  const [day, setDay] = useState(ymd())
  const [dept, setDept] = useState('')
  const [term, setTerm] = useState('')
  const [edits, setEdits] = useState<Record<string, Entry>>({})
  const manage = can('hr.attendance.manage')
  const { data, error, reload } = useLoad(() => list('p2_g_11_attendance', { company_id: company!.id, work_date: day }), [company?.id, day])
  const { data: shifts } = useLoad(() => list('p2_g_09_shifts', { company_id: company!.id }), [company?.id])
  useEffect(() => setEdits({}), [day])
  const saved = useMemo(() => new Map((data ?? []).map((a) => [a.employee_id, a])), [data])
  const rows = useMemo(() => {
    if (!people.data) return []
    const inDept = dept ? departmentTree(people.data.departments, dept) : null
    const t = term.trim().toLowerCase()
    return people.data.employees
      .filter((e) => (e.status !== 'exited' || (e.exit_date && e.exit_date >= day)) && (!e.joining_date || e.joining_date <= day))
      .filter((e) => !inDept || inDept.has(people.post(e.id)?.department_id))
      .filter((e) => !t || `${people.who(e.id)} ${e.code}`.toLowerCase().includes(t))
      .map((e) => ({ e, a: saved.get(e.id), name: people.who(e.id), department: people.department(e.id) }))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people.data, saved, dept, term, day])
  const sorted = useSortedRows(rows, { name: (r) => r.name, code: (r) => r.e.code, department: (r) => r.department, status: (r) => (edits[r.e.id]?.status ?? r.a?.status ?? ''), late: (r) => r.a?.late_minutes ?? 0 })
  if (!people.data || !data) return <Loading error={error ?? people.error} />

  const entry = (id: string): Entry => edits[id] ?? { status: saved.get(id)?.status ?? '', in_time: hhmm(saved.get(id)?.in_time).replace('—', ''), out_time: hhmm(saved.get(id)?.out_time).replace('—', ''), note: saved.get(id)?.note ?? '' }
  const change = (id: string, patch: Partial<Entry>) => setEdits((cur) => ({ ...cur, [id]: { ...entry(id), ...patch } }))
  const markAll = (status: string) => setEdits((cur) => {
    const next = { ...cur }
    for (const r of rows) if (!r.a && !cur[r.e.id]?.status) next[r.e.id] = { ...entry(r.e.id), status }
    return next
  })
  const changed = Object.keys(edits)
  const save = () => void run(async () => {
    const payload = changed.map((id) => ({ employee_id: id, ...edits[id] }))
    await rpc('p2_g_attendance_save', { p_company: company!.id, p_day: day, p_rows: payload })
    setEdits({}); await reload()
  }, `Attendance saved for ${changed.length} employee(s).`)
  const counts = DAY_STATUS.map((s) => [s, rows.filter((r) => entry(r.e.id).status === s).length] as const)
  const shiftName = (id?: string) => shifts?.find((s) => s.id === id)?.code ?? ''

  return (
    <>
      <PageHeader title="Attendance register" eyebrow={HR_GROUP} icon={<CalendarCheck className="h-5 w-5" />}
        actions={manage ? <Button icon={<Save className="h-4 w-4" />} loading={busy} disabled={!changed.length} onClick={save}>Save {changed.length ? `(${changed.length})` : ''}</Button> : null} />
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" className="w-44" value={day} max={ymd()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Day" />
        <Select className="w-56" value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department"><option value="">All departments</option>{people.data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        <SearchInput value={term} onChange={setTerm} placeholder="Search employee…" className="w-full sm:w-64" />
        {manage ? <><Button size="sm" variant="outline" onClick={() => markAll('present')}>Mark unmarked present</Button><Button size="sm" variant="ghost" onClick={() => markAll('weekly_off')}>Mark unmarked weekly off</Button></> : null}
      </div>
      <div className="flex flex-wrap gap-2 text-xs">{counts.map(([s, n]) => <span key={s} className="rounded-full bg-silver-100 px-2.5 py-1 ring-1 ring-silver-200">{label(s)}: <b>{n}</b></span>)}<span className="rounded-full bg-silver-100 px-2.5 py-1 ring-1 ring-silver-200">Not marked: <b>{rows.filter((r) => !entry(r.e.id).status).length}</b></span></div>
      <TableShell><Table>
        <SortHead sort={sorted.sort} onSort={sorted.cycle} columns={[{ key: 'name', label: 'Employee' }, { key: 'department', label: 'Department' }, { key: 'status', label: 'Status' }, { label: 'In' }, { label: 'Out' }, { key: 'late', label: 'Late / early / extra (min)' }, { label: 'Note' }]} />
        <TBody>
          {sorted.rows.map(({ e, a, name, department }) => {
            const v = entry(e.id)
            const fromLeave = a?.source === 'leave'
            const off = !manage || fromLeave
            return (
              <TR key={e.id} className={edits[e.id] ? 'bg-amber-50/60' : undefined}>
                <Td className="font-semibold text-navy-900">{name} <span className="text-xs font-normal text-silver-600">{e.code}</span>{a?.shift_id ? <span className="ml-1 text-[11px] text-silver-600">· {shiftName(a.shift_id)}</span> : null}</Td>
                <Td className="text-xs">{department}</Td>
                <Td>{off ? (v.status ? <span title={fromLeave ? 'From approved leave' : undefined}><Status value={v.status} /></span> : '—') : (
                  <Select className="w-32" aria-label="Status" value={v.status} onChange={(ev) => change(e.id, { status: ev.target.value })}><option value="">Not marked</option>{DAY_STATUS.map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>)}</Td>
                <Td>{off || !['present', 'half_day'].includes(v.status) ? hhmm(a?.in_time) : <Input type="time" className="w-28" aria-label="In" value={v.in_time} onChange={(ev) => change(e.id, { in_time: ev.target.value })} />}</Td>
                <Td>{off || !['present', 'half_day'].includes(v.status) ? hhmm(a?.out_time) : <Input type="time" className="w-28" aria-label="Out" value={v.out_time} onChange={(ev) => change(e.id, { out_time: ev.target.value })} />}</Td>
                <Td className="text-xs whitespace-nowrap">{a ? <><span className={a.late_minutes ? 'font-semibold text-amber-700' : ''}>{a.late_minutes}</span> / {a.early_minutes} / {a.extra_minutes}</> : '—'}</Td>
                <Td>{off ? a?.note || '—' : <Input className="min-w-40" aria-label="Note" value={v.note} onChange={(ev) => change(e.id, { note: ev.target.value })} />}</Td>
              </TR>
            )
          })}
          {sorted.rows.length === 0 ? <tr><td colSpan={7} className="px-4 py-10 text-center text-sm text-silver-600">No employees to show.</td></tr> : null}
        </TBody>
      </Table></TableShell>
      <p className="text-xs text-silver-600">Late, early and extra minutes are worked out from each employee's shift when the day is saved. Days on approved leave are filled in by the leave approval and cannot be changed here.</p>
    </>
  )
}

/* ------------------------------------------------------------------ monthly summary */

export function AttendanceMonthPage() {
  const { company } = useSession()
  const people = usePeople()
  const [month, setMonth] = useState(monthStart().slice(0, 7))
  const [dept, setDept] = useState('')
  const { data, error } = useLoad(() => rpc<Row[]>('p2_g_attendance_month', { p_company: company!.id, p_month: `${month}-01` }), [company?.id, month])
  const rows = useMemo(() => {
    if (!data || !people.data) return []
    const inDept = dept ? departmentTree(people.data.departments, dept) : null
    return data.filter((r) => !inDept || inDept.has(people.post(r.employee_id)?.department_id)).map((r): Row => ({ ...r, name: people.who(r.employee_id), code: people.employee(r.employee_id)?.code ?? '', department: people.department(r.employee_id) }))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, people.data, dept])
  const keys = ['present', 'half_day', 'absent', 'on_leave', 'weekly_off', 'holiday', 'late_days', 'late_minutes', 'extra_minutes', 'marked'] as const
  const sorted = useSortedRows(rows, { name: (r) => r.name, department: (r) => r.department, ...Object.fromEntries(keys.map((k) => [k, (r: Row) => Number(r[k])])) })
  if (!data || !people.data) return <Loading error={error ?? people.error} />
  const exportCsv = () => downloadCsv(`attendance-${month}`, ['Code', 'Employee', 'Department', ...keys.map(label)], sorted.rows.map((r) => [r.code, r.name, r.department, ...keys.map((k) => r[k])]))
  return (
    <>
      <PageHeader title="Monthly attendance" eyebrow={HR_GROUP} icon={<CalendarClock className="h-5 w-5" />} actions={<CsvButton onClick={exportCsv} />} />
      <div className="flex flex-wrap items-center gap-2">
        <Input type="month" className="w-44" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
        <Select className="w-56" value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department"><option value="">All departments</option>{people.data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        <span className="text-sm text-silver-600">{monthLabel(`${month}-01`)} · {rows.length} employee(s) with entries</span>
      </div>
      <TableShell><Table>
        <SortHead sort={sorted.sort} onSort={sorted.cycle} columns={[{ key: 'name', label: 'Employee' }, { key: 'department', label: 'Department' }, ...keys.map((k) => ({ key: k, label: label(k), align: 'right' as const }))]} />
        <TBody>
          {sorted.rows.map((r) => <TR key={r.employee_id}><Td className="font-semibold text-navy-900">{r.name} <span className="text-xs font-normal text-silver-600">{r.code}</span></Td><Td className="text-xs">{r.department}</Td>{keys.map((k) => <Td key={k} align="right">{num(r[k])}</Td>)}</TR>)}
          {sorted.rows.length === 0 ? <tr><td colSpan={keys.length + 2} className="px-4 py-10 text-center text-sm text-silver-600">No attendance marked for this month.</td></tr> : null}
        </TBody>
      </Table></TableShell>
    </>
  )
}

/* ------------------------------------------------------------------ corrections and overtime (self-service requests) */

export const CORRECTIONS: ResourceDef = {
  key: 'hr-corrections', table: 'p2_g_12_attendance_corrections', title: 'Attendance corrections', singular: 'Attendance correction', icon: Repeat, group: HR_GROUP, companyOwned: true, order: 'created_at',
  create: '*', edit: '*', locked: (r) => r.status !== 'submitted', title_of: (r) => `Correction for ${formatDay(r.work_date)}`,
  columns: [{ key: 'employee_id', label: 'Employee', render: (r, n) => n('employee_id', r.employee_id) }, { key: 'work_date', label: 'Day', render: (r) => formatDay(r.work_date) },
    { key: 'requested_status', label: 'Requested', render: (r) => label(r.requested_status) }, { key: 'in_time', label: 'In / out', render: (r) => `${hhmm(r.in_time)} – ${hhmm(r.out_time)}` }, statusCol()],
  fields: [selfField(), { ...text('work_date', 'Day', { type: 'date', required: true }), readOnlyOnEdit: true }, { key: 'requested_status', label: 'Should be', type: 'select', required: true, options: opts('present', 'half_day', 'absent', 'weekly_off', 'holiday') },
    text('in_time', 'In time', { type: 'time' }), text('out_time', 'Out time', { type: 'time' }), text('reason', 'Reason', { type: 'textarea', full: true, required: true })],
  defaults: { requested_status: 'present', work_date: ymd() },
  extra: ({ record, reload }) => <SelfRequestDecision kind="correction" record={record} reload={reload} approve="hr.attendance.approve" read="hr.attendance.read" />,
}

export const OVERTIME: ResourceDef = {
  key: 'hr-overtime', table: 'p2_g_17_overtime', title: 'Overtime', singular: 'Overtime claim', icon: Hourglass, group: HR_GROUP, companyOwned: true, order: 'work_date',
  create: '*', edit: '*', locked: (r) => r.status !== 'submitted', title_of: (r) => `Overtime on ${formatDay(r.work_date)}`,
  columns: [{ key: 'employee_id', label: 'Employee', render: (r, n) => n('employee_id', r.employee_id) }, { key: 'work_date', label: 'Day', render: (r) => formatDay(r.work_date) },
    col('hours', 'Hours'), { key: 'rate', label: 'Rate', render: (r) => `${r.rate}×` }, col('reason', 'Reason'), statusCol()],
  fields: [selfField(), text('work_date', 'Day', { type: 'date', required: true }), text('hours', 'Hours', { type: 'number', required: true }),
    { key: 'rate', label: 'Rate', type: 'select', required: true, options: [['1', '1× (normal)'], ['1.5', '1.5×'], ['2', '2× (holiday)']] }, text('reason', 'Work done', { type: 'textarea', full: true, required: true })],
  defaults: { rate: '1.5', work_date: ymd() },
  extra: ({ record, reload }) => <SelfRequestDecision kind="overtime" record={record} reload={reload} approve="hr.attendance.approve" read="hr.attendance.read" />,
}

/* ------------------------------------------------------------------ shifts */

function WeeklyOffPanel({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const [days, setDays] = useState<number[]>(record.weekly_off ?? [0])
  const editable = can('hr.attendance.manage')
  const dirty = [...days].sort().join() !== [...(record.weekly_off ?? [])].sort().join()
  const save = () => void run(async () => { await update('p2_g_09_shifts', { id: record.id }, { weekly_off: [...days].sort() }, record.row_version); await reload() }, 'Weekly off days saved.')
  return (
    <Panel title="Weekly off days" action={editable && dirty ? <Button size="sm" loading={busy} onClick={save}>Save</Button> : null}>
      <div className="flex flex-wrap gap-4">
        {WEEKDAYS.map((w, i) => <Checkbox key={w} label={w} checked={days.includes(i)} disabled={!editable || busy} onChange={(e) => setDays(e.target.checked ? [...days, i] : days.filter((d) => d !== i))} />)}
      </div>
      <p className="mt-2 text-xs text-silver-600">Weekly offs are left out of leave days and the payroll day count. Employees without a shift of their own or their department's use the default shift.</p>
    </Panel>
  )
}

export const SHIFTS: ResourceDef = {
  key: 'hr-shifts', table: 'p2_g_09_shifts', title: 'Shifts', singular: 'Shift', icon: Clock, group: HR_GROUP, companyOwned: true, order: 'code',
  create: 'hr.attendance.manage', edit: 'hr.attendance.manage', title_of: (r) => `${r.name} (${r.code})`,
  columns: [col('code', 'Code'), col('name', 'Shift'), { key: 'start_time', label: 'Timing', render: (r) => `${hhmm(r.start_time)} – ${hhmm(r.end_time)}` }, col('grace_minutes', 'Grace (min)'),
    { key: 'weekly_off', label: 'Weekly off', render: (r) => (r.weekly_off ?? []).map((d: number) => WEEKDAYS[d]).join(', ') || '—', sortable: false },
    { key: 'is_default', label: 'Default', render: (r) => (r.is_default ? 'Yes' : '') }, { key: 'active', label: 'Active', render: (r) => (r.active ? 'Yes' : 'No') }],
  fields: [text('code', 'Code', { required: true }), text('name', 'Name', { required: true }), text('start_time', 'Starts', { type: 'time', required: true }), text('end_time', 'Ends', { type: 'time', required: true }),
    text('break_minutes', 'Break (minutes)', { type: 'number' }), text('grace_minutes', 'Grace for late (minutes)', { type: 'number' }),
    { key: 'ot_eligible', label: 'Overtime allowed', type: 'checkbox' }, { key: 'is_default', label: 'Default shift of the company', type: 'checkbox' }, { key: 'active', label: 'Active', type: 'checkbox' }],
  defaults: { start_time: '09:00', end_time: '18:00', break_minutes: 60, grace_minutes: 10, ot_eligible: true, active: true },
  extra: WeeklyOffPanel,
}

/* ------------------------------------------------------------------ shift assignments */

export const SHIFT_ASSIGNMENTS: ResourceDef = {
  key: 'hr-shift-assign', table: 'p2_g_10_shift_assignments', title: 'Shift assignments', singular: 'Shift assignment', icon: Repeat, group: HR_GROUP, companyOwned: true, order: 'effective_from',
  create: '*', edit: '*', locked: (r) => ['rejected', 'cancelled'].includes(r.status), title_of: (r) => `Shift from ${formatDay(r.effective_from)}`,
  columns: [{ key: 'shift_id', label: 'Shift', render: (r, n) => n('shift_id', r.shift_id) }, { key: 'employee_id', label: 'For', render: (r, n) => (r.employee_id ? n('employee_id', r.employee_id) : `Department: ${n('department_id', r.department_id)}`) },
    { key: 'effective_from', label: 'From', render: (r) => formatDay(r.effective_from) }, { key: 'effective_to', label: 'Until', render: (r) => formatDay(r.effective_to) }, statusCol()],
  fields: [refField('shift_id', 'Shift', 'p2_g_09_shifts', { required: true, ref: { table: 'p2_g_09_shifts', companyOnly: true, label: (r) => `${r.name} (${r.code}) ${String(r.start_time).slice(0, 5)}–${String(r.end_time).slice(0, 5)}`, where: (r) => r.active } }),
    { ...employeeField('employee_id', 'Employee'), nullable: true, readOnlyOnEdit: true }, { ...refField('department_id', 'or whole department', 'departments'), nullable: true, readOnlyOnEdit: true },
    text('effective_from', 'From', { type: 'date', required: true }), text('effective_to', 'Until', { type: 'date' }), text('reason', 'Reason (needed for a change request)', { type: 'textarea', full: true })],
  defaults: { effective_from: ymd() },
  extra: ({ record, reload }) => (record.status === 'submitted' || record.decided_at ? <SelfRequestDecision kind="shift" record={record} reload={reload} approve="hr.attendance.approve" read="hr.attendance.read" /> : null),
}

export const CorrectionsPage = () => <ResourcePage key="hr-corrections" def={CORRECTIONS} />
export const OvertimePage = () => <ResourcePage key="hr-overtime" def={OVERTIME} />
export const ShiftsPage = () => <ResourcePage key="hr-shifts" def={SHIFTS} />
export const ShiftAssignmentsPage = () => <ResourcePage key="hr-shift-assign" def={SHIFT_ASSIGNMENTS} />
