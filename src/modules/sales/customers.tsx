/** CRM customers: the shared customer record, with sales assignment to one or more verticals. */
import { UserRound } from 'lucide-react'
import type { Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { Status, type FieldDef } from '@/erp/ui'
import { Timeline } from './parts'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const opts = (...codes: string[]): Array<[string, string]> => codes.map((c) => [c, c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase())])
const byName = (r: Row) => r.name
/** A sales vertical is a sub-department of department B (codes B1 to B6). */
const isVertical = (r: Row) => /^B\d$/.test(r.code ?? '')

const fields: FieldDef[] = [
  text('name', 'Name', { required: true }),
  { key: 'party_type', label: 'Customer is', type: 'select', required: true, options: [['company', 'A company'], ['individual', 'An individual']] },
  { key: 'category', label: 'Customer type', ref: { table: 'dropdown_items', filter: { list_key: 'customerTypes' }, label: (r) => r.label, value: (r) => r.label, where: (r) => r.active } },
  text('gstin', 'GSTIN / tax number'), text('pan', 'PAN'), text('email', 'Email', { type: 'email' }), text('phone', 'Phone'),
  { key: 'country_id', label: 'Country', ref: { table: 'countries', label: byName } }, { key: 'state_id', label: 'State', ref: { table: 'states', label: byName } },
  text('city', 'City'), text('address', 'Address', { type: 'textarea', full: true }),
  { key: 'status', label: 'Status', type: 'select', required: true, options: opts('active', 'inactive', 'blocked', 'archived') },
]

export const CRM_CUSTOMERS: ResourceDef = {
  key: 'sales-customers', table: 'customers', title: 'Customers', singular: 'Customer', icon: UserRound, group: 'Sales & Marketing', order: 'name', shared: true,
  view: 'crm.customer.read', create: 'crm.customer.manage', edit: 'crm.customer.manage', archive: 'status',
  columns: [
    { key: 'name', label: 'Name' }, { key: 'code', label: 'Code' },
    { key: 'party_type', label: 'Type', render: (r) => (r.party_type === 'individual' ? 'Individual' : 'Company') },
    { key: 'category', label: 'Customer type' }, { key: 'city', label: 'City' }, { key: 'phone', label: 'Phone' },
    { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields,
  defaults: { status: 'active', party_type: 'company' },
  similar: {
    rpc: 'crm_find_similar_customers',
    args: (d, record) => ({ p_name: d.name ?? '', p_phone: d.phone ?? '', p_email: d.email ?? '', p_gstin: d.gstin ?? '', p_exclude: record?.id ?? null }),
    show: (m) => `${m.code} · ${m.name}${m.city ? `, ${m.city}` : ''} (${String(m.reason).toLowerCase()})`,
  },
  extra: ({ record }) => <Timeline filter={{ customer_id: record.id }} />,
  children: [
    {
      title: 'Sales assignment', table: 'customer_accounts', parentKey: 'customer_id', order: 'created_at',
      from: (_p, companyId) => ({ company_id: companyId }), filter: (companyId) => ({ company_id: companyId ?? '' }),
      fields: [
        { key: 'vertical_id', label: 'Vertical', required: true, ref: { table: 'departments', companyOnly: true, label: byName, where: isVertical } },
        { key: 'owner_user_id', label: 'Account owner', ref: { table: 'company_users', label: byName } },
        { key: 'status', label: 'Status', type: 'select', required: true, options: opts('prospect', 'active', 'dormant', 'closed') },
        { key: 'is_primary', label: 'Primary vertical', type: 'checkbox' },
        text('started_on', 'Started on', { type: 'date' }),
      ],
    },
    {
      title: 'Contact persons', table: 'customer_contacts', parentKey: 'customer_id',
      fields: [text('name', 'Name', { required: true }), text('designation', 'Designation'), text('email', 'Email', { type: 'email' }), text('phone', 'Phone'), text('whatsapp', 'WhatsApp'), { key: 'is_primary', label: 'Primary contact', type: 'checkbox' }],
    },
    {
      title: 'Addresses', table: 'customer_addresses', parentKey: 'customer_id',
      fields: [text('label', 'Label'), text('address', 'Address'), text('city', 'City'), text('state', 'State'), text('country', 'Country'), text('pin', 'PIN code')],
    },
  ],
}
