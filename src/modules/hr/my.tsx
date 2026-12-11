/** Employee self-service: what every employee sees of their own HR record, and the requests a reporting manager decides. */
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarCheck, ClipboardCheck, GraduationCap, Palmtree, Printer, Receipt, Star, UserRound, Users } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Form'
import { DataRow, PageHeader } from '@/components/ui/Layout'
import { insert, list, rpc, type Row } from '@/erp/db'
import { ChildList, ResourcePage } from '@/erp/resource'
import { DocumentPanel } from '@/erp/documents'
import { useSession } from '@/erp/session'
import { BackLink, formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'
import { CONTACTS, HrProfilePanel, SkillsSummary } from './employees'
import { printPayslip } from './payroll'
import { MY_REQUESTS } from './policies'
import { AppraisalDetail } from './training'
import { HR_GROUP, hhmm, money, monthLabel, monthStart, NeedsEmployee, num, person, useMe, usePeople, ymd } from './kit'

const NEW = 'text-sm font-semibold text-sapphire-700 hover:underline'

/** A compact list of the user's own requests of one kind, each opening its record. */
function MineList({ rows, to, title, render, newLink }: { rows: Row[] | undefined; to: string; title: string; render: (r: Row) => ReactNode; newLink?: string }) {
  return (
    <Panel title={title} action={newLink ? <Link className={NEW} to={newLink}>New</Link> : null}>
      {!rows ? <Loading /> : rows.length === 0 ? <p className="text-sm text-silver-600">Nothing yet.</p> : (
        <ul className="divide-y divide-silver-200 text-sm">{rows.map((r) => <li key={r.id}><Link to={`${to}?id=${r.id}`} className="flex items-center justify-between gap-2 py-1.5 hover:bg-silver-50"><span>{render(r)}</span><Status value={r.status} /></Link></li>)}</ul>
      )}
    </Panel>
  )
}

/* ------------------------------------------------------------------ profile, contacts, documents, resignation */

function Resignation({ me }: { me: Row }) {
  const { run, busy } = useAction()
  const [draft, setDraft] = useState<Row | null>(null)
  const { data, reload } = useLoad(() => list('p2_g_08_separations', { employee_id: me.id }, 'created_at'), [me.id])
  if (!data) return <Loading />
  const open = data.find((s) => ['submitted', 'accepted'].includes(s.status))
  const submit = () => void run(async () => {
    if (!draft?.reason?.trim()) throw new Error('Give a reason.')
    await insert('p2_g_08_separations', { company_id: me.company_id, kind: 'resignation', notice_date: ymd(), last_working_day: draft.last_working_day || null, reason: draft.reason.trim() })
    setDraft(null); await reload()
  }, 'Resignation submitted to HR.')
  const withdraw = () => { if (window.confirm('Withdraw your resignation?')) void run(async () => { await rpc('p2_g_separation_set', { p_id: open!.id, p_status: 'withdrawn', p_comment: '' }); await reload() }, 'Resignation withdrawn.') }
  return (
    <Panel title="Resignation">
      {open ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{open.code} · submitted {formatDay(open.notice_date)}{open.last_working_day ? ` · last working day ${formatDay(open.last_working_day)}` : ''} <Status value={open.status} /></span>
          <Button size="sm" variant="ghost" loading={busy} onClick={withdraw}>Withdraw</Button>
        </div>
      ) : draft ? (
        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold text-silver-600">Proposed last working day<Input type="date" className="w-48" min={ymd()} value={draft.last_working_day ?? ''} onChange={(e) => setDraft({ ...draft, last_working_day: e.target.value })} /></label>
          <Textarea rows={3} placeholder="Reason" value={draft.reason ?? ''} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button loading={busy} onClick={submit}>Submit resignation</Button></div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2"><p className="text-sm text-silver-600">To resign, submit it here; HR confirms the last working day and runs the exit checklist.</p><Button size="sm" variant="outline" onClick={() => setDraft({})}>Resign</Button></div>
      )}
    </Panel>
  )
}

