/** One sales vertical at a glance (International, Domestic, Government), and the central overview of all of them. Real rows only. */
import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/ui/Layout'
import { list, rpc, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { formatDay, Loading, Panel, Status, useLoad } from '@/erp/ui'
import { money } from './quotations'

const OPEN_LEAD = ['new', 'contacted', 'qualified']
const OPEN_ENQUIRY = ['new', 'in_review', 'quoted']
const OPEN_QUOTE = ['draft', 'pending_approval', 'approved', 'sent']
const live = (r: Row) => r.status !== 'cancelled'

async function load(companyId: string, can: (k: string) => boolean) {
  const none = Promise.resolve([] as Row[])
  const [verticals, accounts, leads, enquiries, quotes, orders, orderTotals, customers, tenders, dealers] = await Promise.all([
    list('departments', { company_id: companyId }, 'code').then((r) => r.filter((d) => /^B\d$/.test(d.code ?? ''))),
    list('customer_accounts', { company_id: companyId }),
    can('crm.lead.read') ? list('leads', { company_id: companyId }) : none,
    can('crm.enquiry.read') ? list('enquiries', { company_id: companyId }, '-received_on') : none,
    can('crm.quotation.read') ? list('sales_quotations', { company_id: companyId }, '-created_at') : none,
    can('crm.order.read') ? list('sales_orders', { company_id: companyId }, '-created_at') : none,
    can('crm.order.read') ? rpc<Row[]>('crm_order_totals', { p_company: companyId }) : none,
    list('customers'),
    can('crm.tender.read') ? list('tenders', { company_id: companyId }) : none,
    can('crm.dealer.read') ? list('dealer_profiles', { company_id: companyId }) : none,
  ])
  return { verticals, accounts, leads, enquiries, quotes, orders, orderTotals, customers, tenders, dealers }
}
type Data = Awaited<ReturnType<typeof load>>

function figures(d: Data, verticalId: string) {
  const orders = d.orders.filter((o) => o.vertical_id === verticalId && live(o))
  return {
    customers: d.accounts.filter((a) => a.vertical_id === verticalId && a.status === 'active').length,
    leads: d.leads.filter((l) => l.vertical_id === verticalId && OPEN_LEAD.includes(l.status)).length,
    enquiries: d.enquiries.filter((e) => e.vertical_id === verticalId && OPEN_ENQUIRY.includes(e.status)).length,
    quotes: d.quotes.filter((q) => q.vertical_id === verticalId && OPEN_QUOTE.includes(q.status)).length,
    orders: orders.length,
    value: orders.reduce((s, o) => s + Number(d.orderTotals.find((t) => t.order_id === o.id)?.total ?? 0), 0),
  }
}

function Tile({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-lg border border-silver-200 bg-white px-4 py-3"><p className="text-xs text-silver-600">{label}</p><p className="text-xl font-bold text-navy-900">{value}</p></div>
}

function Recent({ title, rows, to, empty }: { title: string; rows: Array<{ id: string; text: string; sub: string; status: string }>; to: string; empty: string }) {
  return (
    <Panel title={title}>
      {rows.length === 0 ? <p className="text-sm text-silver-600">{empty}</p> : (
        <ul className="divide-y divide-silver-200 text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><Link className="font-semibold text-navy-900 underline" to={`${to}?id=${r.id}`}>{r.text}</Link><span className="text-silver-600"> · {r.sub}</span></span>
              <Status value={r.status} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/** A vertical's own view: the shared records filtered to it. */
export function ChannelPage({ code, title }: { code: string; title: string }) {
  const { company, can } = useSession()
  const companyId = company!.id
  const { data, error } = useLoad(() => load(companyId, can), [companyId])
  if (!data) return <Loading error={error} />
  const vertical = data.verticals.find((v) => v.code === code)
  if (!vertical) return <><PageHeader title={title} /><p className="text-sm text-silver-600">This company has no {title} vertical yet.</p></>
  const f = figures(data, vertical.id)
  const who = (id: string) => data.customers.find((c) => c.id === id)?.name ?? '—'
  const mine = (rows: Row[]) => rows.filter((r) => r.vertical_id === vertical.id).slice(0, 6)
  return (
    <>
      <PageHeader title={title} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Tile label="Customers" value={f.customers} /><Tile label="Open leads" value={f.leads} /><Tile label="Open enquiries" value={f.enquiries} />
        <Tile label="Open quotations" value={f.quotes} /><Tile label={`Orders · ${money(f.value)}`} value={f.orders} />
      </div>
      <Recent title="Latest enquiries" to="/sales/enquiries" empty="No enquiries yet." rows={mine(data.enquiries).map((e) => ({ id: e.id, text: e.code, sub: `${who(e.customer_id)} · ${formatDay(e.received_on)}`, status: e.status }))} />
      <Recent title="Latest quotations" to="/sales/quotations" empty="No quotations yet." rows={mine(data.quotes).map((q) => ({ id: q.id, text: q.code, sub: who(q.customer_id), status: q.status }))} />
      <Recent title="Latest orders" to="/sales/orders" empty="No orders yet." rows={mine(data.orders).map((o) => ({ id: o.id, text: o.code, sub: who(o.customer_id), status: o.status }))} />
    </>
  )
}

/** Central Sales Operations: all verticals side by side, and what needs attention across them. */
export function CentralOpsPage() {
  const { company, can } = useSession()
  const companyId = company!.id
  const { data, error } = useLoad(async () => ({ ...(await load(companyId, can)), followups: can('crm.activity.manage') ? await list('crm_activities', { company_id: companyId, system_entry: false, status: 'planned' }, 'due_at', 500) : [] as Row[] }), [companyId])
  if (!data) return <Loading error={error} />
  const day = new Date().toISOString().slice(0, 10)
  const soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)
  const attention: Array<[string, number, string]> = [
    ['Enquiries past their respond-by date', data.enquiries.filter((e) => OPEN_ENQUIRY.slice(0, 2).includes(e.status) && e.respond_by && e.respond_by < day).length, '/sales/enquiries'],
    ['Quotations waiting for approval', data.quotes.filter((q) => q.status === 'pending_approval').length, '/sales/approvals'],
    ['Orders waiting for approval', data.orders.filter((o) => o.status === 'pending_approval').length, '/sales/approvals'],
    ['Follow-ups overdue', data.followups.filter((a) => a.due_at && a.due_at.slice(0, 10) < day).length, '/sales/follow-ups'],
    ['Tenders due within 7 days', data.tenders.filter((t) => ['identified', 'registered', 'preparing', 'pending_approval', 'approved'].includes(t.status) && t.submission_deadline && t.submission_deadline >= day && t.submission_deadline <= soon).length, '/sales/tenders'],
    ['Dealer applications to review', data.dealers.filter((d) => ['applied', 'under_review'].includes(d.status)).length, '/sales/dealers'],
  ]
  return (
    <>
      <PageHeader title="Central Sales Operations" />
      <Panel title="Verticals">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Vertical</th><th className="text-right">Customers</th><th className="text-right">Open leads</th><th className="text-right">Open enquiries</th><th className="text-right">Open quotations</th><th className="text-right">Orders</th><th className="text-right">Order value</th></tr></thead>
            <tbody>
              {data.verticals.map((v) => { const f = figures(data, v.id); return (
                <tr key={v.id} className="border-t border-silver-200"><td className="py-1.5 font-semibold text-navy-900">{v.name}</td><td className="text-right">{f.customers}</td><td className="text-right">{f.leads}</td><td className="text-right">{f.enquiries}</td><td className="text-right">{f.quotes}</td><td className="text-right">{f.orders}</td><td className="text-right">{money(f.value)}</td></tr>
              ) })}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Needs attention">
        <ul className="divide-y divide-silver-200 text-sm">
          {attention.map(([text, n, to]) => (
            <li key={text} className="flex items-center justify-between py-2"><Link className="text-navy-900 underline" to={to}>{text}</Link><span className={n ? 'font-bold text-rose-700' : 'text-silver-600'}>{n}</span></li>
          ))}
        </ul>
      </Panel>
    </>
  )
}
