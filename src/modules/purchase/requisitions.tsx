/** Purchase requisitions, and purchase planning (what to reorder). */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardList } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Checkbox, Input, Select } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { list, rpc, type Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { Table } from '@/modules/sales/Analytics'
import { ActionRow, byName, PurchaseTimeline, qty, StatusPanel, useLookups, type ActionDef } from './shared'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const listValue = (list_key: string): FieldDef['ref'] => ({ table: 'dropdown_items', filter: { list_key }, label: (r) => r.label, value: (r) => r.label, where: (r) => r.active })

function Decision({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const [comment, setComment] = useState('')
  const act = (decision: string): ActionDef => ({ text: decision === 'approved' ? 'Approve' : 'Reject', fn: 'pur_pr_decide', args: (r) => ({ p_id: record.id, p_decision: decision, p_comment: decision === 'approved' ? comment : r }), done: decision === 'approved' ? 'Approved.' : 'Rejected.', reason: decision === 'rejected', outline: decision === 'approved' ? false : true })
  return (
    <Panel title="Approval">
      <div className="mb-2"><Input className="w-80" aria-label="Comment" placeholder="Comment (optional for approval)" value={comment} onChange={(e) => setComment(e.target.value)} /></div>
      <ActionRow actions={[act('approved'), act('rejected')]} reload={reload} />
    </Panel>
  )
}

function Ordering({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can, company } = useSession()
  const { run, busy } = useAction()
  const [vendor, setVendor] = useState('')
  const lookups = useLookups()
  const links = useLoad(async () => {
    const [rfqs, pos, lines] = await Promise.all([
      can('purchase.rfq.read') ? list('rfqs', { requisition_id: record.id }, 'created_at') : Promise.resolve([] as Row[]),
      can('purchase.po.read') ? list('purchase_orders', { requisition_id: record.id }, 'created_at') : Promise.resolve([] as Row[]),
      list('purchase_requisition_lines', { requisition_id: record.id }, 'sort_order'),
    ])
    const poLines = can('purchase.po.read') && pos.length ? (await list('purchase_order_lines', { company_id: company!.id }, 'created_at', 5000)).filter((l) => l.requisition_line_id) : []
    return { rfqs, pos, lines, poLines }
  }, [record.id, record.status])
  const cur = lookups.data?.currencies.find((c) => c.status === 'active')?.id
  const open = ['approved', 'partially_ordered'].includes(record.status)
  const actions: ActionDef[] = []
  if (open && can('purchase.rfq.manage') && !record.direct_purchase) actions.push({ text: 'Create RFQ', fn: 'pur_rfq_from_requisition', args: { p_requisition: record.id }, done: 'RFQ created. Open it under RFQ & Quotations.' })
  return (
    <Panel title="Sourcing">
      {open ? (
        <div className="flex flex-col gap-3">
          <ActionRow actions={actions} reload={reload} />
          {record.direct_purchase && can('purchase.po.manage') ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-silver-600">Direct purchase:</span>
              <Select aria-label="Vendor" value={vendor} onChange={(e) => setVendor(e.target.value)}><option value="">Choose vendor…</option>{(lookups.data?.vendors ?? []).filter((v) => v.status === 'active' && v.qualification === 'approved').map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select>
              <Button size="sm" loading={busy} disabled={!vendor || !cur} onClick={() => void run(async () => { await rpc('pur_po_from_requisition', { p_requisition: record.id, p_vendor: vendor, p_currency: cur }); await reload() }, 'Purchase order created. Open it under Purchase Orders.')}>Create purchase order</Button>
            </div>
          ) : null}
        </div>
      ) : <p className="text-sm text-silver-600">Sourcing starts once the requisition is approved.</p>}
      {links.data ? (
        <div className="mt-3 flex flex-col gap-2 text-sm">
          {links.data.rfqs.map((r) => <p key={r.id}>RFQ <Link className="font-semibold text-navy-900 underline" to={`/purchase/rfqs?id=${r.id}`}>{r.code}</Link> · <Status value={r.status} /></p>)}
          {links.data.pos.map((p) => <p key={p.id}>Purchase order <Link className="font-semibold text-navy-900 underline" to={`/purchase/orders?id=${p.id}`}>{p.code}</Link> · <Status value={p.status} /></p>)}
          {can('purchase.po.read') && links.data.lines.length ? (
            <p className="text-silver-600">Ordered so far: {links.data.lines.map((l) => `${lookups.name('item', l.item_id) !== '—' ? lookups.name('item', l.item_id) : l.description} ${qty(links.data!.poLines.filter((x) => x.requisition_line_id === l.id).reduce((s, x) => s + Number(x.qty), 0))}/${qty(l.qty)}`).join(' · ')}</p>
          ) : null}
        </div>
      ) : null}
    </Panel>
  )
}

function RequisitionExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const st: string = record.status
  const actions: ActionDef[] = []
  if (can('purchase.requisition.manage')) {
    if (st === 'draft') actions.push({ text: 'Submit for approval', fn: 'pur_pr_submit', args: { p_id: record.id }, done: 'Submitted.', outline: false })
    if (st === 'rejected') actions.push({ text: 'Reopen as draft', fn: 'pur_pr_set_status', args: { p_id: record.id, p_status: 'draft', p_note: '' }, done: 'Back to draft.' })
    if (['draft', 'rejected', 'pending_approval', 'approved'].includes(st)) actions.push({ text: 'Cancel', fn: 'pur_pr_set_status', args: (r) => ({ p_id: record.id, p_status: 'cancelled', p_note: r }), done: 'Cancelled.', reason: true })
    if (['approved', 'partially_ordered', 'ordered'].includes(st)) actions.push({ text: 'Close', fn: 'pur_pr_set_status', args: { p_id: record.id, p_status: 'closed', p_note: '' }, done: 'Closed.' })
  }
  return (
    <>
      <StatusPanel status={st} facts={<>{record.decision_comment ? <span>Decision: {record.decision_comment}</span> : null}{record.cancel_reason ? <span>Cancelled: {record.cancel_reason}</span> : null}{record.source !== 'manual' ? <span>Source: {record.source}</span> : null}</>}>
        <ActionRow actions={actions} reload={reload} />
      </StatusPanel>
      {st === 'pending_approval' && can('purchase.requisition.approve') ? <Decision record={record} reload={reload} /> : null}
      <Ordering record={record} reload={reload} />
      <PurchaseTimeline type="requisition" id={record.id} />
    </>
  )
}

export const REQUISITIONS: ResourceDef = {
  key: 'purchase-requisitions', table: 'purchase_requisitions', title: 'Purchase requisitions', singular: 'Requisition', icon: ClipboardList, group: 'Purchase & Warehouse', order: '-created_at', companyOwned: true,
  view: 'purchase.requisition.read', create: 'purchase.requisition.manage', edit: 'purchase.requisition.manage', locked: (r) => r.status !== 'draft',
  columns: [
    { key: 'code', label: 'Requisition' }, { key: 'requirement_type', label: 'Type', render: (r) => r.requirement_type || '—' }, { key: 'purpose', label: 'Purpose', render: (r) => r.purpose || '—' },
    { key: 'needed_by', label: 'Needed by', render: (r) => formatDay(r.needed_by) }, { key: 'priority', label: 'Priority', render: (r) => <Status value={r.priority} /> },
    { key: 'source', label: 'Source', render: (r) => r.source }, { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    { key: 'requirement_type', label: 'Type of requirement', required: true, ref: listValue('requirementTypes') },
    text('purpose', 'Purpose', { full: true }),
    { key: 'department_id', label: 'Department', ref: { table: 'departments', companyOnly: true, label: byName } },
    text('needed_by', 'Needed by', { type: 'date' }),
    { key: 'priority', label: 'Priority', type: 'select', required: true, options: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']] },
    { key: 'direct_purchase', label: 'Direct purchase, no RFQ (non-production items)', type: 'checkbox' },
    { key: 'prod_order_id', label: 'For production order', readOnlyOnEdit: true, ref: { table: 'prod_orders', companyOnly: true, label: (r) => r.code ?? r.id } },
    { key: 'sales_order_id', label: 'For sales order', readOnlyOnEdit: true, ref: { table: 'sales_orders', companyOnly: true, label: (r) => r.code } },
  ],
  defaults: { priority: 'normal', direct_purchase: false },
  children: [{
    title: 'Items requested', table: 'purchase_requisition_lines', parentKey: 'requisition_id', order: 'sort_order', from: (p) => ({ company_id: p.company_id }),
    fields: [
      { key: 'item_id', label: 'Item', ref: { table: 'items', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
      text('description', 'Description (for services or items not in the list)'), text('qty', 'Quantity', { type: 'number', required: true }),
      { key: 'unit_id', label: 'Unit', ref: { table: 'units', label: (r) => r.code } }, text('required_by', 'Required by', { type: 'date' }), text('notes', 'Notes'),
    ],
  }],
  extra: RequisitionExtra,
}

/** Purchase planning: items below their minimum, production shortages, and what is already on order. */
export function PlanningPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const lookups = useLookups()
  const [only, setOnly] = useState(true)
  const [picked, setPicked] = useState<string[]>([])
  const { data, error, reload } = useLoad(() => rpc<Row[]>('pur_planning', { p_company: company!.id }), [company!.id])
  if (!data || !lookups.ready) return <Loading error={error ?? lookups.error} />
  const rows = data.filter((r) => (only ? Number(r.suggested) > 0 : true)).sort((a, b) => Number(b.suggested) - Number(a.suggested))
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])
  return (
    <>
      <PageHeader title="Purchase planning" actions={can('purchase.requisition.manage') ? <Button loading={busy} disabled={!picked.length} onClick={() => void run(async () => { await rpc('pur_requisition_from_planning', { p_company: company!.id, p_items: picked }); setPicked([]); await reload() }, 'Requisition created. Open it under Requisitions.')}>Create requisition ({picked.length})</Button> : null} />
      <div className="flex items-center gap-3"><Checkbox label="Only items that need ordering" checked={only} onChange={(e) => setOnly(e.target.checked)} /></div>
      <Panel>
        {rows.length === 0 ? <p className="text-sm text-silver-600">Nothing needs ordering. Set minimum levels under Inventory, Reorder levels.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-silver-600"><th className="w-8" />{['Item', 'Available', 'Reserved', 'On order', 'Requisitioned', 'Production need', 'Minimum', 'Projected', 'Suggested', 'Why'].map((h, i) => <th key={h} className={`py-1 ${i && i < 9 ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.item_id} className="border-t border-silver-200">
                    <td>{Number(r.suggested) > 0 ? <input type="checkbox" aria-label="Select" checked={picked.includes(r.item_id)} onChange={() => toggle(r.item_id)} /> : null}</td>
                    <td className="py-1.5 font-semibold text-navy-900">{lookups.name('itemCode', r.item_id)}</td>
                    {['available', 'reserved', 'on_order', 'requisitioned', 'production_need', 'min_qty'].map((k) => <td key={k} className="text-right">{qty(r[k])}</td>)}
                    <td className={`text-right ${Number(r.projected) < Number(r.min_qty) ? 'font-semibold text-rose-700' : ''}`}>{qty(r.projected)}</td>
                    <td className="text-right font-bold text-navy-900">{Number(r.suggested) > 0 ? qty(r.suggested) : '—'}</td>
                    <td>{r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Table title="Stock settings in use" columns={['Item', 'Minimum', 'Reorder quantity']} rows={data.filter((r) => Number(r.min_qty) > 0).map((r) => [lookups.name('itemCode', r.item_id), qty(r.min_qty), qty(r.reorder_qty)])} empty="No minimum levels are set yet." />
    </>
  )
}
