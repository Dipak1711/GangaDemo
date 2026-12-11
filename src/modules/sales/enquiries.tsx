/** Enquiries: a customer's request, with product lines, status and timeline. */
import { MessageSquare } from 'lucide-react'
import type { Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, Status, type FieldDef } from '@/erp/ui'
import { StatusPanel, Timeline } from './parts'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const byName = (r: Row) => r.name
const isVertical = (r: Row) => /^B\d$/.test(r.code ?? '')
const today = () => new Date().toISOString().slice(0, 10)

function EnquiryExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  return (
    <>
      <StatusPanel kind="enquiry" record={record} reload={reload} editable={can('crm.enquiry.manage')} />
      <Timeline filter={{ enquiry_id: record.id }} />
    </>
  )
}

export const CRM_ENQUIRIES: ResourceDef = {
  key: 'sales-enquiries', table: 'enquiries', title: 'Enquiries', singular: 'Enquiry', icon: MessageSquare, group: 'Sales & Marketing', order: '-received_on', companyOwned: true,
  view: 'crm.enquiry.read', create: 'crm.enquiry.manage', edit: 'crm.enquiry.manage',
  columns: [
    { key: 'code', label: 'Enquiry' }, { key: 'customer_id', label: 'Customer', render: (r, n) => n('customer_id', r.customer_id) },
    { key: 'vertical_id', label: 'Vertical', render: (r, n) => n('vertical_id', r.vertical_id) },
    { key: 'owner_user_id', label: 'Owner', render: (r, n) => n('owner_user_id', r.owner_user_id) },
    { key: 'received_on', label: 'Received', render: (r) => formatDay(r.received_on) },
    { key: 'respond_by', label: 'Respond by', render: (r) => (r.respond_by ? <span className={r.respond_by < today() && ['new', 'in_review'].includes(r.status) ? 'font-semibold text-rose-700' : ''}>{formatDay(r.respond_by)}</span> : '—') },
    { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    { key: 'customer_id', label: 'Customer', required: true, readOnlyOnEdit: true, ref: { table: 'customers', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
    { key: 'vertical_id', label: 'Vertical', required: true, ref: { table: 'departments', companyOnly: true, label: byName, where: isVertical } },
    { key: 'owner_user_id', label: 'Owner', ref: { table: 'company_users', label: byName } },
    { key: 'source', label: 'Source', ref: { table: 'dropdown_items', filter: { list_key: 'leadSources' }, label: (r) => r.label, value: (r) => r.label, where: (r) => r.active } },
    text('received_on', 'Received on', { type: 'date', required: true }), text('respond_by', 'Respond by', { type: 'date' }),
    text('requirements', 'Customer requirements', { type: 'textarea', full: true }),
  ],
  defaults: { received_on: today() },
  children: [
    {
      title: 'Requested products', table: 'crm_item_lines', parentKey: 'enquiry_id', from: (p) => ({ company_id: p.company_id }),
      fields: [
        { key: 'item_id', label: 'Product', ref: { table: 'items', label: byName, where: (r) => r.status === 'active' } },
        text('description', 'Note'), text('quantity', 'Quantity', { type: 'number', required: true }),
        { key: 'unit_id', label: 'Unit', ref: { table: 'units', label: (r) => r.code ?? r.name } },
      ],
    },
  ],
  extra: EnquiryExtra,
}
