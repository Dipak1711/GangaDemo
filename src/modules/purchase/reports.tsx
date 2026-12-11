/** Procurement and inventory reports. Every figure comes from the saved records; each table can be downloaded as CSV. */
import { useState } from 'react'
import { PageHeader } from '@/components/ui/Layout'
import { list, rpc, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { formatDay, label, Loading, useLoad } from '@/erp/ui'
import { Period, Table, iso, yearStart } from '@/modules/sales/Analytics'
import { Bars, Card, Kpi, SERIES, Trend } from '@/modules/sales/Charts'
import { money, qty, useLookups } from './shared'

const MANY = 5000
const within = (v: string | null | undefined, a: string, b: string) => Boolean(v) && v!.slice(0, 10) >= a && v!.slice(0, 10) <= b
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—')
const days = (a?: string | null, b?: string | null) => (a && b ? Math.round((new Date(b).getTime() - new Date(a).getTime()) / 864e5) : null)
const group = <T extends Row>(rows: T[], key: (r: T) => string) => { const m = new Map<string, T[]>(); for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]); return m }
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })

export function ProcurementReportsPage() {
  const { company, can } = useSession()
  const lookups = useLookups()
  const [range, setRange] = useState({ from: yearStart(), to: iso(new Date()) })
  const { from, to } = range
  const { data, error } = useLoad(async () => {
    const cid = company!.id; const none = Promise.resolve([] as Row[])
    const [spend, perf, prs, pos, poLines, grns, grnLines, insp, invoices, returns, mov, summary, stockDocs, ledger] = await Promise.all([
      can('purchase.report.read') ? rpc<Row[]>('pur_spend', { p_company: cid, p_from: from, p_to: to }) : none,
      can('purchase.report.read') ? rpc<Row[]>('pur_vendor_performance', { p_company: cid, p_from: from, p_to: to }) : none,
      can('purchase.requisition.read') ? list('purchase_requisitions', { company_id: cid }, '-created_at', MANY) : none,
      can('purchase.po.read') ? list('purchase_orders', { company_id: cid }, '-created_at', MANY) : none,
      can('purchase.po.read') ? list('purchase_order_lines', { company_id: cid }, '-created_at', MANY) : none,
      can('purchase.grn.read') ? list('grns', { company_id: cid }, '-created_at', MANY) : none,
      can('purchase.grn.read') ? list('grn_lines', { company_id: cid }, '-created_at', MANY) : none,
      can('purchase.grn.read') ? list('grn_inspections', { company_id: cid }, '-created_at', MANY) : none,
      can('purchase.invoice.read') ? list('purchase_invoices', { company_id: cid }, '-created_at', MANY) : none,
      can('purchase.return.read') ? list('supplier_returns', { company_id: cid }, '-created_at', MANY) : none,
      can('inventory.read') ? rpc<Row[]>('inv_movement_summary', { p_company: cid, p_from: from, p_to: to }) : none,
      can('inventory.read') ? rpc<Row[]>('inv_stock_summary', { p_company: cid }) : none,
      can('inventory.read') ? list('stock_documents', { company_id: cid }, '-created_at', MANY) : none,
      can('inventory.read') ? list('stock_ledger', { company_id: cid }, '-created_at', MANY) : none,
    ])
    return { spend, perf, prs, pos, poLines, grns, grnLines, insp, invoices, returns, mov, summary, stockDocs, ledger }
  }, [company!.id, from, to])
  if (!data || !lookups.ready) return <><PageHeader title="Procurement reports" /><Loading error={error ?? lookups.error} /></>
  const d = data
  const v = (id: string) => lookups.name('vendor', id)
  const totalSpend = d.spend.reduce((s, r) => s + Number(r.value), 0)
  const months: string[] = []; { const x = new Date(`${from.slice(0, 7)}-01T00:00:00`); while (iso(x).slice(0, 7) <= to.slice(0, 7) && months.length < 36) { months.push(iso(x).slice(0, 7)); x.setMonth(x.getMonth() + 1) } }
  const monthly = months.map((m) => d.spend.filter((s) => String(s.month).slice(0, 7) === m).reduce((a, s) => a + Number(s.value), 0))
  const prP = d.prs.filter((r) => within(r.created_at, from, to))
  const poP = d.pos.filter((r) => within(r.order_date, from, to))
  const poValue = (id: string) => d.poLines.filter((l) => l.po_id === id).reduce((s, l) => s + Number(l.qty) * Number(l.unit_price) * (1 - Number(l.discount_percent) / 100) * (1 + Number(l.tax_percent) / 100), 0)
  const today = iso(new Date())
  const openLines = d.poLines.filter((l) => { const po = d.pos.find((p) => p.id === l.po_id); return po && ['approved', 'issued', 'partially_received'].includes(po.status) })
  const got = (lineId: string) => d.grnLines.filter((l) => l.po_line_id === lineId && d.grns.some((g) => g.id === l.grn_id && g.status === 'posted')).reduce((s, l) => s + Number(l.qty_received), 0)
  const pending = openLines.map((l) => ({ l, po: d.pos.find((p) => p.id === l.po_id)!, open: Number(l.qty) - got(l.id) })).filter((x) => x.open > 0)
  const priceRows = [...group(d.poLines.filter((l) => l.item_id && Number(l.unit_price) > 0), (l) => `${l.item_id}|${d.pos.find((p) => p.id === l.po_id)?.vendor_id}`)].map(([k, ls]) => {
    const [item, vendor] = k.split('|'); const prices = ls.map((l) => Number(l.unit_price) * (1 - Number(l.discount_percent) / 100))
    return [lookups.name('itemCode', item), v(vendor), ls.length, money(Math.min(...prices)), money(prices.reduce((a, b) => a + b, 0) / prices.length), money(Math.max(...prices)), money(prices[0])] as Array<string | number>
  })
  const insByItem = [...group(d.grnLines.filter((l) => l.item_id && l.qc_status !== 'pending' && l.qc_status !== 'not_required'), (l) => l.item_id)].map(([i, ls]) => { const r = ls.reduce((s, l) => s + Number(l.qty_received), 0), x = ls.reduce((s, l) => s + Number(l.qty_rejected), 0); return [lookups.name('itemCode', i), qty(r), qty(x), pct(x, r)] as Array<string | number> })
  const slow = d.summary.filter((s) => Number(s.available) > 0).filter((s) => !d.ledger.some((l) => l.item_id === s.item_id && ['issue_production', 'issue_other', 'transfer_out'].includes(l.kind) && l.doc_date >= iso(new Date(Date.now() - 90 * 864e5)))).map((s) => [lookups.name('itemCode', s.item_id), lookups.name('warehouse', s.warehouse_id), qty(s.available)] as Array<string | number>)
  const adjustments = d.stockDocs.filter((x) => ['adjustment', 'audit'].includes(x.doc_type) && within(x.doc_date, from, to))
  return (
    <>
      <PageHeader title="Procurement reports" actions={<Period from={from} to={to} set={(a, b) => setRange({ from: a, to: b })} />} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi text="Spend (approved orders)" value={can('purchase.report.read') ? money(totalSpend) : '—'} /><Kpi text="Requisitions raised" value={prP.length} tone={SERIES[1]} />
        <Kpi text="Orders placed" value={poP.length} tone={SERIES[2]} /><Kpi text="Orders with goods still due" value={new Set(pending.map((p) => p.po.id)).size} tone={SERIES[3]} />
      </div>
      {can('purchase.report.read') ? (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Spend by month"><Trend labels={months.map(monthName)} values={monthly} /></Card>
            <Card title="Spend by vendor"><Bars rows={[...group(d.spend, (s) => s.vendor_id)].map(([id, rs]) => [v(id), rs.reduce((a, s) => a + Number(s.value), 0)] as [string, number]).sort((a, b) => b[1] - a[1]).slice(0, 8)} /></Card>
          </div>
          <Table title="Spend by vendor and requirement type" columns={['Vendor', 'Type', 'Spend']} rows={d.spend.map((s) => [v(s.vendor_id), s.requirement_type, money(s.value)])} />
          <Table title="Vendor performance" columns={['Vendor', 'Orders', 'Order value', 'Delivered on time', 'Quality accepted', 'Returns', 'Days to receive']} rows={d.perf.map((r) => [v(r.vendor_id), r.orders, money(r.order_value), pct(Number(r.on_time), Number(r.lines_received)), pct(Number(r.qty_accepted), Number(r.qty_received)), r.returns, r.avg_lead_days ?? '—'])} />
        </>
      ) : null}
      <Table title="Requisitions by status and how long approval took" columns={['Status', 'Requisitions', 'Average days to decision']} rows={[...group(prP, (r) => r.status)].map(([s, rs]) => { const t = rs.map((r) => days(r.submitted_at, r.decided_at)).filter((x): x is number => x !== null); return [label(s), rs.length, t.length ? (t.reduce((a, b) => a + b, 0) / t.length).toFixed(1) : '—'] })} empty="No requisitions in this period." />
      <Table title="Purchase orders by status" columns={['Status', 'Orders', 'Value']} rows={[...group(poP, (r) => r.status)].map(([s, rs]) => [label(s), rs.length, money(rs.reduce((a, r) => a + poValue(r.id), 0))])} empty="No orders in this period." />
      <Table title="Deliveries still due" columns={['Order', 'Vendor', 'Item', 'Pending', 'Due', 'Days late']} rows={pending.map((p) => [p.po.code, v(p.po.vendor_id), p.l.item_id ? lookups.name('item', p.l.item_id) : p.l.description, qty(p.open), formatDay(p.l.delivery_date ?? p.po.delivery_date), (() => { const due = p.l.delivery_date ?? p.po.delivery_date; return due && due < today ? days(due, today) ?? 0 : 0 })()])} empty="Nothing is waiting for delivery." />
      <Table title="Purchase price history by item and vendor" columns={['Item', 'Vendor', 'Orders', 'Lowest', 'Average', 'Highest', 'Latest']} rows={priceRows} empty="No priced orders yet." />
      <Table title="Incoming quality by item" columns={['Item', 'Received', 'Rejected', 'Rejection rate']} rows={insByItem} empty="No inspected goods yet." />
      <Table title="Supplier returns and claims" columns={['Vendor', 'Kind', 'Status', 'Claimed', 'Credited']} rows={d.returns.filter((r) => within(r.created_at, from, to)).map((r) => [v(r.vendor_id), label(r.kind), label(r.status), money(r.claim_amount), money(r.credit_amount)])} empty="No returns or claims in this period." />
      <Table title="Supplier invoices" columns={['Status', 'Invoices', 'Value']} rows={[...group(d.invoices.filter((i) => within(i.invoice_date, from, to)), (i) => i.status)].map(([s, rs]) => [label(s), rs.length, money(rs.reduce((a, i) => a + Number(i.total_amount) * Number(i.exchange_rate), 0))])} empty="No invoices in this period." />
      <Table title="Stock movement by item" columns={['Item', 'Receipts', 'Issues', 'Returns', 'Transfers (net)', 'Adjustments']} rows={d.mov.map((m) => [lookups.name('itemCode', m.item_id), qty(m.receipts), qty(m.issues), qty(m.returns), qty(m.transfers_net), qty(m.adjustments)])} empty="No stock movement in this period." />
      <Table title="Slow-moving stock (nothing issued in 90 days)" columns={['Item', 'Warehouse', 'Quantity on hand']} rows={slow} empty="Every item in stock has moved in the last 90 days." />
      <Table title="Stock adjustments and audits" columns={['Document', 'Type', 'Warehouse', 'Date', 'Status', 'Reason']} rows={adjustments.map((a) => [a.code, label(a.doc_type), lookups.name('warehouse', a.warehouse_id), formatDay(a.doc_date), label(a.status), a.reason])} empty="None in this period." />
    </>
  )
}
