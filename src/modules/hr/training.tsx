/** G9 training and skills, G10 appraisals: programmes with participants, the skill matrix, appraisal cycles and the review workflow. */
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Award, GraduationCap, Medal, Star, Target } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Select, Textarea } from '@/components/ui/Form'
import { PageHeader, SearchInput } from '@/components/ui/Layout'
import { SortHead, Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { useSortedRows } from '@/lib/sort'
import { list, rpc, update, type Row } from '@/erp/db'
import { ResourcePage, type ChildDef, type ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { BackLink, formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'
import { col, CsvButton, downloadCsv, employeeField, HR_GROUP, num, opts, refField, selfField, statusCol, text, useMe, usePeople } from './kit'

/* ------------------------------------------------------------------ programmes */

const PARTICIPANTS: ChildDef = {
  title: 'Participants', table: 'p2_g_23_training_participants', parentKey: 'program_id', from: (p) => ({ company_id: p.company_id }), order: 'created_at',
  fields: [{ ...employeeField('employee_id', 'Employee', { required: true }), readOnlyOnEdit: true }, { key: 'status', label: 'Status', type: 'select', required: true, options: opts('assigned', 'attended', 'absent', 'completed', 'failed', 'cancelled') },
    text('score', 'Score (0–100)', { type: 'number' }), text('completed_on', 'Completed on', { type: 'date' }), text('feedback', 'Feedback')],
}

export const PROGRAMS: ResourceDef = {
  key: 'hr-training', table: 'p2_g_22_training_programs', title: 'Training programmes', singular: 'Training programme', icon: GraduationCap, group: HR_GROUP, companyOwned: true, order: 'starts_on',
  create: '*', edit: 'hr.training.manage', locked: (r) => ['completed', 'cancelled'].includes(r.status), title_of: (r) => `${r.code} · ${r.title}`,
  columns: [col('code', 'Code'), col('title', 'Programme'), { key: 'category', label: 'Category', render: (r) => label(r.category) }, { key: 'department_id', label: 'Department', render: (r, n) => (r.department_id ? n('department_id', r.department_id) : 'All') },
    { key: 'starts_on', label: 'Dates', render: (r) => (r.starts_on ? `${formatDay(r.starts_on)}${r.ends_on && r.ends_on !== r.starts_on ? ` – ${formatDay(r.ends_on)}` : ''}` : '—'), sortValue: (r) => r.starts_on }, col('hours', 'Hours'), statusCol()],
  fields: [text('title', 'Title', { required: true }), { key: 'category', label: 'Category', type: 'select', required: true, options: opts('induction', 'safety', 'technical', 'quality', 'production', 'soft_skills', 'compliance', 'other') },
    { key: 'status', label: 'Status', type: 'select', required: true, options: opts('proposed', 'planned', 'ongoing', 'completed', 'cancelled') }, { ...refField('department_id', 'For department (empty: all)', 'departments'), nullable: true },
    text('skill', 'Skill it builds (added to participants who complete it)'), { key: 'mode', label: 'Mode', type: 'select', required: true, options: opts('internal', 'external', 'online') },
    text('trainer', 'Trainer'), text('provider', 'Provider'), text('venue', 'Venue'), text('starts_on', 'Starts', { type: 'date' }), text('ends_on', 'Ends', { type: 'date' }), text('hours', 'Hours', { type: 'number' }),
    text('need', 'Training need (required when a department proposes it)', { type: 'textarea', full: true })],
  defaults: { category: 'technical', status: 'planned', mode: 'internal' },
  children: [PARTICIPANTS],
}
export const TrainingPage = () => <ResourcePage key="hr-training" def={PROGRAMS} />

/* ------------------------------------------------------------------ skills and qualifications */

export const SKILLS: ResourceDef = {
  key: 'hr-skills', table: 'p2_g_24_employee_skills', title: 'Skills & qualifications', singular: 'Skill or qualification', icon: Award, group: HR_GROUP, companyOwned: true, order: 'name',
  create: '*', edit: '*', title_of: (r) => r.name,
  columns: [{ key: 'employee_id', label: 'Employee', render: (r, n) => n('employee_id', r.employee_id) }, col('name', 'Skill'), { key: 'kind', label: 'Kind', render: (r) => label(r.kind) }, { key: 'level', label: 'Level', render: (r) => label(r.level) },
    { key: 'valid_until', label: 'Valid until', render: (r) => formatDay(r.valid_until) }, { key: 'verified', label: 'Verified', render: (r) => (r.verified ? 'Yes' : 'No') }],
  fields: [selfField(), text('name', 'Skill, qualification or licence', { required: true }), { key: 'kind', label: 'Kind', type: 'select', required: true, options: opts('skill', 'qualification', 'certification', 'licence') },
    { key: 'level', label: 'Level', type: 'select', required: true, options: opts('basic', 'intermediate', 'advanced', 'expert') }, text('institution', 'Institution or issuer'), text('acquired_on', 'Acquired on', { type: 'date' }),
    text('valid_until', 'Valid until', { type: 'date' }), { key: 'verified', label: 'Verified by HR', type: 'checkbox' }, text('note', 'Note', { type: 'textarea', full: true })],
  defaults: { kind: 'skill', level: 'intermediate' },
}
export const SkillsPage = () => <ResourcePage key="hr-skills" def={SKILLS} />

/** Who has which skill, by department: the matrix Production (C) uses to plan crews. */
export function SkillMatrixPage() {
  const { company } = useSession()
  const people = usePeople()
  const [term, setTerm] = useState('')
  const { data, error } = useLoad(() => list('p2_g_24_employee_skills', { company_id: company!.id }), [company?.id])
  const skills = useMemo(() => [...new Set((data ?? []).map((s) => s.name.trim()))].sort((a, b) => a.localeCompare(b)), [data])
  const rows = useMemo(() => {
    if (!data || !people.data) return []
    const t = term.trim().toLowerCase()
    return [...new Set(data.map((s) => s.employee_id))].map((id) => ({ id, name: people.who(id), department: people.department(id), have: data.filter((s) => s.employee_id === id) }))
      .filter((r) => !t || `${r.name} ${r.department} ${r.have.map((h) => h.name).join(' ')}`.toLowerCase().includes(t))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, people.data, term])
  const sorted = useSortedRows(rows, { name: (r) => r.name, department: (r) => r.department })
  if (!data || !people.data) return <Loading error={error ?? people.error} />
  const level = (r: { have: Row[] }, s: string) => r.have.find((h) => h.name.trim() === s)
  const exportCsv = () => downloadCsv('skill-matrix', ['Employee', 'Department', ...skills], sorted.rows.map((r) => [r.name, r.department, ...skills.map((s) => { const h = level(r, s); return h ? `${h.level}${h.verified ? '' : ' (unverified)'}` : '' })]))
  return (
    <>
      <PageHeader title="Skill matrix" eyebrow={HR_GROUP} icon={<Medal className="h-5 w-5" />} actions={<CsvButton onClick={exportCsv} />} />
      <SearchInput value={term} onChange={setTerm} placeholder="Search employee, department or skill…" className="w-full sm:w-80" />
      <div className="overflow-x-auto rounded-xl bg-surface ring-1 ring-silver-200">
        <table className="text-xs">
          <thead><tr><th className="sticky left-0 bg-surface px-2 py-1.5 text-left">Employee</th><th className="px-2 py-1.5 text-left">Department</th>{skills.map((s) => <th key={s} className="px-2 py-1.5 text-center whitespace-nowrap">{s}</th>)}</tr></thead>
          <tbody className="divide-y divide-silver-200">
            {sorted.rows.map((r) => (
              <tr key={r.id}>
                <td className="sticky left-0 bg-surface px-2 py-1 font-semibold whitespace-nowrap text-navy-900">{r.name}</td><td className="px-2 py-1 whitespace-nowrap">{r.department}</td>
                {skills.map((s) => { const h = level(r, s); return <td key={s} title={h && !h.verified ? 'Not verified by HR yet' : undefined} className={`px-2 py-1 text-center ${h ? (h.verified ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900') : ''}`}>{h ? label(h.level) : ''}</td> })}
              </tr>
            ))}
            {sorted.rows.length === 0 ? <tr><td colSpan={skills.length + 2} className="px-4 py-8 text-center text-sm text-silver-600">No skills recorded yet.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ appraisal cycles */

function CycleExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const { data, reload: again } = useLoad(() => list('p2_g_26_appraisals', { cycle_id: record.id }), [record.id])
  const start = () => void run(async () => { await rpc('p2_g_appraisal_start', { p_cycle: record.id }); await again(); await reload() }, 'Appraisals created for current employees; each reviewer is the reporting manager.')
  const counts = Object.entries((data ?? []).reduce<Record<string, number>>((m, a) => ({ ...m, [a.status]: (m[a.status] ?? 0) + 1 }), {}))
  return (
    <Panel title={`Appraisals in this cycle (${data?.length ?? 0})`} action={can('hr.appraisal.manage') && record.status !== 'closed' ? <Button size="sm" loading={busy} onClick={start}>{data?.length ? 'Add new employees' : 'Start appraisals'}</Button> : null}>
      {counts.length ? <div className="flex flex-wrap gap-2 text-sm">{counts.map(([s, n]) => <span key={s} className="flex items-center gap-1"><Status value={s} /> {n}</span>)}</div> : <p className="text-sm text-silver-600">Not started. Starting opens the cycle and creates one appraisal per current employee.</p>}
    </Panel>
  )
}

export const CYCLES: ResourceDef = {
  key: 'hr-cycles', table: 'p2_g_25_appraisal_cycles', title: 'Appraisal cycles', singular: 'Appraisal cycle', icon: Target, group: HR_GROUP, companyOwned: true, order: 'period_from',
  create: 'hr.appraisal.manage', edit: 'hr.appraisal.manage', title_of: (r) => r.name,
  columns: [col('name', 'Cycle'), { key: 'period_from', label: 'Period', render: (r) => `${formatDay(r.period_from)} – ${formatDay(r.period_to)}`, sortValue: (r) => r.period_from }, { key: 'due_on', label: 'Due', render: (r) => formatDay(r.due_on) }, statusCol()],
  fields: [text('name', 'Name', { required: true }), text('period_from', 'Period from', { type: 'date', required: true }), text('period_to', 'Period to', { type: 'date', required: true }), text('due_on', 'Reviews due by', { type: 'date' }),
    { key: 'status', label: 'Status', type: 'select', required: true, options: opts('draft', 'open', 'closed') }],
  defaults: { status: 'draft' },
  extra: CycleExtra,
}
export const CyclesPage = () => <ResourcePage key="hr-cycles" def={CYCLES} />

/* ------------------------------------------------------------------ appraisals */

const RATINGS: Array<[number, string]> = [[1, '1 – Below expectations'], [2, '2 – Needs improvement'], [3, '3 – Meets expectations'], [4, '4 – Exceeds expectations'], [5, '5 – Outstanding']]

function RatingSelect({ value, onChange, disabled, name }: { value: number | null; onChange: (v: number | null) => void; disabled: boolean; name: string }) {
  return <Select aria-label={name} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}><option value="">Not rated</option>{RATINGS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
}

export function AppraisalDetail({ record, reload, cycle }: { record: Row; reload: () => Promise<void>; cycle?: Row }) {
  const { can } = useSession()
  const people = usePeople()
  const me = useMe()
  const { run, busy } = useAction()
  const [draft, setDraft] = useState<Row>(record)
  const [comment, setComment] = useState('')
  const isEmp = Boolean(me && me.id === record.employee_id)
  const isRev = Boolean(me && me.id === record.reviewer_id)
  const hr = can('hr.appraisal.manage')
  const approver = can('hr.appraisal.approve') && !isEmp && !isRev
  const s = record.status
  const open = s !== 'approved'
  const canGoals = open && (hr || (isRev && ['self_review', 'manager_review'].includes(s)))
  const canSelf = isEmp && s === 'self_review'
  const canMgr = isRev && s === 'manager_review'
  const changed = (keys: string[]) => keys.filter((k) => draft[k] !== record[k])
  const fields = [...(canGoals ? ['goals'] : []), ...(canSelf ? ['achievements', 'self_rating', 'self_comments'] : []), ...(canMgr ? ['manager_rating', 'manager_feedback', 'final_rating'] : []), ...(hr && open ? ['hr_comment', 'reviewer_id'] : [])]
  const dirty = changed(fields)
  const save = async () => { if (!dirty.length) return true; return run(async () => { await update('p2_g_26_appraisals', { id: record.id }, Object.fromEntries(dirty.map((k) => [k, draft[k] === '' && k === 'reviewer_id' ? null : draft[k]])), record.row_version) }, 'Saved.') }
  const step = (action: string, done: string) => async () => {
    if (dirty.length && !(await save())) return
    if (await run(() => rpc('p2_g_appraisal_step', { p_id: record.id, p_action: action, p_comment: comment }), done)) { setComment(''); await reload() }
  }
  const area = (key: string, title: string, editable: boolean, rows = 3) => (
    <label className="block text-xs font-semibold text-silver-600">{title}
      {editable ? <Textarea rows={rows} className="mt-1" value={draft[key] ?? ''} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} /> : <p className="mt-1 text-sm font-normal whitespace-pre-wrap text-navy-900">{record[key] || '—'}</p>}
    </label>
  )
  const hideManager = isEmp && !['submitted', 'approved'].includes(s)
  return (
    <>
      <PageHeader title={`Appraisal · ${people.who(record.employee_id)}`} eyebrow={cycle?.name ?? HR_GROUP} icon={<Star className="h-5 w-5" />}
        actions={dirty.length ? <Button loading={busy} onClick={() => void save().then((ok) => { if (ok) void reload() })}>Save</Button> : null} />
      <Panel title={<span className="flex items-center gap-2">Status <Status value={s} /></span>}>
        <div className="grid gap-1 text-sm text-silver-600 sm:grid-cols-2">
          <span>Employee: {people.who(record.employee_id)} · {people.department(record.employee_id)}</span>
          <span>Reviewer: {hr && open ? (
            <Select className="inline-block w-60" aria-label="Reviewer" value={draft.reviewer_id ?? ''} onChange={(e) => setDraft({ ...draft, reviewer_id: e.target.value })}><option value="">No reviewer</option>{(people.data?.employees ?? []).filter((e) => e.status !== 'exited' && e.id !== record.employee_id).map((e) => <option key={e.id} value={e.id}>{people.who(e.id)}</option>)}</Select>
          ) : people.who(record.reviewer_id)}</span>
          {cycle ? <span>Period: {formatDay(cycle.period_from)} – {formatDay(cycle.period_to)}{cycle.due_on ? ` · due ${formatDay(cycle.due_on)}` : ''}</span> : null}
          {record.self_submitted_at ? <span>Self review submitted {formatWhen(record.self_submitted_at)}</span> : null}
          {record.manager_submitted_at ? <span>Review submitted {formatWhen(record.manager_submitted_at)}</span> : null}
          {record.decided_at ? <span>Decided {formatWhen(record.decided_at)}{record.decision_comment ? ` · ${record.decision_comment}` : ''}</span> : null}
        </div>
      </Panel>
      <Panel title="Goals">{area('goals', 'Goals and key result areas for the period', canGoals, 4)}</Panel>
      <Panel title="Self review">
        <div className="grid gap-3">
          {area('achievements', 'Achievements', canSelf, 4)}
          <label className="block text-xs font-semibold text-silver-600">Self rating{canSelf ? <RatingSelect name="Self rating" value={draft.self_rating} disabled={false} onChange={(v) => setDraft({ ...draft, self_rating: v })} /> : <p className="mt-1 text-sm font-normal text-navy-900">{RATINGS.find(([v]) => v === record.self_rating)?.[1] ?? '—'}</p>}</label>
          {area('self_comments', 'Comments', canSelf)}
        </div>
        {canSelf ? <div className="mt-3 flex justify-end"><Button loading={busy} onClick={() => void step('self_submit', 'Self review submitted to your reviewer.')()}>Submit self review</Button></div> : null}
      </Panel>
      {hideManager ? null : (
        <Panel title="Manager review">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-silver-600">Manager rating{canMgr ? <RatingSelect name="Manager rating" value={draft.manager_rating} disabled={false} onChange={(v) => setDraft({ ...draft, manager_rating: v })} /> : <p className="mt-1 text-sm font-normal text-navy-900">{RATINGS.find(([v]) => v === record.manager_rating)?.[1] ?? '—'}</p>}</label>
            <label className="block text-xs font-semibold text-silver-600">Final rating{canMgr ? <RatingSelect name="Final rating" value={draft.final_rating} disabled={false} onChange={(v) => setDraft({ ...draft, final_rating: v })} /> : <p className="mt-1 text-sm font-normal text-navy-900">{RATINGS.find(([v]) => v === record.final_rating)?.[1] ?? '—'}</p>}</label>
          </div>
          <div className="mt-3">{area('manager_feedback', 'Feedback', canMgr, 4)}</div>
          {canMgr ? <div className="mt-3 flex justify-end"><Button loading={busy} onClick={() => void step('manager_submit', 'Review submitted for approval.')()}>Submit review</Button></div> : null}
        </Panel>
      )}
      {hr || approver || record.hr_comment ? <Panel title="HR">{area('hr_comment', 'HR comment', hr && open)}</Panel> : null}
      {s === 'submitted' && approver ? (
        <Panel title="Decision">
          <Textarea rows={2} placeholder="What needs to change (needed when returning)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="mt-2 flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => void step('return', 'Returned to the reviewer.')()}>Return to reviewer</Button><Button loading={busy} onClick={() => void step('approve', 'Appraisal approved.')()}>Approve</Button></div>
        </Panel>
      ) : null}
    </>
  )
}

/** HR sees every appraisal; a reviewer sees the ones they review; the database decides. */
export function AppraisalsPage() {
  const { company } = useSession()
  const people = usePeople()
  const [params, setParams] = useSearchParams()
  const [cycleId, setCycleId] = useState('')
  const [status, setStatus] = useState('')
  const { data, error, reload } = useLoad(async () => {
    const [appraisals, cycles] = await Promise.all([list('p2_g_26_appraisals', { company_id: company!.id }), list('p2_g_25_appraisal_cycles', { company_id: company!.id }, 'period_from')])
    return { appraisals, cycles }
  }, [company?.id])
  const rows = useMemo(() => (data?.appraisals ?? []).filter((a) => (!cycleId || a.cycle_id === cycleId) && (!status || a.status === status)).map((a): Row => ({ ...a, name: people.who(a.employee_id), reviewer: people.who(a.reviewer_id), department: people.department(a.employee_id), cycle: data?.cycles.find((c) => c.id === a.cycle_id)?.name ?? '' })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, people.data, cycleId, status])
  const sorted = useSortedRows(rows, { name: (r) => r.name, cycle: (r) => r.cycle, reviewer: (r) => r.reviewer, status: (r) => r.status, rating: (r) => r.final_rating })
  if (!data || !people.data) return <Loading error={error ?? people.error} />
  const id = params.get('id')
  const current = id ? data.appraisals.find((a) => a.id === id) : undefined
  if (current) return <><BackLink onClick={() => setParams({}, { replace: true })}>All appraisals</BackLink><AppraisalDetail key={`${current.id}:${current.row_version}`} record={current} reload={reload} cycle={data.cycles.find((c) => c.id === current.cycle_id)} /></>
  const exportCsv = () => downloadCsv('appraisals', ['Employee', 'Department', 'Cycle', 'Reviewer', 'Status', 'Self rating', 'Manager rating', 'Final rating'], sorted.rows.map((r) => [r.name, r.department, r.cycle, r.reviewer, label(r.status), r.self_rating, r.manager_rating, r.final_rating]))
  return (
    <>
      <PageHeader title="Appraisals" eyebrow={HR_GROUP} icon={<Star className="h-5 w-5" />} actions={<CsvButton onClick={exportCsv} />} />
      <div className="flex flex-wrap gap-2">
        <Select className="w-56" aria-label="Cycle" value={cycleId} onChange={(e) => setCycleId(e.target.value)}><option value="">All cycles</option>{data.cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select className="w-48" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{['self_review', 'manager_review', 'submitted', 'approved'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
      </div>
      <TableShell><Table>
        <SortHead sort={sorted.sort} onSort={sorted.cycle} columns={[{ key: 'name', label: 'Employee' }, { key: 'cycle', label: 'Cycle' }, { key: 'reviewer', label: 'Reviewer' }, { key: 'status', label: 'Status' }, { key: 'rating', label: 'Final rating', align: 'right' }]} />
        <TBody>
          {sorted.rows.map((r) => <TR key={r.id} onClick={() => setParams({ id: r.id })}><Td className="font-semibold text-navy-900">{r.name} <span className="text-xs font-normal text-silver-600">{r.department}</span></Td><Td>{r.cycle}</Td><Td>{r.reviewer}</Td><Td><Status value={r.status} /></Td><Td align="right">{num(r.final_rating)}</Td></TR>)}
          {sorted.rows.length === 0 ? <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-silver-600">No appraisals to show.</td></tr> : null}
        </TBody>
      </Table></TableShell>
    </>
  )
}
