/** A8 screens: the policy and SOP library, an item with its versions and acknowledgements, and the approval queue. */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, FileText, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select, Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { useSession } from '@/erp/session'
import { BackLink, Fields, formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { ArchiveBox, Decision, empty, head, History, named, noRecords, rejectedNote, useActor } from '../strategy/pages'
import { policies, reviewOverdue, type Policy, type PolicyVersion } from './service'

const currentOf = (versions: PolicyVersion[]) => versions.find((v) => v.status === 'approved')
const openOf = (versions: PolicyVersion[]) => versions.find((v) => v.status === 'draft' || v.status === 'submitted')

/* ================================================================== detail */

function PolicyDetail({ id }: { id: string }) {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const { data, error, reload } = useLoad(() => policies.detail(actor, id), [id, actor.companyId])
  const [details, setDetails] = useState<Partial<Policy> | null>(null)
  const [edit, setEdit] = useState<Partial<PolicyVersion> | null>(null)
  if (!data) return <Loading error={error} />
  const { policy, versions, people } = data
  const manage = can('policy.manage')
  const approve = can('policy.approve')
  const current = currentOf(versions)
  const open = openOf(versions)
  const act = async (work: () => Promise<unknown>, done: string) => { if (await run(work, done)) await reload() }
  const myAck = current && data.myEmployeeId ? data.acks.find((a) => a.version_id === current.id && a.employee_id === data.myEmployeeId) : undefined
  const ackCount = current ? data.acks.filter((a) => a.version_id === current.id).length : 0
  const shown = details ?? policy
  const editing = edit ?? (open?.status === 'draft' ? open : null)
  const draftValues = edit ?? open

  return (
    <>
      <BackLink onClick={() => setParams({})}>All policies and SOPs</BackLink>
      <PageHeader title={`${policy.code} · ${policy.title}`} eyebrow={`Management · Policies · ${policy.kind === 'sop' ? 'SOP' : 'Policy'}`} icon={<FileText className="h-5 w-5" />}
        actions={policy.archived_at ? <Status value="archived" /> : current ? <Status value="approved" /> : <Status value="draft" />} />

      <Panel title="Details" action={manage ? <Button disabled={!details} loading={busy} onClick={() => void act(async () => { await policies.save(actor, details!); setDetails(null) }, 'Saved.')}>Save changes</Button> : null}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900 sm:col-span-2 xl:col-span-3">Title<Input disabled={!manage} value={shown.title ?? ''} onChange={(e) => setDetails({ ...shown, title: e.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Category<Input disabled={!manage} value={shown.category ?? ''} onChange={(e) => setDetails({ ...shown, category: e.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Owned by
            <Select disabled={!manage} value={shown.owner_department_id ?? ''} onChange={(e) => setDetails({ ...shown, owner_department_id: e.target.value || null })}>
              <option value="">—</option>{people.departments.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </Select></label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Addressed to
            <Select disabled={!manage} value={shown.audience_department_id ?? ''} onChange={(e) => setDetails({ ...shown, audience_department_id: e.target.value || null })}>
              <option value="">Everyone</option>{people.departments.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </Select></label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Review every (months)<Input type="number" min={1} max={60} disabled={!manage} value={shown.review_every_months ?? ''} onChange={(e) => setDetails({ ...shown, review_every_months: e.target.value ? Number(e.target.value) : null })} /></label>
        </div>
      </Panel>

      <Panel title={current ? `Current version ${current.version_no}` : 'Current version'}
        action={current && !myAck && data.myEmployeeId ? <Button loading={busy} icon={<Check className="h-4 w-4" />} onClick={() => void act(() => policies.acknowledge(current.id), 'Recorded that you have read this version.')}>I have read this</Button> : null}>
        {current ? (
          <>
            <p className="mb-2 text-sm text-navy-800">
              Effective {formatDay(current.effective_from)} · review due <span className={reviewOverdue(current) ? 'font-semibold text-rose-700' : ''}>{formatDay(current.review_due)}{reviewOverdue(current) ? ' (overdue)' : ''}</span>
              {' '}· {myAck ? `you acknowledged on ${formatDay(myAck.acknowledged_at)}` : 'you have not acknowledged it'}
              {manage ? ` · ${ackCount} acknowledged` : ''}
            </p>
            {current.summary ? <p className="mb-2 whitespace-pre-wrap text-sm font-semibold text-navy-900">{current.summary}</p> : null}
            <p className="whitespace-pre-wrap text-sm text-navy-800">{current.body || 'No text.'}</p>
          </>
        ) : empty('No version has been approved yet.')}
      </Panel>

      {manage || approve ? (
        <Panel title="Next version" action={manage && !open && !policy.archived_at ? <Button loading={busy} icon={<Plus className="h-4 w-4" />} onClick={() => void act(() => policies.newVersion(policy.id), 'A new draft was started.')}>{current ? 'Revise' : 'Start draft'}</Button> : null}>
          {open && draftValues ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-navy-800">Version {open.version_no} <Status value={open.status} /></p>
              <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Summary<Input disabled={open.status !== 'draft' || !manage} value={(edit ?? open).summary ?? ''} onChange={(e) => setEdit({ ...(edit ?? open), summary: e.target.value })} /></label>
              <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Text<Textarea rows={10} disabled={open.status !== 'draft' || !manage} value={(edit ?? open).body ?? ''} onChange={(e) => setEdit({ ...(edit ?? open), body: e.target.value })} /></label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Effective from<Input type="date" disabled={open.status !== 'draft' || !manage} value={(edit ?? open).effective_from ?? ''} onChange={(e) => setEdit({ ...(edit ?? open), effective_from: e.target.value })} /></label>
                <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">What changed<Input disabled={open.status !== 'draft' || !manage} value={(edit ?? open).change_note ?? ''} onChange={(e) => setEdit({ ...(edit ?? open), change_note: e.target.value })} /></label>
              </div>
              {manage && open.status === 'draft' ? (
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="outline" disabled={!editing || !edit} loading={busy} onClick={() => void act(async () => { await policies.saveVersion(open, edit!); setEdit(null) }, 'Draft saved.')}>Save draft</Button>
                  <Button loading={busy} onClick={() => void act(async () => { if (edit) await policies.saveVersion(open, edit); setEdit(null); await policies.submit(open.id) }, 'Sent for approval.')}>Send for approval</Button>
                </div>
              ) : null}
              {approve && open.status === 'submitted' ? <Decision busy={busy} onDecide={(d, c) => void act(() => policies.decide(open.id, d, c), d === 'approved' ? 'Approved.' : 'Rejected.')} /> : null}
              {manage && open.status !== 'submitted' ? <ArchiveBox busy={busy} onArchive={(c) => void act(() => policies.archiveVersion(open.id, c), 'Archived.')} /> : null}
            </div>
          ) : empty(policy.archived_at ? 'This item is archived.' : 'No draft is open.')}
          {versions.find((v) => v.status === 'rejected' && v.version_no > (current?.version_no ?? 0)) ? <p className="mt-2 text-sm text-rose-700">{rejectedNote(versions.find((v) => v.status === 'rejected')!)}</p> : null}
        </Panel>
      ) : null}

      <Panel title="Versions">
        <TableShell>
          <Table>
            {head(['Version', 'Summary', 'Effective', 'Review due', 'Decided', 'Status'])}
            <TBody>
              {versions.map((v) => (
                <TR key={v.id}>
                  <Td><strong className="text-navy-900">{v.version_no}</strong></Td>
                  <Td>{v.summary || v.change_note || '—'}</Td>
                  <Td>{formatDay(v.effective_from)}</Td>
                  <Td>{formatDay(v.review_due)}</Td>
                  <Td>{v.decided_at ? `${people.who(v.decided_by)} · ${formatWhen(v.decided_at)}` : '—'}</Td>
                  <Td><Status value={v.status} /></Td>
                </TR>
              ))}
              {versions.length === 0 ? noRecords(6) : null}
            </TBody>
          </Table>
        </TableShell>
      </Panel>

      {manage && current ? (
        <Panel title="Acknowledged by">
          {data.acks.filter((a) => a.version_id === current.id).length === 0 ? empty('Nobody has acknowledged this version yet.') : (
            <ul className="divide-y divide-silver-200 text-sm">
              {data.acks.filter((a) => a.version_id === current.id).map((a) => (
                <li key={a.id} className="flex gap-3 py-2"><span className="text-navy-900">{named(people.employees, a.employee_id)}</span><span className="text-silver-600">{formatWhen(a.acknowledged_at)}</span></li>
              ))}
            </ul>
          )}
        </Panel>
      ) : null}

      <Panel title="History"><History events={data.events} people={people} /></Panel>
      {manage ? <ArchiveBox busy={busy} onArchive={() => void act(() => policies.archivePolicy(policy), policy.archived_at ? 'Restored.' : 'Archived.')} /> : null}
    </>
  )
}

/* ================================================================== library */

function PolicyList() {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const [filter, setFilter] = useState({ kind: '', due: '' })
  const [draft, setDraft] = useState<Partial<Policy> | null>(null)
  const { data, error } = useLoad(() => policies.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const rows = data.policies.filter((p) => !p.archived_at && (!filter.kind || p.kind === filter.kind)
    && (!filter.due || (filter.due === 'review' ? reviewOverdue(currentOf(data.versions.filter((v) => v.policy_id === p.id))) : !data.acks.some((a) => a.employee_id === data.myEmployeeId && a.version_id === currentOf(data.versions.filter((v) => v.policy_id === p.id))?.id) && !!currentOf(data.versions.filter((v) => v.policy_id === p.id)))))
  const fields: FieldDef[] = [
    { key: 'title', label: 'Title', required: true, full: true },
    { key: 'kind', label: 'Type', type: 'select', required: true, options: [['policy', 'Policy'], ['sop', 'SOP']] },
    { key: 'category', label: 'Category' },
    { key: 'owner_department_id', label: 'Owned by', type: 'select', options: data.people.departments },
    { key: 'audience_department_id', label: 'Addressed to (empty = everyone)', type: 'select', options: data.people.departments },
    { key: 'review_every_months', label: 'Review every (months)', type: 'number' },
  ]
  const create = async () => {
    let id = ''
    if (await run(async () => { id = await policies.save(actor, draft!) }, 'Created. Write the first version.')) setParams({ id })
  }
  return (
    <>
      <PageHeader title="Policies and SOPs" eyebrow="Management" icon={<FileText className="h-5 w-5" />}
        actions={can('policy.manage') && !draft ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setDraft({ kind: 'policy' })}>New item</Button> : null} />
      {draft ? (
        <Panel title="New policy or SOP">
          <Fields fields={fields} draft={draft} onChange={(next) => setDraft(next as Partial<Policy>)} />
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void create()}>Create</Button>
          </div>
        </Panel>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Select className="w-44" aria-label="Type" value={filter.kind} onChange={(e) => setFilter({ ...filter, kind: e.target.value })}>
          <option value="">Policies and SOPs</option><option value="policy">Policies</option><option value="sop">SOPs</option>
        </Select>
        <Select className="w-56" aria-label="Show" value={filter.due} onChange={(e) => setFilter({ ...filter, due: e.target.value })}>
          <option value="">Everything</option><option value="review">Review overdue</option><option value="unread">Not yet acknowledged by me</option>
        </Select>
      </div>
      <TableShell>
        <Table>
          {head(['Code', 'Title', 'Type', 'Category', 'Owned by', 'Version', 'Review due', 'Status'])}
          <TBody>
            {rows.map((p) => {
              const vs = data.versions.filter((v) => v.policy_id === p.id)
              const cur = currentOf(vs)
              const op = openOf(vs)
              return (
                <TR key={p.id} onClick={() => setParams({ id: p.id })}>
                  <Td><button type="button" className="font-semibold text-navy-900 hover:underline">{p.code}</button></Td>
                  <Td>{p.title}</Td>
                  <Td>{p.kind === 'sop' ? 'SOP' : 'Policy'}</Td>
                  <Td>{p.category || '—'}</Td>
                  <Td>{named(data.people.departments, p.owner_department_id)}</Td>
                  <Td>{cur ? cur.version_no : '—'}</Td>
                  <Td>{cur ? <span className={reviewOverdue(cur) ? 'text-rose-700' : ''}>{formatDay(cur.review_due)}</span> : '—'}</Td>
                  <Td><Status value={cur ? 'approved' : op ? op.status : 'draft'} /></Td>
                </TR>
              )
            })}
            {rows.length === 0 ? noRecords(8) : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}

export function PoliciesPage() {
  const [params] = useSearchParams()
  const id = params.get('id')
  return id ? <PolicyDetail key={id} id={id} /> : <PolicyList />
}

/* ================================================================== approval queue */

export function PolicyApprovalPage() {
  const actor = useActor()
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(() => policies.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const queue = data.versions.filter((v) => v.status === 'submitted')
  return (
    <>
      <PageHeader title="Policy approval" eyebrow="Management · Policies" icon={<FileText className="h-5 w-5" />} />
      {queue.length === 0 ? <Panel>{empty('Nothing is waiting for approval.')}</Panel> : queue.map((v) => {
        const p = data.policies.find((x) => x.id === v.policy_id)
        return (
          <Panel key={v.id} title={`${p?.code ?? ''} · ${p?.title ?? ''} · version ${v.version_no}`}>
            <p className="mb-1 text-sm text-silver-600">Sent by {data.people.who(v.submitted_by)} · {formatWhen(v.submitted_at)}{v.change_note ? ` · ${v.change_note}` : ''}</p>
            {v.summary ? <p className="mb-2 text-sm font-semibold text-navy-900">{v.summary}</p> : null}
            <p className="mb-3 max-h-64 overflow-auto whitespace-pre-wrap text-sm text-navy-800">{v.body || 'No text.'}</p>
            <Decision busy={busy} onDecide={(d, c) => void run(() => policies.decide(v.id, d, c), d === 'approved' ? 'Approved.' : 'Rejected.').then(async (ok) => { if (ok) await reload() })} />
          </Panel>
        )
      })}
    </>
  )
}
