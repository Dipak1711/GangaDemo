import { Boxes, Building2, Coins, FolderTree, Globe, ListOrdered, Map, Network, Package, Percent, Route, Ruler, Shuffle, Store, Truck, UserRound, UserRoundCheck, Users, Warehouse } from 'lucide-react'
import type { Row } from '@/erp/db'
import { supabase } from '@/lib/supabase'
import type { ResourceDef } from '@/erp/resource'
import { Status, type FieldDef } from '@/erp/ui'
import { EmployeePanels } from '@/erp/employees'
import { DocumentPanel } from '@/erp/documents'

const opts = (...codes: string[]): Array<[string, string]> => codes.map((c) => [c, c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase())])
const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const nameField = text('name', 'Name', { required: true })
const status: FieldDef = { key: 'status', label: 'Status', type: 'select', required: true, options: opts('active', 'inactive', 'blocked', 'archived') }
const statusColumn = { label: 'Status', key: 'status', render: (r: Row) => <Status value={r.status} /> }
const col = (key: string, label: string) => ({ key, label })
const byName = (r: Row) => r.name
const itemTypes = opts('product', 'semi_finished', 'raw_material', 'packing_material', 'consumable')

const address = [text('address1', 'Address line 1', { full: true }), text('address2', 'Address line 2', { full: true }), text('city', 'City / village'), text('taluka', 'Taluka'), text('district', 'District'), text('state', 'State'), text('country', 'Country'), text('pin', 'PIN code')]
const contactFields = [text('name', 'Name', { required: true }), text('designation', 'Designation'), text('email', 'Email', { type: 'email' }), text('phone', 'Phone')]
const addressFields = [text('label', 'Label'), text('address', 'Address'), text('city', 'City'), text('state', 'State'), text('country', 'Country'), text('pin', 'PIN code')]

/** Each master page has its own permissions, such as customers.read and customers.manage. */
const master = (def: Omit<ResourceDef, 'group' | 'view' | 'create' | 'edit' | 'shared' | 'order'> & { order?: string }): ResourceDef => {
  const permission = def.key.replace(/-/g, '_')
  return { group: 'Master data', view: `${permission}.read`, create: `${permission}.manage`, edit: `${permission}.manage`, shared: true, order: 'name', ...def }
}

const partyFields: FieldDef[] = [
  nameField, text('category', 'Category'), text('gstin', 'GSTIN / tax number'), text('pan', 'PAN'), text('email', 'Email', { type: 'email' }), text('phone', 'Phone'),
  { key: 'country_id', label: 'Country', ref: { table: 'countries', label: byName } }, { key: 'state_id', label: 'State', ref: { table: 'states', label: byName } },
  text('city', 'City'), text('address', 'Address', { type: 'textarea', full: true }),
]
const partyColumns = [col('name', 'Name'), col('code', 'Code'), col('city', 'City'), col('phone', 'Phone'), statusColumn]

