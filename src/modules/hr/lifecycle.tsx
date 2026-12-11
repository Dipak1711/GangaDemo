/** G3 onboarding and exit: checklists (joining formalities, verification, induction, asset and access hand-over, clearance) and separations. */
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, DoorOpen, ListChecks, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select, Textarea } from '@/components/ui/Form'
import { PageHeader, ProgressBar, SearchInput } from '@/components/ui/Layout'
import { SortHead, Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { useSortedRows } from '@/lib/sort'
import { insert, list, rpc, update, type Row } from '@/erp/db'
import { ResourcePage, type ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { BackLink, formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'
import { col, employeeField, HR_GROUP, opts, statusCol, text, usePeople } from './kit'

export const OWNER_DEPT: Record<string, string> = { G: 'HR', H: 'Assets (H)', I: 'IT (I)', E: 'Finance (E)', D: 'Stores (D)', F: 'Legal (F)', K: 'Compliance (K)', A: 'Management (A)', B: 'Sales (B)', C: 'Production (C)' }
const CATEGORIES = ['document', 'verification', 'induction', 'assignment', 'asset', 'it_access', 'finance', 'clearance', 'other']

/** The items of one checklist, with their status changed in place. */
export function Checklist({ employeeId, companyId, kind, separationId, editable }: { employeeId: string; companyId: string; kind: 'onboarding' | 'exit'; separationId?: string; editable: boolean }) {
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(async () => (await list('p2_g_07_checklist_items', { employee_id: employeeId, kind }, 'seq')).filter((i) => (separationId ? i.separation_id === separationId : !i.separation_id)), [employeeId, kind, separationId])
  const [adding, setAdding] = useState<Row | null>(null)
  if (!data) return <Loading error={error} />
  const done = data.filter((i) => i.status !== 'pending').length
  const set = (item: Row, values: Row) => void run(async () => { await update('p2_g_07_checklist_items', { id: item.id }, values, item.row_version); await reload() })
  const start = () => void run(async () => { await rpc('p2_g_checklist_start', { p_employee: employeeId, p_kind: kind, p_separation: separationId ?? null }); await reload() }, 'Standard checklist added.')
  const add = () => void run(async () => {
    if (!adding?.item?.trim()) throw new Error('Describe the item.')
    await insert('p2_g_07_checklist_items', { company_id: companyId, employee_id: employeeId, kind, separation_id: separationId ?? null, seq: (data.at(-1)?.seq ?? 0) + 10, item: adding.item.trim(), category: adding.category ?? 'other', owner_dept: adding.owner_dept ?? 'G', due_on: adding.due_on || null })
    setAdding(null); await reload()
  }, 'Item added.')
  return (
    <Panel title={<span className="flex items-center gap-2"><ListChecks className="h-4 w-4" /> {kind === 'exit' ? 'Exit checklist' : 'Onboarding checklist'} · {done} of {data.length} done</span>}
      action={editable ? (data.length === 0 ? <Button size="sm" loading={busy} onClick={start}>Add standard checklist</Button> : !adding ? <Button size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding({ category: 'other', owner_dept: 'G' })}>Add item</Button> : null) : null}>
      {data.length ? <ProgressBar value={(100 * done) / data.length} className="mb-3" /> : <p className="text-sm text-silver-600">No checklist yet.</p>}
      {data.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr>{['Item', 'Type', 'Done by', 'Due', 'Status', 'Note'].map((h) => <th key={h} className="px-2 py-1.5 text-left text-[11px] font-bold tracking-wide text-silver-600 uppercase">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-silver-200">
              {data.map((i) => (
                <tr key={i.id}>
                  <td className="px-2 py-1.5 text-navy-900">{i.item}</td>
                  <td className="px-2 py-1.5 text-xs whitespace-nowrap text-silver-600">{label(i.category)}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap"><span className={i.owner_dept === 'G' ? '' : 'rounded bg-sky-50 px-1.5 py-0.5 text-xs font-semibold text-sky-800 ring-1 ring-sky-200'} title={i.owner_dept === 'G' ? undefined : 'Coordinated with this department; recorded here until its module is live'}>{OWNER_DEPT[i.owner_dept] ?? i.owner_dept}</span></td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{formatDay(i.due_on)}</td>
                  <td className="px-2 py-1.5">
                    {editable ? (
                      <Select className="w-36" aria-label="Status" value={i.status} disabled={busy} onChange={(e) => set(i, { status: e.target.value })}><option value="pending">Pending</option><option value="done">Done</option><option value="not_applicable">Not applicable</option></Select>
                    ) : <Status value={i.status} />}
                    {i.done_at ? <span className="block text-[11px] text-silver-600">{formatWhen(i.done_at)}</span> : null}
                  </td>
                  <td className="px-2 py-1.5">{editable ? <Input defaultValue={i.note} aria-label="Note" onBlur={(e) => { if (e.target.value !== i.note) set(i, { note: e.target.value }) }} /> : i.note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {adding ? (
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-silver-50 p-3 ring-1 ring-silver-200">
          <Input className="min-w-64 flex-1" placeholder="Item" value={adding.item ?? ''} onChange={(e) => setAdding({ ...adding, item: e.target.value })} aria-label="Item" />
          <Select className="w-40" value={adding.category} onChange={(e) => setAdding({ ...adding, category: e.target.value })} aria-label="Type">{CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select>
          <Select className="w-40" value={adding.owner_dept} onChange={(e) => setAdding({ ...adding, owner_dept: e.target.value })} aria-label="Done by">{Object.entries(OWNER_DEPT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <Input type="date" className="w-40" value={adding.due_on ?? ''} onChange={(e) => setAdding({ ...adding, due_on: e.target.value })} aria-label="Due" />
          <Button size="sm" variant="outline" onClick={() => setAdding(null)}>Cancel</Button><Button size="sm" loading={busy} onClick={add}>Add</Button>
        </div>
      ) : null}
      {data.some((i) => ['H', 'I', 'E'].includes(i.owner_dept)) ? <p className="mt-2 text-xs text-silver-600">Items for Assets (H), IT (I) and Finance (E) are confirmed here by HR until those departments' modules are live; they will then pick these items up.</p> : null}
    </Panel>
  )
}

/* ------------------------------------------------------------------ onboarding */

export function OnboardingPage() {
  const { company, can } = useSession()
  const people = usePeople()
  const { run, busy } = useAction()
  const [params, setParams] = useSearchParams()
  const [term, setTerm] = useState('')
  const [show, setShow] = useState('open')
  const [pick, setPick] = useState('')
  const { data, error, reload } = useLoad(() => list('p2_g_07_checklist_items', { company_id: company!.id, kind: 'onboarding' }), [company?.id])
  const rows = useMemo(() => {
    const by = new Map<string, Row[]>()
    for (const i of data ?? []) by.set(i.employee_id, [...(by.get(i.employee_id) ?? []), i])
    const t = term.trim().toLowerCase()
    return [...by.entries()].map(([id, items]) => {
      const e = people.employee(id)
      const pending = items.filter((i) => i.status === 'pending')
      return { id, name: people.who(id), code: e?.code ?? '', joined: e?.joining_date, department: people.department(id), total: items.length, done: items.length - pending.length, waiting: [...new Set(pending.map((i) => i.owner_dept))].map((d) => OWNER_DEPT[d] ?? d).join(', ') }
    }).filter((r) => (show === 'all' || (show === 'open' ? r.done < r.total : r.done === r.total)) && (!t || `${r.name} ${r.code} ${r.department}`.toLowerCase().includes(t)))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, people.data, term, show])
  const sorted = useSortedRows(rows, { name: (r) => r.name, joined: (r) => r.joined, department: (r) => r.department, progress: (r) => r.done / Math.max(1, r.total) })
  const employeeId = params.get('employee')
  if (employeeId) {
    const e = people.employee(employeeId)
    return (
      <>
        <BackLink onClick={() => setParams({}, { replace: true })}>All onboarding</BackLink>
        <PageHeader title={`Onboarding · ${people.who(employeeId)}`} eyebrow={HR_GROUP} icon={<CheckCircle2 className="h-5 w-5" />} actions={<Link className="text-sm font-semibold text-sapphire-700 hover:underline" to={`/hr/employees?id=${employeeId}`}>Employee record</Link>} />
        {e ? <p className="text-sm text-silver-600">{e.code} · joined {formatDay(e.joining_date)} · {people.department(employeeId)} · {people.designation(employeeId)} · reports to {people.manager(employeeId)}</p> : null}
        <Checklist employeeId={employeeId} companyId={company!.id} kind="onboarding" editable={can('hr.lifecycle.manage')} />
      </>
    )
  }
  if (!data || !people.data) return <Loading error={error ?? people.error} />
  const without = people.data.employees.filter((e) => e.status !== 'exited' && !(data ?? []).some((i) => i.employee_id === e.id))
  const start = () => void run(async () => { await rpc('p2_g_checklist_start', { p_employee: pick, p_kind: 'onboarding' }); setPick(''); await reload() }, 'Onboarding checklist started.')
  return (
    <>
      <PageHeader title="Onboarding" eyebrow={HR_GROUP} icon={<CheckCircle2 className="h-5 w-5" />} />
      <p className="text-sm text-silver-600">Joining formalities, document verification, induction, department and reporting assignment, and asset and access hand-over. Hiring a candidate starts the checklist on its own.</p>
      {can('hr.lifecycle.manage') && without.length ? (
        <Panel title="Start for an existing employee">
          <div className="flex flex-wrap gap-2">
            <Select className="w-72" aria-label="Employee" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose employee…</option>{without.map((e) => <option key={e.id} value={e.id}>{people.who(e.id)} · {e.code}</option>)}</Select>
            <Button loading={busy} disabled={!pick} onClick={start}>Start checklist</Button>
          </div>
        </Panel>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={term} onChange={setTerm} placeholder="Search employee…" className="w-full sm:w-72" />
        <Select className="w-40" aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}><option value="open">In progress</option><option value="done">Completed</option><option value="all">All</option></Select>
      </div>
      <TableShell><Table>
        <SortHead sort={sorted.sort} onSort={sorted.cycle} columns={[{ key: 'name', label: 'Employee' }, { key: 'joined', label: 'Joined' }, { key: 'department', label: 'Department' }, { key: 'progress', label: 'Progress' }, { label: 'Waiting on' }]} />
        <TBody>
          {sorted.rows.map((r) => (
            <TR key={r.id} onClick={() => setParams({ employee: r.id })}>
              <Td className="font-semibold text-navy-900">{r.name} <span className="text-xs text-silver-600">{r.code}</span></Td><Td>{formatDay(r.joined)}</Td><Td>{r.department}</Td>
              <Td><div className="flex items-center gap-2"><ProgressBar value={(100 * r.done) / r.total} className="w-28" /><span className="text-xs">{r.done}/{r.total}</span></div></Td><Td className="text-xs">{r.waiting || '—'}</Td>
            </TR>
          ))}
          {sorted.rows.length === 0 ? <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-silver-600">Nothing here.</td></tr> : null}
        </TBody>
      </Table></TableShell>
    </>
  )
}

/* ------------------------------------------------------------------ exits */

function ExitActions({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can, userId } = useSession()
  const { run, busy } = useAction()
  const [comment, setComment] = useState('')
  const hr = can('hr.lifecycle.manage')
  const { data: emp } = useLoad(async () => (await list('employees', { id: record.employee_id }))[0], [record.employee_id])
  const mine = emp?.user_id === userId
  const act = (status: string, done: string) => async () => {
    if (status === 'completed' && !window.confirm('Complete the exit? The employee will be marked as left, their post closed and their ERP login switched off.')) return
    if (await run(() => rpc('p2_g_separation_set', { p_id: record.id, p_status: status, p_comment: comment }), done)) { setComment(''); await reload() }
  }
  const s = record.status
  return (
    <>
      <Panel title={<span className="flex items-center gap-2">Exit <Status value={s} /></span>}>
        {record.decided_at ? <p className="mb-2 text-sm text-silver-600">{label(s === 'rejected' ? 'rejected' : 'accepted')} {formatWhen(record.decided_at)}{record.decision_comment ? ` · ${record.decision_comment}` : ''}</p> : null}
        {record.completed_at ? <p className="mb-2 text-sm text-emerald-800">Completed {formatWhen(record.completed_at)}. The employee is marked as left.</p> : null}
        {hr && ['submitted', 'accepted'].includes(s) ? <Textarea rows={2} className="mb-2" placeholder="Comment (needed when rejecting)" value={comment} onChange={(e) => setComment(e.target.value)} /> : null}
        <div className="flex flex-wrap justify-end gap-2">
          {(hr || mine) && ['submitted', 'accepted'].includes(s) ? <Button variant="ghost" disabled={busy} onClick={() => void act('withdrawn', 'Exit withdrawn.')()}>Withdraw</Button> : null}
          {hr && s === 'submitted' ? <Button variant="outline" disabled={busy} onClick={() => void act('rejected', 'Exit rejected.')()}>Reject</Button> : null}
          {hr && s === 'submitted' ? <Button loading={busy} onClick={() => void act('accepted', 'Exit accepted; the exit checklist is ready.')()}>Accept</Button> : null}
          {hr && s === 'accepted' ? <Button loading={busy} onClick={() => void act('completed', 'Exit completed.')()}>Complete exit</Button> : null}
        </div>
        {s === 'accepted' ? <p className="mt-2 text-xs text-silver-600">Complete the exit on or after the last working day, once every checklist item is done or not applicable.</p> : null}
      </Panel>
      {s !== 'submitted' && s !== 'rejected' ? <Checklist employeeId={record.employee_id} companyId={record.company_id} kind="exit" separationId={record.id} editable={hr && s === 'accepted'} /> : null}
    </>
  )
}

export const EXITS: ResourceDef = {
  key: 'hr-exits', table: 'p2_g_08_separations', title: 'Exits', singular: 'Exit', icon: DoorOpen, group: HR_GROUP, companyOwned: true, order: 'created_at',
  create: 'hr.lifecycle.manage', edit: 'hr.lifecycle.manage', locked: (r) => ['rejected', 'withdrawn', 'completed'].includes(r.status), title_of: (r) => `${r.code} · ${label(r.kind)}`,
  columns: [col('code', 'Exit'), { key: 'employee_id', label: 'Employee', render: (r, n) => n('employee_id', r.employee_id) }, { key: 'kind', label: 'Kind', render: (r) => label(r.kind) },
    { key: 'notice_date', label: 'Notice', render: (r) => formatDay(r.notice_date) }, { key: 'last_working_day', label: 'Last day', render: (r) => formatDay(r.last_working_day) }, statusCol()],
  fields: [{ ...employeeField('employee_id', 'Employee', { required: true }), readOnlyOnEdit: true }, { key: 'kind', label: 'Kind', type: 'select', required: true, options: opts('resignation', 'termination', 'retirement', 'contract_end', 'absconding') },
    text('notice_date', 'Notice date', { type: 'date', required: true }), text('last_working_day', 'Last working day', { type: 'date' }), text('reason', 'Reason', { type: 'textarea', full: true }),
    text('exit_interview', 'Exit interview notes', { type: 'textarea', full: true }), text('settlement_note', 'Final settlement note (for Finance)', { type: 'textarea', full: true })],
  defaults: { kind: 'resignation', notice_date: new Date().toISOString().slice(0, 10) },
  extra: ExitActions,
}
export const ExitsPage = () => <ResourcePage key="hr-exits" def={EXITS} />
