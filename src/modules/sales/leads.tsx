/** Leads: prospects not yet customers, with product lines, status and conversion. */
import { Sprout } from 'lucide-react'
import type { Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { Status, type FieldDef } from '@/erp/ui'
import { ConvertPanel, StatusPanel, Timeline } from './parts'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const byName = (r: Row) => r.name
const isVertical = (r: Row) => /^B\d$/.test(r.code ?? '')
const listValue = (list_key: string): FieldDef['ref'] => ({ table: 'dropdown_items', filter: { list_key }, label: (r) => r.label, value: (r) => r.label, where: (r) => r.active })

function LeadExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const editable = can('crm.lead.manage')
  return (
    <>
      <StatusPanel kind="lead" record={record} reload={reload} editable={editable} />
      <ConvertPanel lead={record} reload={reload} editable={editable} />
      <Timeline filter={{ lead_id: record.id }} />
    </>
  )
}

export const CRM_LEADS: ResourceDef = {
  key: 'sales-leads', table: 'leads', title: 'Leads', singular: 'Lead', icon: Sprout, group: 'Sales & Marketing', order: '-created_at', companyOwned: true,
  view: 'crm.lead.read', create: 'crm.lead.manage', edit: 'crm.lead.manage',
  columns: [
    { key: 'code', label: 'Lead' }, { key: 'name', label: 'Name' }, { key: 'vertical_id', label: 'Vertical', render: (r, n) => n('vertical_id', r.vertical_id) },
    { key: 'owner_user_id', label: 'Owner', render: (r, n) => n('owner_user_id', r.owner_user_id) }, { key: 'source', label: 'Source' },
    { key: 'est_value', label: 'Estimate', render: (r) => (r.est_value === null ? '—' : Number(r.est_value).toLocaleString('en-IN')) },
    { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    text('name', 'Lead name', { required: true }),
    { key: 'party_type', label: 'Lead is', type: 'select', required: true, options: [['company', 'A company'], ['individual', 'An individual']] },
    text('contact_name', 'Contact person'), text('phone', 'Phone'), text('email', 'Email', { type: 'email' }),
    { key: 'country_id', label: 'Country', ref: { table: 'countries', label: byName } }, { key: 'state_id', label: 'State', ref: { table: 'states', label: byName } },
    text('city', 'City'),
    { key: 'source', label: 'Source', ref: listValue('leadSources') },
    { key: 'vertical_id', label: 'Vertical', required: true, ref: { table: 'departments', companyOnly: true, label: byName, where: isVertical } },
    { key: 'owner_user_id', label: 'Owner', ref: { table: 'company_users', label: byName } },
    { key: 'campaign_id', label: 'Campaign or exhibition', ref: { table: 'marketing_campaigns', companyOnly: true, label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status !== 'cancelled' } },
    text('est_value', 'Estimated value', { type: 'number' }),
    { key: 'currency_id', label: 'Currency', ref: { table: 'currencies', label: (r) => r.code ?? r.name } },
    text('notes', 'Notes', { type: 'textarea', full: true }),
  ],
  defaults: { party_type: 'company' },
  children: [
    {
      title: 'Interested products', table: 'crm_item_lines', parentKey: 'lead_id', from: (p) => ({ company_id: p.company_id }),
      fields: [
        { key: 'item_id', label: 'Product', ref: { table: 'items', label: byName, where: (r) => r.status === 'active' } },
        text('description', 'Note'), text('quantity', 'Quantity', { type: 'number', required: true }),
        { key: 'unit_id', label: 'Unit', ref: { table: 'units', label: (r) => r.code ?? r.name } },
      ],
    },
  ],
  extra: LeadExtra,
}