export function MyProfilePage() {
  const me = useMe()
  const people = usePeople()
  return (
    <>
      <PageHeader title="My profile" eyebrow={HR_GROUP} icon={<UserRound className="h-5 w-5" />} />
      <NeedsEmployee me={me}>{(e) => (
        <>
          <Panel title={`${person(e)} · ${e.code}`}>
            <div className="grid gap-x-6 sm:grid-cols-2">
              <DataRow label="Department" value={people.department(e.id)} /><DataRow label="Designation" value={people.designation(e.id)} />
              <DataRow label="Reports to" value={people.manager(e.id)} /><DataRow label="Joined" value={formatDay(e.joining_date)} />
              <DataRow label="Work email" value={e.work_email || '—'} /><DataRow label="Phone" value={e.phone || '—'} />
            </div>
            <p className="mt-2 text-xs text-silver-600">To correct these details, raise an HR request.</p>
          </Panel>
          <HrProfilePanel employee={e} />
          <ChildList def={CONTACTS} parent={e} editable />
          <SkillsSummary employee={e} />
          <Panel title="My documents"><DocumentPanel companyId={e.company_id} entityType="employee" entityId={e.id} /></Panel>
          <Resignation me={e} />
        </>
      )}</NeedsEmployee>
    </>
  )
}

/* ------------------------------------------------------------------ attendance */

export function MyAttendancePage() {
  const me = useMe()
  const [month, setMonth] = useState(monthStart().slice(0, 7))
  const { data } = useLoad(async () => {
    if (!me) return null
    const [days, corrections, overtime] = await Promise.all([list('p2_g_11_attendance', { employee_id: me.id }, 'work_date'), list('p2_g_12_attendance_corrections', { employee_id: me.id }, 'created_at'), list('p2_g_17_overtime', { employee_id: me.id }, 'work_date')])
    return { days, corrections: corrections.reverse().slice(0, 10), overtime: overtime.reverse().slice(0, 10) }
  }, [me?.id])
  const days = (data?.days ?? []).filter((d) => String(d.work_date).startsWith(month))
  const count = (s: string) => days.filter((d) => d.status === s).length
  return (
    <>
      <PageHeader title="My attendance" eyebrow={HR_GROUP} icon={<CalendarCheck className="h-5 w-5" />} />
      <NeedsEmployee me={me}>{() => !data ? <Loading /> : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input type="month" className="w-44" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
            {['present', 'half_day', 'absent', 'on_leave', 'weekly_off', 'holiday'].map((s) => <span key={s} className="rounded-full bg-silver-100 px-2.5 py-1 text-xs ring-1 ring-silver-200">{label(s)}: <b>{count(s)}</b></span>)}
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs ring-1 ring-amber-200">Late days: <b>{days.filter((d) => d.late_minutes > 0).length}</b></span>
          </div>
          <Panel title={monthLabel(`${month}-01`)}>
            {days.length === 0 ? <p className="text-sm text-silver-600">No attendance marked this month.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{['Day', 'Status', 'In', 'Out', 'Late', 'Note'].map((h) => <th key={h} className="px-2 py-1 text-left text-[11px] font-bold text-silver-600 uppercase">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-silver-200">{days.map((d) => <tr key={d.id}><td className="px-2 py-1">{formatDay(d.work_date)}</td><td className="px-2 py-1"><Status value={d.status} /></td><td className="px-2 py-1">{hhmm(d.in_time)}</td><td className="px-2 py-1">{hhmm(d.out_time)}</td><td className="px-2 py-1">{d.late_minutes ? `${d.late_minutes} min` : ''}</td><td className="px-2 py-1">{d.note}</td></tr>)}</tbody></table></div>
            )}
          </Panel>
          <div className="grid gap-4 lg:grid-cols-2">
            <MineList title="My correction requests" rows={data.corrections} to="/hr/attendance/corrections" newLink="/hr/attendance/corrections?new=1" render={(r) => `${formatDay(r.work_date)} → ${label(r.requested_status)}`} />
            <MineList title="My overtime claims" rows={data.overtime} to="/hr/attendance/overtime" newLink="/hr/attendance/overtime?new=1" render={(r) => `${formatDay(r.work_date)} · ${num(r.hours)} h`} />
          </div>
        </>
      )}</NeedsEmployee>
    </>
  )
}

/* ------------------------------------------------------------------ leave */

