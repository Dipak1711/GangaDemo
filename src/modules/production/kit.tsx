/** Pieces shared by the Department C screens: approval buttons and history, and the approval queue. */
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, Send, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { list, rpc, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { formatWhen, label, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'

export const itemLabel = (r: Row) => `${r.code} · ${r.name}`
export const money = (n: number | null | undefined) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
export const today = () => new Date().toISOString().slice(0, 10)

/** Names for the people in a history list: employees first, then the account's email. */
export function useWho() {
  const { company, userId } = useSession()
  const { data } = useLoad(async () => {
    const employees = company ? await list('employees', { company_id: company.id }) : []
    let accounts: Row[] = []
    try { accounts = await list('user_profiles', {}) } catch { /* only administrators can read these */ }
    return { employees, accounts }
  }, [company?.id])
  return (id: string | null | undefined) => {
    if (!id) return '—'
    const e = data?.employees.find((x) => x.user_id === id)
    if (e) return [e.first_name, e.last_name].filter(Boolean).join(' ')
    return data?.accounts.find((a) => a.id === id)?.email ?? (id === userId ? 'You' : 'A user')
  }
}

export function History({ type, id, version }: { type: string; id: string; version?: number }) {
  const who = useWho()
  const { data, error } = useLoad(() => list('mgmt_approval_events', { entity_type: type, entity_id: id }, 'created_at'), [type, id, version])
  if (!data) return <Loading error={error} />
  if (!data.length) return <p className="text-sm text-silver-600">Nothing recorded yet.</p>
  return (
    <ul className="divide-y divide-silver-200 text-sm">
      {data.map((e) => (
        <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
          <strong className="w-24 text-navy-900">{label(e.action)}</strong>
          <span className="text-navy-800">{who(e.actor_id)}</span>
          <span className="text-silver-600">{formatWhen(e.created_at)}</span>
          {e.comment ? <span className="basis-full whitespace-pre-wrap text-navy-800">{e.comment}</span> : null}
        </li>
      ))}
    </ul>
  )
}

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

export interface WorkflowFns {
  /** Database functions taking (p_id, p_comment) and (p_id, p_decision, p_comment). */
  submit: string
  decide: string
  archive?: string
  /** Creates the next revision; returns once done. */
  revise?: (record: Row) => Promise<unknown>
}

/** Status, the buttons the user may press for it, and the history of one revisioned record. */
export function WorkflowPanel({ record, type, fn, manage, approve, reload, title = 'Approval' }: {
  record: Row
  type: string
  fn: WorkflowFns
  manage: string
  approve: string
  reload: () => Promise<void>
  title?: string
}) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const [comment, setComment] = useState('')
  const [archiving, setArchiving] = useState(false)
  const act = (work: () => Promise<unknown>, done: string) => async () => { if (await run(work, done)) { setComment(''); setArchiving(false); await reload() } }
  const s = record.status as string
  return (
    <Panel title={<span className="flex items-center gap-2">{title} <Status value={s} /></span>}>
      {s === 'rejected' && record.decision_comment ? <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200">Rejected: {record.decision_comment}</p> : null}
      {s === 'draft' && can(manage) ? (
        <div className="mb-3 flex flex-col gap-2">
          <Textarea rows={2} placeholder="Note for the approver (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="flex justify-end"><Button loading={busy} icon={<Send className="h-4 w-4" />} onClick={() => void act(() => rpc(fn.submit, { p_id: record.id, p_comment: comment }), 'Submitted for approval.')()}>Submit for approval</Button></div>
        </div>
      ) : null}
      {s === 'submitted' && can(approve) ? <div className="mb-3"><Decision busy={busy} onDecide={(d, c) => void act(() => rpc(fn.decide, { p_id: record.id, p_decision: d, p_comment: c }), d === 'approved' ? 'Approved.' : 'Rejected.')()} /></div> : null}
      {s === 'submitted' && !can(approve) ? <p className="mb-3 text-sm text-silver-600">Waiting for approval.</p> : null}
      <div className="mb-3 flex flex-wrap items-start justify-end gap-2">
        {s === 'approved' && fn.revise && can(manage) ? <Button variant="outline" loading={busy} onClick={() => void act(() => fn.revise!(record), 'New revision created.')()}>Revise</Button> : null}
        {['approved', 'rejected', 'superseded'].includes(s) && fn.archive && can(manage) ? (
          archiving ? (
            <div className="flex w-full flex-col gap-2 sm:w-96">
              <Textarea rows={2} placeholder="Reason for archiving" value={comment} onChange={(e) => setComment(e.target.value)} />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setArchiving(false)}>Cancel</Button>
                <Button variant="outline" loading={busy} onClick={() => void act(() => rpc(fn.archive!, { p_id: record.id, p_comment: comment }), 'Archived.')()}>Archive</Button>
              </div>
            </div>
          ) : <Button variant="ghost" onClick={() => setArchiving(true)}>Archive</Button>
        ) : null}
      </div>
      <History type={type} id={record.id} version={record.row_version} />
    </Panel>
  )
}

export interface QueueSource {
  label: string
  load: () => Promise<Row[]>
  title: (row: Row) => string
  link: (row: Row) => string
  decide: (row: Row, decision: 'approved' | 'rejected', comment: string) => Promise<unknown>
}

/** Everything of one or more kinds that waits for a decision. */
export function ApprovalQueue({ title, sources, can }: { title: string; sources: QueueSource[]; can: boolean }): ReactNode {
  const { run, busy } = useAction()
  const who = useWho()
  const { data, error, reload } = useLoad(async () => (await Promise.all(sources.map(async (s) => (await s.load()).map((row) => ({ s, row }))))).flat(), [])
  return (
    <>
      <PageHeader title={title} eyebrow="Engineering & Production" />
      {!data ? <Loading error={error} /> : data.length === 0 ? <Panel><p className="text-sm text-silver-600">Nothing is waiting for approval.</p></Panel> : (
        data.map(({ s, row }) => (
          <Panel key={`${s.label}:${row.id}`} title={<span className="flex flex-wrap items-center gap-2">{s.label} · <Link className="hover:underline" to={s.link(row)}>{s.title(row)}</Link></span>}>
            <p className="mb-3 text-sm text-silver-600">Submitted by {who(row.submitted_by)} on {formatWhen(row.submitted_at)}</p>
            {can ? <Decision busy={busy} onDecide={(d, c) => void run(() => s.decide(row, d, c), d === 'approved' ? 'Approved.' : 'Rejected.').then((ok) => { if (ok) void reload() })} /> : <p className="text-sm text-silver-600">You can view this, but not decide it.</p>}
          </Panel>
        ))
      )}
    </>
  )
}
