/** Tenders and projects: registration, deadlines, requirements, bid approval, submission and result. */
import { FileSignature } from 'lucide-react'
import { DocumentPanel } from '@/erp/documents'
import { rpc, type Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, Panel, Status, useAction, type FieldDef } from '@/erp/ui'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Form'
import { useState } from 'react'
import { MovePanel, Timeline } from './parts'
import { money } from './quotations'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const byName = (r: Row) => r.name
const isVertical = (r: Row) => /^B\d$/.test(r.code ?? '')
const today = () => new Date().toISOString().slice(0, 10)
const OPEN = ['identified', 'registered', 'preparing', 'pending_approval', 'approved']

const MOVES: Record<string, Array<{ to: string; text: string; reason?: boolean }>> = {
  identified: [{ to: 'registered', text: 'Mark registered' }, { to: 'no_bid', text: 'No bid', reason: true }, { to: 'cancelled', text: 'Cancel', reason: true }],
  registered: [{ to: 'preparing', text: 'Start bid preparation' }, { to: 'no_bid', text: 'No bid', reason: true }, { to: 'cancelled', text: 'Cancel', reason: true }],
  preparing: [{ to: 'pending_approval', text: 'Send bid for approval' }, { to: 'no_bid', text: 'No bid', reason: true }, { to: 'cancelled', text: 'Cancel', reason: true }],
  pending_approval: [{ to: 'preparing', text: 'Withdraw to preparation' }],
  approved: [{ to: 'submitted', text: 'Mark submitted' }, { to: 'preparing', text: 'Back to preparation' }, { to: 'cancelled', text: 'Cancel', reason: true }],
  submitted: [{ to: 'won', text: 'Won' }, { to: 'lost', text: 'Lost', reason: true }, { to: 'cancelled', text: 'Cancel', reason: true }],
}

function Decision({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { run, busy } = useAction()
  const [reason, setReason] = useState<string | null>(null)
  const decide = (d: string, c = '') => void run(async () => { await rpc('crm_tender_decide', { p_id: record.id, p_decision: d, p_comment: c }); setReason(null); await reload() }, d === 'approved' ? 'Bid approved.' : 'Bid rejected.')
  return (
    <Panel title="Bid approval">
      <p className="mb-2 text-sm text-navy-800">Bid value {money(Number(record.bid_value ?? 0))}{record.estimated_value ? ` against an estimate of ${money(Number(record.estimated_value))}` : ''}.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy} onClick={() => decide('approved')}>Approve bid</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setReason('')}>Reject</Button>
        {reason !== null ? (
          <>
            <Input className="w-72" aria-label="Reason" placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            <Button size="sm" loading={busy} disabled={!reason.trim()} onClick={() => decide('rejected', reason.trim())}>Confirm reject</Button>
          </>
        ) : null}
      </div>
    </Panel>
  )
}

function TenderExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { company, can } = useSession()
  return (
    <>
      <MovePanel fn="crm_tender_set_status" id={record.id} status={record.status} moves={MOVES[record.status] ?? []} reload={reload} editable={can('crm.tender.manage')}>
        {record.decision_comment ? <p className="mb-2 text-sm text-navy-800">Decision: {record.decision_comment}</p> : null}
        {record.result_notes ? <p className="mb-2 text-sm text-navy-800">Result: {record.result_notes}</p> : null}
        {record.submitted_on ? <p className="mb-2 text-sm text-navy-800">Submitted on {formatDay(record.submitted_on)}.</p> : null}
      </MovePanel>
      {record.status === 'pending_approval' && can('crm.tender.approve') ? <Decision record={record} reload={reload} /> : null}
      <DocumentPanel companyId={company!.id} entityType="tender" entityId={record.id} />
      <Timeline filter={{ tender_id: record.id }} />
    </>
  )
}

export const SALES_TENDERS: ResourceDef = {
  key: 'sales-tenders', table: 'tenders', title: 'Tenders and projects', singular: 'Tender', icon: FileSignature, group: 'Sales & Marketing', order: 'submission_deadline', companyOwned: true,
  view: 'crm.tender.read', create: 'crm.tender.manage', edit: 'crm.tender.manage',
  columns: [
    { key: 'code', label: 'Tender' }, { key: 'title', label: 'Title' },
    { key: 'customer_id', label: 'Authority', render: (r, n) => (r.customer_id ? n('customer_id', r.customer_id) : r.authority || '—') },
    { key: 'submission_deadline', label: 'Deadline', render: (r) => (r.submission_deadline ? <span className={r.submission_deadline < today() && OPEN.includes(r.status) ? 'font-semibold text-rose-700' : ''}>{formatDay(r.submission_deadline)}</span> : '—') },
    { key: 'estimated_value', label: 'Estimated value', render: (r) => (r.estimated_value ? money(Number(r.estimated_value)) : '—') },
    { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    text('title', 'Tender or project title', { required: true, full: true }),
    { key: 'customer_id', label: 'Issuing authority (customer)', ref: { table: 'customers', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
    text('authority', 'Authority name, if not a customer'), text('reference_no', 'Tender reference number'),
    { key: 'tender_type', label: 'Type', ref: { table: 'dropdown_items', filter: { list_key: 'tenderTypes' }, label: (r) => r.label, value: (r) => r.label, where: (r) => r.active } },
    { key: 'vertical_id', label: 'Vertical', required: true, ref: { table: 'departments', companyOnly: true, label: byName, where: isVertical } },
    { key: 'owner_user_id', label: 'Owner', ref: { table: 'company_users', label: byName } },
    text('published_on', 'Published on', { type: 'date' }), text('submission_deadline', 'Submission deadline', { type: 'date' }), text('opening_date', 'Opening date', { type: 'date' }),
    { key: 'currency_id', label: 'Currency', ref: { table: 'currencies', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
    text('estimated_value', 'Estimated value', { type: 'number' }), text('emd_amount', 'Earnest money (EMD)', { type: 'number' }), text('bid_value', 'Our bid value', { type: 'number' }),
    { key: 'quotation_id', label: 'Quotation behind the bid', ref: { table: 'sales_quotations', companyOnly: true, label: (r) => `${r.code}${r.revision_no > 1 ? ` rev ${r.revision_no}` : ''}`, where: (r) => ['approved', 'sent', 'accepted'].includes(r.status) } },
    text('department_ref', 'Reference in the tender department (Dept J)'),
    text('eligibility', 'Eligibility conditions', { type: 'textarea', full: true }), text('technical_requirements', 'Technical requirements', { type: 'textarea', full: true }),
  ],
  children: [
    {
      title: 'Requirements checklist', table: 'tender_requirements', parentKey: 'tender_id', from: (p) => ({ company_id: p.company_id }),
      fields: [
        { key: 'kind', label: 'Kind', type: 'select', required: true, options: [['eligibility', 'Eligibility'], ['technical', 'Technical'], ['document', 'Document'], ['financial', 'Financial']] },
        text('description', 'Requirement', { required: true }),
        { key: 'responsible_user_id', label: 'Responsible', ref: { table: 'company_users', label: byName } },
        text('due_date', 'Due date', { type: 'date' }),
        { key: 'status', label: 'Status', type: 'select', required: true, options: [['pending', 'Pending'], ['met', 'Met'], ['not_met', 'Not met'], ['not_applicable', 'Not applicable']] },
        text('notes', 'Notes'),
      ],
    },
  ],
  extra: TenderExtra,
}
