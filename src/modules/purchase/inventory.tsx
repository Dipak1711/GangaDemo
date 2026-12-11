/** Inventory: stock levels, ledger, reservations, availability for sales and production orders, alerts, reorder levels, warehouses and valuation. */
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Checkbox, Input, Select } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { list, rpc, type Row } from '@/erp/db'
import { RESOURCES } from '@/erp/resources'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatWhen, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { Table } from '@/modules/sales/Analytics'
import { Bars, Card, Kpi, SERIES } from '@/modules/sales/Charts'
import { byName, money, qty, useLookups } from './shared'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })

export function StockLevelsPage() {
  const { company } = useSession()
  const lookups = useLookups()
  const [search, setSearch] = useState('')
  const [wh, setWh] = useState('')
  const [show, setShow] = useState('all')
  const [drill, setDrill] = useState('')
  const { data, error } = useLoad(async () => {
    const [rows, bal] = await Promise.all([rpc<Row[]>('inv_stock_summary', { p_company: company!.id }), list('inv_stock_balance', { company_id: company!.id }, 'item_id', 5000)])
    return { rows, bal }
  }, [company!.id])
  if (!data || !lookups.ready) return <Loading error={error ?? lookups.error} />
  const term = search.trim().toLowerCase()
  const rows = data.rows.filter((r) => (!wh || r.warehouse_id === wh) && (!term || lookups.name('itemCode', r.item_id).toLowerCase().includes(term))
    && (show === 'all' || (show === 'below' && r.below_min) || (show === 'quarantine' && Number(r.quarantine) > 0) || (show === 'rejected' && Number(r.rejected) > 0) || (show === 'reserved' && Number(r.reserved) > 0)))
    .sort((a, b) => lookups.name('item', a.item_id).localeCompare(lookups.name('item', b.item_id)))
  const itemsWithStock = [...new Set(data.rows.map((r) => r.item_id))]
  const detail = data.bal.filter((b) => b.item_id === drill)
  return (
    <>
      <PageHeader title="Stock levels" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi text="Items in stock" value={new Set(data.rows.filter((r) => Number(r.available) > 0).map((r) => r.item_id)).size} /><Kpi text="Below minimum" value={data.rows.filter((r) => r.below_min).length} tone={SERIES[7]} />
        <Kpi text="Waiting for inspection" value={data.rows.filter((r) => Number(r.quarantine) > 0).length} tone={SERIES[3]} /><Kpi text="With reservations" value={data.rows.filter((r) => Number(r.reserved) > 0).length} tone={SERIES[4]} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Input className="w-64" aria-label="Search items" placeholder="Search items…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select aria-label="Warehouse" value={wh} onChange={(e) => setWh(e.target.value)}><option value="">All warehouses</option>{(lookups.data?.warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
        <Select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}><option value="all">All stock</option><option value="below">Below minimum</option><option value="quarantine">Waiting for inspection</option><option value="rejected">Rejected</option><option value="reserved">Reserved</option></Select>
      </div>
      <Table title="Stock by item and warehouse" columns={['Item', 'Warehouse', 'Available', 'Inspection hold', 'Rejected', 'Reserved', 'Free', 'Minimum', 'Alert']}
        rows={rows.map((r) => [lookups.name('itemCode', r.item_id), lookups.name('warehouse', r.warehouse_id), qty(r.available), qty(r.quarantine), qty(r.rejected), qty(r.reserved), qty(r.free), qty(r.min_qty), r.below_min ? 'Below minimum' : Number(r.free) < 0 ? 'Over-reserved' : ''])} />
      <Panel title="Bin and batch detail">
        <Select aria-label="Item" value={drill} onChange={(e) => setDrill(e.target.value)}><option value="">Choose an item…</option>{itemsWithStock.map((i) => <option key={i} value={i}>{lookups.name('itemCode', i)}</option>)}</Select>
        {drill ? (
          <table className="mt-3 w-full text-sm">
            <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Warehouse</th><th>Bin</th><th>Stock</th><th>Batch</th><th className="text-right">Quantity</th></tr></thead>
            <tbody>{detail.map((b, i) => <tr key={i} className="border-t border-silver-200"><td className="py-1">{lookups.name('warehouse', b.warehouse_id)}</td><td>{b.location_id ? lookups.name('bin', b.location_id) : '—'}</td><td>{label(b.bucket)}</td><td>{b.batch_no || '—'}</td><td className="text-right">{qty(b.qty)}</td></tr>)}</tbody>
          </table>
        ) : null}
      </Panel>
    </>
  )
}

