/** A6 screens: budget cycles and categories, budgets by department with their lines, and the approval queue. */
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Landmark, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { useSession } from '@/erp/session'
import { BackLink, formatWhen, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'
import { ArchiveBox, Decision, empty, head, History, named, noRecords, rejectedNote, useActor, type Choice2 } from '../strategy/pages'
import { budgets, money, MONTHS, yearLabel, type Budget, type Line } from './service'
import { indent, inTree, parentChoices } from '../tree'

const Lbl = ({ text, children }: { text: string; children: React.ReactNode }) => <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">{text}{children}</label>

/* ================================================================== detail */

function BudgetDetail({ id }: { id: string }) {
  const actor = useActor()
  const { can, company } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const { data, error, reload } = useLoad(() => budgets.detail(actor, id), [id, actor.companyId])
  const [line, setLine] = useState<Partial<Line> | null>(null)
  const [notes, setNotes] = useState<string | null>(null)
  if (!data) return <Loading error={error} />
  const { budget, people } = data
  const currency = (company?.currency as string | undefined) ?? 'INR'
  const cycle = data.cycles.find((c) => c.id === budget.cycle_id)
  const manage = can('budget.manage')
  const editable = manage && budget.status === 'draft' && cycle?.status === 'open'
  const act = async (work: () => Promise<unknown>, done: string) => { if (await run(work, done)) await reload() }
  const total = data.lines.reduce((s, l) => s + l.amount, 0)
  const byMonth = MONTHS.map((_, i) => data.lines.filter((l) => l.period_month === i + 1).reduce((s, l) => s + l.amount, 0))
  const usable = data.categories.filter((c) => c.active || data.lines.some((l) => l.category_id === c.id))
  // amounts go on the lowest level only, so a category that has sub-categories is not offered
  const categories: Choice2[] = inTree(usable, (c) => c.parent_id).filter((c) => !usable.some((x) => x.parent_id === c.id) || data.lines.some((l) => l.category_id === c.id)).map((c) => [c.id, `${'— '.repeat(c.depth)}${c.name}`])
  const rejected = data.budgets.filter((b) => b.plan_group_id === budget.plan_group_id && b.status === 'rejected').sort((a, b) => b.revision_no - a.revision_no)[0]

  return (
    <>
      <BackLink onClick={() => setParams({})}>All budgets</BackLink>
      <PageHeader title={`${budget.code} · ${named(people.departments, budget.department_id)}`}
        eyebrow={`Management · Budgets · FY ${cycle ? yearLabel(cycle.financial_year) : ''} · revision ${budget.revision_no}`} icon={<Landmark className="h-5 w-5" />} actions={<Status value={budget.status} />} />
      {budget.status === 'draft' && rejected ? <p className="text-sm text-rose-700">{rejectedNote(rejected)}</p> : null}

      <Panel title="Notes" action={editable ? <Button disabled={notes === null} loading={busy} onClick={() => void act(async () => { await budgets.saveNotes(budget, notes!); setNotes(null) }, 'Saved.')}>Save notes</Button> : null}>
        <Input disabled={!editable} value={notes ?? budget.notes} onChange={(e) => setNotes(e.target.value)} placeholder="Assumptions or remarks" />
      </Panel>

      <Panel title={`Budget lines · total ${money(total, currency)}`}
        action={editable && !line ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setLine({ period_month: 1, amount: 0 })}>Add line</Button> : null}>
        {line ? (
          <div className="mb-3 grid gap-2 sm:grid-cols-6">
            <Select aria-label="Category" value={line.category_id ?? ''} onChange={(e) => setLine({ ...line, category_id: e.target.value })}><option value="">Category</option>{categories.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
            <Select aria-label="Month" value={String(line.period_month ?? 1)} onChange={(e) => setLine({ ...line, period_month: Number(e.target.value) })}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select>
            <Input aria-label="Amount" type="number" min={0} step="0.01" value={line.amount ?? ''} onChange={(e) => setLine({ ...line, amount: e.target.value === '' ? undefined : Number(e.target.value) })} placeholder="Amount" />
            <Select aria-label="Initiative" value={line.initiative_id ?? ''} onChange={(e) => setLine({ ...line, initiative_id: e.target.value || null })}><option value="">No initiative</option>{data.initiatives.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
            <Input aria-label="Note" value={line.note ?? ''} onChange={(e) => setLine({ ...line, note: e.target.value })} placeholder="Note" />
            <div className="flex gap-2"><Button variant="outline" onClick={() => setLine(null)}>Cancel</Button><Button loading={busy} onClick={() => void act(async () => { await budgets.saveLine(actor, id, line); setLine(null) }, 'Line saved.')}>Save</Button></div>
          </div>
        ) : null}
        <TableShell>
          <Table>
            {head(['Category', 'Month', 'Amount', 'Initiative', 'Note', ''])}
            <TBody>
              {data.lines.map((l) => (
                <TR key={l.id} onClick={editable ? () => setLine(l) : undefined}>
                  <Td>{named(categories, l.category_id)}</Td><Td>{MONTHS[l.period_month - 1]}</Td><Td>{money(l.amount, currency)}</Td>
                  <Td>{named(data.initiatives, l.initiative_id)}</Td><Td>{l.note || '—'}</Td>
                  <Td>{editable ? <button type="button" aria-label="Remove line" className="text-rose-700" onClick={(e) => { e.stopPropagation(); void act(() => budgets.removeLine(l.id), 'Line removed.') }}><Trash2 className="h-4 w-4" /></button> : null}</Td>
                </TR>
              ))}
              {data.lines.length === 0 ? noRecords(6) : null}
            </TBody>
          </Table>
        </TableShell>
        <div className="mt-3 grid grid-cols-6 gap-1 text-center text-xs sm:grid-cols-12">
          {MONTHS.map((m, i) => <div key={m} className="rounded bg-silver-100 px-1 py-1"><div className="font-semibold text-silver-600">{m}</div><div className="text-navy-900">{money(byMonth[i], currency)}</div></div>)}
        </div>
      </Panel>

      <Panel title="Actual spending and variance">{empty('Not connected. Actual spending will appear here when Accounts is connected.')}</Panel>

      {manage && budget.status === 'draft' ? <div className="flex justify-end"><Button loading={busy} onClick={() => void act(() => budgets.submit(id), 'Sent for approval.')}>Send for approval</Button></div> : null}
      {can('budget.approve') && budget.status === 'submitted' ? <Panel title="Decision"><Decision busy={busy} onDecide={(d, c) => void act(() => budgets.decide(id, d, c), d === 'approved' ? 'Approved.' : 'Rejected.')} /></Panel> : null}
      {manage && budget.status === 'approved' ? <div className="flex justify-end"><Button variant="outline" loading={busy} onClick={() => void run(async () => { const next = await budgets.revise(id); setParams({ id: next }) }, 'A revision was started.')}>Revise</Button></div> : null}
      {manage && budget.status !== 'archived' && budget.status !== 'submitted' ? <ArchiveBox busy={busy} onArchive={(c) => void act(() => budgets.archive(id, c), 'Archived.')} /> : null}
      <Panel title="History"><History events={data.events} people={people} /></Panel>
    </>
  )
}

/* ================================================================== list */

function BudgetList() {
  const actor = useActor()
  const { can, company } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const [cycleFilter, setCycleFilter] = useState('')
  const [start, setStart] = useState<{ cycle: string; department: string } | null>(null)
  const [year, setYear] = useState('')
  const [category, setCategory] = useState('')
  const [categoryParent, setCategoryParent] = useState('')
  const { data, error, reload } = useLoad(() => budgets.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const currency = (company?.currency as string | undefined) ?? 'INR'
  const manage = can('budget.manage')
  const rows = data.budgets.filter((b) => b.status !== 'archived' && (!cycleFilter || b.cycle_id === cycleFilter))
  const act = async (work: () => Promise<unknown>, done: string) => { if (await run(work, done)) await reload() }
  const cycleName = (b: Budget) => { const c = data.cycles.find((x) => x.id === b.cycle_id); return c ? `FY ${yearLabel(c.financial_year)}` : '—' }
  const openCycles = data.cycles.filter((c) => c.status === 'open')

  return (
    <>
      <PageHeader title="Budgets" eyebrow="Management" icon={<Landmark className="h-5 w-5" />}
        actions={manage && !start && openCycles.length ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setStart({ cycle: openCycles[0].id, department: '' })}>New budget</Button> : null} />
      {start ? (
        <Panel title="New budget">
          <div className="grid gap-3 sm:grid-cols-2">
            <Lbl text="Cycle"><Select value={start.cycle} onChange={(e) => setStart({ ...start, cycle: e.target.value })}>{openCycles.map((c) => <option key={c.id} value={c.id}>FY {yearLabel(c.financial_year)}</option>)}</Select></Lbl>
            <Lbl text="Department"><Select value={start.department} onChange={(e) => setStart({ ...start, department: e.target.value })}><option value="">Choose…</option>{data.people.departments.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select></Lbl>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setStart(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void run(async () => { if (!start.department) throw new Error('Choose the department.'); const nid = await budgets.start(start.cycle, start.department); setParams({ id: nid }) }, 'Budget started.')}>Start</Button>
          </div>
        </Panel>
      ) : null}

      <Select className="w-52" aria-label="Cycle" value={cycleFilter} onChange={(e) => setCycleFilter(e.target.value)}>
        <option value="">All cycles</option>{data.cycles.map((c) => <option key={c.id} value={c.id}>FY {yearLabel(c.financial_year)}</option>)}
      </Select>
      <TableShell>
        <Table>
          {head(['Budget', 'Department', 'Cycle', 'Revision', 'Total', 'Status'])}
          <TBody>
            {rows.map((b) => (
              <TR key={b.id} onClick={() => setParams({ id: b.id })}>
                <Td><button type="button" className="font-semibold text-navy-900 hover:underline">{b.code}</button></Td>
                <Td>{named(data.people.departments, b.department_id)}</Td><Td>{cycleName(b)}</Td><Td>{b.revision_no}</Td>
                <Td>{money(data.totals[b.id] ?? 0, currency)}</Td><Td><Status value={b.status} /></Td>
              </TR>
            ))}
            {rows.length === 0 ? noRecords(6) : null}
          </TBody>
        </Table>
      </TableShell>

      {manage ? (
        <>
          <Panel title="Budget cycles">
            <ul className="divide-y divide-silver-200 text-sm">
              {data.cycles.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2">
                  <strong className="w-28 text-navy-900">FY {yearLabel(c.financial_year)}</strong><Status value={c.status} />
                  <Button size="sm" variant="outline" className="ml-auto" loading={busy} onClick={() => void act(() => budgets.setCycle(c, c.status === 'open' ? 'closed' : 'open'), c.status === 'open' ? 'Cycle closed.' : 'Cycle reopened.')}>{c.status === 'open' ? 'Close' : 'Reopen'}</Button>
                </li>
              ))}
              {data.cycles.length === 0 ? <li className="py-2 text-silver-600">No cycle yet. Add the first financial year.</li> : null}
            </ul>
            <div className="mt-3 flex gap-2">
              <Input className="w-56" type="number" aria-label="Financial year starting" placeholder="Year it starts, e.g. 2026" value={year} onChange={(e) => setYear(e.target.value)} />
              <Button loading={busy} onClick={() => void act(async () => { await budgets.addCycle(actor, Number(year)); setYear('') }, 'Cycle added.')}>Add cycle</Button>
            </div>
          </Panel>
          <Panel title="Categories">
            <ul className="divide-y divide-silver-200 text-sm">
              {inTree(data.categories, (c) => c.parent_id).map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2" style={indent(c.depth)}>
                  <span className={c.active ? 'text-navy-900' : 'text-silver-600 line-through'}>{c.depth ? '↳ ' : ''}{c.name}</span>
                  <Button size="sm" variant="outline" className="ml-auto" loading={busy} onClick={() => void act(() => budgets.setCategory(c, !c.active), c.active ? 'Category hidden.' : 'Category restored.')}>{c.active ? 'Hide' : 'Restore'}</Button>
                </li>
              ))}
              {data.categories.length === 0 ? <li className="py-2 text-silver-600">No categories yet.</li> : null}
            </ul>
            <div className="mt-3 flex gap-2">
              <Input className="w-56" aria-label="New category" placeholder="New category" value={category} onChange={(e) => setCategory(e.target.value)} />
              <Select aria-label="Sits under" value={categoryParent} onChange={(e) => setCategoryParent(e.target.value)}><option value="">Top level</option>{parentChoices(data.categories.filter((c) => c.active), (c) => c.parent_id, (c) => c.name).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
              <Button loading={busy} onClick={() => void act(async () => { await budgets.addCategory(actor, category, categoryParent); setCategory('') }, 'Category added.')}>Add</Button>
            </div>
          </Panel>
        </>
      ) : null}
    </>
  )
}

