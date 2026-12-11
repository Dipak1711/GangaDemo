/** Purchase orders, with approval, issue, amendment, receipt progress and the approvals queue. */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FileText, ShoppingBag } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { DocumentPanel } from '@/erp/documents'
import { list, rpc, type Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, Loading, Panel, Status, useLoad, type FieldDef } from '@/erp/ui'
import { buildPdf } from '@/lib/export/pdf'
import { ActionRow, byName, money, PurchaseTimeline, qty, StatusPanel, useLookups, type ActionDef } from './shared'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const net = (l: Row) => Number(l.qty) * Number(l.unit_price) * (1 - Number(l.discount_percent) / 100)

function Decision({ id, fn, reload }: { id: string; fn: string; reload: () => Promise<void> }) {
  const [comment, setComment] = useState('')
  const a = (decision: string): ActionDef => ({ text: decision === 'approved' ? 'Approve' : 'Reject', fn, args: (r) => ({ p_id: id, p_decision: decision, p_comment: decision === 'approved' ? comment : r }), done: decision === 'approved' ? 'Approved.' : 'Rejected.', reason: decision === 'rejected', outline: decision === 'approved' ? false : true })
  return (
    <div className="flex flex-col gap-2">
      <Input className="w-80" aria-label="Comment" placeholder="Comment (optional for approval)" value={comment} onChange={(e) => setComment(e.target.value)} />
      <ActionRow actions={[a('approved'), a('rejected')]} reload={reload} />
    </div>
  )
}

function OrderExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { company, can } = useSession()
  const lookups = useLookups()
  const state = useLoad(async () => {
    const [lines, open, grns, invoices, shipments, settings] = await Promise.all([
      list('purchase_order_lines', { po_id: record.id }, 'sort_order'), rpc<Row[]>('pur_po_open_lines', { p_po: record.id }),
      list('grns', { po_id: record.id }, 'created_at'), can('purchase.invoice.read') ? list('purchase_invoices', { po_id: record.id }, 'created_at') : Promise.resolve([] as Row[]),
      list('inward_shipments', { po_id: record.id }, 'created_at'), list('app_settings'),
    ])
    return { lines, open, grns, invoices, shipments, limit: settings[0]?.po_approval_limit }
  }, [record.id, record.row_version, record.status])
  const d = state.data
  const st: string = record.status
  const lines = d?.lines ?? []
  const sub = lines.reduce((s, l) => s + net(l), 0)
  const tax = lines.reduce((s, l) => s + net(l) * Number(l.tax_percent) / 100, 0)
  const cur = lookups.name('currency', record.currency_id)
  const refresh = async () => { await state.reload(); await reload() }
  const manage = can('purchase.po.manage')
  const actions: ActionDef[] = []
  if (manage) {
    if (['draft', 'amending'].includes(st)) actions.push({ text: st === 'amending' ? 'Submit amendment' : 'Submit', fn: 'pur_po_submit', args: { p_id: record.id }, done: 'Submitted.', outline: false })
    if (st === 'approved') actions.push({ text: 'Issue to vendor', fn: 'pur_po_set_status', args: { p_id: record.id, p_status: 'issued', p_note: '' }, done: 'Order issued.', outline: false })
    if (['approved', 'issued', 'partially_received'].includes(st)) actions.push({ text: 'Amend', fn: 'pur_po_amend', args: (r) => ({ p_id: record.id, p_reason: r }), done: 'Amendment started. Change the lines, then submit.', reason: true })
    if (['partially_received', 'received', 'issued'].includes(st)) actions.push({ text: 'Close order', fn: 'pur_po_set_status', args: (r) => ({ p_id: record.id, p_status: 'closed', p_note: r }), done: 'Order closed.', reason: true })
    if (['draft', 'pending_approval', 'amending', 'approved', 'issued'].includes(st)) actions.push({ text: 'Cancel', fn: 'pur_po_set_status', args: (r) => ({ p_id: record.id, p_status: 'cancelled', p_note: r }), done: 'Order cancelled.', reason: true })
  }
  const pdf = () => {
    if (!d || !company) return
    const { blob } = buildPdf(
      { title: `Purchase order ${record.code}${record.amendment_no ? ` (amendment ${record.amendment_no})` : ''}`, subtitle: company.name, meta: [`Date: ${formatDay(record.order_date)}`, record.delivery_date ? `Delivery: ${formatDay(record.delivery_date)}` : ''].filter(Boolean) },
      [
        { title: 'Vendor', sheet: 'Vendor', layout: 'fields', columns: ['Field', 'Value'], rows: [['Name', lookups.name('vendor', record.vendor_id)], ['Payment terms', record.payment_terms || '—'], ['Delivery terms', record.delivery_terms || '—']] },
        { title: 'Items', sheet: 'Items', layout: 'table', columns: ['Item', 'Qty', 'Rate', 'Disc %', 'Tax %', 'Amount'], widths: [4, 1, 1.5, 1, 1, 1.6], rows: lines.map((l) => [l.description || lookups.name('item', l.item_id), Number(l.qty), money(Number(l.unit_price)), Number(l.discount_percent), Number(l.tax_percent), money(net(l))]) },
        { title: 'Total', sheet: 'Total', layout: 'fields', columns: ['Field', 'Value'], rows: [['Before tax', money(sub)], ['Tax', money(tax)], [`Total (${cur})`, money(sub + tax)]] },
        ...(record.terms ? [{ title: 'Terms', sheet: 'Terms', layout: 'fields' as const, columns: ['Field', 'Value'], rows: [['Terms', record.terms]] }] : []),
      ],
    )
    const url = URL.createObjectURL(blob)
    Object.assign(document.createElement('a'), { href: url, download: `${record.code}.pdf` }).click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <>
      <StatusPanel status={st} facts={<>{record.amendment_no > 0 ? <span>Amendments so far: {record.amendment_no}</span> : null}{record.decision_comment ? <span>Decision: {record.decision_comment}</span> : null}{record.close_reason ? <span>Closed or cancelled: {record.close_reason}</span> : null}</>}>
        <ActionRow actions={actions} reload={refresh}><Button size="sm" variant="outline" disabled={!d || !lines.length} onClick={pdf}><FileText className="size-4" />PDF</Button></ActionRow>
        {st === 'pending_approval' ? <p className="mt-2 text-sm text-silver-600">Over the approval limit of {money(d?.limit)}: waiting for approval.</p> : null}
      </StatusPanel>
      {st === 'pending_approval' && can('purchase.po.approve') ? <Panel title="Approval"><Decision id={record.id} fn="pur_po_decide" reload={refresh} /></Panel> : null}
      <Panel title="Totals">
        {d === undefined ? <Loading error={state.error} /> : (
          <dl className="grid max-w-sm grid-cols-2 gap-y-1 text-sm">
            <dt>Before tax</dt><dd className="text-right">{money(sub)}</dd><dt>Tax</dt><dd className="text-right">{money(tax)}</dd>
            <dt className="font-bold text-navy-900">Total {cur}</dt><dd className="text-right font-bold text-navy-900">{money(sub + tax)}</dd>
          </dl>
        )}
      </Panel>
      <Panel title="Receipt progress">
        {d === undefined ? <Loading error={state.error} /> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Item</th><th className="text-right">Ordered</th><th className="text-right">Received</th><th className="text-right">Pending</th></tr></thead>
            <tbody>{d.open.map((l) => <tr key={l.line_id} className="border-t border-silver-200"><td className="py-1">{l.item_id ? lookups.name('item', l.item_id) : l.description}</td><td className="text-right">{qty(l.ordered)}</td><td className="text-right">{qty(l.received)}</td><td className={`text-right ${Number(l.pending) > 0 ? 'font-semibold' : 'text-emerald-700'}`}>{qty(l.pending)}</td></tr>)}</tbody>
          </table>
        )}
      </Panel>
      {d && (d.grns.length || d.invoices.length || d.shipments.length) ? (
        <Panel title="Linked records">
          <ul className="flex flex-col gap-1 text-sm">
            {d.shipments.map((s) => <li key={s.id}>Shipment <Link className="font-semibold text-navy-900 underline" to={`/purchase/shipments?id=${s.id}`}>{s.code}</Link> · <Status value={s.status} />{s.eta ? ` · due ${formatDay(s.eta)}` : ''}</li>)}
            {d.grns.map((g) => <li key={g.id}>Receipt <Link className="font-semibold text-navy-900 underline" to={`/purchase/grns?id=${g.id}`}>{g.code}</Link> · <Status value={g.status} /> · {formatDay(g.received_on)}</li>)}
            {d.invoices.map((i) => <li key={i.id}>Invoice <Link className="font-semibold text-navy-900 underline" to={`/purchase/invoices?id=${i.id}`}>{i.invoice_no}</Link> · <Status value={i.status} /> · {money(i.total_amount)}</li>)}
          </ul>
        </Panel>
      ) : null}
      <DocumentPanel companyId={record.company_id} entityType="purchase_order" entityId={record.id} />
      <PurchaseTimeline type="purchase_order" id={record.id} />
    </>
  )
}