export function LedgerPage() {
  const { company } = useSession()
  const lookups = useLookups()
  const [item, setItem] = useState('')
  const [wh, setWh] = useState('')
  const [kind, setKind] = useState('')
  const { data, error } = useLoad(() => list('stock_ledger', { company_id: company!.id, ...(item ? { item_id: item } : {}), ...(wh ? { warehouse_id: wh } : {}), ...(kind ? { kind } : {}) }, '-created_at', 1000), [company!.id, item, wh, kind])
  const kinds = ['opening', 'grn_receipt', 'qc_release', 'qc_reject', 'issue_production', 'return_production', 'issue_other', 'return_other', 'production_receipt', 'transfer_out', 'transfer_in', 'adjustment', 'audit_adjustment', 'supplier_return', 'rejected_disposal']
  return (
    <>
      <PageHeader title="Stock ledger" />
      <div className="flex flex-wrap items-center gap-3">
        <Select aria-label="Item" value={item} onChange={(e) => setItem(e.target.value)}><option value="">All items</option>{(lookups.data?.items ?? []).map((i) => <option key={i.id} value={i.id}>{i.code} · {i.name}</option>)}</Select>
        <Select aria-label="Warehouse" value={wh} onChange={(e) => setWh(e.target.value)}><option value="">All warehouses</option>{(lookups.data?.warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
        <Select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All movements</option>{kinds.map((k) => <option key={k} value={k}>{label(k)}</option>)}</Select>
      </div>
      {data === undefined ? <Loading error={error} /> : (
        <Table title="Movements (latest 1000, every change of stock)" columns={['When', 'Item', 'Warehouse', 'Stock', 'Movement', 'Change', 'Batch', 'Note']}
          rows={data.map((l) => [formatWhen(l.created_at), lookups.name('itemCode', l.item_id), lookups.name('warehouse', l.warehouse_id), label(l.bucket), label(l.kind), `${Number(l.qty_delta) > 0 ? '+' : ''}${qty(l.qty_delta)}`, l.batch_no || '—', l.note || '—'])} />
      )}
    </>
  )
}

export function ReservationsPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const lookups = useLookups()
  const [f, setF] = useState<Row>({ item: '', qty: '', warehouse: '', purpose: 'other', note: '' })
  const [done, setDone] = useState(false)
  const { data, error, reload } = useLoad(() => list('stock_reservations', { company_id: company!.id }, '-created_at', 500), [company!.id])
  const manage = can('inventory.manage')
  const rows = (data ?? []).filter((r) => done || r.status === 'active')
  return (
    <>
      <PageHeader title="Reservations" />
      {manage ? (
        <Panel title="Reserve stock">
          <div className="flex flex-wrap items-end gap-2">
            <Select aria-label="Item" value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })}><option value="">Item…</option>{(lookups.data?.items ?? []).map((i) => <option key={i.id} value={i.id}>{i.code} · {i.name}</option>)}</Select>
            <Select aria-label="Warehouse" value={f.warehouse} onChange={(e) => setF({ ...f, warehouse: e.target.value })}><option value="">Any warehouse</option>{(lookups.data?.warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
            <Input className="w-28" type="number" min="0" placeholder="Quantity" aria-label="Quantity" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} />
            <Select aria-label="Purpose" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}><option value="other">Other</option><option value="sales">Sales</option><option value="production">Production</option></Select>
            <Input className="w-56" placeholder="Note" aria-label="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
            <Button loading={busy} disabled={!f.item || !Number(f.qty)} onClick={() => void run(async () => { await rpc('inv_reserve', { p_item: f.item, p_qty: Number(f.qty), p_warehouse: f.warehouse || null, p_company: company!.id, p_purpose: f.purpose, p_note: f.note }); setF({ item: '', qty: '', warehouse: '', purpose: 'other', note: '' }); await reload() }, 'Reserved.')}>Reserve</Button>
          </div>
        </Panel>
      ) : null}
      <div className="flex items-center gap-3"><Checkbox label="Show released and used reservations" checked={done} onChange={(e) => setDone(e.target.checked)} /></div>
      <Panel>
        {data === undefined ? <Loading error={error} /> : rows.length === 0 ? <p className="text-sm text-silver-600">No reservations.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Item</th><th>Warehouse</th><th>Purpose</th><th className="text-right">Reserved</th><th className="text-right">Used</th><th className="pl-6">Status</th><th className="pl-4">Note</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-silver-200">
                  <td className="py-1.5 font-semibold text-navy-900">{lookups.name('itemCode', r.item_id)}</td><td>{r.warehouse_id ? lookups.name('warehouse', r.warehouse_id) : 'Any'}</td><td>{label(r.purpose)}</td><td className="text-right">{qty(r.qty)}</td><td className="text-right">{qty(r.consumed_qty)}</td><td className="pl-6"><Status value={r.status} /></td><td className="pl-4">{r.note || '—'}</td>
                  <td className="text-right">{manage && r.status === 'active' ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => { await rpc('inv_release', { p_id: r.id, p_note: '' }); await reload() }, 'Released.')}>Release</Button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  )
}

