/** Pieces shared by the lead, enquiry and customer screens: status actions and the activity timeline. */
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Checkbox, Input, Select } from '@/components/ui/Form'
import { list, rpc, type Row } from '@/erp/db'
import { formatWhen, label, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'

/** The moves the database allows (it checks them again). Quoted and won come with the quotation stage. */
const MOVES: Record<'lead' | 'enquiry', Record<string, string[]>> = {
  lead: { new: ['contacted', 'qualified', 'lost'], contacted: ['qualified', 'lost', 'new'], qualified: ['contacted', 'lost'], lost: ['new'], converted: [] },
  enquiry: { new: ['in_review', 'lost', 'closed'], in_review: ['new', 'lost', 'closed'], quoted: ['in_review', 'lost', 'closed'], won: ['closed'], lost: ['in_review'], closed: ['in_review'] },
}

export function StatusPanel({ kind, record, reload, editable }: { kind: 'lead' | 'enquiry'; record: Row; reload: () => Promise<void>; editable: boolean }) {
  const { run, busy } = useAction()
  const [lost, setLost] = useState(false)
  const [reason, setReason] = useState('')
  const reasons = useLoad(async () => (await list('dropdown_items', { list_key: 'lostReasons' }, 'sort_order')).filter((r) => r.active).map((r) => r.label as string), [])
  const moves = MOVES[kind][record.status] ?? []
  const move = (status: string, why = '') => void run(async () => { await rpc('crm_set_status', { p_type: kind, p_id: record.id, p_status: status, p_reason: why }); setLost(false); setReason(''); await reload() }, `Now ${label(status).toLowerCase()}.`)
  return (
    <Panel title="Status" action={<Status value={record.status} />}>
      {record.status === 'lost' && record.lost_reason ? <p className="mb-2 text-sm text-navy-800">Lost: {record.lost_reason}</p> : null}
      {editable && moves.length ? (
        <div className="flex flex-wrap items-center gap-2">
          {moves.filter((m) => m !== 'lost').map((m) => <Button key={m} size="sm" variant="outline" disabled={busy} onClick={() => move(m)}>{record.status === 'lost' || record.status === 'closed' ? 'Reopen' : `Mark ${label(m).toLowerCase()}`}</Button>)}
          {moves.includes('lost') ? <Button size="sm" variant="outline" disabled={busy} onClick={() => setLost(!lost)}>Mark lost</Button> : null}
        </div>
      ) : <p className="text-sm text-silver-600">{moves.length ? 'You can view this record only.' : 'No further changes.'}</p>}
      {lost ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Select aria-label="Reason" value={reasons.data?.includes(reason) ? reason : ''} onChange={(e) => setReason(e.target.value)}>
            <option value="">Reason…</option>{(reasons.data ?? []).map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
          <Input className="w-64" aria-label="Or write a reason" placeholder="Or write a reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button size="sm" loading={busy} disabled={!reason.trim()} onClick={() => move('lost', reason.trim())}>Confirm lost</Button>
        </div>
      ) : null}
    </Panel>
  )
}

export function ConvertPanel({ lead, reload, editable }: { lead: Row; reload: () => Promise<void>; editable: boolean }) {
  const { run, busy } = useAction()
  const [customer, setCustomer] = useState('')
  const [enquiry, setEnquiry] = useState(true)
  const customers = useLoad(async () => (await list('customers', {}, 'name')).filter((c) => c.status !== 'archived'), [])
  if (lead.status === 'converted') {
    return <Panel title="Converted"><p className="text-sm text-navy-800">This lead became a customer{lead.enquiry_id ? ' and an enquiry' : ''}. Find them under Customers{lead.enquiry_id ? ' and Enquiries' : ''}.</p></Panel>
  }
  if (!editable || lead.status === 'lost') return null
  return (
    <Panel title="Convert">
      <div className="flex flex-wrap items-center gap-3">
        <Select aria-label="Customer" value={customer} onChange={(e) => setCustomer(e.target.value)}>
          <option value="">Create a new customer from this lead</option>
          {(customers.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}{c.city ? `, ${c.city}` : ''}</option>)}
        </Select>
        <Checkbox label="Also create an enquiry" checked={enquiry} onChange={(e) => setEnquiry(e.target.checked)} />
        <Button loading={busy} onClick={() => void run(async () => { await rpc('crm_lead_convert', { p_lead: lead.id, p_customer: customer || null, p_create_enquiry: enquiry }); await reload() }, 'Lead converted.')}>Convert</Button>
      </div>
    </Panel>
  )
}

/** Follow-ups, interactions and status changes for one lead, enquiry or customer, newest first. */
export function Timeline({ filter }: { filter: Record<string, string> }) {
  const { data, error } = useLoad(() => list('crm_activities', filter, '-created_at', 100), [JSON.stringify(filter)])
  return (
    <Panel title="Timeline">
      {data === undefined ? <Loading error={error} /> : data.length === 0 ? <p className="text-sm text-silver-600">Nothing recorded yet.</p> : (
        <ul className="divide-y divide-silver-200 text-sm">
          {data.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><strong className="text-navy-900">{a.subject}</strong>{a.notes ? <span className="text-silver-600"> · {a.notes}</span> : null}{a.outcome ? <span className="text-navy-800"> · {a.outcome}</span> : null}</span>
              <span className="flex items-center gap-2 text-xs text-silver-600">{label(a.kind)} · {formatWhen(a.done_at ?? a.due_at ?? a.created_at)}{a.system_entry ? null : <Status value={a.status} />}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/** Status buttons for a record whose moves go through a database function. Moves marked `reason` ask why first. */
export function MovePanel({ fn, id, status, moves, reload, editable, children }: { fn: string; id: string; status: string; moves: Array<{ to: string; text: string; reason?: boolean }>; reload: () => Promise<void>; editable: boolean; children?: React.ReactNode }) {
  const { run, busy } = useAction()
  const [ask, setAsk] = useState<{ to: string; text: string } | null>(null)
  const go = (to: string, note = '') => void run(async () => { await rpc(fn, { p_id: id, p_status: to, p_note: note }); setAsk(null); await reload() }, `Now ${label(to).toLowerCase()}.`)
  return (
    <Panel title="Status" action={<Status value={status} />}>
      {children}
      {editable && moves.length ? (
        <div className="flex flex-wrap items-center gap-2">
          {moves.map((m) => <Button key={m.to} size="sm" variant="outline" disabled={busy} onClick={() => (m.reason ? setAsk({ to: m.to, text: '' }) : go(m.to))}>{m.text}</Button>)}
        </div>
      ) : null}
      {ask ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Input className="w-72" aria-label="Reason" placeholder="Reason" value={ask.text} onChange={(e) => setAsk({ ...ask, text: e.target.value })} />
          <Button size="sm" loading={busy} disabled={!ask.text.trim()} onClick={() => go(ask.to, ask.text.trim())}>Confirm {label(ask.to).toLowerCase()}</Button>
        </div>
      ) : null}
    </Panel>
  )
}
