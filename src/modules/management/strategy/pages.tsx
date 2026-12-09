/** A3 screens: vision and mission, strategic plans, initiatives. */
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Check, Compass, Flag, Pencil, Plus, Target, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select, Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { Table, TableShell, TBody, Td, Th, THead, TR } from '@/components/ui/Table'
import { useSession } from '@/erp/session'
import { BackLink, Fields, formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { initiatives, plans, vision, type Lookups } from './service'
import { canArchive, canDecide, canRevise, canSubmit, checkPlan, fy, isDraft, period, type Errors } from './rules'
import { PROGRESS, type Actor, type AnnualPlan, type ApprovalEvent, type Initiative, type Milestone, type Objective, type Plan, type Progress, type VisionValue, type VisionVersion } from './types'
import { indent, inTree, MAX_DEPTH, parentChoices } from '../tree'

export function useActor(): Actor {
  const { userId, company } = useSession()
  return { userId, companyId: company!.id }
}

export const empty = (text: string) => <p className="text-sm text-silver-600">{text}</p>
export const head = (names: string[]) => <THead><tr>{names.map((n, i) => <Th key={i}>{n}</Th>)}</tr></THead>
export const noRecords = (columns: number) => <tr><td colSpan={columns} className="px-4 py-10 text-center text-sm text-silver-600">No records.</td></tr>
export const named = (choices: Choice2[], id: string | null) => choices.find(([v]) => v === id)?.[1] ?? '—'
export type Choice2 = [string, string]
const today = () => new Date().toISOString().slice(0, 10)

/** Who did what, in order. */
export function History({ events, people }: { events: ApprovalEvent[]; people: Lookups }) {
  if (!events.length) return empty('Nothing recorded yet.')
  return (
    <ul className="divide-y divide-silver-200 text-sm">
      {events.map((e) => (
        <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
          <strong className="w-24 text-navy-900">{label(e.action)}</strong>
          <span className="text-navy-800">{people.who(e.actor_id)}</span>
          <span className="text-silver-600">{formatWhen(e.created_at)}</span>
          {e.comment ? <span className="basis-full whitespace-pre-wrap text-navy-800">{e.comment}</span> : null}
        </li>
      ))}
    </ul>
  )
}

/** Approve or reject with a comment; used by both the vision and the plans. */
export function Decision({ busy, onDecide }: { busy: boolean; onDecide: (decision: 'approved' | 'rejected', comment: string) => void }) {
  const [comment, setComment] = useState('')
  return (
    <div className="flex flex-col gap-2">
      <Textarea rows={2} placeholder="Comment (needed when rejecting)" value={comment} onChange={(e) => setComment(e.target.value)} />
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={busy} icon={<X className="h-4 w-4" />} onClick={() => onDecide('rejected', comment)}>Reject</Button>
        <Button loading={busy} icon={<Check className="h-4 w-4" />} onClick={() => onDecide('approved', comment)}>Approve</Button>
      </div>
    </div>
  )
}

/** Asks for a reason before archiving. */
export function ArchiveBox({ busy, onArchive }: { busy: boolean; onArchive: (comment: string) => void }) {
  const [open, setOpen] = useState(false)
  const [comment, setComment] = useState('')
  if (!open) return <Button variant="ghost" onClick={() => setOpen(true)}>Archive</Button>
  return (
    <div className="flex w-full flex-col gap-2 sm:w-96">
      <Textarea rows={2} placeholder="Reason for archiving" value={comment} onChange={(e) => setComment(e.target.value)} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        <Button variant="outline" loading={busy} onClick={() => onArchive(comment)}>Archive</Button>
      </div>
    </div>
  )
}

export const rejectedNote = (v: { status: string; decision_comment: string | null }) =>
  v.status === 'rejected' ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200">Rejected: {v.decision_comment}</p> : null

/* ================================================================== vision and mission */

function VisionBody({ version, values, people }: { version: VisionVersion; values: VisionValue[]; people: Lookups }) {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div><p className="text-xs font-semibold tracking-wide text-silver-600 uppercase">Vision</p><p className="whitespace-pre-wrap text-navy-900">{version.vision || '—'}</p></div>
      <div><p className="text-xs font-semibold tracking-wide text-silver-600 uppercase">Mission</p><p className="whitespace-pre-wrap text-navy-900">{version.mission || '—'}</p></div>
      <div>
        <p className="text-xs font-semibold tracking-wide text-silver-600 uppercase">Core values</p>
        {values.length ? (
          <ul className="mt-1 flex flex-col gap-1">
            {values.map((v) => <li key={v.id}><strong className="text-navy-900">{v.title}</strong>{v.description ? <span className="text-navy-800"> · {v.description}</span> : null}</li>)}
          </ul>
        ) : '—'}
      </div>
      {version.decided_at ? <p className="text-silver-600">{label(version.status)} by {people.who(version.decided_by)} on {formatDay(version.decided_at)}</p> : null}
    </div>
  )
}

