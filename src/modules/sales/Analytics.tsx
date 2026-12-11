/** Sales dashboard, targets and performance, and reports. Every figure is calculated from the saved records; nothing is estimated. */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { list, rpc, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { label, Loading, Panel, useAction, useLoad } from '@/erp/ui'
import { Bars, Card, Kpi, Ring, Segments, SERIES, Trend } from './Charts'
import { money } from './quotations'

export const MANY = 5000
export const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
export const yearStart = () => { const n = new Date(); return `${n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1}-04-01` }
const within = (value: string | null | undefined, from: string, to: string) => Boolean(value) && value!.slice(0, 10) >= from && value!.slice(0, 10) <= to
export const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—')
const LIVE_ORDER = ['confirmed', 'amending', 'in_progress', 'delivered', 'closed']

export function Period({ from, to, set }: { from: string; to: string; set: (from: string, to: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-silver-600">From</span><Input type="date" className="w-40" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && set(e.target.value, to)} />
      <span className="text-silver-600">to</span><Input type="date" className="w-40" aria-label="To" value={to} min={from} onChange={(e) => e.target.value && set(from, e.target.value)} />
    </div>
  )
}

async function loadAll(companyId: string, from: string, to: string, can: (k: string) => boolean) {
  const none = Promise.resolve([] as Row[])
  const [summary, verticals, people, customers, leads, enquiries, quotes, quoteTotals, orders, orderTotals, dealers, tenders, campaigns, cases, followups, territories] = await Promise.all([
    rpc<Row[]>('crm_sales_summary', { p_company: companyId, p_from: from, p_to: to }),
    list('departments', { company_id: companyId }, 'code').then((r) => r.filter((d) => /^B\d$/.test(d.code ?? ''))),
    rpc<Row[]>('company_users', { p_company: companyId }), list('customers', {}, 'name', MANY),
    can('crm.lead.read') ? list('leads', { company_id: companyId }, '-created_at', MANY) : none,
    can('crm.enquiry.read') ? list('enquiries', { company_id: companyId }, '-received_on', MANY) : none,
    can('crm.quotation.read') ? list('sales_quotations', { company_id: companyId }, '-created_at', MANY) : none,
    can('crm.quotation.read') ? rpc<Row[]>('crm_quote_totals', { p_company: companyId }) : none,
    can('crm.order.read') ? list('sales_orders', { company_id: companyId }, '-created_at', MANY) : none,
    can('crm.order.read') ? rpc<Row[]>('crm_order_totals', { p_company: companyId }) : none,
    can('crm.dealer.read') ? list('dealer_profiles', { company_id: companyId }, 'code', MANY) : none,
    can('crm.tender.read') ? list('tenders', { company_id: companyId }, '-created_at', MANY) : none,
    can('crm.campaign.read') ? list('marketing_campaigns', { company_id: companyId }, '-start_date', MANY) : none,
    can('crm.case.read') ? list('service_cases', { company_id: companyId }, '-opened_on', MANY) : none,
    can('crm.activity.manage') ? list('crm_activities', { company_id: companyId, system_entry: false, status: 'planned' }, 'due_at', MANY) : none,
    can('crm.dealer.read') ? list('sales_territories', { company_id: companyId }, 'name', MANY) : none,
  ])
  return { summary, verticals, people, customers, leads, enquiries, quotes, quoteTotals, orders, orderTotals, dealers, tenders, campaigns, cases, followups, territories }
}
type Data = Awaited<ReturnType<typeof loadAll>>

export const sum = (rows: Row[], key: string) => rows.reduce((s, r) => s + Number(r[key] ?? 0), 0)
export const grouped = (rows: Row[], key: string) => { const m = new Map<string, Row[]>(); for (const r of rows) { const k = r[key] ?? ''; m.set(k, [...(m.get(k) ?? []), r]) } return m }
const orderValue = (d: Data, id: string) => Number(d.orderTotals.find((t) => t.order_id === id)?.total ?? 0)
const quoteValue = (d: Data, id: string) => Number(d.quoteTotals.find((t) => t.quotation_id === id)?.total ?? 0)

function Tile({ text, value, sub }: { text: string; value: string | number; sub?: string }) {
  return <div className="rounded-lg border border-silver-200 bg-white px-4 py-3"><p className="text-xs text-silver-600">{text}</p><p className="text-xl font-bold text-navy-900">{value}</p>{sub ? <p className="text-xs text-silver-600">{sub}</p> : null}</div>
}

export function Table({ title, columns, rows, empty = 'No records in this period.' }: { title: string; columns: string[]; rows: Array<Array<string | number>>; empty?: string }) {
  const csv = () => {
    const quote = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
    const blob = new Blob([[columns, ...rows].map((r) => r.map(quote).join(',')).join('\r\n')], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    Object.assign(document.createElement('a'), { href: url, download: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv` }).click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <Panel title={title} action={rows.length ? <Button size="sm" variant="outline" icon={<Download className="h-4 w-4" />} onClick={csv}>CSV</Button> : null}>
      {rows.length === 0 ? <p className="text-sm text-silver-600">{empty}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-silver-600">{columns.map((c, i) => <th key={c} className={`py-1 ${i ? 'text-right' : ''}`}>{c}</th>)}</tr></thead>
            <tbody>{rows.map((r, n) => <tr key={n} className="border-t border-silver-200">{r.map((c, i) => <td key={i} className={`py-1.5 ${i ? 'text-right' : 'font-semibold text-navy-900'}`}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

function useSales() {
  const { company, can } = useSession()
  const [range, setRange] = useState({ from: yearStart(), to: iso(new Date()) })
  const state = useLoad(() => loadAll(company!.id, range.from, range.to, can), [company!.id, range.from, range.to])
  return { ...state, range, setRange, can }
}

const monthsOf = (from: string, to: string) => {
  const out: string[] = []
  const d = new Date(`${from.slice(0, 7)}-01T00:00:00`)
  while (iso(d).slice(0, 7) <= to.slice(0, 7) && out.length < 36) { out.push(iso(d).slice(0, 7)); d.setMonth(d.getMonth() + 1) }
  return out
}
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })

export function SalesDashboardPage() {
  const { company } = useSession()
  const { data, error, range, setRange } = useSales()
  const goals = useLoad(async () => {
    const cid = company!.id
    const [g, t, u, deps] = await Promise.all([list('mgmt_goals', { company_id: cid, status: 'approved' }), list('mgmt_targets', { company_id: cid }), list('mgmt_target_updates', { company_id: cid }, '-as_of', MANY), list('departments', { company_id: cid })])
    return { g, t, u, deps }
  }, [company!.id])
  if (!data) return <><PageHeader title="Sales Dashboard" /><Loading error={error} /></>
  const d = data
  const { from, to } = range
  const months = monthsOf(from, to)
  const bucket = (rows: Row[], dateKey: string, value: (r: Row) => number = () => 1) => months.map((m) => rows.filter((r) => String(r[dateKey] ?? '').slice(0, 7) === m).reduce((s, r) => s + value(r), 0))
  const liveOrders = d.orders.filter((o) => LIVE_ORDER.includes(o.status) && within(o.order_date, from, to))
  const enquiries = d.enquiries.filter((e) => within(e.received_on, from, to))
  const leads = d.leads.filter((l) => within(l.created_at, from, to))
  const quotes = d.quotes.filter((q) => within(q.quote_date, from, to) && q.status !== 'superseded')
  const f = {
    leads: sum(d.summary, 'leads'), converted: sum(d.summary, 'leads_converted'), enquiries: sum(d.summary, 'enquiries'), won: sum(d.summary, 'enquiries_won'),
    quotes: sum(d.summary, 'quotations'), accepted: sum(d.summary, 'quotations_accepted'), orders: sum(d.summary, 'orders'), value: sum(d.summary, 'order_value'),
  }
  const pipeline = quotes.filter((q) => ['pending_approval', 'approved', 'sent'].includes(q.status)).reduce((s, q) => s + quoteValue(d, q.id), 0)
  const orderMonths = bucket(liveOrders, 'order_date', (o) => orderValue(d, o.id))
  const countBy = (rows: Row[], key: string) => [...grouped(rows, key)].map(([k, r]) => [label(k || 'Not stated'), r.length] as [string, number]).sort((a, b) => b[1] - a[1])
  const verticals = d.verticals.map((v) => [v.name.replace(/ Sales$/, ''), sum(d.summary.filter((s) => s.vertical_id === v.id), 'order_value')] as [string, number])
  const customers = [...grouped(liveOrders, 'customer_id')].map(([id, r]) => [d.customers.find((c) => c.id === id)?.name.replace(/ \[Demo\]$/, '') ?? '—', r.reduce((s, o) => s + orderValue(d, o.id), 0)] as [string, number]).sort((a, b) => b[1] - a[1]).slice(0, 6)
  const sources = countBy(leads, 'source').slice(0, 6)
  const decided = d.tenders.filter((t) => ['won', 'lost'].includes(t.status))
  const rated = d.cases.filter((c) => c.satisfaction_rating)
  const openCases = d.cases.filter((c) => ['open', 'in_progress', 'awaiting_customer'].includes(c.status)).length
  const day = iso(new Date())
  const overdue = d.followups.filter((a) => a.due_at && a.due_at.slice(0, 10) < day).length
  const salesIds = new Set(goals.data?.deps.filter((x) => /^B[0-9]?$/.test(x.code ?? '')).map((x) => x.id))
  const targets = (goals.data?.t ?? []).flatMap((t) => {
    const g = goals.data!.g.find((x) => x.id === t.goal_id)
    const latest = goals.data!.u.find((u) => u.target_id === t.id)
    if (!g || !g.department_id || !salesIds.has(g.department_id) || !latest || !Number(t.target_value)) return []
    return [[`${t.metric}`, Math.round((Number(latest.actual) / Number(t.target_value)) * 100)] as [string, number]]
  })
  const campaigns = d.campaigns.map((c) => [c.name.replace(/ \[Demo\]$/, ''), d.leads.filter((l) => l.campaign_id === c.id).length] as [string, number]).filter(([, n]) => n)
  const attention: Array<[string, number, string]> = [
    ['Follow-ups overdue', overdue, '/sales/follow-ups'], ['Quotations to approve', d.quotes.filter((q) => q.status === 'pending_approval').length, '/sales/approvals'],
    ['Orders to approve', d.orders.filter((o) => o.status === 'pending_approval').length, '/sales/approvals'], ['Open service cases', openCases, '/sales/cases'],
  ]
  return (
    <>
      <PageHeader title="Sales Dashboard" actions={<Period from={from} to={to} set={(a, b) => setRange({ from: a, to: b })} />} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Kpi text="Order value" value={money(f.value)} sub={`${f.orders} orders`} trend={orderMonths} />
        <Kpi text="Quotation pipeline" value={money(pipeline)} sub={`${quotes.filter((q) => ['pending_approval', 'approved', 'sent'].includes(q.status)).length} open quotations`} tone={SERIES[1]} />
        <Kpi text="Enquiries" value={f.enquiries} sub={`${f.won} won`} trend={bucket(enquiries, 'received_on')} tone={SERIES[2]} />
        <Kpi text="Leads" value={f.leads} sub={`${f.converted} converted`} trend={bucket(leads, 'created_at')} tone={SERIES[4]} />
        <Kpi text="Quotations" value={f.quotes} sub={`${f.accepted} accepted`} tone={SERIES[3]} />
        <Kpi text="Follow-ups overdue" value={overdue} sub={`${openCases} open service cases`} tone={SERIES[7]} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Sales funnel"><Bars rows={[['Leads', f.leads], ['Enquiries', f.enquiries], ['Quotations', f.quotes], ['Accepted', f.accepted], ['Orders', f.orders]]} format={(n) => String(n)} /></Card>
        <Card title="Order value by month"><Trend labels={months.map(monthName)} values={orderMonths} /></Card>
        <Card title="Order value by vertical"><Bars rows={verticals} /></Card>
        <Card title="Enquiries by month"><Trend labels={months.map(monthName)} values={bucket(enquiries, 'received_on')} format={(n) => String(n)} tone={SERIES[2]} /></Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Quotations by status"><Segments rows={countBy(quotes, 'status')} /></Card>
        <Card title="Orders by status"><Segments rows={countBy(d.orders.filter((o) => within(o.order_date, from, to)), 'status')} /></Card>
        <Card title="Lead sources"><Bars rows={sources} format={(n) => String(n)} colors={[SERIES[4]]} /></Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Conversion"><div className="flex flex-col gap-4">
          <Ring share={f.leads ? f.converted / f.leads : null} text="Leads converted" sub={`${f.converted} of ${f.leads}`} />
          <Ring share={f.quotes ? f.accepted / f.quotes : null} text="Quotations accepted" sub={`${f.accepted} of ${f.quotes}`} tone={SERIES[2]} />
        </div></Card>
        <Card title="Tenders and service"><div className="flex flex-col gap-4">
          <Ring share={decided.length ? decided.filter((t) => t.status === 'won').length / decided.length : null} text="Tender win rate" sub={decided.length ? `${decided.filter((t) => t.status === 'won').length} won of ${decided.length} decided` : 'No tender decided yet'} tone={SERIES[1]} />
          <Ring share={rated.length ? rated.reduce((s, c) => s + c.satisfaction_rating, 0) / rated.length / 5 : null} text="Customer satisfaction" sub={rated.length ? `${(rated.reduce((s, c) => s + c.satisfaction_rating, 0) / rated.length).toFixed(1)} of 5, ${rated.length} rated` : 'No ratings yet'} tone={SERIES[3]} />
        </div></Card>
        <Card title="Target attainment"><Bars rows={targets} format={(n) => `${n}%`} colors={[SERIES[0]]} empty="No approved sales target with an actual yet." /></Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Top customers by order value"><Bars rows={customers} colors={[SERIES[0]]} /></Card>
        <Card title="Leads by campaign"><Bars rows={campaigns} format={(n) => String(n)} colors={[SERIES[4]]} empty="No leads linked to a campaign." /></Card>
        <Card title="Needs attention">
          <ul className="divide-y divide-silver-200 text-sm">
            {attention.map(([t, n, to]) => <li key={t} className="flex items-center justify-between py-2"><Link className="text-navy-900 underline" to={to}>{t}</Link><span className={n ? 'font-bold text-rose-700' : 'text-silver-600'}>{n}</span></li>)}
          </ul>
        </Card>
      </div>
    </>
  )
}

export function TargetsPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const [range, setRange] = useState({ from: yearStart(), to: iso(new Date()) })
  const { data, error, reload } = useLoad(async () => {
    const cid = company!.id
    const [goals, targets, updates, sources, verticals, people, summary] = await Promise.all([
      list('mgmt_goals', { company_id: cid, status: 'approved' }), list('mgmt_targets', { company_id: cid }), list('mgmt_target_updates', { company_id: cid }, '-as_of', MANY),
      list('mgmt_data_sources'), list('departments', { company_id: cid }, 'code'), rpc<Row[]>('company_users', { p_company: cid }),
      rpc<Row[]>('crm_sales_summary', { p_company: cid, p_from: range.from, p_to: range.to }),
    ])
    return { goals, targets, updates, sources, verticals, people, summary }
  }, [company!.id, range.from, range.to])
  if (!data) return <Loading error={error} />
  const salesIds = new Set(data.verticals.filter((v) => /^B[0-9]?$/.test(v.code ?? '')).map((v) => v.id))
  const rows = data.targets.flatMap((t) => {
    const g = data.goals.find((x) => x.id === t.goal_id)
    if (!g || !g.department_id || !salesIds.has(g.department_id)) return []
    const latest = data.updates.find((u) => u.target_id === t.id)
    const connected = t.source_key ? data.sources.find((s) => s.key === t.source_key)?.connected : undefined
    const attain = latest ? (t.direction === 'higher_is_better' ? (Number(t.target_value) ? (Number(latest.actual) / Number(t.target_value)) * 100 : null) : (Number(latest.actual) ? (Number(t.target_value) / Number(latest.actual)) * 100 : 100)) : null
    return [[`${g.code} ${g.title}`, data.verticals.find((v) => v.id === g.department_id)?.name ?? '—', `${t.metric} (${t.unit})`, `${t.period_start} to ${t.period_end}`, Number(t.target_value).toLocaleString('en-IN'),
      latest ? Number(latest.actual).toLocaleString('en-IN') : 'No data yet', attain === null ? '—' : `${attain.toFixed(1)}%`, t.source_key ? (connected ? 'Sales records' : 'Not connected') : 'Entered by hand']] as Array<Array<string | number>>
  })
  const byPerson = [...grouped(data.summary, 'owner_user_id')].map(([id, r]) => [data.people.find((p) => p.user_id === id)?.name ?? (id ? 'Former user' : 'Unassigned'), sum(r, 'leads'), sum(r, 'leads_converted'), sum(r, 'enquiries'), sum(r, 'quotations'), sum(r, 'orders'), money(sum(r, 'order_value'))] as Array<string | number>)
  return (
    <>
      <PageHeader title="Targets & Performance" actions={<Period from={range.from} to={range.to} set={(from, to) => setRange({ from, to })} />} />
      <Table title="Targets against achievement" columns={['Goal', 'Vertical', 'Measure', 'Period', 'Target', 'Latest actual', 'Attainment', 'Source']} rows={rows} empty="No approved sales targets yet. Set them under Management, Goals and targets, for a sales vertical." />
      <Panel>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {can('goals.update') ? <Button loading={busy} onClick={() => void run(async () => { const n = await rpc<number>('sales_sync_targets', { p_company: company!.id }); await reload(); return n }, 'Targets updated from sales records.')}>Update from sales records</Button> : null}
          <Link className="text-navy-900 underline" to="/management/goals">Set or change targets</Link>
        </div>
      </Panel>
      <Table title="Performance by person" columns={['Person', 'Leads', 'Converted', 'Enquiries', 'Quotations', 'Orders', 'Order value']} rows={byPerson} />
    </>
  )
}

export function ReportsPage() {
  const { data, error, range, setRange } = useSales()
  const { from, to } = range
  if (!data) return <><PageHeader title="Reports & Analytics" /><Loading error={error} /></>
  const d = data
  const person = (id: string) => d.people.find((p) => p.user_id === id)?.name ?? (id ? 'Former user' : 'Unassigned')
  const customer = (id: string) => d.customers.find((c) => c.id === id)?.name ?? '—'
  const vert = (id: string) => d.verticals.find((v) => v.id === id)?.name ?? '—'
  const leads = d.leads.filter((l) => within(l.created_at, from, to))
  const enquiries = d.enquiries.filter((e) => within(e.received_on, from, to))
  const quotes = d.quotes.filter((q) => within(q.quote_date, from, to) && q.status !== 'superseded')
  const orders = d.orders.filter((o) => within(o.order_date, from, to))
  const liveOrders = orders.filter((o) => LIVE_ORDER.includes(o.status))
  const byVertical = (code: string) => { const v = d.verticals.find((x) => x.code === code); const r = d.summary.filter((s) => s.vertical_id === v?.id); return [v?.name ?? code, sum(r, 'leads'), sum(r, 'enquiries'), sum(r, 'quotations'), sum(r, 'orders'), money(sum(r, 'order_value'))] as Array<string | number> }
  const lostReasons = new Map<string, number>()
  for (const r of [...leads.filter((l) => l.status === 'lost').map((l) => l.lost_reason), ...enquiries.filter((e) => e.status === 'lost').map((e) => e.lost_reason)]) lostReasons.set(r || 'Not stated', (lostReasons.get(r || 'Not stated') ?? 0) + 1)
  const customerValue = [...grouped(liveOrders, 'customer_id')].map(([id, r]) => [customer(id), r.length, r.reduce((s, o) => s + orderValue(d, o.id), 0)] as [string, number, number]).sort((a, b) => b[2] - a[2]).slice(0, 15)
  const won = d.tenders.filter((t) => t.status === 'won').length
  const lost = d.tenders.filter((t) => t.status === 'lost').length
  const rated = d.cases.filter((c) => c.satisfaction_rating)
  const overdue = d.followups.filter((a) => a.due_at && a.due_at.slice(0, 10) < iso(new Date()))
  return (
    <>
      <PageHeader title="Reports & Analytics" actions={<Period from={from} to={to} set={(f, t) => setRange({ from: f, to: t })} />} />
      <Table title="Vertical-wise sales" columns={['Vertical', 'Leads', 'Enquiries', 'Quotations', 'Orders', 'Order value']} rows={d.verticals.map((v) => byVertical(v.code))} />
      <Table title="International and domestic" columns={['Channel', 'Leads', 'Enquiries', 'Quotations', 'Orders', 'Order value']} rows={[byVertical('B1'), byVertical('B2')]} />
      <Table title="Employee-wise performance" columns={['Person', 'Leads', 'Converted', 'Enquiries', 'Quotations', 'Orders', 'Order value']}
        rows={[...grouped(d.summary, 'owner_user_id')].map(([id, r]) => [person(id), sum(r, 'leads'), sum(r, 'leads_converted'), sum(r, 'enquiries'), sum(r, 'quotations'), sum(r, 'orders'), money(sum(r, 'order_value'))])} />
      <Table title="Leads by source" columns={['Source', 'Leads', 'Converted', 'Conversion']} rows={[...grouped(leads, 'source')].map(([s, r]) => { const c = r.filter((l) => l.status === 'converted').length; return [s || 'Not stated', r.length, c, pct(c, r.length)] })} />
      <Table title="Lost reasons" columns={['Reason', 'Leads and enquiries lost']} rows={[...lostReasons].map(([r, n]) => [r, n])} />
      <Table title="Enquiries by status" columns={['Status', 'Enquiries']} rows={[...grouped(enquiries, 'status')].map(([s, r]) => [label(s), r.length])} />
      <Table title="Quotations by status" columns={['Status', 'Quotations', 'Value']} rows={[...grouped(quotes, 'status')].map(([s, r]) => [label(s), r.length, money(r.reduce((a, q) => a + quoteValue(d, q.id), 0))])} />
      <Table title="Orders by status" columns={['Status', 'Orders', 'Value']} rows={[...grouped(orders, 'status')].map(([s, r]) => [label(s), r.length, money(r.reduce((a, o) => a + orderValue(d, o.id), 0))])} />
      <Table title="Customers by order value" columns={['Customer', 'Orders', 'Order value']} rows={customerValue.map(([c, n, v]) => [c, n, money(v)])} />
      <Table title="Dealer and distributor performance" columns={['Dealer', 'Category', 'Territory', 'Status', 'Orders', 'Order value']} rows={d.dealers.map((x) => {
        const mine = liveOrders.filter((o) => o.customer_id === x.customer_id)
        return [customer(x.customer_id), x.category || '—', d.territories.find((t) => t.id === x.territory_id)?.name ?? '—', label(x.status), mine.length, money(mine.reduce((s, o) => s + orderValue(d, o.id), 0))]
      })} empty="No dealers registered." />
      <Table title="Tender pipeline" columns={['Status', 'Tenders', 'Estimated value']} rows={[...grouped(d.tenders, 'status')].map(([s, r]) => [label(s), r.length, money(sum(r, 'estimated_value'))])} empty="No tenders registered." />
      {won + lost ? <Panel title="Tender win rate"><p className="text-sm text-navy-800">{won} won, {lost} lost: {pct(won, won + lost)} of the tenders decided.</p></Panel> : null}
      <Table title="Campaigns and exhibitions" columns={['Campaign', 'Kind', 'Budget', 'Spent', 'Leads', 'Converted', 'Cost per lead']} rows={d.campaigns.map((c) => {
        const l = d.leads.filter((x) => x.campaign_id === c.id)
        return [`${c.code} ${c.name}`, c.kind === 'exhibition' ? 'Exhibition' : 'Campaign', money(Number(c.budget)), money(Number(c.actual_spend)), l.length, l.filter((x) => x.status === 'converted').length, l.length && Number(c.actual_spend) ? money(Number(c.actual_spend) / l.length) : '—']
      })} empty="No campaigns yet." />
      <Table title="Complaints, returns and service" columns={['Kind', 'Cases', 'Open', 'Resolved or closed']} rows={[...grouped(d.cases.filter((c) => within(c.opened_on, from, to)), 'kind')].map(([k, r]) => [label(k), r.length, r.filter((c) => ['open', 'in_progress', 'awaiting_customer'].includes(c.status)).length, r.filter((c) => ['resolved', 'closed'].includes(c.status)).length])} />
      {rated.length ? <Panel title="Customer satisfaction"><p className="text-sm text-navy-800">Average {(rated.reduce((s, c) => s + c.satisfaction_rating, 0) / rated.length).toFixed(1)} of 5 from {rated.length} rated cases.</p></Panel> : null}
      <Table title="Pending follow-ups by person" columns={['Person', 'Planned', 'Overdue']} rows={[...grouped(d.followups, 'assigned_user_id')].map(([id, r]) => [person(id), r.length, overdue.filter((a) => a.assigned_user_id === id).length])} empty="No pending follow-ups." />
    </>
  )
}