export function MyLeavePage() {
  const me = useMe()
  const year = new Date().getFullYear()
  const { data } = useLoad(async () => {
    if (!me) return null
    const [types, apps, holidays] = await Promise.all([list('p2_g_13_leave_types', { company_id: me.company_id }, 'code'), list('p2_g_15_leave_applications', { employee_id: me.id }, 'from_date'), list('p2_g_16_holidays', { company_id: me.company_id }, 'holiday_date')])
    const active = types.filter((t) => t.active)
    const left = await Promise.all(active.map((t) => rpc<number | null>('p2_g_leave_available', { p_employee: me.id, p_type: t.id, p_year: year })))
    return { types: active.map((t, i): Row => ({ ...t, left: left[i] })), apps: apps.reverse(), holidays: holidays.filter((h) => h.holiday_date >= ymd()).slice(0, 8) }
  }, [me?.id])
  return (
    <>
      <PageHeader title="My leave" eyebrow={HR_GROUP} icon={<Palmtree className="h-5 w-5" />} actions={<Link to="/hr/leave/applications?new=1"><Button>Apply for leave</Button></Link>} />
      <NeedsEmployee me={me}>{() => !data ? <Loading /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.types.map((t) => <div key={t.id} className="rounded-xl bg-surface p-4 ring-1 ring-silver-200"><span className="text-xs font-semibold text-silver-600">{t.name}</span><p className="text-2xl font-extrabold text-navy-900">{t.left === null ? '∞' : num(t.left)}</p><span className="text-xs text-silver-600">{t.left === null ? 'No yearly limit' : `days left in ${year}`}{t.paid ? '' : ' · unpaid'}</span></div>)}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <MineList title="My applications" rows={data.apps.slice(0, 12)} to="/hr/leave/applications" render={(r) => `${formatDay(r.from_date)}${r.to_date !== r.from_date ? ` – ${formatDay(r.to_date)}` : ''} · ${num(r.days)} day(s)`} />
            <Panel title="Coming holidays" action={<Link className={NEW} to="/hr/policies">Full list</Link>}>
              {data.holidays.length === 0 ? <p className="text-sm text-silver-600">None listed.</p> : <ul className="divide-y divide-silver-200 text-sm">{data.holidays.map((h) => <li key={h.id} className="flex justify-between py-1.5"><span>{h.name}</span><span className="text-silver-600">{formatDay(h.holiday_date)}</span></li>)}</ul>}
            </Panel>
          </div>
        </>
      )}</NeedsEmployee>
    </>
  )
}

/* ------------------------------------------------------------------ requests */

export function MyRequestsPage() {
  const me = useMe()
  const def = useMemo(() => ({ ...MY_REQUESTS, filter: (r: Row) => Boolean(me && r.employee_id === me.id) }), [me])
  if (me === undefined) return <Loading />
  return <NeedsEmployee me={me}>{() => <ResourcePage key="hr-my-requests" def={def} />}</NeedsEmployee>
}

/* ------------------------------------------------------------------ payslips */

export function MyPayslipsPage() {
  const { company } = useSession()
  const me = useMe()
  const { data } = useLoad(async () => {
    if (!me) return null
    const [lines, runs, structures] = await Promise.all([list('p2_g_21_payroll_lines', { employee_id: me.id }), list('p2_g_20_payroll_runs', { company_id: me.company_id }, 'month'), list('p2_g_18_salary_structures', { employee_id: me.id }, 'effective_from')])
    const month = (l: Row) => runs.find((r) => r.id === l.run_id)
    return { lines: lines.map((l): Row => ({ ...l, run: month(l) })).filter((l) => l.run && ['approved', 'sent_to_finance'].includes(l.run.status)).sort((a, b) => String(b.run!.month).localeCompare(String(a.run!.month))), current: structures.at(-1) }
  }, [me?.id])
  return (
    <>
      <PageHeader title="My payslips" eyebrow={HR_GROUP} icon={<Receipt className="h-5 w-5" />} />
      <NeedsEmployee me={me}>{(e) => !data ? <Loading /> : (
        <>
          {data.current ? <Panel title="Current salary"><div className="grid gap-x-6 sm:grid-cols-2"><DataRow label="Basic per month" value={money(data.current.basic)} /><DataRow label="Since" value={formatDay(data.current.effective_from)} /><DataRow label="Paid by" value={label(data.current.payment_mode)} /><DataRow label="Bank account" value={data.current.bank_account ? `•••• ${String(data.current.bank_account).slice(-4)}` : '—'} /></div></Panel> : null}
          <Panel title="Payslips">
            {data.lines.length === 0 ? <p className="text-sm text-silver-600">No payslip yet. A month appears here once its payroll is approved.</p> : (
              <ul className="divide-y divide-silver-200 text-sm">{data.lines.map((l) => <li key={l.id} className="flex items-center justify-between gap-2 py-2"><span className="font-semibold text-navy-900">{monthLabel(l.run!.month)} <span className="font-normal text-silver-600">· {num(l.payable_days)} payable days</span></span><span className="flex items-center gap-3"><b>{money(l.net_pay)}</b><Button size="xs" variant="outline" icon={<Printer className="h-3.5 w-3.5" />} onClick={() => printPayslip(l, e, company!.name, l.run!.month)}>Payslip</Button></span></li>)}</ul>
            )}
          </Panel>
        </>
      )}</NeedsEmployee>
    </>
  )
}

