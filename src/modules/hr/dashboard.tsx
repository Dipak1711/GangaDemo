/** G14 HR dashboard and reports: figures from p2_g_hr_summary (no personal details) and CSV reports from what the user may see. */
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3, FileSpreadsheet, LayoutDashboard, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { PageHeader, ProgressBar } from '@/components/ui/Layout'
import { SortHead, Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { useSortedRows } from '@/lib/sort'
import { list, rpc, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { formatDay, label, Loading, Panel, useAction, useLoad } from '@/erp/ui'
import { CsvButton, downloadCsv, Figure, HR_GROUP, monthLabel, monthStart, num, usePeople } from './kit'

type Summary = Record<string, any>

function Breakdown({ title, data, to, empty = 'Nothing yet.' }: { title: string; data: Record<string, number> | Array<{ name: string; count: number }>; to?: string; empty?: string }) {
  const rows = Array.isArray(data) ? data.map((d) => [d.name, Number(d.count)] as const) : Object.entries(data ?? {}).map(([k, v]) => [label(k), Number(v)] as const)
  const max = Math.max(1, ...rows.map(([, v]) => v))
  return (
    <Panel title={title} action={to ? <Link className="text-sm font-semibold text-sapphire-700 hover:underline" to={to}>Open</Link> : null}>
      {rows.length === 0 ? <p className="text-sm text-silver-600">{empty}</p> : (
        <ul className="flex flex-col gap-2 text-sm">
          {rows.map(([k, v]) => <li key={k} className="grid grid-cols-[minmax(0,10rem)_1fr_3rem] items-center gap-2"><span className="truncate text-navy-800">{k}</span><ProgressBar value={(100 * v) / max} tone="navy" /><span className="text-right font-semibold tnum">{num(v)}</span></li>)}
        </ul>
      )}
    </Panel>
  )
}

export function HrDashboardPage() {
  const { company } = useSession()
  const [month, setMonth] = useState(monthStart().slice(0, 7))
  const { data: s, error } = useLoad(() => rpc<Summary>('p2_g_hr_summary', { p_company: company!.id, p_month: `${month}-01` }), [company?.id, month])
  if (!s) return <Loading error={error} />
  const today = s.attendance_today ?? {}
  const marked = Object.values(today).reduce<number>((a, b) => a + Number(b), 0)
  const approvals = Number(s.leave_pending) + Number(s.corrections_pending) + Number(s.overtime_pending) + Number(s.requests_pending)
  return (
    <>
      <PageHeader title="HR dashboard" eyebrow={HR_GROUP} icon={<LayoutDashboard className="h-5 w-5" />}
        actions={<Input type="month" className="w-44" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Employees on roll" value={num(s.headcount)} hint={`${num(s.unassigned)} without a department`} to="/hr/employees" />
        <Figure label={`Joined · ${monthLabel(s.month)}`} value={num(s.joined_month)} hint={`${num(s.joined_year)} this year`} tone="green" />
        <Figure label={`Left · ${monthLabel(s.month)}`} value={num(s.exited_month)} hint={`${num(s.exited_year)} this year · ${num(s.exits_open)} exits open`} tone="red" to="/hr/lifecycle/exits" />
        <Figure label="Attendance rate (month)" value={s.attendance_month_rate === null ? '—' : `${num(s.attendance_month_rate)}%`} hint={`${num(s.late_month)} late arrivals`} tone="blue" to="/hr/attendance/month" />
        <Figure label="Today" value={`${num(today.present ?? 0)} present`} hint={`${num(marked)} marked · ${num(s.on_leave_today)} on leave`} to="/hr/attendance/register" />
        <Figure label="Waiting for approval" value={num(approvals)} hint={`Leave ${num(s.leave_pending)} · corrections ${num(s.corrections_pending)} · OT ${num(s.overtime_pending)} · manpower ${num(s.requests_pending)}`} tone={approvals ? 'orange' : 'navy'} to="/hr/leave/applications" />
        <Figure label="Open positions" value={num(s.openings)} hint={`${num(s.interviews_week)} interviews in the next 7 days`} to="/hr/recruitment/openings" />
        <Figure label="Onboarding in progress" value={num(s.onboarding_open)} hint={`${num(s.helpdesk_open)} helpdesk requests open`} to="/hr/lifecycle/onboarding" />
        <Figure label="Employee documents" value={num(s.documents_expiring)} hint={`expire within 30 days · ${num(s.documents_expired)} already expired`} tone={s.documents_expired ? 'red' : 'navy'} to="/hr/employees/documents" />
        <Figure label="Overtime (month)" value={`${num(s.overtime_month_hours)} h`} hint="approved hours" to="/hr/attendance/overtime" />
        <Figure label="Training hours (year)" value={num(s.training_hours_year)} hint="completed by participants" tone="green" to="/hr/training/programs" />
        <Figure label="Payroll" value={s.payroll ? label(s.payroll.status) : '—'} hint={s.payroll ? `${monthLabel(s.payroll.month)} · ${num(s.payroll.employees)} employees` : 'No month started'} to="/hr/payroll/runs" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Breakdown title="Headcount by department" data={s.by_department ?? []} to="/hr/employees" />
        <Breakdown title="Employment type" data={s.by_type ?? {}} />
        <Breakdown title="Attendance today" data={today} to="/hr/attendance/register" empty="Not marked yet today." />
        <Breakdown title={`Leave taken · ${monthLabel(s.month)}`} data={(s.leave_month ?? []).map((l: Row) => ({ name: l.type, count: l.days }))} to="/hr/leave/calendar" />
        <Breakdown title="Recruitment pipeline" data={s.candidates ?? {}} to="/hr/recruitment/candidates" />
        <Breakdown title="Appraisals in open cycles" data={s.appraisals ?? {}} to="/hr/performance/appraisals" />
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ reports */

const REPORTS = [
  ['master', 'Employee master'],
  ['movement', 'Joiners and leavers'],
  ['leave', 'Leave taken by employee'],
  ['training', 'Training completion'],
] as const
type ReportKey = (typeof REPORTS)[number][0]

export function HrReportsPage() {
  const { company, can } = useSession()
  const people = usePeople()
  const { run, busy } = useAction()
  const [report, setReport] = useState<ReportKey>('master')
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`)
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10))
  const { data, error } = useLoad(async () => {
    const id = company!.id
    const [profiles, apps, types, participants, programs] = await Promise.all([
      list('p2_g_01_employee_profiles', { company_id: id }), list('p2_g_15_leave_applications', { company_id: id, status: 'approved' }), list('p2_g_13_leave_types', { company_id: id }, 'code'),
      list('p2_g_23_training_participants', { company_id: id }), list('p2_g_22_training_programs', { company_id: id }),
    ])
    return { profiles, apps, types, participants, programs }
  }, [company?.id])

  const table = useMemo((): { header: string[]; rows: Array<Array<string | number>> } => {
    if (!data || !people.data) return { header: [], rows: [] }
    const emps = people.data.employees
    const profile = (id: string) => data.profiles.find((p) => p.employee_id === id)
    if (report === 'master') return {
      header: ['Code', 'Name', 'Department', 'Designation', 'Reports to', 'Employment type', 'HR status', 'Joined', 'Left'],
      rows: emps.map((e) => [e.code, people.who(e.id), people.department(e.id), people.designation(e.id), people.manager(e.id), label(profile(e.id)?.employment_type ?? 'permanent'), label(profile(e.id)?.hr_status ?? (e.status === 'exited' ? 'resigned' : 'active')), e.joining_date ?? '', e.exit_date ?? '']),
    }
    if (report === 'movement') return {
      header: ['Code', 'Name', 'Department', 'Movement', 'Date'],
      rows: [...emps.filter((e) => e.joining_date && e.joining_date >= from && e.joining_date <= to).map((e) => [e.code, people.who(e.id), people.department(e.id), 'Joined', e.joining_date]),
        ...emps.filter((e) => e.exit_date && e.exit_date >= from && e.exit_date <= to).map((e) => [e.code, people.who(e.id), people.department(e.id), 'Left', e.exit_date])],
    }
    if (report === 'leave') {
      const apps = data.apps.filter((a) => a.from_date <= to && a.to_date >= from)
      const ids = [...new Set(apps.map((a) => a.employee_id))]
      return {
        header: ['Code', 'Name', 'Department', ...data.types.map((t) => t.code), 'Total days'],
        rows: ids.map((id) => { const mine = apps.filter((a) => a.employee_id === id); const by = data.types.map((t) => mine.filter((a) => a.leave_type_id === t.id).reduce((s, a) => s + Number(a.days), 0)); return [people.employee(id)?.code ?? '', people.who(id), people.department(id), ...by, by.reduce((a, b) => a + b, 0)] }),
      }
    }
    return {
      header: ['Programme', 'Category', 'Employee', 'Department', 'Status', 'Score', 'Completed on', 'Hours'],
      rows: data.participants.map((p) => { const g = data.programs.find((x) => x.id === p.program_id); return { p, g } })
        .filter(({ p, g }) => { const d = p.completed_on ?? g?.ends_on ?? g?.starts_on; return !d || (d >= from && d <= to) })
        .map(({ p, g }) => [g?.title ?? '', label(g?.category ?? ''), people.who(p.employee_id), people.department(p.employee_id), label(p.status), p.score ?? '', p.completed_on ?? '', p.status === 'completed' ? Number(g?.hours ?? 0) : 0]),
    }
  }, [data, people.data, report, from, to])
  const sorted = useSortedRows(table.rows, Object.fromEntries(table.header.map((h, i) => [String(i), (r: Array<string | number>) => r[i]])))
  if (!data || !people.data) return <Loading error={error ?? people.error} />
  const sync = () => void run(async () => { const n = await rpc<number>('p2_g_sync_targets', { p_company: company!.id }); if (!n) throw new Error('No new readings: no approved management target uses an HR measure, or the readings are already up to date.') }, 'HR readings added to management targets.')
  const dated = report !== 'master'
  return (
    <>
      <PageHeader title="HR reports" eyebrow={HR_GROUP} icon={<BarChart3 className="h-5 w-5" />} actions={<CsvButton onClick={() => downloadCsv(`hr-${report}-${from}-${to}`, table.header, sorted.rows)} />} />
      <div className="flex flex-wrap items-center gap-2">
        <Select className="w-60" aria-label="Report" value={report} onChange={(e) => setReport(e.target.value as ReportKey)}>{REPORTS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select>
        {dated ? <><Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" /><span className="text-sm text-silver-600">to</span><Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" /></> : null}
        <span className="text-sm text-silver-600">{sorted.rows.length} row(s){dated ? ` · ${formatDay(from)} – ${formatDay(to)}` : ''}</span>
      </div>
      <TableShell><Table>
        <SortHead sort={sorted.sort} onSort={sorted.cycle} columns={table.header.map((h, i) => ({ key: String(i), label: h }))} />
        <TBody>
          {sorted.rows.slice(0, 500).map((r, n) => <TR key={n}>{r.map((c, i) => <Td key={i} align={typeof c === 'number' ? 'right' : 'left'}>{typeof c === 'number' ? num(c) : c || '—'}</Td>)}</TR>)}
          {sorted.rows.length === 0 ? <tr><td colSpan={Math.max(1, table.header.length)} className="px-4 py-10 text-center text-sm text-silver-600">Nothing in this period.</td></tr> : null}
        </TBody>
      </Table></TableShell>
      {sorted.rows.length > 500 ? <p className="text-xs text-silver-600">Showing the first 500 rows; the export has all of them.</p> : null}
      <Panel title={<span className="flex items-center gap-2"><FileSpreadsheet className="h-4 w-4" /> More reports</span>}>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {[['/hr/attendance/month', 'Monthly attendance summary'], ['/hr/leave/balances', 'Leave balances'], ['/hr/payroll/runs', 'Payroll inputs for Finance'], ['/hr/performance/appraisals', 'Appraisal ratings'], ['/hr/training/matrix', 'Skill matrix'], ['/hr/employees/documents', 'Document expiry']].map(([href, t]) => <li key={href}><Link className="font-semibold text-sapphire-700 hover:underline" to={href}>{t}</Link></li>)}
        </ul>
      </Panel>
      {can('goals.update') ? (
        <Panel title="Management targets (Department A)">
          <p className="mb-2 text-sm text-silver-600">Management goals can use the HR measures headcount, attendance rate, training hours and exits. This adds the latest HR readings to those targets.</p>
          <Button variant="outline" loading={busy} icon={<RefreshCw className="h-4 w-4" />} onClick={sync}>Update HR readings</Button>
        </Panel>
      ) : null}
    </>
  )
}