export function BudgetsPage() {
  const [params] = useSearchParams()
  const id = params.get('id')
  return id ? <BudgetDetail key={id} id={id} /> : <BudgetList />
}

/* ================================================================== approval queue */

export function BudgetApprovalPage() {
  const actor = useActor()
  const { company } = useSession()
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(() => budgets.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const currency = (company?.currency as string | undefined) ?? 'INR'
  const queue = data.budgets.filter((b) => b.status === 'submitted')
  return (
    <>
      <PageHeader title="Budget approval" eyebrow="Management · Budgets" icon={<Landmark className="h-5 w-5" />} />
      {queue.length === 0 ? <Panel>{empty('Nothing is waiting for approval.')}</Panel> : queue.map((b) => (
        <Panel key={b.id} title={`${b.code} · ${named(data.people.departments, b.department_id)} · ${money(data.totals[b.id] ?? 0, currency)}`}
          action={<Link className="text-sm font-semibold text-sapphire-700 hover:underline" to={`/management/budgets?id=${b.id}`}>Open lines</Link>}>
          <p className="mb-2 text-sm text-silver-600">Sent by {data.people.who(b.submitted_by)} · {formatWhen(b.submitted_at)} · revision {b.revision_no}{b.notes ? ` · ${b.notes}` : ''}</p>
          <Decision busy={busy} onDecide={(d, c) => void run(() => budgets.decide(b.id, d, c), d === 'approved' ? 'Approved.' : 'Rejected.').then(async (ok) => { if (ok) await reload() })} />
        </Panel>
      ))}
    </>
  )
}
