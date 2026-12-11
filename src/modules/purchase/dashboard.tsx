/** The purchase and warehouse dashboard: what needs attention, spend, order and stock position. */
import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/ui/Layout'
import { list, rpc, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { formatDay, label, Loading, Panel, Status, useLoad } from '@/erp/ui'
import { Bars, Card, Kpi, Ring, Segments, SERIES, Trend } from '@/modules/sales/Charts'
import { isoDay, money, qty, useLookups } from './shared'

const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })

export function PurchaseDashboardPage() {
  const { company, can } = useSession()
  const lookups = useLookups()
  const { data, error } = useLoad(async () => {
    const cid = company!.id
    const to = isoDay(); const fromD = new Date(); fromD.setMonth(fromD.getMonth() - 11); fromD.setDate(1)
    const none = Promise.resolve([] as Row[])
    const [d, spend, pos, prs, grns, avail, perf] = await Promise.all([
      rpc<Record<string, number>>('pur_dashboard', { p_company: cid }),
      can('purchase.report.read') ? rpc<Row[]>('pur_spend', { p_company: cid, p_from: isoDay(fromD), p_to: to }) : none,
      can('purchase.po.read') ? list('purchase_orders', { company_id: cid }, '-created_at', 1000) : none,
      can('purchase.requisition.read') ? list('purchase_requisitions', { company_id: cid }, '-created_at', 1000) : none,
      can('purchase.grn.read') ? list('grns', { company_id: cid }, '-created_at', 8) : none,
      can('inventory.read') ? rpc<Row[]>('inv_item_availability', { p_company: cid }) : none,
      can('purchase.report.read') ? rpc<Row[]>('pur_vendor_performance', { p_company: cid, p_from: isoDay(fromD), p_to: to }) : none,
    ])
    return { d, spend, pos, prs, grns, avail, perf, from: fromD }
  }, [company!.id])
  if (!data || !lookups.ready) return <><PageHeader title="Purchase dashboard" /><Loading error={error ?? lookups.error} /></>
  const { d } = data
  const months: string[] = []
  for (let i = 0; i < 12; i++) { const x = new Date(data.from); x.setMonth(x.getMonth() + i); months.push(isoDay(x).slice(0, 7)) }
  const byMonth = months.map((m) => data.spend.filter((s) => String(s.month).slice(0, 7) === m).reduce((a, s) => a + Number(s.value), 0))
  const byVendor = new Map<string, number>(); for (const s of data.spend) byVendor.set(s.vendor_id, (byVendor.get(s.vendor_id) ?? 0) + Number(s.value))
  const byType = new Map<string, number>(); for (const s of data.spend) byType.set(s.requirement_type, (byType.get(s.requirement_type) ?? 0) + Number(s.value))
  const count = (rows: Row[]) => { const m = new Map<string, number>(); for (const r of rows) m.set(r.status, (m.get(r.status) ?? 0) + 1); return [...m].map(([k, v]) => [label(k), v] as [string, number]) }
  const low = data.avail.filter((a) => Number(a.min_qty) > 0 && Number(a.free) < Number(a.min_qty)).slice(0, 6)
  const ontime = data.perf.reduce((s, r) => s + Number(r.on_time), 0), lines = data.perf.reduce((s, r) => s + Number(r.lines_received), 0)
  const acc = data.perf.reduce((s, r) => s + Number(r.qty_accepted), 0), got = data.perf.reduce((s, r) => s + Number(r.qty_received), 0)
  const items: Array<[string, number, string, string]> = [
    ['Requisitions to approve', d.requisitions_pending, '/purchase/approvals', 'purchase.requisition.approve'], ['Purchase orders to approve', d.pos_pending, '/purchase/approvals', 'purchase.po.approve'],
    ['Approved requisitions to source', d.requisitions_to_order, '/purchase/requisitions', 'purchase.requisition.read'], ['RFQs awaiting quotations', d.rfqs_open, '/purchase/rfqs', 'purchase.rfq.read'],
    ['Orders overdue for delivery', d.pos_overdue, '/purchase/orders', 'purchase.po.read'], ['Shipments late', d.shipments_late, '/purchase/shipments', 'purchase.grn.read'],
    ['Goods waiting for inspection', d.inspections_pending, '/purchase/inspections', 'purchase.grn.read'], ['Invoices to match', d.invoices_to_match, '/purchase/invoices', 'purchase.invoice.read'],
    ['Invoices that do not match', d.invoices_mismatch, '/purchase/invoices', 'purchase.invoice.read'], ['Supplier returns open', d.returns_open, '/purchase/returns', 'purchase.return.read'],
    ['Items below minimum', d.below_min, '/inventory/alerts', 'inventory.read'], ['Stock audits to approve', d.audits_pending, '/purchase/approvals', 'inventory.approve'],
  ]
  return (
    <>
      <PageHeader title="Purchase dashboard" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi text="Open orders" value={d.pos_open} sub={`${d.pos_overdue} overdue`} tone={SERIES[0]} /><Kpi text="Goods in transit" value={d.shipments_in_transit} sub={`${d.shipments_late} late`} tone={SERIES[1]} />
        <Kpi text="Below minimum stock" value={d.below_min} tone={SERIES[7]} /><Kpi text="Spend, last 12 months" value={can('purchase.report.read') ? money(byMonth.reduce((a, b) => a + b, 0)) : '—'} tone={SERIES[2]} />
      </div>
      <Panel title="Needs attention">
        <ul className="grid gap-x-6 text-sm md:grid-cols-2">
          {items.filter(([, , , perm]) => can(perm)).map(([t, n, to]) => <li key={t} className="flex items-center justify-between border-b border-silver-200 py-2"><Link className="text-navy-900 underline" to={to}>{t}</Link><span className={n ? 'font-bold text-rose-700' : 'text-silver-600'}>{n}</span></li>)}
        </ul>
      </Panel>
      {can('purchase.report.read') ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Spend by month"><Trend labels={months.map(monthName)} values={byMonth} /></Card>
          <Card title="Spend by vendor"><Bars rows={[...byVendor].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([v, n]) => [lookups.name('vendor', v), n] as [string, number])} /></Card>
          <Card title="Spend by type of requirement"><Bars rows={[...byType].sort((a, b) => b[1] - a[1]).slice(0, 7)} colors={[SERIES[1]]} /></Card>
          <Card title="Supplier performance"><div className="flex flex-col gap-4"><Ring share={lines ? ontime / lines : null} text="Delivered on time" sub={`${ontime} of ${lines} lines`} tone={SERIES[2]} /><Ring share={got ? acc / got : null} text="Quality accepted" sub={`${qty(acc)} of ${qty(got)}`} tone={SERIES[0]} /></div></Card>
        </div>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-3">
        {can('purchase.requisition.read') ? <Card title="Requisitions by status"><Segments rows={count(data.prs)} /></Card> : null}
        {can('purchase.po.read') ? <Card title="Purchase orders by status"><Segments rows={count(data.pos)} /></Card> : null}
        {can('inventory.read') ? (
          <Card title="Lowest stock against minimum">
            {low.length === 0 ? <p className="text-sm text-silver-600">Everything with a minimum is above it.</p> : <Bars rows={low.map((a) => [lookups.name('item', a.item_id), Math.max(Number(a.free), 0)] as [string, number])} format={qty} colors={[SERIES[7]]} />}
          </Card>
        ) : null}
      </div>
      {can('purchase.grn.read') && data.grns.length ? (
        <Panel title="Recent goods receipts">
          <ul className="divide-y divide-silver-200 text-sm">{data.grns.map((g) => <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span><Link className="font-semibold text-navy-900 underline" to={`/purchase/grns?id=${g.id}`}>{g.code}</Link> · {lookups.name('vendor', g.vendor_id)} · {formatDay(g.received_on)}</span><Status value={g.status} /></li>)}</ul>
        </Panel>
      ) : null}
    </>
  )
}