export const ORDERS: ResourceDef = {
  key: 'purchase-orders', table: 'purchase_orders', title: 'Purchase orders', singular: 'Purchase order', icon: ShoppingBag, group: 'Purchase & Warehouse', order: '-created_at', companyOwned: true,
  view: 'purchase.po.read', create: 'purchase.po.manage', edit: 'purchase.po.manage', locked: (r) => !['draft', 'amending'].includes(r.status),
  columns: [
    { key: 'code', label: 'Order', render: (r) => `${r.code}${r.amendment_no ? ` · amend ${r.amendment_no}` : ''}` }, { key: 'vendor_id', label: 'Vendor', render: (r, n) => n('vendor_id', r.vendor_id) },
    { key: 'order_date', label: 'Date', render: (r) => formatDay(r.order_date) }, { key: 'delivery_date', label: 'Delivery', render: (r) => (r.delivery_date ? <span className={r.delivery_date < new Date().toISOString().slice(0, 10) && ['issued', 'partially_received'].includes(r.status) ? 'font-semibold text-rose-700' : ''}>{formatDay(r.delivery_date)}</span> : '—') },
    { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    { key: 'vendor_id', label: 'Vendor', required: true, readOnlyOnEdit: true, ref: { table: 'vendors', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' && r.qualification === 'approved' } },
    { key: 'requisition_id', label: 'From requisition', readOnlyOnEdit: true, ref: { table: 'purchase_requisitions', companyOnly: true, label: (r) => `${r.code} · ${r.purpose || r.requirement_type}`, where: (r) => ['approved', 'partially_ordered'].includes(r.status) } },
    { key: 'warehouse_id', label: 'Deliver to warehouse', ref: { table: 'warehouses', companyOnly: true, label: byName, where: (r) => r.status === 'active' } },
    { key: 'currency_id', label: 'Currency', required: true, ref: { table: 'currencies', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
    text('exchange_rate', 'Exchange rate to company currency', { type: 'number' }), text('order_date', 'Order date', { type: 'date', required: true }), text('delivery_date', 'Delivery date', { type: 'date' }),
    text('payment_terms', 'Payment terms'), text('delivery_terms', 'Delivery terms'), text('terms', 'Other terms and conditions', { type: 'textarea', full: true }),
  ],
  defaults: { exchange_rate: 1, order_date: new Date().toISOString().slice(0, 10) },
  children: [{
    title: 'Items ordered', table: 'purchase_order_lines', parentKey: 'po_id', order: 'sort_order', from: (p) => ({ company_id: p.company_id }),
    fields: [
      { key: 'item_id', label: 'Item', ref: { table: 'items', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } }, text('description', 'Description'),
      text('qty', 'Quantity', { type: 'number', required: true }), { key: 'unit_id', label: 'Unit', ref: { table: 'units', label: (r) => r.code } },
      text('unit_price', 'Unit price', { type: 'number', required: true }), text('discount_percent', 'Discount %', { type: 'number' }), text('tax_percent', 'Tax %', { type: 'number' }), text('delivery_date', 'Delivery date', { type: 'date' }),
    ],
  }],
  extra: OrderExtra,
}

/** Everything waiting for the signed-in person's decision in purchase and stock. */
export function PurchaseApprovalsPage() {
  const { company, can } = useSession()
  const lookups = useLookups()
  const { data, error, reload } = useLoad(async () => {
    const cid = company!.id
    const [prs, pos, docs, totals] = await Promise.all([
      can('purchase.requisition.approve') ? list('purchase_requisitions', { company_id: cid, status: 'pending_approval' }, 'submitted_at') : Promise.resolve([] as Row[]),
      can('purchase.po.approve') ? list('purchase_orders', { company_id: cid, status: 'pending_approval' }, 'submitted_at') : Promise.resolve([] as Row[]),
      can('inventory.approve') ? list('stock_documents', { company_id: cid, status: 'pending_approval' }, 'submitted_at') : Promise.resolve([] as Row[]),
      can('purchase.po.read') ? rpc<Row[]>('pur_po_totals', { p_company: cid }) : Promise.resolve([] as Row[]),
    ])
    return { prs, pos, docs, totals }
  }, [company!.id])
  if (!data || !lookups.ready) return <Loading error={error ?? lookups.error} />
  const row = (key: string, title: string, sub: string, to: string, fn: string, id: string, right?: string) => (
    <li key={key} className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><span><Link className="font-semibold text-navy-900 underline" to={to}>{title}</Link><span className="text-silver-600"> · {sub}</span></span>{right ? <span className="text-navy-800">{right}</span> : null}</div>
      <div className="mt-2"><Decision id={id} fn={fn} reload={reload} /></div>
    </li>
  )
  const none = <p className="text-sm text-silver-600">Nothing is waiting.</p>
  return (
    <>
      <PageHeader title="Approvals" />
      {can('purchase.requisition.approve') ? <Panel title="Requisitions"><ul className="divide-y divide-silver-200 text-sm">{data.prs.length ? data.prs.map((r) => row(r.id, r.code, `${r.requirement_type} · submitted ${formatDay(r.submitted_at)}`, `/purchase/requisitions?id=${r.id}`, 'pur_pr_decide', r.id)) : none}</ul></Panel> : null}
      {can('purchase.po.approve') ? <Panel title="Purchase orders"><ul className="divide-y divide-silver-200 text-sm">{data.pos.length ? data.pos.map((o) => row(o.id, o.code, `${lookups.name('vendor', o.vendor_id)} · submitted ${formatDay(o.submitted_at)}`, `/purchase/orders?id=${o.id}`, 'pur_po_decide', o.id, `Total ${money(data.totals.find((t) => t.po_id === o.id)?.total)}`)) : none}</ul></Panel> : null}
      {can('inventory.approve') ? <Panel title="Stock adjustments and audits"><ul className="divide-y divide-silver-200 text-sm">{data.docs.length ? data.docs.map((d) => row(d.id, d.code, `${d.doc_type} · ${lookups.name('warehouse', d.warehouse_id)} · ${d.reason}`, `/inventory/${d.doc_type === 'audit' ? 'audits' : 'adjustments'}?id=${d.id}`, 'inv_doc_decide', d.id)) : none}</ul></Panel> : null}
    </>
  )
}
