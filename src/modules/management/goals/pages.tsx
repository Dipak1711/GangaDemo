/** A4 screens: goals with their targets, and the targets board. */
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Gauge, Pencil, Plus, Target as TargetIcon, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Checkbox, Input, Select, Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { Table, TableShell, TBody, Td, Th, THead, TR } from '@/components/ui/Table'
import { useSession } from '@/erp/session'
import { BackLink, Fields, formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { ArchiveBox, Decision, empty, head, History, named, noRecords, rejectedNote, useActor, type Choice2 } from '../strategy/pages'
import { fy } from '../strategy/rules'
import { goals } from './service'
import { attainment, canArchive, canClose, canDecide, canRevise, canSubmit, checkGoal, latest, percent, sourceLabel, type Errors } from './rules'
import type { DataSource, Goal, Target, TargetUpdate } from './types'
import { indent, inTree, parentChoices } from '../tree'

const yearOptions = (): Choice2[] => Array.from({ length: 8 }, (_, i) => { const y = new Date().getFullYear() - 1 + i; return [String(y), fy(y)] })
const today = () => new Date().toISOString().slice(0, 10)

/** Latest value and how far it is toward the target. */
function Progress({ target, updates }: { target: Target; updates: TargetUpdate[] }) {
  const last = latest(updates.filter((u) => u.target_id === target.id))
  return (
    <>
      <Td>{last ? <>{last.actual} {target.unit}<p className="text-xs text-silver-600">as of {formatDay(last.as_of)}</p></> : 'No data'}</Td>
      <Td>{percent(attainment(target, last?.actual))}</Td>
    </>
  )
}

/* ================================================================== goal list and detail */

function GoalList() {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const [filter, setFilter] = useState({ year: '', department: '', status: '', mine: false })
  const [draft, setDraft] = useState<Partial<Goal> | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const { data, error } = useLoad(() => goals.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const departments = data.people.departments
  const current = data.goals.filter((g) => g.status !== 'archived' && g.status !== 'superseded')
  const groupRow = new Map(current.map((g) => [g.plan_group_id, g.id]))
  const parentRow = (g: Goal) => (g.parent_group_id ? groupRow.get(g.parent_group_id) : null)
  const parents: Array<[string, string]> = parentChoices(current, parentRow, (g) => `${g.code} ${g.title}`, draft?.id).map(([id, text]) => [current.find((g) => g.id === id)!.plan_group_id, text])
  const shown = data.goals.filter((g) =>
    (filter.status ? g.status === filter.status : g.status !== 'archived' && g.status !== 'superseded')
    && (!filter.year || String(g.financial_year) === filter.year) && (!filter.department || g.department_id === filter.department)
    && (!filter.mine || (data.myEmployeeId !== null && g.owner_employee_id === data.myEmployeeId)))
  const fields: FieldDef[] = [
    { key: 'title', label: 'Goal', required: true, full: true },
    { key: 'parent_group_id', label: 'Sits under', type: 'select', options: parents },
    { key: 'level', label: 'Level', type: 'select', required: true, options: [['company', 'Company'], ['department', 'Department']] },
    { key: 'department_id', label: 'Department', type: 'select', options: departments },
    { key: 'financial_year', label: 'Financial year', type: 'select', required: true, options: yearOptions() },
    { key: 'owner_employee_id', label: 'Owner', type: 'select', options: data.people.employees },
    { key: 'description', label: 'Description', type: 'textarea', full: true },
  ]
  const create = async () => {
    const found = checkGoal(draft!)
    setErrors(found)
    if (Object.keys(found).length) return
    let id = ''
    if (await run(async () => { id = await goals.create(actor, draft!) }, 'Goal created.')) setParams({ id })
  }
  return (
    <>
      <PageHeader title="Goals and targets" eyebrow="Management" icon={<TargetIcon className="h-5 w-5" />}
        actions={can('goals.manage') && !draft ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => { setErrors({}); setDraft({ level: 'company', financial_year: new Date().getFullYear() }) }}>New goal</Button> : null} />
      {draft ? (
        <Panel title="New goal">
          <Fields fields={fields} draft={{ ...draft, financial_year: String(draft.financial_year ?? '') }} errors={errors} onChange={(next) => setDraft(next as Partial<Goal>)} />
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void create()}>Create</Button>
          </div>
        </Panel>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Select className="w-44" aria-label="Year" value={filter.year} onChange={(e) => setFilter({ ...filter, year: e.target.value })}>
          <option value="">All years</option>{[...new Set(data.goals.map((g) => g.financial_year))].sort().map((y) => <option key={y} value={y}>{fy(y)}</option>)}
        </Select>
        <Select className="w-56" aria-label="Department" value={filter.department} onChange={(e) => setFilter({ ...filter, department: e.target.value })}>
          <option value="">All departments</option>{departments.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </Select>
        <Select className="w-44" aria-label="Status" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
          <option value="">Current goals</option>{['draft', 'submitted', 'approved', 'rejected', 'superseded', 'closed', 'archived'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </Select>
        <Checkbox label="My goals" checked={filter.mine} onChange={(e) => setFilter({ ...filter, mine: e.target.checked })} />
      </div>
      <TableShell>
        <Table>
          {head(['Goal', 'Title', 'Level', 'Year', 'Owner', 'Targets', 'Status'])}
          <TBody>
            {inTree(shown, parentRow).map((g) => (
              <TR key={g.id} onClick={() => setParams({ id: g.id })}>
                <Td><button type="button" className="font-semibold text-navy-900 hover:underline">{g.code} · revision {g.revision_no}</button></Td>
                <Td><span style={indent(g.depth)}>{g.depth ? '↳ ' : ''}{g.title}</span></Td>
                <Td>{g.level === 'company' ? 'Company' : named(departments, g.department_id)}</Td>
                <Td>{fy(g.financial_year)}</Td>
                <Td>{named(data.people.employees, g.owner_employee_id)}</Td>
                <Td>{data.targets.filter((t) => t.goal_id === g.id).length}</Td>
                <Td><Status value={g.status} /></Td>
              </TR>
            ))}
            {shown.length === 0 ? noRecords(7) : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}

type TargetForm = Partial<Target>
type ActualForm = { target: Target; as_of: string; actual: string; note: string }

function GoalDetail({ id }: { id: string }) {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const { data, error, reload } = useLoad(() => goals.detail(actor, id), [id, actor.companyId])
  const [overview, setOverview] = useState<Partial<Goal> | null>(null)
  const [form, setForm] = useState<TargetForm | null>(null)
  const [actual, setActual] = useState<ActualForm | null>(null)
  const [closing, setClosing] = useState<string | null>(null)
  if (!data) return <Loading error={error} />
  const { goal, people, targets, updates, sources } = data
  const manage = can('goals.manage')
  const approve = can('goals.approve')
  const record = can('goals.update')
  const editing = manage && goal.status === 'draft'
  const act = async (work: () => Promise<unknown>, done: string) => { if (await run(work, done)) await reload() }

  const goalFields: FieldDef[] = ([
    { key: 'title', label: 'Goal', required: true, full: true },
    { key: 'department_id', label: 'Department', type: 'select', options: people.departments, readOnlyOnEdit: true },
    { key: 'financial_year', label: 'Financial year', type: 'select', required: true, options: yearOptions() },
    { key: 'owner_employee_id', label: 'Owner', type: 'select', options: people.employees },
    { key: 'objective_id', label: 'Strategic objective', type: 'select', options: data.objectives },
    { key: 'description', label: 'Description', type: 'textarea', full: true },
  ] as FieldDef[]).filter((f) => f.key !== 'department_id' || goal.level === 'department')
  const sourceChoices: Choice2[] = sources.map((s) => [s.key, `${s.label}${s.connected ? '' : ' (not connected)'}`])
  const targetFields: FieldDef[] = [
    { key: 'metric', label: 'Measure', required: true, full: true },
    { key: 'unit', label: 'Unit', required: true },
    { key: 'direction', label: 'Better when', type: 'select', required: true, options: [['higher_is_better', 'Higher'], ['lower_is_better', 'Lower']] },
    { key: 'baseline', label: 'Starting value', type: 'number' },
    { key: 'target_value', label: 'Target value', type: 'number', required: true },
    { key: 'period_type', label: 'Period', type: 'select', required: true, options: [['annual', 'Annual'], ['quarterly', 'Quarterly'], ['monthly', 'Monthly']] },
    { key: 'period_start', label: 'From', type: 'date', required: true },
    { key: 'period_end', label: 'To', type: 'date', required: true },
    { key: 'source_key', label: 'Value comes from', type: 'select', options: sourceChoices },
  ]
  const shown = overview ?? goal
  const saveOverview = async () => { if (await run(() => goals.save(goal, overview!), 'Saved.')) { setOverview(null); await reload() } }
  const saveTarget = async () => { if (await run(() => goals.saveTarget(actor, goal, form!), 'Saved.')) { setForm(null); await reload() } }
  const saveActual = async () => {
    if (await run(() => goals.addActual(actual!.target.id, actual!.as_of, actual!.actual, actual!.note), 'Value recorded.')) { setActual(null); await reload() }
  }
  const revise = async () => {
    let created = ''
    if (await run(async () => { created = await goals.revise(goal.id) }, 'A new draft revision was created.')) setParams({ id: created })
  }

  return (
    <>
      <BackLink onClick={() => setParams({})}>All goals</BackLink>
      <PageHeader title={`${goal.code} · ${goal.title}`} eyebrow={`Management · Goals · Revision ${goal.revision_no} · ${fy(goal.financial_year)}`} icon={<TargetIcon className="h-5 w-5" />} actions={<Status value={goal.status} />} />
      {rejectedNote(goal)}

      <Panel>
        <div className="flex flex-wrap items-start justify-end gap-2">
          {editing && canSubmit(goal.status) ? <Button loading={busy} onClick={() => { if (window.confirm('Submit for approval? The goal cannot be edited afterwards.')) void act(() => goals.submit(goal.id), 'Submitted for approval.') }}>Submit for approval</Button> : null}
          {manage && canRevise(goal.status) ? <Button loading={busy} onClick={() => void revise()}>Revise</Button> : null}
          {manage && canClose(goal.status) ? (closing === null ? <Button variant="outline" onClick={() => setClosing('')}>Close goal</Button> : (
            <div className="flex w-full flex-col gap-2 sm:w-96">
              <Textarea rows={2} placeholder="How did it end?" value={closing} onChange={(e) => setClosing(e.target.value)} />
              <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setClosing(null)}>Cancel</Button><Button loading={busy} onClick={() => void act(() => goals.close(goal.id, closing), 'Closed.')}>Close</Button></div>
            </div>
          )) : null}
          {manage && canArchive(goal.status) ? <ArchiveBox busy={busy} onArchive={(c) => void act(() => goals.archive(goal.id, c), 'Archived.')} /> : null}
        </div>
        {canDecide(goal.status) && approve ? <div className="mt-3"><Decision busy={busy} onDecide={(d, c) => void act(() => goals.decide(goal.id, d, c), d === 'approved' ? 'Approved.' : 'Rejected.')} /></div> : null}
        {canDecide(goal.status) && !approve ? empty('Waiting for approval.') : null}
      </Panel>

      <Panel title="Goal" action={editing ? <Button disabled={!overview} loading={busy} onClick={() => void saveOverview()}>Save changes</Button> : null}>
        <Fields fields={goalFields} draft={{ ...shown, financial_year: String(shown.financial_year) }} disabled={!editing} isNew={false}
          onChange={(next) => setOverview({ ...next, financial_year: Number(next.financial_year) } as Partial<Goal>)} />
        <p className="mt-2 text-sm text-silver-600">{goal.level === 'company' ? 'Company goal' : 'Department goal'}</p>
      </Panel>

      {form ? (
        <Panel title={form.id ? 'Edit target' : 'New target'}>
          <Fields fields={targetFields} draft={form} onChange={(next) => setForm(next as TargetForm)} />
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setForm(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void saveTarget()}>Save</Button>
          </div>
        </Panel>
      ) : null}

      {actual ? (
        <Panel title={`Record a value: ${actual.target.metric}`}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input type="date" aria-label="As of" min={actual.target.period_start} max={actual.target.period_end < today() ? actual.target.period_end : today()} value={actual.as_of} onChange={(e) => setActual({ ...actual, as_of: e.target.value })} />
            <Input type="number" step="any" aria-label="Actual value" placeholder={`Actual (${actual.target.unit})`} value={actual.actual} onChange={(e) => setActual({ ...actual, actual: e.target.value })} />
            <Input aria-label="Note" placeholder="Note" value={actual.note} onChange={(e) => setActual({ ...actual, note: e.target.value })} />
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setActual(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void saveActual()}>Save value</Button>
          </div>
        </Panel>
      ) : null}

      <Panel title="Targets" action={editing ? <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ direction: 'higher_is_better', period_type: 'annual', period_start: `${goal.financial_year}-04-01`, period_end: `${goal.financial_year + 1}-03-31` })}>Add target</Button> : null}>
        <TargetsTable targets={targets} updates={updates} sources={sources}
          actions={(t) => (
            <span className="flex justify-end gap-1">
              {editing ? (
                <>
                  <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => setForm(t)}><Pencil className="h-4 w-4" /></Button>
                  <Button size="icon" variant="ghost" aria-label="Remove" disabled={busy} onClick={() => { if (window.confirm('Remove this target?')) void act(() => goals.removeTarget(t.id), 'Removed.') }}><Trash2 className="h-4 w-4" /></Button>
                </>
              ) : null}
              {goal.status === 'approved' && record && !t.source_key ? <Button size="sm" variant="outline" onClick={() => setActual({ target: t, as_of: today() < t.period_end ? today() : t.period_end, actual: '', note: '' })}>Record value</Button> : null}
            </span>
          )} />
      </Panel>

      <Panel title="History">
        <History events={data.events} people={people} />
        {updates.length ? (
          <ul className="mt-3 divide-y divide-silver-200 border-t border-silver-200 text-sm">
            {[...updates].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((u) => (
              <li key={u.id} className="py-2">
                <strong className="text-navy-900">{targets.find((t) => t.id === u.target_id)?.metric}</strong>: {u.actual} as of {formatDay(u.as_of)}
                <span className="text-silver-600"> · {people.who(u.created_by)} · {formatWhen(u.created_at)}</span>
                {u.note ? <p className="whitespace-pre-wrap text-navy-800">{u.note}</p> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {data.revisions.length > 1 ? (
          <p className="mt-3 text-sm text-silver-600">
            Revisions:{' '}
            {data.revisions.map((r) => (
              <button key={r.id} type="button" disabled={r.id === goal.id} className="mr-2 font-semibold text-sapphire-700 hover:underline disabled:text-navy-900 disabled:no-underline" onClick={() => setParams({ id: r.id })}>
                {r.revision_no} ({label(r.status)})
              </button>
            ))}
          </p>
        ) : null}
      </Panel>
    </>
  )
}

function TargetsTable({ targets, updates, sources, actions, goalOf }: {
  targets: Target[]; updates: TargetUpdate[]; sources: DataSource[]; actions?: (t: Target) => ReactNode
  goalOf?: (t: Target) => string
}) {
  return (
    <TableShell>
      <Table>
        {head([...(goalOf ? ['Goal'] : []), 'Measure', 'Period', 'Target', 'Source', 'Latest', 'Reached', ...(actions ? [''] : [])])}
        <TBody>
          {targets.map((t) => (
            <TR key={t.id}>
              {goalOf ? <Td>{goalOf(t)}</Td> : null}
              <Td><strong className="text-navy-900">{t.metric}</strong><p className="text-xs text-silver-600">{t.direction === 'higher_is_better' ? 'Higher is better' : 'Lower is better'}{t.baseline !== null ? ` · from ${t.baseline}` : ''}</p></Td>
              <Td>{formatDay(t.period_start)} to {formatDay(t.period_end)}</Td>
              <Td>{t.target_value} {t.unit}</Td>
              <Td>{sourceLabel(t, sources)}</Td>
              {sourceLabel(t, sources) === 'Not connected' ? <><Td>Not connected</Td><Td>Not connected</Td></> : <Progress target={t} updates={updates} />}
              {actions ? <Td>{actions(t)}</Td> : null}
            </TR>
          ))}
          {targets.length === 0 ? noRecords(8) : null}
        </TBody>
      </Table>
    </TableShell>
  )
}

export function GoalsPage() {
  const [params] = useSearchParams()
  const id = params.get('id')
  return id ? <GoalDetail key={id} id={id} /> : <GoalList />
}

/* ================================================================== targets board */

export function TargetsPage() {
  const actor = useActor()
  const [filter, setFilter] = useState({ year: '', department: '' })
  const { data, error } = useLoad(() => goals.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const live = data.goals.filter((g) => g.status === 'approved')
  const rows = data.targets.filter((t) => {
    const g = live.find((x) => x.id === t.goal_id)
    return g && (!filter.year || String(g.financial_year) === filter.year) && (!filter.department || g.department_id === filter.department)
  })
  const goalOf = (t: Target) => { const g = live.find((x) => x.id === t.goal_id); return g ? `${g.code} · ${g.title}` : '' }
  return (
    <>
      <PageHeader title="Targets" eyebrow="Management · Goals" icon={<Gauge className="h-5 w-5" />} />
      <div className="flex flex-wrap gap-2">
        <Select className="w-44" aria-label="Year" value={filter.year} onChange={(e) => setFilter({ ...filter, year: e.target.value })}>
          <option value="">All years</option>{[...new Set(live.map((g) => g.financial_year))].sort().map((y) => <option key={y} value={y}>{fy(y)}</option>)}
        </Select>
        <Select className="w-56" aria-label="Department" value={filter.department} onChange={(e) => setFilter({ ...filter, department: e.target.value })}>
          <option value="">All departments</option>{data.people.departments.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </Select>
      </div>
      <TargetsTable targets={rows} updates={data.updates} sources={data.sources} goalOf={goalOf} />
    </>
  )
}