function VisionEditor({ version, values, onDone }: { version: VisionVersion; values: VisionValue[]; onDone: () => Promise<void> }) {
  const actor = useActor()
  const { run, busy } = useAction()
  const [texts, setTexts] = useState({ vision: version.vision, mission: version.mission })
  const [items, setItems] = useState<Array<Partial<VisionValue>>>(values.length ? values : [{ title: '', description: '' }])
  const set = (index: number, patch: Partial<VisionValue>) => setItems(items.map((x, i) => (i === index ? { ...x, ...patch } : x)))
  const save = async (submit: boolean) => {
    if (submit && !window.confirm('Submit for approval? It cannot be edited afterwards.')) return
    const ok = await run(async () => {
      await vision.saveDraft(actor, version, texts, items, values)
      if (submit) {
        await vision.submit(version.id)
      }
    }, submit ? 'Submitted for approval.' : 'Draft saved.')
    if (ok) await onDone()
  }
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Vision<Textarea rows={4} value={texts.vision} onChange={(e) => setTexts({ ...texts, vision: e.target.value })} /></label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Mission<Textarea rows={4} value={texts.mission} onChange={(e) => setTexts({ ...texts, mission: e.target.value })} /></label>
      </div>
      <div className="mt-4 flex flex-col gap-2">
        <p className="text-sm font-semibold text-navy-900">Core values</p>
        {items.map((item, i) => (
          <div key={item.id ?? `new-${i}`} className="flex flex-wrap items-center gap-2">
            <Input className="w-56" placeholder="Value" value={item.title ?? ''} onChange={(e) => set(i, { title: e.target.value })} />
            <Input className="min-w-60 flex-1" placeholder="What it means" value={item.description ?? ''} onChange={(e) => set(i, { description: e.target.value })} />
            <Button size="icon" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => { const next = [...items]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; setItems(next) }}>↑</Button>
            <Button size="icon" variant="ghost" aria-label="Move down" disabled={i === items.length - 1} onClick={() => { const next = [...items]; [next[i + 1], next[i]] = [next[i], next[i + 1]]; setItems(next) }}>↓</Button>
            <Button size="icon" variant="ghost" aria-label="Remove" onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        <div><Button variant="outline" size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setItems([...items, { title: '', description: '' }])}>Add value</Button></div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={() => void save(false)}>Save draft</Button>
        <Button loading={busy} onClick={() => void save(true)}>Submit for approval</Button>
      </div>
    </>
  )
}