/* ------------------------------------------------------------------ training */

export function MyTrainingPage() {
  const me = useMe()
  const { data } = useLoad(async () => {
    if (!me) return null
    const [mine, programs] = await Promise.all([list('p2_g_23_training_participants', { employee_id: me.id }), list('p2_g_22_training_programs', { company_id: me.company_id }, 'starts_on')])
    return { mine, programs }
  }, [me?.id])
  return (
    <>
      <PageHeader title="My training" eyebrow={HR_GROUP} icon={<GraduationCap className="h-5 w-5" />} actions={<Link className={NEW} to="/hr/training/programs?new=1">Propose a training need</Link>} />
      <NeedsEmployee me={me}>{(e) => !data ? <Loading /> : (
        <>
          <Panel title="Programmes I am in">
            {data.mine.length === 0 ? <p className="text-sm text-silver-600">Not assigned to any programme yet.</p> : (
              <ul className="divide-y divide-silver-200 text-sm">{data.mine.map((m) => { const p = data.programs.find((x) => x.id === m.program_id); return <li key={m.id} className="flex items-center justify-between gap-2 py-1.5"><span><b>{p?.title ?? 'Programme'}</b> <span className="text-silver-600">{p?.starts_on ? formatDay(p.starts_on) : ''}{p?.venue ? ` · ${p.venue}` : ''}{m.score !== null ? ` · score ${num(m.score)}` : ''}</span></span><Status value={m.status} /></li> })}</ul>
            )}
          </Panel>
          <SkillsSummary employee={e} />
        </>
      )}</NeedsEmployee>
    </>
  )
}

/* ------------------------------------------------------------------ appraisal */

export function MyAppraisalPage() {
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const { data, reload } = useLoad(async () => {
    if (!me) return null
    const [appraisals, cycles] = await Promise.all([list('p2_g_26_appraisals', { employee_id: me.id }), list('p2_g_25_appraisal_cycles', { company_id: me.company_id })])
    return { appraisals: appraisals.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))), cycles }
  }, [me?.id])
  const id = params.get('id') ?? data?.appraisals.find((a) => a.status !== 'approved')?.id
  const current = data?.appraisals.find((a) => a.id === id)
  return (
    <NeedsEmployee me={me}>{() => !data ? <Loading /> : current ? (
      <>
        {data.appraisals.length > 1 ? <BackLink onClick={() => setParams({ id: '' }, { replace: true })}>All my appraisals</BackLink> : null}
        <AppraisalDetail key={`${current.id}:${current.row_version}`} record={current} reload={reload} cycle={data.cycles.find((c) => c.id === current.cycle_id)} />
      </>
    ) : (
      <>
        <PageHeader title="My appraisal" eyebrow={HR_GROUP} icon={<Star className="h-5 w-5" />} />
        <Panel title="Appraisals">
          {data.appraisals.length === 0 ? <p className="text-sm text-silver-600">No appraisal yet.</p> : <ul className="divide-y divide-silver-200 text-sm">{data.appraisals.map((a) => <li key={a.id}><button type="button" className="flex w-full justify-between py-1.5 text-left hover:bg-silver-50" onClick={() => setParams({ id: a.id })}><span>{data.cycles.find((c) => c.id === a.cycle_id)?.name}{a.final_rating ? ` · final rating ${a.final_rating}` : ''}</span><Status value={a.status} /></button></li>)}</ul>}
        </Panel>
      </>
    )}</NeedsEmployee>
  )
}

