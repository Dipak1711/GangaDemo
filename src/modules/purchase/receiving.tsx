/** Goods receipts, incoming inspection and inward shipments. No prices are shown here. */
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PackageCheck, Truck } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { DocumentPanel } from '@/erp/documents'
import { list, rpc, type Row } from '@/erp/db'
import { ResourcePage, type ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { ActionRow, byName, isoDay, PurchaseTimeline, qty, StatusPanel, useLookups, type ActionDef } from './shared'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const vendorRef = (): FieldDef['ref'] => ({ table: 'vendors', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' })

function GrnExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const lookups = useLookups()
  const lines = useLoad(() => list('grn_lines', { grn_id: record.id }, 'sort_order'), [record.id, record.row_version, record.status])
  const po = useLoad(() => (record.po_id && can('purchase.po.read') ? list('purchase_orders', { id: record.po_id }) : Promise.resolve([] as Row[])), [record.po_id])
  const st: string = record.status
  const rejected = (lines.data ?? []).some((l) => Number(l.qty_rejected) > 0)
  const actions: ActionDef[] = []
  if (can('purchase.receive')) {
    if (st === 'draft') {
      actions.push({ text: 'Post receipt', fn: 'pur_grn_post', args: { p_id: record.id }, done: 'Receipt posted. Stock is updated.', outline: false })
      actions.push({ text: 'Cancel', fn: 'pur_grn_cancel', args: (r) => ({ p_id: record.id, p_reason: r }), done: 'Receipt cancelled.', reason: true })
    }
  }
  if (st === 'posted' && rejected && (can('purchase.return.manage') || can('purchase.receive'))) actions.push({ text: 'Return rejected goods to supplier', fn: 'pur_return_from_grn', args: { p_grn: record.id }, done: 'Return raised. Open it under Invoices & Returns.' })
  const refresh = async () => { await lines.reload(); await reload() }
  return (
    <>
      <StatusPanel status={st} facts={<>{po.data?.[0] ? <span>Against order <Link className="font-semibold text-navy-900 underline" to={`/purchase/orders?id=${po.data[0].id}`}>{po.data[0].code}</Link></span> : null}<span>Vendor: {lookups.name('vendor', record.vendor_id)} · Warehouse: {lookups.name('warehouse', record.warehouse_id)}</span></>}>
        <ActionRow actions={actions} reload={refresh} />
      </StatusPanel>
      {st === 'posted' ? (
        <Panel title="Quality result">
          {lines.data === undefined ? <Loading error={lines.error} /> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Item</th><th className="text-right">Received</th><th className="text-right">Accepted</th><th className="text-right">Rejected</th><th className="text-right">Inspection</th></tr></thead>
              <tbody>{lines.data.map((l) => <tr key={l.id} className="border-t border-silver-200"><td className="py-1">{l.item_id ? lookups.name('item', l.item_id) : l.description}</td><td className="text-right">{qty(l.qty_received)}</td><td className="text-right">{qty(l.qty_accepted)}</td><td className="text-right">{qty(l.qty_rejected)}</td><td className="text-right"><Status value={l.qc_status} /></td></tr>)}</tbody>
            </table>
          )}
          {lines.data?.some((l) => l.qc_status === 'pending') ? <p className="mt-2 text-sm text-silver-600">Goods waiting for inspection stay in quarantine. Inspect them under Receiving & Quality, Inspections.</p> : null}
        </Panel>
      ) : null}
      <DocumentPanel companyId={record.company_id} entityType="grn" entityId={record.id} />
      <PurchaseTimeline type="grn" id={record.id} />
    </>
  )
}

export const GRNS: ResourceDef = {
  key: 'purchase-grns', table: 'grns', title: 'Goods receipts', singular: 'Goods receipt', icon: PackageCheck, group: 'Purchase & Warehouse', order: '-created_at', companyOwned: true,
  view: 'purchase.grn.read', create: 'purchase.receive', edit: 'purchase.receive', locked: (r) => r.status !== 'draft',
  columns: [
    { key: 'code', label: 'Receipt' }, { key: 'vendor_id', label: 'Vendor', render: (r, n) => n('vendor_id', r.vendor_id) }, { key: 'warehouse_id', label: 'Warehouse', render: (r, n) => n('warehouse_id', r.warehouse_id) },
    { key: 'received_on', label: 'Received', render: (r) => formatDay(r.received_on) }, { key: 'challan_no', label: 'Challan', render: (r) => r.challan_no || '—' }, { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    { key: 'vendor_id', label: 'Vendor', required: true, readOnlyOnEdit: true, ref: vendorRef() },
    { key: 'warehouse_id', label: 'Warehouse', required: true, ref: { table: 'warehouses', companyOnly: true, label: byName, where: (r) => r.status === 'active' } },
    text('received_on', 'Received on', { type: 'date', required: true }), text('challan_no', 'Supplier challan / delivery note no.'),
    { key: 'shipment_id', label: 'Inward shipment', ref: { table: 'inward_shipments', companyOnly: true, label: (r) => `${r.code} · ${r.lr_no || 'no LR'}`, where: (r) => ['in_transit', 'arrived'].includes(r.status) } },
    text('notes', 'Notes', { type: 'textarea', full: true }),
  ],
  defaults: { received_on: isoDay() },
  children: [{
    title: 'Goods received', table: 'grn_lines', parentKey: 'grn_id', order: 'sort_order', from: (p) => ({ company_id: p.company_id }),
    fields: [
      { key: 'item_id', label: 'Item', ref: { table: 'items', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } }, text('description', 'Description (for non-stock items)'),
      text('qty_received', 'Quantity received', { type: 'number', required: true }), { key: 'unit_id', label: 'Unit', ref: { table: 'units', label: (r) => r.code } }, text('batch_no', 'Batch / lot no.'),
      { key: 'location_id', label: 'Bin', ref: { table: 'storage_locations', companyOnly: true, label: (r) => `${r.code}${r.rack ? ` · ${r.rack}` : ''}`, where: (r) => r.status === 'active' } },
      { key: 'qc_required', label: 'Needs incoming inspection', type: 'checkbox' }, text('notes', 'Notes'),
    ],
  }],
  extra: GrnExtra,
}

/** The goods receipts list, with a quick start: choose an order and the receipt is prepared with the pending quantities. */
export function GoodsReceiptsPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const navigate = useNavigate()
  const lookups = useLookups()
  const [po, setPo] = useState('')
  const [wh, setWh] = useState('')
  const orders = useLoad(() => (can('purchase.receive') ? rpc<Row[]>('pur_receivable_orders', { p_company: company!.id }) : Promise.resolve([] as Row[])), [company!.id])
  return (
    <>
      {can('purchase.receive') ? (
        <Panel title="Receive against an order">
          {orders.data === undefined ? <Loading error={orders.error} /> : orders.data.length === 0 ? <p className="text-sm text-silver-600">No issued order is waiting for goods.</p> : (
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="Order" value={po} onChange={(e) => setPo(e.target.value)}><option value="">Choose an order…</option>{orders.data.map((o) => <option key={o.po_id} value={o.po_id}>{o.code} · {lookups.name('vendor', o.vendor_id)}{o.delivery_date ? ` · due ${formatDay(o.delivery_date)}` : ''} · {o.pending_lines} line(s) pending</option>)}</Select>
              <Select aria-label="Warehouse" value={wh} onChange={(e) => setWh(e.target.value)}><option value="">Warehouse…</option>{(lookups.data?.warehouses ?? []).filter((w) => w.status === 'active').map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
              <Button loading={busy} disabled={!po || !wh} onClick={() => void run(async () => { const id = await rpc<string>('pur_grn_from_po', { p_po: po, p_warehouse: wh }); navigate(`/purchase/grns?id=${id}`) }, 'Receipt prepared. Check the quantities and post it.')}>Start receipt</Button>
            </div>
          )}
        </Panel>
      ) : null}
      <ResourcePage key="purchase-grns" def={GRNS} />
    </>
  )
}

/** Incoming inspection: goods in quarantine waiting for a decision, then the recent results. */
export function InspectionsPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const lookups = useLookups()
  const [forms, setForms] = useState<Record<string, Row>>({})
  const { data, error, reload } = useLoad(async () => {
    const cid = company!.id
    const [every, grns, done] = await Promise.all([list('grn_lines', { company_id: cid }, '-created_at', 2000), list('grns', { company_id: cid, status: 'posted' }, '-posted_at', 500), list('grn_inspections', { company_id: cid }, '-created_at', 50)])
    return { lines: every.filter((l) => l.qc_status === 'pending' && grns.some((g) => g.id === l.grn_id)), every, grns, done }
  }, [company!.id])
  if (!data || !lookups.ready) return <Loading error={error ?? lookups.error} />
  const f = (l: Row): Row => forms[l.id] ?? { accepted: String(l.qty_received), rejected: '0', checks: '', reason: '', disposition: '' }
  const set = (l: Row, patch: Row) => setForms({ ...forms, [l.id]: { ...f(l), ...patch } })
  const manage = can('quality.manage')
  return (
    <>
      <PageHeader title="Incoming inspection" />
      <Panel title={`Waiting for inspection (${data.lines.length})`}>
        {data.lines.length === 0 ? <p className="text-sm text-silver-600">No goods are waiting for inspection.</p> : (
          <ul className="flex flex-col gap-3">
            {data.lines.map((l) => {
              const g = data.grns.find((x) => x.id === l.grn_id); const v = f(l)
              return (
                <li key={l.id} className="rounded-lg border border-silver-200 p-3 text-sm">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span><strong className="text-navy-900">{lookups.name('item', l.item_id)}</strong> · {qty(l.qty_received)} received{l.batch_no ? ` · batch ${l.batch_no}` : ''}</span>
                    <span className="text-silver-600"><Link className="underline" to={`/purchase/grns?id=${l.grn_id}`}>{g?.code}</Link> · {lookups.name('vendor', g?.vendor_id)}</span>
                  </div>
                  {manage ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="text-xs text-silver-600">Accepted<Input className="w-24" type="number" min="0" value={v.accepted} onChange={(e) => set(l, { accepted: e.target.value, rejected: String(Math.max(Number(l.qty_received) - Number(e.target.value || 0), 0)) })} /></label>
                      <label className="text-xs text-silver-600">Rejected<Input className="w-24" type="number" min="0" value={v.rejected} onChange={(e) => set(l, { rejected: e.target.value, accepted: String(Math.max(Number(l.qty_received) - Number(e.target.value || 0), 0)) })} /></label>
                      <label className="text-xs text-silver-600">Checks done<Input className="w-56" value={v.checks} onChange={(e) => set(l, { checks: e.target.value })} /></label>
                      {Number(v.rejected) > 0 ? (
                        <>
                          <label className="text-xs text-silver-600">Reason<Input className="w-48" value={v.reason} onChange={(e) => set(l, { reason: e.target.value })} /></label>
                          <label className="text-xs text-silver-600">Rejected goods<Select value={v.disposition} onChange={(e) => set(l, { disposition: e.target.value })}><option value="">Choose…</option><option value="return_to_vendor">Return to supplier</option><option value="rework_by_vendor">Rework by supplier</option><option value="scrap">Scrap</option></Select></label>
                        </>
                      ) : null}
                      <Button size="sm" loading={busy} onClick={() => void run(async () => { await rpc('pur_grn_inspect', { p_line: l.id, p_accepted: Number(v.accepted), p_rejected: Number(v.rejected), p_checks: v.checks, p_reason: v.reason, p_disposition: v.disposition || null }); await reload() }, 'Inspection recorded. Stock is updated.')}>Record result</Button>
                    </div>
                  ) : <p className="text-silver-600">You can view this inspection only.</p>}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
      <Panel title="Recent inspections">
        {data.done.length === 0 ? <p className="text-sm text-silver-600">None yet.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Date</th><th>Item</th><th className="text-right">Accepted</th><th className="text-right">Rejected</th><th className="pl-6">Result</th><th className="pl-4">Reason</th></tr></thead>
            <tbody>
              {data.done.map((d) => { const gl = data.every.find((x) => x.id === d.grn_line_id); return (
                <tr key={d.id} className="border-t border-silver-200"><td className="py-1">{formatDay(d.inspected_on)}</td><td>{gl?.item_id ? lookups.name('item', gl.item_id) : gl?.description || '—'}</td><td className="text-right">{qty(d.qty_accepted)}</td><td className="text-right">{qty(d.qty_rejected)}</td><td className="pl-6"><Status value={d.result} /></td><td className="pl-4">{d.rejection_reason ? `${d.rejection_reason} (${label(d.disposition ?? '')})` : '—'}</td></tr>
              ) })}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  )
}

function ShipmentExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const lookups = useLookups()
  const late = record.status === 'in_transit' && record.eta && record.eta < isoDay()
  const actions: ActionDef[] = []
  if (can('purchase.receive')) {
    if (record.status === 'in_transit') actions.push({ text: 'Mark arrived', fn: 'pur_shipment_set_status', args: { p_id: record.id, p_status: 'arrived', p_note: '' }, done: 'Marked as arrived.', outline: false })
    if (['in_transit', 'arrived'].includes(record.status)) actions.push({ text: 'Cancel', fn: 'pur_shipment_set_status', args: (r) => ({ p_id: record.id, p_status: 'cancelled', p_note: r }), done: 'Shipment cancelled.', reason: true })
  }
  return (
    <>
      <StatusPanel status={record.status} facts={<>{late ? <span className="font-semibold text-rose-700">Late: expected {formatDay(record.eta)}</span> : null}<span>Vendor: {lookups.name('vendor', record.vendor_id)}</span></>}>
        <ActionRow actions={actions} reload={reload} />
        {['in_transit', 'arrived'].includes(record.status) ? <p className="mt-2 text-sm text-silver-600">Post a goods receipt and choose this shipment on it to close the shipment automatically.</p> : null}
      </StatusPanel>
      <DocumentPanel companyId={record.company_id} entityType="inward_shipment" entityId={record.id} />
      <PurchaseTimeline type="shipment" id={record.id} />
    </>
  )
}

export const SHIPMENTS: ResourceDef = {
  key: 'purchase-shipments', table: 'inward_shipments', title: 'Inward shipments', singular: 'Shipment', icon: Truck, group: 'Purchase & Warehouse', order: '-created_at', companyOwned: true,
  view: 'purchase.grn.read', create: 'purchase.receive', edit: 'purchase.receive', locked: (r) => !['in_transit', 'arrived'].includes(r.status),
  columns: [
    { key: 'code', label: 'Shipment' }, { key: 'vendor_id', label: 'Vendor', render: (r, n) => n('vendor_id', r.vendor_id) }, { key: 'lr_no', label: 'LR no.', render: (r) => r.lr_no || '—' }, { key: 'vehicle_no', label: 'Vehicle', render: (r) => r.vehicle_no || '—' },
    { key: 'eta', label: 'Expected', render: (r) => (r.eta ? <span className={r.status === 'in_transit' && r.eta < isoDay() ? 'font-semibold text-rose-700' : ''}>{formatDay(r.eta)}</span> : '—') }, { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    { key: 'vendor_id', label: 'Vendor', required: true, readOnlyOnEdit: true, ref: vendorRef() },
    { key: 'po_id', label: 'Purchase order', readOnlyOnEdit: true, ref: { table: 'purchase_orders', companyOnly: true, label: (r) => r.code, where: (r) => ['approved', 'issued', 'partially_received'].includes(r.status) } },
    { key: 'transporter_id', label: 'Transporter', ref: { table: 'transporters', label: byName, where: (r) => r.status === 'active' } }, text('lr_no', 'LR / consignment no.'), text('vehicle_no', 'Vehicle no.'),
    text('dispatch_date', 'Dispatched on', { type: 'date' }), text('eta', 'Expected on', { type: 'date' }), text('notes', 'Notes', { type: 'textarea', full: true }),
  ],
  extra: ShipmentExtra,
}
