/** A1 and A10 screens: the management dashboard and the management reports. Everything shown is read from recorded data. */
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3, Download, LayoutDashboard, Snowflake } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { list, rpc, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { formatDay, formatWhen, label, Loading, Panel, useAction, useLoad } from '@/erp/ui'
import { empty, head, noRecords, useActor } from '../strategy/pages'
import { lookups } from '../strategy/service'
import { money } from '../budgets/service'


/* ================================================================== dashboard */

type Section = Record<string, any>

function Tile({ title, to, children }: { title: string; to: string; children: ReactNode }) {
  return (
    <Link to={to} className="flex min-h-[130px] flex-col gap-2 rounded-xl bg-surface p-4 shadow-card ring-1 ring-silver-200 hover:shadow-lift">
      <span className="text-sm font-semibold text-silver-600">{title}</span>
      {children}
    </Link>
  )
}
const Big = ({ value, note }: { value: ReactNode; note?: string }) => <><span className="text-[30px] leading-none font-extrabold text-navy-900">{value}</span>{note ? <span className="text-xs text-silver-600">{note}</span> : null}</>
const NoData = ({ text = 'No data' }: { text?: string }) => <span className="text-sm text-silver-600">{text}</span>

export function MgmtDashboardPage() {
  const { company } = useSession()
  const { data, error } = useLoad(() => rpc<Record<string, Section>>('mgmt_dashboard', { p_company: company!.id }), [company?.id])
  if (!data) return <Loading error={error} />
  const currency = (company?.currency as string | undefined) ?? 'INR'
  const { strategy: s, goals: g, performance: p, budget: b, meetings: m, policies: pol, risks: r, issues: i, announcements: a } = data
  const sum = (o: Record<string, number> | undefined) => Object.values(o ?? {}).reduce((x, y) => x + y, 0)

  return (
    <>
      <PageHeader title="Management dashboard" eyebrow="Management" icon={<LayoutDashboard className="h-5 w-5" />} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {s ? (
          <>
            <Tile title="Vision and mission" to="/management/vision">
              {s.vision ? <Big value={`Version ${s.vision.version_no}`} note={`Approved ${formatDay(s.vision.decided_at)}`} /> : <NoData text="No approved vision" />}
            </Tile>
            <Tile title="Strategic plans" to="/management/plans">
              {s.plans_approved || s.plans_waiting ? <Big value={s.plans_approved} note={`approved${s.plans_waiting ? ` · ${s.plans_waiting} waiting for approval` : ''}`} /> : <NoData />}
            </Tile>
            <Tile title="Initiatives" to="/management/initiatives">
              {sum(s.initiatives) ? (
                <><Big value={sum(s.initiatives)} /><span className="text-xs text-silver-600">{Object.entries(s.initiatives as Record<string, number>).map(([k, v]) => `${v} ${label(k).toLowerCase()}`).join(' · ')}</span></>
              ) : <NoData />}
            </Tile>
          </>
        ) : null}
        {g ? (
          <Tile title="Goal attainment" to="/management/goals">
            {g.targets_with_actuals ? <Big value={g.attainment === null ? 'No data' : `${Math.round(g.attainment)}%`} note={`${g.targets_with_actuals} of ${g.targets} targets have actual values`} /> : g.targets ? <Big value="No data" note={`${g.targets} targets, none with actual values yet`} /> : <NoData />}
          </Tile>
        ) : null}
        {p ? (
          <Tile title="Department performance" to="/management/performance">
            {p.indicators ? <><Big value={p.indicators} note={`indicators in ${p.departments} department${p.departments === 1 ? '' : 's'} · ${p.with_readings} with readings`} />{p.not_connected ? <span className="text-xs text-amber-700">{p.not_connected} not connected to their source</span> : null}</> : <NoData />}
          </Tile>
        ) : null}
        {b ? (
          <Tile title="Budgets" to="/management/budgets">
            {b.approved || b.waiting ? <><Big value={money(b.approved_total ?? 0, currency)} note={`approved across ${b.approved} budget${b.approved === 1 ? '' : 's'}${b.waiting ? ` · ${b.waiting} waiting` : ''}`} /><span className="text-xs text-silver-600">Actual spending: Not connected</span></> : <NoData />}
          </Tile>
        ) : null}
        {m ? (
          <>
            <Tile title="Upcoming meetings" to="/management/meetings">
              {m.upcoming ? <Big value={m.upcoming} note={m.next ? `Next: ${m.next.code} · ${formatWhen(m.next.starts_at)}` : undefined} /> : <NoData text="No meetings scheduled" />}
            </Tile>
            <Tile title="Decisions" to="/management/decisions">
              {m.decisions_open || m.decisions_overdue ? <Big value={m.decisions_open} note={`open${m.decisions_overdue ? ` · ${m.decisions_overdue} overdue` : ''}`} /> : <NoData />}
            </Tile>
          </>
        ) : null}
        {pol ? (
          <Tile title="Policies and SOPs" to="/management/policies">
            {pol.approved ? <><Big value={pol.approved} note={`in force${pol.review_overdue ? ` · ${pol.review_overdue} review overdue` : ''}`} />{pol.to_acknowledge ? <span className="text-xs text-amber-700">{pol.to_acknowledge} waiting for your acknowledgement</span> : null}</> : <NoData />}
          </Tile>
        ) : null}
        {r ? (
          <Tile title="Open risks" to="/management/risks">
            {r.open ? <><Big value={r.open} /><span className="text-xs text-silver-600">{r.high} high · {r.medium} medium · {r.low} low</span></> : <NoData />}
          </Tile>
        ) : null}
        {i ? (
          <Tile title="Open issues" to="/management/issues">
            {i.open ? <><Big value={i.open} note={`${i.critical_high} critical or high${i.overdue ? ` · ${i.overdue} overdue` : ''}`} /></> : <NoData />}
          </Tile>
        ) : null}
        {a ? (
          <Tile title="Announcements" to="/management/announcements">
            {a.current ? <Big value={a.current} note="current" /> : <NoData />}
          </Tile>
        ) : null}
      </div>
      <p className="text-xs text-silver-600">Every figure is read from what has been recorded. Sections you may not open are not shown.</p>
    </>
  )
}

/* ================================================================== reports */

const REPORTS: Array<{ key: string; title: string; needs: string }> = [
  { key: 'strategy_progress', title: 'Strategy progress', needs: 'strategy.read' },
  { key: 'goal_attainment', title: 'Goal attainment', needs: 'goals.read' },
  { key: 'department_performance', title: 'Department performance', needs: 'perf.read' },
  { key: 'budget_summary', title: 'Budget summary', needs: 'budget.read' },
  { key: 'decisions', title: 'Decisions and open actions', needs: 'meeting.read' },
  { key: 'policy_acknowledgement', title: 'Policy acknowledgement status', needs: 'policy.manage' },
  { key: 'risk_summary', title: 'Risk register summary', needs: 'risk.read' },
  { key: 'issue_ageing', title: 'Issue ageing', needs: 'issue.read' },
]

interface ReportData { key: string; columns: string[]; rows: Array<Array<string | number | null>>; generated_at: string }

const cell = (v: string | number | null) => (v === null || v === undefined ? 'No data' : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDay(v) : String(v))
const csvCell = (v: string | number | null) => `"${cell(v).replace(/"/g, '""')}"`

function download(name: string, data: ReportData) {
  const text = [data.columns, ...data.rows].map((row) => row.map((c) => csvCell(c as string | number | null)).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }))
  Object.assign(document.createElement('a'), { href: url, download: `${name}.csv` }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function ReportTable({ data }: { data: ReportData }) {
  return (
    <TableShell>
      <Table>
        {head(data.columns)}
        <TBody>
          {data.rows.map((row, i) => <TR key={i}>{row.map((c, j) => <Td key={j}>{cell(c)}</Td>)}</TR>)}
          {data.rows.length === 0 ? noRecords(data.columns.length) : null}
        </TBody>
      </Table>
    </TableShell>
  )
}

export function MgmtReportsPage() {
  const actor = useActor()
  const { can, company } = useSession()
  const { run, busy } = useAction()
  const available = REPORTS.filter((r) => can(r.needs))
  const [key, setKey] = useState(available[0]?.key ?? '')
  const [year, setYear] = useState('')
  const [department, setDepartment] = useState('')
  const [result, setResult] = useState<ReportData | null>(null)
  const [shown, setShown] = useState<Row | null>(null)
  const [title, setTitle] = useState('')
  const { data, error, reload } = useLoad(async () => {
    const [people, snapshots] = await Promise.all([lookups(actor), list('mgmt_report_snapshots', { company_id: actor.companyId }, '-generated_at', 50)])
    return { people, snapshots }
  }, [actor.companyId])
  if (!data) return <Loading error={error} />
  const thisYear = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1
  const years = Array.from({ length: 6 }, (_, i) => thisYear + 1 - i)
  const reportTitle = REPORTS.find((r) => r.key === key)?.title ?? ''
  const args = { p_key: key, p_company: company!.id, p_year: year ? Number(year) : null, p_department: department || null }

  return (
    <>
      <PageHeader title="Management reports" eyebrow="Management" icon={<BarChart3 className="h-5 w-5" />} />
      {available.length === 0 ? <Panel>{empty('No report is available to you.')}</Panel> : (
        <Panel title="Run a report">
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Report<Select value={key} onChange={(e) => { setKey(e.target.value); setResult(null) }}>{available.map((r) => <option key={r.key} value={r.key}>{r.title}</option>)}</Select></label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Financial year<Select value={year} onChange={(e) => setYear(e.target.value)}><option value="">All years</option>{years.map((y) => <option key={y} value={y}>{y}-{String((y + 1) % 100).padStart(2, '0')}</option>)}</Select></label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Department<Select value={department} onChange={(e) => setDepartment(e.target.value)}><option value="">All departments</option>{data.people.departments.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select></label>
            <div className="flex items-end"><Button loading={busy} onClick={() => void run(async () => { setResult(await rpc<ReportData>('mgmt_report', args)) })}>Run</Button></div>
          </div>
        </Panel>
      )}
      {result ? (
        <Panel title={`${reportTitle} · ${formatWhen(result.generated_at)}`} action={<Button size="sm" variant="outline" icon={<Download className="h-4 w-4" />} onClick={() => download(reportTitle, result)}>Export CSV</Button>}>
          <ReportTable data={result} />
          {can('report.snapshot') ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Input className="w-72" aria-label="Snapshot title" placeholder="Snapshot title, e.g. Board pack Q1" value={title} onChange={(e) => setTitle(e.target.value)} />
              <Button variant="outline" loading={busy} icon={<Snowflake className="h-4 w-4" />} onClick={() => void run(async () => { await rpc('mgmt_report_snapshot', { p_key: key, p_company: company!.id, p_title: title, p_year: args.p_year, p_department: args.p_department }); setTitle(''); await reload() }, 'Snapshot saved.')}>Freeze as snapshot</Button>
            </div>
          ) : null}
        </Panel>
      ) : null}

      <Panel title="Snapshots">
        {data.snapshots.length === 0 ? empty('No snapshots yet.') : (
          <ul className="divide-y divide-silver-200 text-sm">
            {data.snapshots.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
                <strong className="text-navy-900">{s.title}</strong>
                <span className="text-silver-600">{REPORTS.find((r) => r.key === s.report_key)?.title ?? label(s.report_key)} · {formatWhen(s.generated_at)} · {data.people.who(s.generated_by)}</span>
                <Button size="sm" variant="outline" className="ml-auto" onClick={() => setShown(shown?.id === s.id ? null : s)}>{shown?.id === s.id ? 'Hide' : 'Open'}</Button>
              </li>
            ))}
          </ul>
        )}
        {shown ? (
          <div className="mt-3">
            <div className="mb-2 flex justify-end"><Button size="sm" variant="outline" icon={<Download className="h-4 w-4" />} onClick={() => download(shown.title, shown.data)}>Export CSV</Button></div>
            <ReportTable data={shown.data} />
          </div>
        ) : null}
      </Panel>
    </>
  )
}
