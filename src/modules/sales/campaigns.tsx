/** Campaigns and exhibitions: plan, budget, materials, and results from the leads and orders they produced. */
import { Megaphone } from 'lucide-react'
import { DocumentPanel } from '@/erp/documents'
import { list, rpc, type Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, Loading, Panel, Status, useLoad, type FieldDef } from '@/erp/ui'
import { money } from './quotations'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const byName = (r: Row) => r.name
const isVertical = (r: Row) => /^B\d$/.test(r.code ?? '')

function Results({ record }: { record: Row }) {
  const { company, can } = useSession()
  const { data, error } = useLoad(async () => {
    const leads = await list('leads', { company_id: company!.id, campaign_id: record.id })
    const enquiryIds = new Set(leads.map((l) => l.enquiry_id).filter(Boolean))
    const [orders, totals] = can('crm.order.read') && enquiryIds.size
      ? await Promise.all([list('sales_orders', { company_id: company!.id }), rpc<Row[]>('crm_order_totals', { p_company: company!.id })])
      : [[] as Row[], [] as Row[]]
    const won = orders.filter((o) => o.status !== 'cancelled' && enquiryIds.has(o.enquiry_id))
    return { leads: leads.length, converted: leads.filter((l) => l.status === 'converted').length, orders: won.length, value: won.reduce((s, o) => s + Number(totals.find((t) => t.order_id === o.id)?.total ?? 0), 0) }
  }, [record.id, record.row_version])
  const spend = Number(record.actual_spend)
  return (
    <Panel title="Results">
      {data === undefined ? <Loading error={error} /> : (
        <dl className="grid max-w-md grid-cols-2 gap-y-1 text-sm">
          <dt>Leads from this {record.kind}</dt><dd className="text-right">{data.leads}</dd>
          <dt>Converted to customers</dt><dd className="text-right">{data.converted}</dd>
          <dt>Orders from those leads</dt><dd className="text-right">{data.orders}</dd>
          <dt>Order value</dt><dd className="text-right">{money(data.value)}</dd>
          <dt>Budget / spent</dt><dd className="text-right">{money(Number(record.budget))} / {money(spend)}</dd>
          <dt className="font-semibold text-navy-900">Cost per lead</dt><dd className="text-right font-semibold text-navy-900">{data.leads && spend ? money(spend / data.leads) : '—'}</dd>
        </dl>
      )}
    </Panel>
  )
}

function CampaignExtra({ record }: { record: Row; reload: () => Promise<void> }) {
  const { company } = useSession()
  return (
    <>
      <Results record={record} />
      <DocumentPanel companyId={company!.id} entityType="campaign" entityId={record.id} />
    </>
  )
}

export const SALES_CAMPAIGNS: ResourceDef = {
  key: 'sales-campaigns', table: 'marketing_campaigns', title: 'Campaigns and exhibitions', singular: 'Campaign', icon: Megaphone, group: 'Sales & Marketing', order: '-start_date', companyOwned: true,
  view: 'crm.campaign.read', create: 'crm.campaign.manage', edit: 'crm.campaign.manage',
  columns: [
    { key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'kind', label: 'Kind', render: (r) => (r.kind === 'exhibition' ? 'Exhibition' : 'Campaign') },
    { key: 'start_date', label: 'Starts', render: (r) => formatDay(r.start_date) }, { key: 'budget', label: 'Budget', render: (r) => money(Number(r.budget)) },
    { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    text('name', 'Name', { required: true }),
    { key: 'kind', label: 'Kind', type: 'select', required: true, readOnlyOnEdit: true, options: [['campaign', 'Campaign'], ['exhibition', 'Exhibition']] },
    { key: 'vertical_id', label: 'Vertical', ref: { table: 'departments', companyOnly: true, label: byName, where: isVertical } },
    { key: 'owner_user_id', label: 'Owner', ref: { table: 'company_users', label: byName } },
    text('venue', 'Venue or channel'), text('start_date', 'Starts', { type: 'date' }), text('end_date', 'Ends', { type: 'date' }),
    text('budget', 'Budget', { type: 'number' }), text('actual_spend', 'Spent so far', { type: 'number' }),
    { key: 'status', label: 'Status', type: 'select', required: true, options: [['planned', 'Planned'], ['active', 'Active'], ['completed', 'Completed'], ['cancelled', 'Cancelled']] },
    text('objective', 'Objective', { type: 'textarea', full: true }), text('result_notes', 'Result notes', { type: 'textarea', full: true }),
  ],
  defaults: { kind: 'campaign', status: 'planned', budget: 0, actual_spend: 0 },
  extra: CampaignExtra,
}