/** B and C integration: can the stock cover a sales order or a production order, and if not, ask for the material. */
export function AvailabilityPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const navigate = useNavigate()
  const lookups = useLookups()
  const [so, setSo] = useState('')
  const [po, setPo] = useState('')
  const orders = useLoad(async () => {
    const [sales, prod] = await Promise.all([
      can('crm.order.read') ? list('sales_orders', { company_id: company!.id }, '-created_at', 300) : Promise.resolve([] as Row[]),
      can('prod.read') ? list('prod_orders', { company_id: company!.id }, '-created_at', 300) : Promise.resolve([] as Row[]),
    ])
    return { sales: sales.filter((o) => ['confirmed', 'in_progress', 'amending'].includes(o.status)), prod: prod.filter((o) => ['draft', 'released', 'in_progress'].includes(o.status)) }
  }, [company!.id])
  const sales = useLoad(() => (so ? rpc<Row[]>('inv_order_availability', { p_sales_order: so }) : Promise.resolve([] as Row[])), [so])
  const prod = useLoad(async () => {
    if (!po) return [] as Row[]
    const [comps, moves, summary] = await Promise.all([list('prod_order_components', { order_id: po }), list('prod_material_movements', { order_id: po }), rpc<Row[]>('inv_item_availability', { p_company: company!.id })])
    return comps.map((c) => {
      const issued = moves.filter((m) => m.item_id === c.item_id && m.kind === 'issue').reduce((s, m) => s + Number(m.qty), 0) - moves.filter((m) => m.item_id === c.item_id && m.kind === 'return').reduce((s, m) => s + Number(m.qty), 0)
      const a = summary.find((x) => x.item_id === c.item_id)
      const need = Math.max(Number(c.required_qty) - issued, 0)
      return { item_id: c.item_id, required: Number(c.required_qty), issued, need, free: Number(a?.free ?? 0), short: Math.max(need - Number(a?.free ?? 0), 0) }
    })
  }, [po])
  const fmt = (n: unknown) => qty(n as number)
  return (
    <>
      <PageHeader title="Material availability" />
      <Panel title="Sales order: can we deliver from stock?">
        {orders.data === undefined ? <Loading error={orders.error} /> : !can('crm.order.read') ? <p className="text-sm text-silver-600">You need access to sales orders for this check.</p> : (
          <>
            <Select aria-label="Sales order" value={so} onChange={(e) => setSo(e.target.value)}><option value="">Choose a sales order…</option>{orders.data.sales.map((o) => <option key={o.id} value={o.id}>{o.code} · {o.customer_po_no || 'no PO'}</option>)}</Select>
            {so && sales.data ? (
              <>
                <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Product</th><th className="text-right">Ordered</th><th className="text-right">In stock</th><th className="text-right">Reserved</th><th className="text-right">Free</th><th className="text-right">Short</th></tr></thead>
                  <tbody>{sales.data.map((r) => <tr key={r.item_id} className="border-t border-silver-200"><td className="py-1">{lookups.name('itemCode', r.item_id)}</td><td className="text-right">{fmt(r.ordered)}</td><td className="text-right">{fmt(r.available)}</td><td className="text-right">{fmt(r.reserved)}</td><td className="text-right">{fmt(r.free)}</td><td className={`text-right ${Number(r.shortfall) > 0 ? 'font-bold text-rose-700' : 'text-emerald-700'}`}>{Number(r.shortfall) > 0 ? fmt(r.shortfall) : 'Covered'}</td></tr>)}</tbody></table>
                {sales.data.some((r) => Number(r.shortfall) > 0) && can('purchase.requisition.manage') ? <div className="mt-3"><Button loading={busy} onClick={() => void run(async () => { const id = await rpc<string>('pur_requisition_from_sales_order', { p_order: so }); navigate(`/purchase/requisitions?id=${id}`) }, 'Requisition created for the shortfall.')}>Raise a requisition for the shortfall</Button></div> : null}
              </>
            ) : null}
          </>
        )}
      </Panel>
      <Panel title="Production order: material need against stock">
        {orders.data === undefined ? <Loading error={orders.error} /> : !can('prod.read') ? <p className="text-sm text-silver-600">You need access to production orders for this check.</p> : (
          <>
            <Select aria-label="Production order" value={po} onChange={(e) => setPo(e.target.value)}><option value="">Choose a production order…</option>{orders.data.prod.map((o) => <option key={o.id} value={o.id}>{o.code} · {lookups.name('item', o.item_id)} × {o.qty}</option>)}</Select>
            {po && prod.data ? (
              <>
                <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Material</th><th className="text-right">Required</th><th className="text-right">Issued</th><th className="text-right">Still needed</th><th className="text-right">Free stock</th><th className="text-right">Short</th></tr></thead>
                  <tbody>{prod.data.map((r) => <tr key={r.item_id} className="border-t border-silver-200"><td className="py-1">{lookups.name('itemCode', r.item_id)}</td><td className="text-right">{fmt(r.required)}</td><td className="text-right">{fmt(r.issued)}</td><td className="text-right">{fmt(r.need)}</td><td className="text-right">{fmt(r.free)}</td><td className={`text-right ${r.short > 0 ? 'font-bold text-rose-700' : 'text-emerald-700'}`}>{r.short > 0 ? fmt(r.short) : 'Covered'}</td></tr>)}</tbody></table>
                <div className="mt-3 flex flex-wrap gap-2">
                  {can('inventory.manage') ? <Button variant="outline" loading={busy} onClick={() => void run(async () => { await rpc('inv_reserve_for_order', { p_order: po }); await prod.reload() }, 'Free stock reserved for this order.')}>Reserve the stock that is free</Button> : null}
                  {prod.data.some((r) => r.short > 0) && can('purchase.requisition.manage') ? <Button loading={busy} onClick={() => void run(async () => { const id = await rpc<string>('pur_requisition_from_order', { p_order: po }); navigate(`/purchase/requisitions?id=${id}`) }, 'Requisition created for the shortage.')}>Raise a requisition for the shortage</Button> : null}
                </div>
              </>
            ) : null}
          </>
        )}
      </Panel>
    </>
  )
}