export const RESOURCES: ResourceDef[] = [
  /* ---------------------------------------------------------- organisation */
  {
    key: 'companies', table: 'companies', title: 'My Profile', singular: 'Company', icon: Building2, group: 'Organisation', order: 'code',
    create: 'company.create', edit: 'company.update', archive: 'archived_at',
    columns: [col('name', 'Name'), col('code', 'Code'), col('company_type', 'Type'), col('city', 'City')],
    fields: [
      nameField, text('brand', 'Brand name'), text('company_type', 'Company type'), text('sector', 'Sector'),
      text('taglines', 'Tag lines (one per line)', { type: 'lines', full: true }), text('website', 'Website'), text('currency', 'Currency'), ...address,
    ],
    defaults: { country: 'India', state: 'Gujarat', currency: 'INR' },
    children: [
      {
        title: 'Owners / directors', table: 'company_owners', parentKey: 'company_id', archives: true, order: 'code',
        fields: [text('salutation', 'Salutation'), text('name', 'Name', { required: true }), text('designation', 'Designation'), text('mobile', 'Mobile'), text('email', 'Email'),
          text('share_pct', 'Shareholding %', { type: 'number' }), text('profit_pct', 'Profit %', { type: 'number' }), text('loss_pct', 'Loss %', { type: 'number' })],
      },
      { title: 'Contacts', table: 'company_contacts', parentKey: 'company_id', fields: [text('department', 'Department'), text('label', 'Person or desk'), text('email', 'Email'), text('mobile', 'Mobile'), text('whatsapp', 'WhatsApp')] },
      { title: 'Social links', table: 'company_social_links', parentKey: 'company_id', fields: [text('platform', 'Platform', { required: true }), text('url', 'Link', { required: true })] },
    ],
    extra: ({ record }) => <DocumentPanel companyId={record.id} entityType="company" entityId={record.id} />,
  },
  {
    key: 'branches', table: 'branches', title: 'Branches', singular: 'Branch', icon: Store, group: 'Organisation', companyOwned: true, order: 'code',
    view: 'branch.read', create: 'branch.create', edit: 'branch.update', archive: 'archived_at',
    columns: [col('name', 'Name'), col('code', 'Code'), col('city', 'City'), statusColumn],
    fields: [nameField, { key: 'status', label: 'Status', type: 'select', required: true, options: opts('open', 'closed') }, text('telephone', 'Telephone'), text('fax', 'Fax'), text('description', 'Description', { type: 'textarea', full: true }), ...address],
    defaults: { status: 'open', country: 'India', state: 'Gujarat' },
    children: [
      { title: 'Contact persons', table: 'branch_contacts', parentKey: 'branch_id', from: (b) => ({ company_id: b.company_id }), fields: [text('name', 'Name', { required: true }), text('mobile', 'Mobile'), text('whatsapp', 'WhatsApp'), text('email', 'Email')] },
      { title: 'Departments at this branch', table: 'branch_departments', parentKey: 'branch_id', from: (b) => ({ company_id: b.company_id }), ids: ['branch_id', 'department_id'], noEdit: true, fields: [{ key: 'department_id', label: 'Department', required: true, ref: { table: 'departments', label: byName, companyOnly: true } }] },
    ],
    extra: ({ record }) => <DocumentPanel companyId={record.company_id} entityType="branch" entityId={record.id} />,
  },
  {
    key: 'departments', table: 'departments', title: 'Department', singular: 'Department', icon: Network, group: 'Organisation', companyOwned: true, order: 'code',
    create: 'department.manage', edit: 'department.manage', archive: 'archived_at',
    columns: [col('name', 'Name'), col('code', 'Code'), { key: 'parent_id', label: 'Under', render: (r, n) => (r.parent_id ? n('parent_id', r.parent_id) : '—') }],
    fields: [nameField, text('code', 'Letter or code'), { key: 'parent_id', label: 'Sub-department of', ref: { table: 'departments', label: byName, companyOnly: true } }],
  },
  {
    key: 'designations', table: 'designations', title: 'Designation', singular: 'Designation', icon: UserRoundCheck, group: 'Organisation', companyOwned: true, order: 'level',
    create: 'designation.manage', edit: 'designation.manage', archive: 'archived_at',
    columns: [col('name', 'Name'), col('level', 'Level')],
    fields: [nameField, text('level', 'Level (smaller is senior)', { type: 'number', required: true })],
    defaults: { level: 5 },
  },
  {
    key: 'employees', table: 'employees', title: 'Employees', singular: 'Employee', icon: Users, group: 'Organisation', companyOwned: true, order: 'code',
    view: 'employee.read', create: 'employee.create', edit: 'employee.update',
    title_of: (r) => `${r.first_name} ${r.last_name}`.trim(),
    columns: [{ key: 'first_name', label: 'Name', render: (r) => `${r.first_name} ${r.last_name}`.trim() }, col('code', 'Code'), col('work_email', 'Work email'), col('work_phone', 'Work phone'), statusColumn],
    fields: [
      text('first_name', 'First name', { required: true }), text('middle_name', 'Middle name'), text('last_name', 'Last name'),
      text('work_email', 'Work email', { type: 'email' }), text('work_phone', 'Work phone'), text('joining_date', 'Joining date', { type: 'date' }),
      { key: 'status', label: 'Employment status', type: 'select', required: true, options: opts('active', 'on_leave', 'exited') }, text('exit_date', 'Exit date', { type: 'date' }),
      // The demo has no user-linking screen, so the login is chosen here.
      ...(supabase ? [] : [{ key: 'user_id', label: 'Demo login', ref: { table: 'company_users', label: byName } }]),
    ],
    defaults: { status: 'active' },
    extra: EmployeePanels,
  },

  /* ---------------------------------------------------------- master data */
  master({ key: 'customers', table: 'customers', title: 'Customers', singular: 'Customer', icon: UserRound, archive: 'status', columns: partyColumns, fields: [...partyFields, status], defaults: { status: 'active' },
    children: [{ title: 'Contact persons', table: 'customer_contacts', parentKey: 'customer_id', fields: contactFields }, { title: 'Addresses', table: 'customer_addresses', parentKey: 'customer_id', fields: addressFields }] }),
  master({ key: 'vendors', table: 'vendors', title: 'Vendors', singular: 'Vendor', icon: Truck, archive: 'status', columns: [...partyColumns, { key: 'qualification', label: 'Qualification', render: (r) => <Status value={r.qualification} /> }],
    fields: [...partyFields, text('payment_terms', 'Payment terms'), { key: 'qualification', label: 'Qualification', type: 'select', required: true, options: opts('pending', 'approved', 'rejected') }, status], defaults: { status: 'active', qualification: 'pending' },
    children: [{ title: 'Contact persons', table: 'vendor_contacts', parentKey: 'vendor_id', fields: contactFields }, { title: 'Addresses', table: 'vendor_addresses', parentKey: 'vendor_id', fields: addressFields }] }),
  master({ key: 'items', table: 'items', title: 'Products & materials', singular: 'Item', icon: Package, archive: 'status',
    columns: [col('name', 'Name'), col('code', 'Code'), { key: 'item_type', label: 'Type', render: (r, n) => n('item_type', r.item_type) }, statusColumn],
    fields: [nameField, { key: 'item_type', label: 'Type', type: 'select', required: true, options: itemTypes }, { key: 'category_id', label: 'Category', ref: { table: 'item_categories', label: byName } },
      { key: 'unit_id', label: 'Unit', ref: { table: 'units', label: (r) => `${r.code} – ${r.name}` } }, { key: 'tax_code_id', label: 'Tax code', ref: { table: 'tax_codes', label: (r) => `${r.code} (${r.rate}%)` } },
      { key: 'tracking', label: 'Tracking', type: 'select', required: true, options: opts('none', 'batch', 'serial') }, status, text('description', 'Description', { type: 'textarea', full: true })],
    defaults: { item_type: 'product', tracking: 'none', status: 'active' } }),
  master({ key: 'categories', table: 'item_categories', title: 'Item categories', singular: 'Category', icon: FolderTree, archive: 'status',
    columns: [col('name', 'Name'), { key: 'item_type', label: 'For', render: (r, n) => n('item_type', r.item_type) }, statusColumn],
    fields: [nameField, { key: 'item_type', label: 'For', type: 'select', required: true, options: itemTypes }, status], defaults: { item_type: 'product', status: 'active' } }),
  master({ key: 'units', table: 'units', title: 'Units', singular: 'Unit', icon: Ruler, archive: 'status', order: 'code', columns: [col('code', 'Code'), col('name', 'Name'), statusColumn],
    fields: [text('code', 'Code', { required: true }), nameField, status], defaults: { status: 'active' } }),
  master({ key: 'conversions', table: 'unit_conversions', title: 'Unit conversions', singular: 'Conversion', icon: Shuffle, order: 'factor',
    columns: [{ key: 'from_unit_id', label: 'One', render: (r, n) => n('from_unit_id', r.from_unit_id) }, col('factor', 'Equals'), { key: 'to_unit_id', label: 'Of', render: (r, n) => n('to_unit_id', r.to_unit_id) }],
    fields: [{ key: 'from_unit_id', label: 'From unit', required: true, ref: { table: 'units', label: byName } }, text('factor', 'Factor', { type: 'number', required: true }), { key: 'to_unit_id', label: 'To unit', required: true, ref: { table: 'units', label: byName } }] }),
  {
    key: 'warehouses', table: 'warehouses', title: 'Warehouses', singular: 'Warehouse', icon: Warehouse, group: 'Master data', companyOwned: true, order: 'code',
    create: 'warehouses.manage', edit: 'warehouses.manage', archive: 'status', columns: [col('name', 'Name'), col('code', 'Code'), statusColumn],
    fields: [text('code', 'Code', { required: true }), nameField, { key: 'branch_id', label: 'Branch', ref: { table: 'branches', label: byName, companyOnly: true } },
      { key: 'status', label: 'Status', type: 'select', required: true, options: opts('active', 'inactive', 'archived') }, text('address', 'Address', { type: 'textarea', full: true })],
    defaults: { status: 'active' },
    children: [{ title: 'Storage locations', table: 'storage_locations', parentKey: 'warehouse_id', from: (w) => ({ company_id: w.company_id }), noRemove: true, order: 'code', fields: [text('code', 'Location code', { required: true }), text('rack', 'Rack'), text('bin', 'Bin')] }],
  },
  master({ key: 'transporters', table: 'transporters', title: 'Transporters', singular: 'Transporter', icon: Boxes, archive: 'status', columns: partyColumns,
    fields: [nameField, text('contact_person', 'Contact person'), text('phone', 'Phone'), text('email', 'Email', { type: 'email' }), text('gstin', 'GSTIN'), text('city', 'City'), status], defaults: { status: 'active' } }),
  master({ key: 'tax-codes', table: 'tax_codes', title: 'Tax codes', singular: 'Tax code', icon: Percent, archive: 'status', order: 'code',
    columns: [col('code', 'Code'), col('name', 'Name'), col('rate', 'Rate %'), col('effective_from', 'From'), statusColumn],
    fields: [text('code', 'Code', { required: true }), nameField, text('rate', 'Rate %', { type: 'number', required: true }), text('effective_from', 'Effective from', { type: 'date', required: true }), status], defaults: { status: 'active' } }),
  master({ key: 'countries', table: 'countries', title: 'Countries', singular: 'Country', icon: Globe, archive: 'status', columns: [col('name', 'Name'), col('iso_code', 'ISO code'), statusColumn],
    fields: [nameField, text('iso_code', 'ISO code'), status], defaults: { status: 'active' } }),
  master({ key: 'states', table: 'states', title: 'States', singular: 'State', icon: Map, archive: 'status', columns: [col('name', 'Name'), col('gst_code', 'GST code'), { key: 'country_id', label: 'Country', render: (r, n) => n('country_id', r.country_id) }],
    fields: [nameField, { key: 'country_id', label: 'Country', required: true, ref: { table: 'countries', label: byName } }, text('gst_code', 'GST code'), status], defaults: { status: 'active' } }),
  master({ key: 'currencies', table: 'currencies', title: 'Currencies', singular: 'Currency', icon: Coins, archive: 'status', order: 'code', columns: [col('code', 'Code'), col('name', 'Name'), col('symbol', 'Symbol'), statusColumn],
    fields: [text('code', 'Code', { required: true }), nameField, text('symbol', 'Symbol'), status], defaults: { status: 'active' } }),

  /* ---------------------------------------------------------- admin */
  {
    key: 'workflows', table: 'workflows', title: 'Workflows', singular: 'Workflow', icon: Route, group: 'Admin', companyOwned: true, order: 'name',
    view: 'workflow.manage', create: 'workflow.manage', edit: 'workflow.manage',
    columns: [col('name', 'Name'), col('description', 'Used for'), { key: 'active', label: 'Active', render: (r) => <Status value={r.active ? 'active' : 'inactive'} /> }],
    fields: [nameField, text('description', 'Used for'), { key: 'active', label: 'Active', type: 'checkbox' }],
    defaults: { active: true },
    children: [{
      title: 'Approval steps (in order)', table: 'workflow_steps', parentKey: 'workflow_id', from: (w) => ({ company_id: w.company_id }), order: 'step_no',
      fields: [text('step_no', 'Step no.', { type: 'number', required: true }), text('name', 'Step name', { required: true }),
        { key: 'approver_type', label: 'Who approves', type: 'select', required: true, options: [['role', 'Anyone with a role'], ['user', 'A person'], ['manager', 'Requester’s reporting manager']] },
        { key: 'role_id', label: 'Role', ref: { table: 'roles', label: byName } }, { key: 'user_id', label: 'Person', ref: { table: 'company_users', label: byName } },
        text('min_amount', 'Only from amount', { type: 'number' })],
    }],
  },
  {
    key: 'dropdowns', table: 'dropdown_items', title: 'Drop-down lists', singular: 'Option', icon: ListOrdered, group: 'Admin', order: 'list_key',
    view: 'admin', create: 'admin', edit: 'admin',
    columns: [col('label', 'Option'), { key: 'list_key', label: 'List', render: (r, n) => n('list_key', r.list_key) }, { key: 'active', label: 'Active', render: (r) => <Status value={r.active ? 'active' : 'inactive'} /> }],
    fields: [{ key: 'list_key', label: 'List', type: 'select', required: true, options: [['documentTypes', 'Document types'], ['companyTypes', 'Company types'], ['salutations', 'Salutations'], ['customerTypes', 'Customer types'], ['leadSources', 'Lead sources'], ['lostReasons', 'Lost reasons'], ['contactMethods', 'Contact methods'], ['dealerCategories', 'Dealer categories'], ['tenderTypes', 'Tender types']] },
      text('label', 'Option', { required: true }), text('sort_order', 'Order', { type: 'number', required: true }), { key: 'active', label: 'Active', type: 'checkbox' }],
    defaults: { list_key: 'documentTypes', active: true, sort_order: 99 },
  },
]
