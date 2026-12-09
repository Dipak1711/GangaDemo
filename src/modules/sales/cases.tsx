/** Complaints, returns, replacements, service requests and feedback, with warranty flag and customer satisfaction. */
import { useState } from 'react'
import { LifeBuoy } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { DocumentPanel } from '@/erp/documents'
import { rpc, type Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, label, Panel, Status, useAction, type FieldDef } from '@/erp/ui'
import { Timeline } from './parts'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const byName = (r: Row) => r.name
const isVertical = (r: Row) => /^B\d$/.test(r.code ?? '')
const today = () => new Date().toISOString().slice(0, 10)
const KINDS: Array<[string, string]> = [['complaint', 'Complaint'], ['service_request', 'Service request'], ['return', 'Return'], ['replacement', 'Replacement'], ['feedback', 'Feedback']]
const RESOLUTIONS: Array<[string, string]> = [['repair', 'Repair'], ['replace', 'Replacement'], ['refund', 'Refund'], ['credit_note', 'Credit note'], ['advice', 'Advice given'], ['no_action', 'No action needed']]
const MOVES: Record<string, Array<[string, string]>> = {
  open: [['in_progress', 'Start work'], ['cancelled', 'Cancel']],
  in_progress: [['awaiting_customer', 'Waiting for customer'], ['resolved', 'Resolve'], ['cancelled', 'Cancel']],
  awaiting_customer: [['in_progress', 'Customer replied'], ['resolved', 'Resolve'], ['cancelled', 'Cancel']],
  resolved: [['closed', 'Close'], ['in_progress', 'Reopen']],
}

function CaseExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const [ask, setAsk] = useState<{ to: string; text: string; type: string } | null>(null)
  const [rating, setRating] = useState('')
  const [comment, setComment] = useState('')
  const manage = can('crm.case.manage')
  const go = (to: string, note = '', type: string | null = null) => void run(async () => { await rpc('crm_case_set_status', { p_id: record.id, p_status: to, p_note: note, p_resolution_type: type }); setAsk(null); await reload() }, `Case ${label(to).toLowerCase()}.`)
  return (
    <>
      <Panel title="Status" action={<Status value={record.status} />}>
        {record.resolution ? <p className="mb-2 text-sm text-navy-800">Resolution ({label(record.resolution_type ?? '')}): {record.resolution}</p> : null}
        {record.resolved_at ? <p className="mb-2 text-sm text-navy-800">Resolved on {formatDay(record.resolved_at)}.</p> : null}
        {manage && MOVES[record.status] ? (
          <div className="flex flex-wrap items-center gap-2">
            {MOVES[record.status].map(([to, t]) => <Button key={to} size="sm" variant="outline" disabled={busy} onClick={() => (['resolved', 'cancelled'].includes(to) ? setAsk({ to, text: '', type: 'repair' }) : go(to))}>{t}</Button>)}
          </div>
        ) : null}
        {ask ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {ask.to === 'resolved' ? <Select aria-label="Resolution" value={ask.type} onChange={(e) => setAsk({ ...ask, type: e.target.value })}>{RESOLUTIONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select> : null}
            <Input className="w-72" aria-label={ask.to === 'resolved' ? 'What was done' : 'Reason'} placeholder={ask.to === 'resolved' ? 'What was done' : 'Reason'} value={ask.text} onChange={(e) => setAsk({ ...ask, text: e.target.value })} />
            <Button size="sm" loading={busy} disabled={!ask.text.trim()} onClick={() => go(ask.to, ask.text.trim(), ask.to === 'resolved' ? ask.type : null)}>Confirm {label(ask.to).toLowerCase()}</Button>
          </div>
        ) : null}
      </Panel>
      {['resolved', 'closed'].includes(record.status) ? (
        <Panel title="Customer satisfaction">
          {record.satisfaction_rating ? <p className="text-sm text-navy-800">{record.satisfaction_rating} of 5{record.satisfaction_comment ? ` · ${record.satisfaction_comment}` : ''}</p> : manage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="Rating" value={rating} onChange={(e) => setRating(e.target.value)}><option value="">Rating…</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} of 5</option>)}</Select>
              <Input className="w-72" aria-label="Comment" placeholder="Comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
              <Button size="sm" loading={busy} disabled={!rating} onClick={() => void run(async () => { await rpc('crm_case_feedback', { p_id: record.id, p_rating: Number(rating), p_comment: comment }); await reload() }, 'Saved.')}>Save</Button>
            </div>
          ) : <p className="text-sm text-silver-600">Not recorded yet.</p>}
        </Panel>
      ) : null}
      <DocumentPanel companyId={company!.id} entityType="case" entityId={record.id} />
      <Timeline filter={{ case_id: record.id }} />
    </>
  )
}

export const SALES_CASES: ResourceDef = {
  key: 'sales-cases', table: 'service_cases', title: 'Complaints, returns and service', singular: 'Case', icon: LifeBuoy, group: 'Sales & Marketing', order: '-opened_on', companyOwned: true,
  view: 'crm.case.read', create: 'crm.case.manage', edit: 'crm.case.manage',
  columns: [
    { key: 'code', label: 'Case' }, { key: 'kind', label: 'Kind', render: (r) => label(r.kind) }, { key: 'subject', label: 'Subject' },
    { key: 'customer_id', label: 'Customer', render: (r, n) => n('customer_id', r.customer_id) },
    { key: 'priority', label: 'Priority', render: (r) => <Status value={r.priority} /> },
    { key: 'due_on', label: 'Due', render: (r) => (r.due_on ? <span className={r.due_on < today() && ['open', 'in_progress', 'awaiting_customer'].includes(r.status) ? 'font-semibold text-rose-700' : ''}>{formatDay(r.due_on)}</span> : '—') },
    { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    { key: 'kind', label: 'Kind', type: 'select', required: true, readOnlyOnEdit: true, options: KINDS },
    { key: 'customer_id', label: 'Customer', required: true, readOnlyOnEdit: true, ref: { table: 'customers', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
    { key: 'order_id', label: 'Related order', ref: { table: 'sales_orders', companyOnly: true, label: (r) => r.code } },
    { key: 'vertical_id', label: 'Vertical', required: true, ref: { table: 'departments', companyOnly: true, label: byName, where: isVertical } },
    { key: 'owner_user_id', label: 'Handled by', ref: { table: 'company_users', label: byName } },
    text('subject', 'Subject', { required: true, full: true }),
    { key: 'priority', label: 'Priority', type: 'select', required: true, options: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']] },
    text('due_on', 'Due by', { type: 'date' }),
    { key: 'item_id', label: 'Product', ref: { table: 'items', label: byName } }, text('quantity', 'Quantity', { type: 'number' }),
    { key: 'under_warranty', label: 'Under warranty', type: 'checkbox' }, text('warranty_ref', 'Warranty reference (Dept J)'),
    text('description', 'Details', { type: 'textarea', full: true }),
  ],
  defaults: { kind: 'complaint', priority: 'normal', opened_on: today() },
  extra: CaseExtra,
}