export function AlertsPage() {
  const { company } = useSession()
  const lookups = useLookups()
  const { data, error } = useLoad(async () => {
    const [items, problems, summary] = await Promise.all([rpc<Row[]>('inv_item_availability', { p_company: company!.id }), rpc<Row[]>('inv_reconcile', { p_company: company!.id }), rpc<Row[]>('inv_stock_summary', { p_company: company!.id })])
    return { items, problems, summary }
  }, [company!.id])
  if (!data || !lookups.ready) return <Loading error={error ?? lookups.error} />
  const low = data.items.filter((a) => Number(a.min_qty) > 0 && Number(a.free) < Number(a.min_qty))
  const hold = data.summary.filter((s) => Number(s.quarantine) > 0)
  const bad = data.summary.filter((s) => Number(s.rejected) > 0)
  const over = data.summary.filter((s) => Number(s.free) < 0)
  return (
    <>
      <PageHeader title="Stock alerts" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi text="Below minimum" value={low.length} tone={SERIES[7]} /><Kpi text="Negative or unlinked stock" value={data.problems.length} tone={SERIES[1]} /><Kpi text="Waiting for inspection" value={hold.length} tone={SERIES[3]} /><Kpi text="Rejected stock to clear" value={bad.length} tone={SERIES[4]} />
      </div>
      <Table title="Items below their minimum" columns={['Item', 'Available', 'Reserved', 'Free', 'Minimum', 'On order']} rows={low.map((a) => [lookups.name('itemCode', a.item_id), qty(a.available), qty(a.reserved), qty(a.free), qty(a.min_qty), qty(a.on_order)])} empty="Every item with a minimum level is above it." />
      <Panel><p className="text-sm text-navy-800">To order these, open <Link className="font-semibold underline" to="/purchase/planning">Purchase planning</Link>.</p></Panel>
      <Table title="Problems in the stock ledger" columns={['Problem', 'Item', 'Warehouse', 'Quantity']} rows={data.problems.map((p) => [label(p.problem), lookups.name('itemCode', p.item_id), lookups.name('warehouse', p.warehouse_id), qty(p.detail)])} empty="No negative balances and no entries without a source." />
      <Table title="Over-reserved (reserved more than is available)" columns={['Item', 'Warehouse', 'Available', 'Reserved']} rows={over.map((s) => [lookups.name('itemCode', s.item_id), lookups.name('warehouse', s.warehouse_id), qty(s.available), qty(s.reserved)])} empty="Nothing is over-reserved." />
      <Table title="Goods waiting for inspection" columns={['Item', 'Warehouse', 'Quantity']} rows={hold.map((s) => [lookups.name('itemCode', s.item_id), lookups.name('warehouse', s.warehouse_id), qty(s.quarantine)])} empty="Nothing is waiting." />
      <Table title="Rejected stock still in the warehouse" columns={['Item', 'Warehouse', 'Quantity']} rows={bad.map((s) => [lookups.name('itemCode', s.item_id), lookups.name('warehouse', s.warehouse_id), qty(s.rejected)])} empty="No rejected stock." />
    </>
  )
}

