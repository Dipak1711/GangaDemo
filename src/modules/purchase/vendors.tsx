/** Vendor management: the shared vendor master with what Purchase adds (catalogue, bank details, performance, documents), and the performance page. */
import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/ui/Layout'
import { DocumentPanel } from '@/erp/documents'
import { list, rpc, type Row } from '@/erp/db'
import { RESOURCES } from '@/erp/resources'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, Loading, Panel, Status, useLoad, type FieldDef } from '@/erp/ui'
import { Period, Table, iso, yearStart } from '@/modules/sales/Analytics'
import { Bars, Card, Kpi, SERIES } from '@/modules/sales/Charts'
import { money, PurchaseTimeline, qty } from './shared'
import { useState } from 'react'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—')

function VendorExtra({ record }: { record: Row; reload: () => Promise<void> }) {
  const { company, can } = useSession()
  const state = useLoad(async () => {
    const cid = company!.id
    const [perf, pos, totals] = await Promise.all([
      can('purchase.report.read') ? rpc<Row[]>('pur_vendor_performance', { p_company: cid, p_from: yearStart(), p_to: iso(new Date()) }) : Promise.resolve([] as Row[]),
      can('purchase.po.read') ? list('purchase_orders', { company_id: cid, vendor_id: record.id }, '-created_at', 20) : Promise.resolve([] as Row[]),
      can('purchase.po.read') ? rpc<Row[]>('pur_po_totals', { p_company: cid }) : Promise.resolve([] as Row[]),
    ])
    return { p: perf.find((x) => x.vendor_id === record.id), pos, totals }
  }, [record.id, company!.id])
  const p = state.data?.p
  return (
    <>
      {state.data === undefined ? <Loading error={state.error} /> : (
        <>
          {can('purchase.report.read') ? (
            <Panel title="Performance this financial year">
              {!p ? <p className="text-sm text-silver-600">No orders or receipts with this vendor yet.</p> : (
                <dl className="grid max-w-md grid-cols-2 gap-y-1 text-sm">
                  <dt>Orders</dt><dd className="text-right">{p.orders} · {money(p.order_value)}</dd>
                  <dt>Delivered on time</dt><dd className="text-right">{pct(Number(p.on_time), Number(p.lines_received))}</dd>
                  <dt>Quality accepted</dt><dd className="text-right">{pct(Number(p.qty_accepted), Number(p.qty_received))}</dd>
                  <dt>Returns raised</dt><dd className="text-right">{p.returns}</dd>
                  <dt>Average days from order to receipt</dt><dd className="text-right">{p.avg_lead_days ?? '—'}</dd>
                </dl>
              )}
            </Panel>
          ) : null}
          {state.data.pos.length ? (
            <Panel title="Recent purchase orders">
              <ul className="divide-y divide-silver-200 text-sm">
                {state.data.pos.map((o) => <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span><Link className="font-semibold text-navy-900 underline" to={`/purchase/orders?id=${o.id}`}>{o.code}</Link> · {formatDay(o.order_date)}</span><span className="flex items-center gap-3"><Status value={o.status} />{money(state.data!.totals.find((t) => t.po_id === o.id)?.total)}</span></li>)}
              </ul>
            </Panel>
          ) : null}
        </>
      )}
      <DocumentPanel companyId={company!.id} entityType="vendor" entityId={record.id} />
      <PurchaseTimeline type="vendor" id={record.id} />
    </>
  )
}

const base = RESOURCES.find((r) => r.key === 'vendors')!
export const VENDORS: ResourceDef = {
  ...base, key: 'purchase-vendors', group: 'Purchase & Warehouse', title: 'Vendors',
  children: [
    ...(base.children ?? []),
    { title: 'Items this vendor supplies', table: 'vendor_items', parentKey: 'vendor_id', fields: [
      { key: 'item_id', label: 'Item', required: true, ref: { table: 'items', label: (r) => `${r.code} · ${r.name}` } }, text('vendor_item_code', 'Vendor’s item code'), text('lead_time_days', 'Lead time (days)', { type: 'number' }),
      text('min_order_qty', 'Minimum order quantity', { type: 'number' }), { key: 'is_preferred', label: 'Preferred vendor for this item', type: 'checkbox' }, text('notes', 'Notes'),
    ] },
    { title: 'Bank details (confidential)', table: 'vendor_bank_accounts', parentKey: 'vendor_id', need: 'vendor.bank.read', noRemove: true, fields: [
      text('account_name', 'Account holder', { required: true }), text('bank_name', 'Bank', { required: true }), text('account_no', 'Account number', { required: true }), text('ifsc', 'IFSC'), text('branch', 'Branch'),
      { key: 'is_primary', label: 'Primary account', type: 'checkbox' }, { key: 'status', label: 'Status', type: 'select', required: true, options: [['active', 'Active'], ['inactive', 'Inactive']] },
    ] },
  ],
  extra: VendorExtra,
}

/** Vendor scorecard for a period. */
export function VendorPerformancePage() {
  const { company } = useSession()
  const [range, setRange] = useState({ from: yearStart(), to: iso(new Date()) })
  const { data, error } = useLoad(async () => {
    const [rows, vendors] = await Promise.all([rpc<Row[]>('pur_vendor_performance', { p_company: company!.id, p_from: range.from, p_to: range.to }), list('vendors', {}, 'name', 5000)])
    return { rows, vendors }
  }, [company!.id, range.from, range.to])
  if (!data) return <Loading error={error} />
  const name = (id: string) => data.vendors.find((v) => v.id === id)?.name ?? '—'
  const rows = [...data.rows].sort((a, b) => Number(b.order_value) - Number(a.order_value))
  const tot = (k: string) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0)
  return (
    <>
      <PageHeader title="Vendor performance" actions={<Period from={range.from} to={range.to} set={(from, to) => setRange({ from, to })} />} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi text="Vendors with orders" value={rows.filter((r) => Number(r.orders) > 0).length} /><Kpi text="Order value" value={money(tot('order_value'))} tone={SERIES[1]} />
        <Kpi text="Delivered on time" value={pct(tot('on_time'), tot('lines_received'))} tone={SERIES[2]} /><Kpi text="Quality accepted" value={pct(tot('qty_accepted'), tot('qty_received'))} tone={SERIES[3]} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Order value by vendor"><Bars rows={rows.slice(0, 8).map((r) => [name(r.vendor_id), Number(r.order_value)] as [string, number])} /></Card>
        <Card title="Rejected quantity by vendor"><Bars rows={rows.filter((r) => Number(r.qty_rejected) > 0).slice(0, 8).map((r) => [name(r.vendor_id), Number(r.qty_rejected)] as [string, number])} colors={[SERIES[7]]} format={qty} empty="Nothing was rejected." /></Card>
      </div>
      <Table title="Vendor scorecard" columns={['Vendor', 'Orders', 'Order value', 'On time', 'Quality accepted', 'Rejected qty', 'Returns', 'Avg days to receive']}
        rows={rows.map((r) => [name(r.vendor_id), r.orders, money(r.order_value), pct(Number(r.on_time), Number(r.lines_received)), pct(Number(r.qty_accepted), Number(r.qty_received)), qty(r.qty_rejected), r.returns, r.avg_lead_days ?? '—'])} />
    </>
  )
}
