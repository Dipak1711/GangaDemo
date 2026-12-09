/** Dealers and distributors (registration, approval, territory, pricing, agreements, performance) and sales territories. */
import { Store, MapPinned } from 'lucide-react'
import { DocumentPanel } from '@/erp/documents'
import { list, rpc, type Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, Loading, Panel, Status, useLoad, type FieldDef } from '@/erp/ui'
import { MovePanel, Timeline } from './parts'
import { money } from './quotations'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const byName = (r: Row) => r.name
const isVertical = (r: Row) => /^B\d$/.test(r.code ?? '')

const MOVES: Record<string, Array<{ to: string; text: string; reason?: boolean; approve?: boolean }>> = {
  applied: [{ to: 'under_review', text: 'Start review' }, { to: 'rejected', text: 'Reject', reason: true, approve: true }],
  under_review: [{ to: 'approved', text: 'Approve', approve: true }, { to: 'rejected', text: 'Reject', reason: true, approve: true }, { to: 'applied', text: 'Back to applied' }],
  approved: [{ to: 'active', text: 'Activate' }, { to: 'rejected', text: 'Reject', reason: true, approve: true }],
  active: [{ to: 'suspended', text: 'Suspend', reason: true, approve: true }, { to: 'terminated', text: 'End relationship', reason: true, approve: true }],
  suspended: [{ to: 'active', text: 'Reactivate' }, { to: 'terminated', text: 'End relationship', reason: true, approve: true }],
  rejected: [{ to: 'applied', text: 'Reopen application' }],
}

function Performance({ record }: { record: Row }) {
  const { company } = useSession()
  const { data, error } = useLoad(async () => {
    const [orders, totals, quotes] = await Promise.all([
      list('sales_orders', { company_id: company!.id, customer_id: record.customer_id }),
      rpc<Row[]>('crm_order_totals', { p_company: company!.id }), list('sales_quotations', { company_id: company!.id, customer_id: record.customer_id }),
    ])
    const live = orders.filter((o) => o.status !== 'cancelled')
    return { orders: live.length, value: live.reduce((s, o) => s + Number(totals.find((t) => t.order_id === o.id)?.total ?? 0), 0), quotes: quotes.length }
  }, [record.id])
  return (
    <Panel title="Performance">
      {data === undefined ? <Loading error={error} /> : (
        <dl className="grid max-w-md grid-cols-2 gap-y-1 text-sm">
          <dt>Quotations</dt><dd className="text-right">{data.quotes}</dd>
          <dt>Orders (not cancelled)</dt><dd className="text-right">{data.orders}</dd>
          <dt className="font-semibold text-navy-900">Order value</dt><dd className="text-right font-semibold text-navy-900">{money(data.value)}</dd>
        </dl>
      )}
    </Panel>
  )
}

function DealerExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { company, can } = useSession()
  const moves = (MOVES[record.status] ?? []).filter((m) => !m.approve || can('crm.dealer.approve'))
  return (
    <>
      <MovePanel fn="crm_dealer_set_status" id={record.id} status={record.status} moves={moves} reload={reload} editable={can('crm.dealer.manage')}>
        {record.status_note ? <p className="mb-2 text-sm text-navy-800">Note: {record.status_note}</p> : null}
        {record.agreement_start ? <p className="mb-2 text-sm text-navy-800">Agreement {formatDay(record.agreement_start)} to {record.agreement_end ? formatDay(record.agreement_end) : 'open'}.</p> : null}
      </MovePanel>
      <Performance record={record} />
      <DocumentPanel companyId={company!.id} entityType="dealer" entityId={record.id} />
      <Timeline filter={{ dealer_id: record.id }} />
    </>
  )
}

export const SALES_DEALERS: ResourceDef = {
  key: 'sales-dealers', table: 'dealer_profiles', title: 'Dealers and distributors', singular: 'Dealer', icon: Store, group: 'Sales & Marketing', order: 'code', companyOwned: true,
  view: 'crm.dealer.read', create: 'crm.dealer.manage', edit: 'crm.dealer.manage',
  columns: [
    { key: 'code', label: 'Code' }, { key: 'customer_id', label: 'Dealer', render: (r, n) => n('customer_id', r.customer_id) },
    { key: 'category', label: 'Category', render: (r) => r.category || '—' },
    { key: 'territory_id', label: 'Territory', render: (r, n) => (r.territory_id ? n('territory_id', r.territory_id) : '—') },
    { key: 'discount_percent', label: 'Discount', render: (r) => `${r.discount_percent}%` },
    { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    { key: 'customer_id', label: 'Customer', required: true, readOnlyOnEdit: true, ref: { table: 'customers', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
    { key: 'vertical_id', label: 'Vertical', required: true, ref: { table: 'departments', companyOnly: true, label: byName, where: isVertical } },
    { key: 'owner_user_id', label: 'Account manager', ref: { table: 'company_users', label: byName } },
    { key: 'category', label: 'Category', ref: { table: 'dropdown_items', filter: { list_key: 'dealerCategories' }, label: (r) => r.label, value: (r) => r.label, where: (r) => r.active } },
    { key: 'territory_id', label: 'Territory', ref: { table: 'sales_territories', companyOnly: true, label: byName, where: (r) => r.status === 'active' } },
    text('discount_percent', 'Dealer discount %', { type: 'number' }), text('credit_limit', 'Credit limit', { type: 'number' }),
    text('agreement_start', 'Agreement start', { type: 'date' }), text('agreement_end', 'Agreement end', { type: 'date' }),
    text('notes', 'Notes', { type: 'textarea', full: true }),
  ],
  children: [],
  extra: DealerExtra,
}

export const SALES_TERRITORIES: ResourceDef = {
  key: 'sales-territories', table: 'sales_territories', title: 'Territories', singular: 'Territory', icon: MapPinned, group: 'Sales & Marketing', order: 'name', companyOwned: true, archive: 'status',
  view: 'crm.dealer.read', create: 'crm.dealer.manage', edit: 'crm.dealer.manage',
  columns: [
    { key: 'name', label: 'Territory' }, { key: 'country_id', label: 'Country', render: (r, n) => (r.country_id ? n('country_id', r.country_id) : '—') },
    { key: 'state_id', label: 'State', render: (r, n) => (r.state_id ? n('state_id', r.state_id) : '—') },
    { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    text('name', 'Territory name', { required: true }),
    { key: 'country_id', label: 'Country', ref: { table: 'countries', label: byName } }, { key: 'state_id', label: 'State', ref: { table: 'states', label: byName } },
    text('notes', 'Notes', { type: 'textarea', full: true }),
  ],
}