export function VisionPage() {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [open, setOpen] = useState<string | null>(null)
  const { data, error, reload } = useLoad(() => vision.load(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const manage = can('strategy.manage')
  const approve = can('strategy.approve')
  const approved = data.versions.find((v) => v.status === 'approved')
  const working = data.versions.find((v) => v.status === 'draft' || v.status === 'submitted')
  const valuesOf = (id: string) => data.values.filter((v) => v.version_id === id)
  const eventsOf = (id: string) => data.events.filter((e) => e.entity_id === id)
  const viewed = data.versions.find((v) => v.id === open)
  const act = async (work: () => Promise<unknown>, done: string) => { if (await run(work, done)) await reload() }

  return (
    <>
      <PageHeader title="Vision and mission" eyebrow="Management · Strategic planning" icon={<Compass className="h-5 w-5" />}
        actions={manage && !working ? <Button icon={<Plus className="h-4 w-4" />} loading={busy} onClick={() => void act(() => vision.start(actor), 'A new draft was started.')}>New version</Button> : null} />

      {viewed ? (
        <>
          <BackLink onClick={() => setOpen(null)}>Back</BackLink>
          <Panel title={`Version ${viewed.version_no}`} action={<Status value={viewed.status} />}>
            {rejectedNote(viewed)}
            <VisionBody version={viewed} values={valuesOf(viewed.id)} people={data.people} />
          </Panel>
          <Panel title="History"><History events={eventsOf(viewed.id)} people={data.people} /></Panel>
        </>
      ) : (
        <>
          {working ? (
            <Panel title={`Version ${working.version_no}`} action={<Status value={working.status} />}>
              {working.status === 'draft' && manage ? (
                <VisionEditor key={`${working.id}:${working.row_version}`} version={working} values={valuesOf(working.id)} onDone={reload} />
              ) : (
                <VisionBody version={working} values={valuesOf(working.id)} people={data.people} />
              )}
              {working.status === 'submitted' && approve ? (
                <div className="mt-4"><Decision busy={busy} onDecide={(d, c) => void act(() => vision.decide(working.id, d, c), d === 'approved' ? 'Approved.' : 'Rejected.')} /></div>
              ) : null}
              {working.status === 'draft' && manage ? <div className="mt-3 flex justify-end"><ArchiveBox busy={busy} onArchive={(c) => void act(() => vision.archive(working.id, c), 'Archived.')} /></div> : null}
            </Panel>
          ) : null}

          <Panel title={approved ? `Approved: version ${approved.version_no}` : 'Approved'}>
            {approved ? <VisionBody version={approved} values={valuesOf(approved.id)} people={data.people} /> : empty('No vision has been approved yet.')}
          </Panel>

          <Panel title="Versions">
            <TableShell>
              <Table>
                {head(['Version', 'Status', 'Submitted', 'Decided', 'Comment'])}
                <TBody>
                  {data.versions.map((v) => (
                    <TR key={v.id} onClick={() => setOpen(v.id)}>
                      <Td><button type="button" className="font-semibold text-navy-900 hover:underline">Version {v.version_no}</button></Td>
                      <Td><Status value={v.status} /></Td>
                      <Td>{v.submitted_at ? `${formatDay(v.submitted_at)} · ${data.people.who(v.submitted_by)}` : '—'}</Td>
                      <Td>{v.decided_at ? `${formatDay(v.decided_at)} · ${data.people.who(v.decided_by)}` : '—'}</Td>
                      <Td>{v.decision_comment || '—'}</Td>
                    </TR>
                  ))}
                  {data.versions.length === 0 ? noRecords(5) : null}
                </TBody>
              </Table>
            </TableShell>
          </Panel>
        </>
      )}
    </>
  )
}

/* ================================================================== strategic plans */

const PLAN_FIELDS = (): FieldDef[] => [
  { key: 'title', label: 'Title', required: true, full: true },
  { key: 'start_year', label: 'Starts in financial year', type: 'select', required: true, options: Array.from({ length: 8 }, (_, i) => { const y = new Date().getFullYear() - 1 + i; return [String(y), fy(y)] as [string, string] }) },
  { key: 'duration_years', label: 'Duration', type: 'select', required: true, options: [1, 2, 3, 4, 5].map((n) => [String(n), `${n} year${n > 1 ? 's' : ''}`] as [string, string]) },
  { key: 'summary', label: 'Summary', type: 'textarea', full: true },
]

function PlanList() {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const [status, setStatus] = useState('')
  const [year, setYear] = useState('')
  const [draft, setDraft] = useState<Partial<Plan> | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const { data, error } = useLoad(() => plans.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const years = [...new Set(data.plans.flatMap((p) => Array.from({ length: p.duration_years }, (_, i) => p.start_year + i)))].sort()
  const shown = data.plans.filter((p) => (status ? p.status === status : p.status !== 'archived' && p.status !== 'superseded')
    && (!year || (Number(year) >= p.start_year && Number(year) < p.start_year + p.duration_years)))
  const create = async () => {
    const found = checkPlan(draft!)
    setErrors(found)
    if (Object.keys(found).length) return
    let id = ''
    if (await run(async () => { id = await plans.create(actor, draft!) }, 'Plan created.')) setParams({ id })
  }
  return (
    <>
      <PageHeader title="Strategic plans" eyebrow="Management · Strategic planning" icon={<Target className="h-5 w-5" />}
        actions={can('strategy.manage') && !draft ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => { setErrors({}); setDraft({ title: '', duration_years: 3, start_year: new Date().getFullYear() }) }}>New plan</Button> : null} />
      {draft ? (
        <Panel title="New strategic plan">
          <Fields fields={PLAN_FIELDS()} draft={{ ...draft, start_year: String(draft.start_year ?? ''), duration_years: String(draft.duration_years ?? '') }} onChange={(next) => setDraft(next as Partial<Plan>)} errors={errors} />
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void create()}>Create</Button>
          </div>
        </Panel>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Select className="w-52" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Current plans</option>
          {['draft', 'submitted', 'approved', 'rejected', 'superseded', 'archived'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </Select>
        <Select className="w-44" aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="">All years</option>
          {years.map((y) => <option key={y} value={y}>{fy(y)}</option>)}
        </Select>
      </div>
      <TableShell>
        <Table>
          {head(['Plan', 'Title', 'Period', 'Objectives', 'Status'])}
          <TBody>
            {shown.map((p) => (
              <TR key={p.id} onClick={() => setParams({ id: p.id })}>
                <Td><button type="button" className="font-semibold text-navy-900 hover:underline">{p.code} · revision {p.revision_no}</button></Td>
                <Td>{p.title}</Td>
                <Td>{period(p)}</Td>
                <Td>{data.objectiveCounts[p.id] ?? 0}</Td>
                <Td><Status value={p.status} /></Td>
              </TR>
            ))}
            {shown.length === 0 ? noRecords(5) : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}

type Form =
  | { kind: 'objective'; draft: Partial<Objective> }
  | { kind: 'annual'; draft: Partial<AnnualPlan> }
  | { kind: 'initiative'; draft: Partial<Initiative>; annual: AnnualPlan }
  | { kind: 'milestone'; draft: Partial<Milestone>; initiative: Initiative }

const ProgressTag = ({ value }: { value: Progress }) => <Status value={value} />

function PlanDetail({ id }: { id: string }) {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const { data, error, reload } = useLoad(() => plans.detail(actor, id), [id, actor.companyId])
  const [overview, setOverview] = useState<Partial<Plan> | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const [progress, setProgress] = useState<{ type: 'objective' | 'initiative' | 'milestone'; id: string; title: string; status: Progress; note: string } | null>(null)
  if (!data) return <Loading error={error} />
  const { plan, people } = data
  const manage = can('strategy.manage')
  const approve = can('strategy.approve')
  const editing = manage && isDraft(plan.status)
  const act = async (work: () => Promise<unknown>, done: string) => { if (await run(work, done)) await reload() }
  const submitForm = async (work: () => Promise<void>) => {
    // The service refuses bad input with a readable message, shown as a toast.
    if (await run(work, 'Saved.')) { setForm(null); setErrors({}); await reload() }
  }
  const shownOverview = overview ?? plan
  const objectiveChoices: Choice2[] = data.objectives.map((o) => [o.id, o.title])
  const progressOf = (type: 'objective' | 'initiative' | 'milestone', rowId: string) => data.notes.find((n) => n.entity_type === type && n.entity_id === rowId)

  const progressButton = (type: 'objective' | 'initiative' | 'milestone', row: { id: string; title: string; progress_status: Progress }) =>
    plan.status === 'approved' && manage ? (
      <Button size="sm" variant="outline" onClick={() => setProgress({ type, id: row.id, title: row.title, status: row.progress_status, note: '' })}>Add progress</Button>
    ) : null
  const rowActions = (onEdit: () => void, onRemove: () => Promise<unknown>) => editing ? (
    <span className="flex justify-end gap-1">
      <Button size="icon" variant="ghost" aria-label="Edit" onClick={onEdit}><Pencil className="h-4 w-4" /></Button>
      <Button size="icon" variant="ghost" aria-label="Remove" disabled={busy} onClick={() => { if (window.confirm('Remove this?')) void act(onRemove, 'Removed.') }}><Trash2 className="h-4 w-4" /></Button>
    </span>
  ) : null

  const objectiveParent = form?.kind === 'objective' ? form.draft.id : undefined
  const initiativeParent = form?.kind === 'initiative' ? form.draft.id : undefined
  const objectiveFields: FieldDef[] = [
    { key: 'title', label: 'Objective', required: true, full: true },
    { key: 'parent_id', label: 'Sits under', type: 'select', options: parentChoices(data.objectives, (o) => o.parent_id, (o) => o.title, objectiveParent) },
    { key: 'department_id', label: 'Department', type: 'select', options: people.departments },
    { key: 'responsible_employee_id', label: 'Responsible person', type: 'select', options: people.employees },
    { key: 'target_date', label: 'Target date', type: 'date' },
    { key: 'expected_outcome', label: 'Expected outcome', type: 'textarea', full: true },
    { key: 'description', label: 'Description', type: 'textarea', full: true },
  ]
  const initiativeFields: FieldDef[] = [
    { key: 'title', label: 'Initiative', required: true, full: true },
    { key: 'parent_id', label: 'Sits under', type: 'select', options: form?.kind === 'initiative' ? parentChoices(data.initiatives.filter((x) => x.annual_plan_id === form.annual.id), (x) => x.parent_id, (x) => x.title, initiativeParent) : [] },
    { key: 'objective_id', label: 'Objective', type: 'select', options: objectiveChoices },
    { key: 'department_id', label: 'Department', type: 'select', options: people.departments },
    { key: 'owner_employee_id', label: 'Owner', type: 'select', options: people.employees },
    { key: 'start_date', label: 'Start date', type: 'date', required: true },
    { key: 'end_date', label: 'End date', type: 'date', required: true },
    { key: 'description', label: 'Description', type: 'textarea', full: true },
  ]
  const usedYears = new Set(data.annual.map((a) => a.financial_year))
  const freeYears: Choice2[] = Array.from({ length: plan.duration_years }, (_, i) => plan.start_year + i).filter((y) => !usedYears.has(y)).map((y) => [String(y), fy(y)])
  const annualFields: FieldDef[] = [
    { key: 'financial_year', label: 'Financial year', type: 'select', required: true, options: form?.kind === 'annual' && form.draft.id ? [[String(form.draft.financial_year), fy(form.draft.financial_year!)]] : freeYears },
    { key: 'summary', label: 'Summary', type: 'textarea', full: true },
  ]
  const milestoneFields: FieldDef[] = [
    { key: 'title', label: 'Milestone', required: true, full: true },
    { key: 'due_date', label: 'Due date', type: 'date', required: true },
  ]
  const save = () => {
    if (!form) return
    if (form.kind === 'objective') return submitForm(() => plans.saveObjective(actor, plan, form.draft))
    if (form.kind === 'annual') return submitForm(() => plans.saveAnnual(actor, plan, data.annual, form.draft))
    if (form.kind === 'initiative') return submitForm(() => plans.saveInitiative(actor, form.annual, form.draft))
    return submitForm(() => plans.saveMilestone(actor, form.initiative, form.draft))
  }
  const formTitle = form ? `${form.draft.id ? 'Edit' : 'New'} ${form.kind === 'annual' ? 'annual plan' : form.kind}` : ''
  const formBox = form ? (
    <Panel title={formTitle}>
      <Fields
        fields={form.kind === 'objective' ? objectiveFields : form.kind === 'initiative' ? initiativeFields : form.kind === 'annual' ? annualFields : milestoneFields}
        draft={form.kind === 'annual' ? { ...form.draft, financial_year: form.draft.financial_year ? String(form.draft.financial_year) : '' } : form.draft}
        onChange={(next) => setForm({ ...form, draft: next } as Form)}
        errors={errors}
      />
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="outline" onClick={() => setForm(null)}>Cancel</Button>
        <Button loading={busy} onClick={() => void save()}>Save</Button>
      </div>
    </Panel>
  ) : null

  const saveOverview = async () => { if (await run(() => plans.savePlan(plan, overview!), 'Saved.')) { setOverview(null); await reload() } }
  const submit = () => { if (window.confirm('Submit for approval? The plan cannot be edited afterwards.')) void act(() => plans.submit(plan.id), 'Submitted for approval.') }
  const revise = async () => {
    let created = ''
    if (await run(async () => { created = await plans.revise(plan.id) }, 'A new draft revision was created.')) setParams({ id: created })
  }

  return (
    <>
      <BackLink onClick={() => setParams({})}>All plans</BackLink>
      <PageHeader title={`${plan.code} · ${plan.title}`} eyebrow={`Management · Strategic plans · Revision ${plan.revision_no} · ${period(plan)}`} icon={<Target className="h-5 w-5" />} actions={<Status value={plan.status} />} />
      {rejectedNote(plan)}

      <Panel>
        <div className="flex flex-wrap items-start justify-end gap-2">
          {editing && canSubmit(plan.status) ? <Button loading={busy} onClick={submit}>Submit for approval</Button> : null}
          {manage && canRevise(plan.status) ? <Button loading={busy} onClick={() => void revise()}>Revise</Button> : null}
          {manage && canArchive(plan.status) ? <ArchiveBox busy={busy} onArchive={(c) => void act(() => plans.archive(plan.id, c), 'Archived.')} /> : null}
        </div>
        {canDecide(plan.status) && approve ? <div className="mt-3"><Decision busy={busy} onDecide={(d, c) => void act(() => plans.decide(plan.id, d, c), d === 'approved' ? 'Approved.' : 'Rejected.')} /></div> : null}
        {canDecide(plan.status) && !approve ? empty('Waiting for approval.') : null}
        {!editing && !canDecide(plan.status) && !manage ? empty('This plan is read only.') : null}
      </Panel>

      <Panel title="Overview" action={editing ? <Button disabled={!overview} loading={busy} onClick={() => void saveOverview()}>Save changes</Button> : null}>
        <Fields fields={PLAN_FIELDS()} draft={{ ...shownOverview, start_year: String(shownOverview.start_year), duration_years: String(shownOverview.duration_years) }} disabled={!editing}
          onChange={(next) => setOverview({ ...next, start_year: Number(next.start_year), duration_years: Number(next.duration_years) } as Partial<Plan>)} />
      </Panel>

      {formBox}

      <Panel title="Objectives" action={editing ? <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => { setErrors({}); setForm({ kind: 'objective', draft: {} }) }}>Add objective</Button> : null}>
        <TableShell>
          <Table>
            {head(['Objective', 'Department', 'Responsible', 'Target', 'Progress', ''])}
            <TBody>
              {inTree(data.objectives, (o) => o.parent_id, (a, b) => a.sort_order - b.sort_order).map((o) => (
                <TR key={o.id}>
                  <Td><div style={indent(o.depth)}><strong className="text-navy-900">{o.depth ? '↳ ' : ''}{o.title}</strong></div>{o.expected_outcome ? <p className="text-xs text-silver-600">{o.expected_outcome}</p> : null}</Td>
                  <Td>{named(people.departments, o.department_id)}</Td>
                  <Td>{named(people.employees, o.responsible_employee_id)}</Td>
                  <Td>{o.target_date ? formatDay(o.target_date) : '—'}</Td>
                  <Td><ProgressTag value={o.progress_status} />{progressOf('objective', o.id)?.note ? <p className="text-xs text-silver-600">{progressOf('objective', o.id)!.note}</p> : null}</Td>
                  <Td>{rowActions(() => { setErrors({}); setForm({ kind: 'objective', draft: o }) }, () => plans.removeObjective(o.id))}{editing && o.depth < MAX_DEPTH - 1 ? <Button size="sm" variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={() => { setErrors({}); setForm({ kind: 'objective', draft: { parent_id: o.id } }) }}>Sub</Button> : null}{progressButton('objective', o)}</Td>
                </TR>
              ))}
              {data.objectives.length === 0 ? noRecords(6) : null}
            </TBody>
          </Table>
        </TableShell>
        <p className="mt-3 flex items-center gap-2 text-sm text-silver-600"><Flag className="h-4 w-4" /> Goals and targets: Not connected</p>
      </Panel>

      <Panel title="Annual plans" action={editing && freeYears.length ? <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => { setErrors({}); setForm({ kind: 'annual', draft: {} }) }}>Add year</Button> : null}>
        {data.annual.length === 0 ? empty('No annual plan yet.') : null}
        <div className="flex flex-col gap-5">
          {data.annual.map((a) => {
            const inits = data.initiatives.filter((i) => i.annual_plan_id === a.id)
            return (
              <div key={a.id} className="rounded-lg ring-1 ring-silver-200">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-silver-200 px-3 py-2">
                  <div><strong className="text-navy-900">{fy(a.financial_year)}</strong>{a.summary ? <span className="text-sm text-navy-800"> · {a.summary}</span> : null}</div>
                  {editing ? (
                    <span className="flex gap-1">
                      <Button size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => { setErrors({}); setForm({ kind: 'initiative', annual: a, draft: {} }) }}>Add initiative</Button>
                      <Button size="icon" variant="ghost" aria-label="Edit year" onClick={() => { setErrors({}); setForm({ kind: 'annual', draft: a }) }}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" aria-label="Remove year" disabled={busy} onClick={() => { if (window.confirm(`Remove ${fy(a.financial_year)} and everything in it?`)) void act(() => plans.removeAnnual(a.id), 'Removed.') }}><Trash2 className="h-4 w-4" /></Button>
                    </span>
                  ) : null}
                </div>
                <ul className="divide-y divide-silver-200">
                  {inTree(inits, (x) => x.parent_id).map((i) => {
                    const steps = data.milestones.filter((m) => m.initiative_id === i.id)
                    return (
                      <li key={i.id} className="flex flex-col gap-2 px-3 py-3 text-sm" style={indent(i.depth)}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <strong className="text-navy-900">{i.depth ? '↳ ' : ''}{i.title}</strong> <ProgressTag value={i.progress_status} />
                            <p className="text-xs text-silver-600">
                              {formatDay(i.start_date)} to {formatDay(i.end_date)} · {named(people.departments, i.department_id)} · {named(people.employees, i.owner_employee_id)}
                              {i.objective_id ? ` · ${named(objectiveChoices, i.objective_id)}` : ''}
                            </p>
                          </div>
                          <span className="flex items-center gap-1">
                            {editing && i.depth < MAX_DEPTH - 1 ? <Button size="sm" variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={() => { setErrors({}); setForm({ kind: 'initiative', annual: a, draft: { parent_id: i.id } }) }}>Sub</Button> : null}
                            {editing ? <Button size="sm" variant="ghost" icon={<Plus className="h-4 w-4" />} onClick={() => { setErrors({}); setForm({ kind: 'milestone', initiative: i, draft: {} }) }}>Milestone</Button> : null}
                            {rowActions(() => { setErrors({}); setForm({ kind: 'initiative', annual: a, draft: i }) }, () => plans.removeInitiative(i.id))}
                            {progressButton('initiative', i)}
                          </span>
                        </div>
                        {steps.length ? (
                          <ul className="ml-4 flex flex-col gap-1 border-l border-silver-200 pl-3">
                            {steps.map((m) => (
                              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2">
                                <span>{m.title} · due {formatDay(m.due_date)} <ProgressTag value={m.progress_status} />{m.completed_on ? <span className="text-xs text-silver-600"> · done {formatDay(m.completed_on)}</span> : null}</span>
                                <span className="flex items-center gap-1">
                                  {rowActions(() => { setErrors({}); setForm({ kind: 'milestone', initiative: i, draft: m }) }, () => plans.removeMilestone(m.id))}
                                  {progressButton('milestone', m)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </li>
                    )
                  })}
                  {inits.length === 0 ? <li className="px-3 py-3 text-sm text-silver-600">No initiatives.</li> : null}
                </ul>
              </div>
            )
          })}
        </div>
      </Panel>

      {progress ? (
        <Panel title={`Progress: ${progress.title}`}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select aria-label="Status" value={progress.status} onChange={(e) => setProgress({ ...progress, status: e.target.value as Progress })}>
              {PROGRESS.map((s) => <option key={s} value={s}>{label(s)}</option>)}
            </Select>
            <Textarea rows={2} placeholder="Note (needed for at risk, delayed and cancelled)" value={progress.note} onChange={(e) => setProgress({ ...progress, note: e.target.value })} />
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setProgress(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void run(() => plans.addProgress(progress.type, progress.id, progress.status, progress.note), 'Progress recorded.').then(async (ok) => { if (ok) { setProgress(null); await reload() } })}>Save progress</Button>
          </div>
        </Panel>
      ) : null}

      <Panel title="History">
        <History events={data.events} people={people} />
        {data.notes.length ? (
          <ul className="mt-3 divide-y divide-silver-200 border-t border-silver-200 text-sm">
            {data.notes.map((n) => (
              <li key={n.id} className="py-2">
                <ProgressTag value={n.status} /> <span className="text-silver-600">{formatWhen(n.created_at)} · {people.who(n.created_by)} · {label(n.entity_type)}</span>
                {n.note ? <p className="whitespace-pre-wrap text-navy-800">{n.note}</p> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {data.revisions.length > 1 ? (
          <p className="mt-3 text-sm text-silver-600">
            Revisions:{' '}
            {data.revisions.map((r) => (
              <button key={r.id} type="button" disabled={r.id === plan.id} className="mr-2 font-semibold text-sapphire-700 hover:underline disabled:text-navy-900 disabled:no-underline" onClick={() => setParams({ id: r.id })}>
                {r.revision_no} ({label(r.status)})
              </button>
            ))}
          </p>
        ) : null}
      </Panel>
    </>
  )
}

export function StrategicPlansPage() {
  const [params] = useSearchParams()
  const id = params.get('id')
  return id ? <PlanDetail key={id} id={id} /> : <PlanList />
}

/* ================================================================== initiatives */

export function InitiativesPage() {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [filter, setFilter] = useState({ year: '', department: '', owner: '', status: '' })
  const [progress, setProgress] = useState<{ id: string; title: string; status: Progress; note: string } | null>(null)
  const { data, error, reload } = useLoad(() => initiatives.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const { people } = data
  const years = [...new Set(data.rows.map((r) => r.year))].sort()
  const shown = data.rows.filter(({ initiative: i, year }) =>
    (!filter.year || String(year) === filter.year) && (!filter.department || i.department_id === filter.department)
    && (!filter.owner || i.owner_employee_id === filter.owner) && (!filter.status || i.progress_status === filter.status))
  const set = (patch: Partial<typeof filter>) => setFilter({ ...filter, ...patch })
  const overdue = (i: Initiative) => i.end_date < today() && i.progress_status !== 'completed' && i.progress_status !== 'cancelled'
  return (
    <>
      <PageHeader title="Initiatives" eyebrow="Management · Strategic planning" icon={<Flag className="h-5 w-5" />} />
      <div className="flex flex-wrap gap-2">
        <Select className="w-40" aria-label="Year" value={filter.year} onChange={(e) => set({ year: e.target.value })}>
          <option value="">All years</option>{years.map((y) => <option key={y} value={y}>{fy(y)}</option>)}
        </Select>
        <Select className="w-52" aria-label="Department" value={filter.department} onChange={(e) => set({ department: e.target.value })}>
          <option value="">All departments</option>{people.departments.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </Select>
        <Select className="w-52" aria-label="Owner" value={filter.owner} onChange={(e) => set({ owner: e.target.value })}>
          <option value="">All owners</option>{people.employees.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </Select>
        <Select className="w-40" aria-label="Status" value={filter.status} onChange={(e) => set({ status: e.target.value })}>
          <option value="">Any status</option>{PROGRESS.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </Select>
      </div>
      {progress ? (
        <Panel title={`Progress: ${progress.title}`}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select aria-label="Status" value={progress.status} onChange={(e) => setProgress({ ...progress, status: e.target.value as Progress })}>
              {PROGRESS.map((s) => <option key={s} value={s}>{label(s)}</option>)}
            </Select>
            <Textarea rows={2} placeholder="Note (needed for at risk, delayed and cancelled)" value={progress.note} onChange={(e) => setProgress({ ...progress, note: e.target.value })} />
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setProgress(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void run(() => plans.addProgress('initiative', progress.id, progress.status, progress.note), 'Progress recorded.').then(async (ok) => { if (ok) { setProgress(null); await reload() } })}>Save progress</Button>
          </div>
        </Panel>
      ) : null}
      <TableShell>
        <Table>
          {head(['Initiative', 'Plan', 'Year', 'Department', 'Owner', 'Dates', 'Progress', ''])}
          <TBody>
            {shown.map(({ initiative: i, plan, year }) => (
              <TR key={i.id}>
                <Td><strong className="text-navy-900">{i.title}</strong></Td>
                <Td><Link className="text-sapphire-700 hover:underline" to={`/management/plans?id=${plan.id}`}>{plan.code}</Link></Td>
                <Td>{fy(year)}</Td>
                <Td>{named(people.departments, i.department_id)}</Td>
                <Td>{named(people.employees, i.owner_employee_id)}</Td>
                <Td>{formatDay(i.start_date)} to {formatDay(i.end_date)}{overdue(i) ? <span className="text-rose-700"> · overdue</span> : null}</Td>
                <Td><Status value={i.progress_status} /></Td>
                <Td>{can('strategy.manage') ? <Button size="sm" variant="outline" onClick={() => setProgress({ id: i.id, title: i.title, status: i.progress_status, note: '' })}>Add progress</Button> : null}</Td>
              </TR>
            ))}
            {shown.length === 0 ? noRecords(8) : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}