/* ------------------------------------------------------------------ team (reporting manager) */

export function MyTeamPage() {
  const me = useMe()
  const people = usePeople()
  const { data } = useLoad(async () => {
    if (!me) return null
    const id = me.company_id
    const [leave, corrections, overtime, shifts, appraisals] = await Promise.all([
      list('p2_g_15_leave_applications', { company_id: id, status: 'submitted' }), list('p2_g_12_attendance_corrections', { company_id: id, status: 'submitted' }),
      list('p2_g_17_overtime', { company_id: id, status: 'submitted' }), list('p2_g_10_shift_assignments', { company_id: id, status: 'submitted' }),
      list('p2_g_26_appraisals', { company_id: id, reviewer_id: me.id }),
    ])
    const others = (r: Row) => r.employee_id !== me.id
    return { leave: leave.filter(others), corrections: corrections.filter(others), overtime: overtime.filter(others), shifts: shifts.filter(others), appraisals: appraisals.filter((a) => a.status === 'manager_review' || a.status === 'self_review') }
  }, [me?.id])
  const team = (people.data?.posts ?? []).filter((p) => me && p.reporting_manager_id === me.id).map((p) => p.employee_id)
  const today = ymd()
  const { data: present } = useLoad(async () => (me ? list('p2_g_11_attendance', { company_id: me.company_id, work_date: today }) : []), [me?.id])
  return (
    <>
      <PageHeader title="My team" eyebrow={HR_GROUP} icon={<Users className="h-5 w-5" />} />
      <NeedsEmployee me={me}>{() => !data || !people.data ? <Loading /> : (
        <>
          <Panel title={`People reporting to me (${team.length})`}>
            {team.length === 0 ? <p className="text-sm text-silver-600">Nobody reports to you directly.</p> : (
              <ul className="grid gap-1 text-sm sm:grid-cols-2">{team.map((id) => { const a = present?.find((x) => x.employee_id === id); return <li key={id} className="flex justify-between gap-2 rounded px-2 py-1 odd:bg-silver-50"><span>{people.who(id)} <span className="text-xs text-silver-600">{people.designation(id)}</span></span>{a ? <Status value={a.status} /> : <span className="text-xs text-silver-600">Not marked today</span>}</li> })}</ul>
            )}
          </Panel>
          <div className="grid gap-4 lg:grid-cols-2">
            <MineList title={`Leave to approve (${data.leave.length})`} rows={data.leave} to="/hr/leave/applications" render={(r) => `${people.who(r.employee_id)} · ${formatDay(r.from_date)} · ${num(r.days)} day(s)`} />
            <MineList title={`Attendance corrections (${data.corrections.length})`} rows={data.corrections} to="/hr/attendance/corrections" render={(r) => `${people.who(r.employee_id)} · ${formatDay(r.work_date)}`} />
            <MineList title={`Overtime claims (${data.overtime.length})`} rows={data.overtime} to="/hr/attendance/overtime" render={(r) => `${people.who(r.employee_id)} · ${formatDay(r.work_date)} · ${num(r.hours)} h`} />
            <MineList title={`Shift change requests (${data.shifts.length})`} rows={data.shifts} to="/hr/attendance/shift-assignments" render={(r) => `${r.employee_id ? people.who(r.employee_id) : people.departmentName(r.department_id)} · from ${formatDay(r.effective_from)}`} />
          </div>
          <Panel title={<span className="flex items-center gap-2"><ClipboardCheck className="h-4 w-4" /> Appraisals I review</span>}>
            {data.appraisals.length === 0 ? <p className="text-sm text-silver-600">None open.</p> : <ul className="divide-y divide-silver-200 text-sm">{data.appraisals.map((a) => <li key={a.id}><Link className="flex justify-between py-1.5 hover:bg-silver-50" to={`/hr/performance/appraisals?id=${a.id}`}><span>{people.who(a.employee_id)}</span><Status value={a.status} /></Link></li>)}</ul>}
          </Panel>
          <p className="text-xs text-silver-600">Updated {formatWhen(new Date().toISOString())}.</p>
        </>
      )}</NeedsEmployee>
    </>
  )
}
