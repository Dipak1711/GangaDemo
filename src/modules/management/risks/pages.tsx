/** A9 screens: the risk register with its matrix, a risk with score history and mitigations, and the issue log. */
import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertTriangle, Plus, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select, Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { useSession } from '@/erp/session'
import { BackLink, Fields, formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { ArchiveBox, empty, head, named, noRecords, useActor, type Choice2 } from '../strategy/pages'
import { band, bandClass, issueOverdue, issues, risks, type Issue, type Risk } from './service'

const scale: Choice2[] = [1, 2, 3, 4, 5].map((n) => [String(n), String(n)])
const RISK_STATUS: Choice2[] = [['identified', 'Identified'], ['assessed', 'Assessed'], ['mitigating', 'Mitigating'], ['accepted', 'Accepted'], ['closed', 'Closed']]
const SEVERITY: Choice2[] = ['low', 'medium', 'high', 'critical'].map((s) => [s, label(s)])
const Score = ({ score }: { score: number }) => <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${bandClass(score)}`}>{score} · {band(score)}</span>
const Lbl = ({ text, wide, children }: { text: string; wide?: boolean; children: ReactNode }) => (
  <label className={`flex flex-col gap-1 text-sm font-semibold text-navy-900${wide ? ' sm:col-span-2 xl:col-span-3' : ''}`}>{text}{children}</label>
)
const Choose = ({ value, choices, blank, disabled, onChange }: { value: string; choices: Choice2[]; blank?: string; disabled?: boolean; onChange: (v: string) => void }) => (
  <Select disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)}>
    {blank !== undefined ? <option value="">{blank}</option> : null}
    {choices.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
  </Select>
)

/* ================================================================== risk detail */

function RiskDetail({ id }: { id: string }) {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const { data, error, reload } = useLoad(() => risks.detail(actor, id), [id, actor.companyId])
  const [details, setDetails] = useState<Partial<Risk> | null>(null)
  const [assess, setAssess] = useState<{ likelihood: string; impact: string; status: string; note: string } | null>(null)
  const [mit, setMit] = useState({ action: '', owner: '', due: '' })
  if (!data) return <Loading error={error} />
  const { risk, people } = data
  const manage = can('risk.manage')
  const act = async (work: () => Promise<unknown>, done: string) => { if (await run(work, done)) await reload() }
  const shown = details ?? risk
  const a = assess ?? { likelihood: String(risk.likelihood), impact: String(risk.impact), status: risk.status, note: '' }
  const set = (patch: Partial<Risk>) => setDetails({ ...shown, ...patch })

  return (
    <>
      <BackLink onClick={() => setParams({})}>All risks</BackLink>
      <PageHeader title={`${risk.code} · ${risk.title}`} eyebrow="Management · Risks" icon={<ShieldAlert className="h-5 w-5" />} actions={<Score score={risk.score} />} />

      <Panel title="Details" action={manage ? <Button disabled={!details} loading={busy} onClick={() => void act(async () => { await risks.save(actor, details!); setDetails(null) }, 'Saved.')}>Save changes</Button> : null}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Lbl text="Title" wide><Input disabled={!manage} value={shown.title ?? ''} onChange={(e) => set({ title: e.target.value })} /></Lbl>
          <Lbl text="Description" wide><Textarea rows={3} disabled={!manage} value={shown.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></Lbl>
          <Lbl text="Category"><Input disabled={!manage} value={shown.category ?? ''} onChange={(e) => set({ category: e.target.value })} /></Lbl>
          <Lbl text="Department"><Choose disabled={!manage} value={shown.department_id ?? ''} blank="Company-wide" choices={people.departments} onChange={(v) => set({ department_id: v || null })} /></Lbl>
          <Lbl text="Owner"><Choose disabled={!manage} value={shown.owner_employee_id ?? ''} blank="—" choices={people.employees} onChange={(v) => set({ owner_employee_id: v || null })} /></Lbl>
          <Lbl text="Next review"><Input type="date" disabled={!manage} value={shown.next_review ?? ''} onChange={(e) => set({ next_review: e.target.value })} /></Lbl>
        </div>
      </Panel>

      <Panel title="Assessment" action={<Status value={risk.status} />}>
        <div className="grid gap-3 sm:grid-cols-4">
          <Lbl text="Likelihood (1-5)"><Choose value={a.likelihood} choices={scale} onChange={(v) => setAssess({ ...a, likelihood: v })} /></Lbl>
          <Lbl text="Impact (1-5)"><Choose value={a.impact} choices={scale} onChange={(v) => setAssess({ ...a, impact: v })} /></Lbl>
          <Lbl text="Status"><Choose value={a.status} choices={RISK_STATUS} onChange={(v) => setAssess({ ...a, status: v })} /></Lbl>
          <div className="flex flex-col justify-end pb-2 text-sm text-navy-800">Score {Number(a.likelihood) * Number(a.impact)}</div>
          <div className="sm:col-span-4"><Lbl text="Note (needed to close)"><Input value={a.note} onChange={(e) => setAssess({ ...a, note: e.target.value })} /></Lbl></div>
        </div>
        <div className="mt-3 flex justify-end">
          <Button disabled={!assess} loading={busy} onClick={() => void act(async () => { await risks.assess(id, Number(a.likelihood), Number(a.impact), a.status, a.note); setAssess(null) }, 'Assessment recorded.')}>Record assessment</Button>
        </div>
        {risk.closing_note ? <p className="mt-2 text-sm text-navy-800">Closed because: {risk.closing_note}</p> : null}
      </Panel>

      <Panel title="Mitigations">
        <TableShell>
          <Table>
            {head(['Action', 'Owner', 'Due', 'Status'])}
            <TBody>
              {data.mitigations.map((m) => (
                <TR key={m.id}>
                  <Td>{m.action}</Td><Td>{named(people.employees, m.owner_employee_id)}</Td><Td>{formatDay(m.due_date)}</Td>
                  <Td>{manage ? (
                    <Select className="w-36" aria-label="Status" value={m.status} onChange={(e) => void act(() => risks.setMitigation(m, e.target.value), 'Updated.')}>
                      {['planned', 'in_progress', 'done', 'dropped'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
                    </Select>) : <Status value={m.status} />}</Td>
                </TR>
              ))}
              {data.mitigations.length === 0 ? noRecords(4) : null}
            </TBody>
          </Table>
        </TableShell>
        {manage ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-4">
            <Input className="sm:col-span-2" aria-label="New mitigation" placeholder="New mitigation" value={mit.action} onChange={(e) => setMit({ ...mit, action: e.target.value })} />
            <Choose value={mit.owner} blank="Owner" choices={people.employees} onChange={(v) => setMit({ ...mit, owner: v })} />
            <Input type="date" aria-label="Due" value={mit.due} onChange={(e) => setMit({ ...mit, due: e.target.value })} />
            <div className="flex justify-end sm:col-span-4">
              <Button loading={busy} icon={<Plus className="h-4 w-4" />} onClick={() => void act(async () => { await risks.addMitigation(actor, id, mit.action, mit.owner, mit.due); setMit({ action: '', owner: '', due: '' }) }, 'Mitigation added.')}>Add</Button>
            </div>
          </div>
        ) : null}
      </Panel>

      <Panel title="Linked issues">
        {data.issues.length === 0 ? empty('No issues are linked to this risk.') : (
          <ul className="text-sm">{data.issues.map((i) => <li key={i.id} className="py-1"><Link className="text-sapphire-700 hover:underline" to={`/management/issues?id=${i.id}`}>{i.code}</Link> · {i.title} · <Status value={i.status} /></li>)}</ul>
        )}
      </Panel>

      <Panel title="Score history">
        <ul className="divide-y divide-silver-200 text-sm">
          {data.updates.map((u) => (
            <li key={u.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
              <Score score={u.likelihood * u.impact} /><span>L{u.likelihood} × I{u.impact}</span><Status value={u.status} />
              <span className="text-navy-800">{people.who(u.created_by)}</span><span className="text-silver-600">{formatWhen(u.created_at)}</span>
              {u.note ? <span className="basis-full text-navy-800">{u.note}</span> : null}
            </li>
          ))}
        </ul>
      </Panel>
      {manage ? <ArchiveBox busy={busy} onArchive={() => void act(() => risks.archive(risk), risk.archived_at ? 'Restored.' : 'Archived.')} /> : null}
    </>
  )
}

/* ================================================================== risk register */

function RiskList() {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const [filter, setFilter] = useState({ status: '', band: '' })
  const [draft, setDraft] = useState<Partial<Risk> | null>(null)
  const { data, error } = useLoad(() => risks.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const live = data.risks.filter((r) => !r.archived_at)
  const rows = live.filter((r) => (!filter.status || r.status === filter.status) && (!filter.band || band(r.score) === filter.band))
  const open = live.filter((r) => r.status !== 'closed')
  const fields: FieldDef[] = [
    { key: 'title', label: 'Title', required: true, full: true },
    { key: 'description', label: 'Description', type: 'textarea', full: true },
    { key: 'category', label: 'Category' },
    { key: 'department_id', label: 'Department (empty = company-wide)', type: 'select', options: data.people.departments },
    { key: 'owner_employee_id', label: 'Owner', type: 'select', options: data.people.employees },
    { key: 'likelihood', label: 'Likelihood (1-5)', type: 'select', required: true, options: scale },
    { key: 'impact', label: 'Impact (1-5)', type: 'select', required: true, options: scale },
    { key: 'next_review', label: 'Next review', type: 'date' },
    { key: 'confidential', label: 'Confidential: only managers and the owner can see it', type: 'checkbox' },
  ]
  const create = async () => {
    let id = ''
    if (await run(async () => { id = await risks.save(actor, draft!) }, 'Risk logged.')) setParams({ id })
  }
  return (
    <>
      <PageHeader title="Risks" eyebrow="Management" icon={<ShieldAlert className="h-5 w-5" />}
        actions={can('risk.manage') && !draft ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setDraft({ likelihood: 3, impact: 3 })}>Log a risk</Button> : null} />
      {draft ? (
        <Panel title="New risk">
          <Fields fields={fields} draft={draft} onChange={(next) => setDraft(next as Partial<Risk>)} />
          <div className="mt-3 flex justify-end gap-2"><Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button loading={busy} onClick={() => void create()}>Log</Button></div>
        </Panel>
      ) : null}
      <Panel title="Open risks by likelihood and impact">
        <table className="text-center text-xs">
          <tbody>
            {[5, 4, 3, 2, 1].map((l) => (
              <tr key={l}>
                <th className="pr-2 text-right font-semibold text-silver-600">L{l}</th>
                {[1, 2, 3, 4, 5].map((i) => (
                  <td key={i} className={`h-9 w-14 border border-white font-semibold ${bandClass(l * i)}`}>{open.filter((r) => r.likelihood === l && r.impact === i).length || ''}</td>
                ))}
              </tr>
            ))}
            <tr><td />{[1, 2, 3, 4, 5].map((i) => <th key={i} className="pt-1 font-semibold text-silver-600">I{i}</th>)}</tr>
          </tbody>
        </table>
      </Panel>
      <div className="flex flex-wrap gap-2">
        <Select className="w-44" aria-label="Status" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}><option value="">All statuses</option>{RISK_STATUS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
        <Select className="w-40" aria-label="Level" value={filter.band} onChange={(e) => setFilter({ ...filter, band: e.target.value })}><option value="">All levels</option><option>High</option><option>Medium</option><option>Low</option></Select>
      </div>
      <TableShell>
        <Table>
          {head(['Risk', 'Title', 'Category', 'Department', 'Owner', 'Score', 'Next review', 'Status'])}
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} onClick={() => setParams({ id: r.id })}>
                <Td><button type="button" className="font-semibold text-navy-900 hover:underline">{r.code}</button></Td>
                <Td>{r.title}{r.confidential ? <span className="text-xs text-rose-700"> · confidential</span> : null}</Td>
                <Td>{r.category || '—'}</Td>
                <Td>{r.department_id ? named(data.people.departments, r.department_id) : 'Company-wide'}</Td>
                <Td>{named(data.people.employees, r.owner_employee_id)}</Td>
                <Td><Score score={r.score} /></Td>
                <Td>{formatDay(r.next_review)}</Td>
                <Td><Status value={r.status} /></Td>
              </TR>
            ))}
            {rows.length === 0 ? noRecords(8) : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}

export function RisksPage() {
  const [params] = useSearchParams()
  const id = params.get('id')
  return id ? <RiskDetail key={id} id={id} /> : <RiskList />
}

/* ================================================================== issues */

const ISSUE_NEXT: Record<Issue['status'], Choice2[]> = {
  open: [['in_progress', 'Start work'], ['resolved', 'Resolve']],
  in_progress: [['open', 'Reopen'], ['resolved', 'Resolve']],
  resolved: [['open', 'Reopen'], ['closed', 'Close']],
  closed: [['open', 'Reopen']],
}

function IssueDetail({ id }: { id: string }) {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const { data, error, reload } = useLoad(() => issues.detail(actor, id), [id, actor.companyId])
  const [details, setDetails] = useState<Partial<Issue> | null>(null)
  const [note, setNote] = useState('')
  if (!data) return <Loading error={error} />
  const { issue, people } = data
  const manage = can('issue.manage')
  const act = async (work: () => Promise<unknown>, done: string) => { if (await run(work, done)) await reload() }
  const shown = details ?? issue
  const set = (patch: Partial<Issue>) => setDetails({ ...shown, ...patch })
  return (
    <>
      <BackLink onClick={() => setParams({})}>All issues</BackLink>
      <PageHeader title={`${issue.code} · ${issue.title}`} eyebrow="Management · Issues" icon={<AlertTriangle className="h-5 w-5" />} actions={<Status value={issue.status} />} />
      <Panel title="Details" action={manage ? <Button disabled={!details} loading={busy} onClick={() => void act(async () => { await issues.save(actor, details!); setDetails(null) }, 'Saved.')}>Save changes</Button> : null}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Lbl text="Title" wide><Input disabled={!manage} value={shown.title ?? ''} onChange={(e) => set({ title: e.target.value })} /></Lbl>
          <Lbl text="Description" wide><Textarea rows={3} disabled={!manage} value={shown.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></Lbl>
          <Lbl text="Severity"><Choose disabled={!manage} value={shown.severity ?? 'medium'} choices={SEVERITY} onChange={(v) => set({ severity: v as Issue['severity'] })} /></Lbl>
          <Lbl text="Owner"><Choose disabled={!manage} value={shown.owner_employee_id ?? ''} blank="—" choices={people.employees} onChange={(v) => set({ owner_employee_id: v || null })} /></Lbl>
          <Lbl text="Department"><Choose disabled={!manage} value={shown.department_id ?? ''} blank="Company-wide" choices={people.departments} onChange={(v) => set({ department_id: v || null })} /></Lbl>
          <Lbl text="Linked risk"><Choose disabled={!manage} value={shown.risk_id ?? ''} blank="—" choices={data.risks.map((r): Choice2 => [r.id, `${r.code} · ${r.title}`])} onChange={(v) => set({ risk_id: v || null })} /></Lbl>
          <Lbl text="Due"><Input type="date" disabled={!manage} value={shown.due_date ?? ''} onChange={(e) => set({ due_date: e.target.value })} /></Lbl>
        </div>
        {issue.resolution ? <p className="mt-2 text-sm text-navy-800">Resolution: {issue.resolution} ({formatDay(issue.resolved_on)})</p> : null}
      </Panel>
      <Panel title="Move it on">
        <Textarea rows={2} placeholder="Note (needed to resolve)" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="mt-2 flex justify-end gap-2">
          {ISSUE_NEXT[issue.status].map(([to, text]) => (
            <Button key={to} variant={to === 'resolved' || to === 'closed' ? 'primary' : 'outline'} loading={busy} onClick={() => void act(async () => { await issues.setStatus(id, to, note); setNote('') }, 'Updated.')}>{text}</Button>
          ))}
        </div>
      </Panel>
      <Panel title="History">
        <ul className="divide-y divide-silver-200 text-sm">
          {data.updates.map((u) => (
            <li key={u.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
              <Status value={u.status} /><span className="text-navy-800">{people.who(u.created_by)}</span><span className="text-silver-600">{formatWhen(u.created_at)}</span>
              {u.note ? <span className="basis-full text-navy-800">{u.note}</span> : null}
            </li>
          ))}
        </ul>
      </Panel>
      {manage ? <ArchiveBox busy={busy} onArchive={() => void act(() => issues.archive(issue), issue.archived_at ? 'Restored.' : 'Archived.')} /> : null}
    </>
  )
}

function IssueList() {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const [filter, setFilter] = useState({ status: 'active', severity: '' })
  const [draft, setDraft] = useState<Partial<Issue> | null>(null)
  const { data, error } = useLoad(() => issues.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const matches = (i: Issue) => (filter.status === 'active' ? i.status === 'open' || i.status === 'in_progress' : filter.status === 'overdue' ? issueOverdue(i) : !filter.status || i.status === filter.status)
  const rows = data.issues.filter((i) => !i.archived_at && matches(i) && (!filter.severity || i.severity === filter.severity))
  const fields: FieldDef[] = [
    { key: 'title', label: 'Title', required: true, full: true },
    { key: 'description', label: 'Description', type: 'textarea', full: true },
    { key: 'severity', label: 'Severity', type: 'select', required: true, options: SEVERITY },
    { key: 'department_id', label: 'Department (empty = company-wide)', type: 'select', options: data.people.departments },
    { key: 'owner_employee_id', label: 'Owner', type: 'select', options: data.people.employees },
    { key: 'risk_id', label: 'Linked risk', type: 'select', options: data.risks.map((r): Choice2 => [r.id, `${r.code} · ${r.title}`]) },
    { key: 'due_date', label: 'Due', type: 'date' },
  ]
  const create = async () => {
    let id = ''
    if (await run(async () => { id = await issues.save(actor, draft!) }, 'Issue logged.')) setParams({ id })
  }
  return (
    <>
      <PageHeader title="Issues" eyebrow="Management" icon={<AlertTriangle className="h-5 w-5" />}
        actions={can('issue.manage') && !draft ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setDraft({ severity: 'medium' })}>Log an issue</Button> : null} />
      {draft ? (
        <Panel title="New issue">
          <Fields fields={fields} draft={draft} onChange={(next) => setDraft(next as Partial<Issue>)} />
          <div className="mt-3 flex justify-end gap-2"><Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button loading={busy} onClick={() => void create()}>Log</Button></div>
        </Panel>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Select className="w-48" aria-label="Status" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
          <option value="active">Open and in progress</option><option value="overdue">Overdue</option><option value="resolved">Resolved</option><option value="closed">Closed</option><option value="">All</option>
        </Select>
        <Select className="w-40" aria-label="Severity" value={filter.severity} onChange={(e) => setFilter({ ...filter, severity: e.target.value })}>
          <option value="">All severities</option>{SEVERITY.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </Select>
      </div>
      <TableShell>
        <Table>
          {head(['Issue', 'Title', 'Severity', 'Owner', 'Due', 'Risk', 'Status'])}
          <TBody>
            {rows.map((i) => (
              <TR key={i.id} onClick={() => setParams({ id: i.id })}>
                <Td><button type="button" className="font-semibold text-navy-900 hover:underline">{i.code}</button></Td>
                <Td>{i.title}</Td>
                <Td><Status value={i.severity} /></Td>
                <Td>{named(data.people.employees, i.owner_employee_id)}</Td>
                <Td>{i.due_date ? <>{formatDay(i.due_date)}{issueOverdue(i) ? <span className="text-rose-700"> · overdue</span> : null}</> : '—'}</Td>
                <Td>{data.risks.find((r) => r.id === i.risk_id)?.code ?? '—'}</Td>
                <Td><Status value={i.status} /></Td>
              </TR>
            ))}
            {rows.length === 0 ? noRecords(7) : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}

export function IssuesPage() {
  const [params] = useSearchParams()
  const id = params.get('id')
  return id ? <IssueDetail key={id} id={id} /> : <IssueList />
}