export const REORDER_LEVELS: ResourceDef = {
  key: 'inventory-levels', table: 'item_stock_settings', title: 'Reorder levels', singular: 'Reorder level', icon: SlidersHorizontal, group: 'Purchase & Warehouse', order: 'created_at', companyOwned: true,
  view: 'inventory.read', create: 'inventory.manage', edit: 'inventory.manage',
  columns: [
    { key: 'item_id', label: 'Item', render: (r, n) => n('item_id', r.item_id) }, { key: 'warehouse_id', label: 'Warehouse', render: (r, n) => (r.warehouse_id ? n('warehouse_id', r.warehouse_id) : 'All') },
    { key: 'min_qty', label: 'Minimum', render: (r) => qty(r.min_qty) }, { key: 'reorder_qty', label: 'Reorder quantity', render: (r) => qty(r.reorder_qty) }, { key: 'max_qty', label: 'Maximum', render: (r) => (r.max_qty === null ? '—' : qty(r.max_qty)) },
  ],
  fields: [
    { key: 'item_id', label: 'Item', required: true, readOnlyOnEdit: true, ref: { table: 'items', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
    { key: 'warehouse_id', label: 'Warehouse (blank for the whole company)', readOnlyOnEdit: true, ref: { table: 'warehouses', companyOnly: true, label: byName } },
    text('min_qty', 'Minimum stock', { type: 'number', required: true }), text('reorder_qty', 'Reorder quantity', { type: 'number', required: true }), text('max_qty', 'Maximum stock', { type: 'number' }), text('lead_time_days', 'Lead time (days)', { type: 'number' }),
    { key: 'preferred_vendor_id', label: 'Preferred vendor', ref: { table: 'vendors', label: (r) => r.name, where: (r) => r.status === 'active' } },
  ],
  defaults: { min_qty: 0, reorder_qty: 0 },
}

const wbase = RESOURCES.find((r) => r.key === 'warehouses')!
export const WAREHOUSES: ResourceDef = { ...wbase, key: 'inventory-warehouses', group: 'Purchase & Warehouse' }

export function ValuationPage() {
  const { company } = useSession()
  const lookups = useLookups()
  const { data, error } = useLoad(() => rpc<Row[]>('inv_valuation', { p_company: company!.id }), [company!.id])
  if (!data || !lookups.ready) return <Loading error={error ?? lookups.error} />
  const total = data.reduce((s, r) => s + Number(r.value ?? 0), 0)
  const byItem = new Map<string, number>()
  for (const r of data) byItem.set(r.item_id, (byItem.get(r.item_id) ?? 0) + Number(r.value ?? 0))
  const byWh = new Map<string, number>()
  for (const r of data) byWh.set(r.warehouse_id, (byWh.get(r.warehouse_id) ?? 0) + Number(r.value ?? 0))
  const unpriced = data.filter((r) => r.avg_cost === null).length
  return (
    <>
      <PageHeader title="Stock valuation" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Kpi text="Stock value (weighted average cost)" value={money(total)} /><Kpi text="Items valued" value={data.length - unpriced} tone={SERIES[2]} /><Kpi text="Items with no cost on record" value={unpriced} tone={SERIES[3]} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Value by item"><Bars rows={[...byItem].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([i, v]) => [lookups.name('item', i), v] as [string, number])} /></Card>
        <Card title="Value by warehouse"><Bars rows={[...byWh].sort((a, b) => b[1] - a[1]).map(([w, v]) => [lookups.name('warehouse', w), v] as [string, number])} colors={[SERIES[1]]} /></Card>
      </div>
      <Table title="Valuation" columns={['Item', 'Warehouse', 'Quantity', 'Average cost', 'Value']} rows={data.map((r) => [lookups.name('itemCode', r.item_id), lookups.name('warehouse', r.warehouse_id), qty(r.qty), r.avg_cost === null ? 'No cost' : money(r.avg_cost), r.value === null ? '—' : money(r.value)])} empty="No stock, or you do not hold the valuation right." />
    </>
  )
}
