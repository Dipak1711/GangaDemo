import type { Database, DropdownItem, DropdownKey, DropdownLists, Role } from '@/types'

/**
 * Master drop-down lists. The lists live in `db.dropdowns` and are edited on
 * Admin / Security → Drop-down Lists. Every form that offers these choices
 * reads them through the helpers below, so an item added (and left active)
 * there shows up in every matching drop-down at once.
 */

export interface DropdownCategory {
  key: DropdownKey
  label: string
  description: string
  /** Where the list is offered, for the admin page. */
  usedIn: string
}

export const DROPDOWN_CATEGORIES: DropdownCategory[] = [
  { key: 'documentTypes', label: 'Document Types', description: 'Kinds of documents that can be attached', usedIn: 'My Profile (company and owners), Branches and Department → Documents' },
  { key: 'companyTypes', label: 'Company Types', description: 'Legal form of a business', usedIn: 'Company Profile → My Profile' },
  { key: 'departments', label: 'Departments', description: 'Department names for company contacts', usedIn: 'Company Profile → My Profile (contacts)' },
  { key: 'designations', label: 'Designations', description: 'Job titles offered per department', usedIn: 'Company Profile → Designation' },
  { key: 'salutations', label: 'Salutations', description: 'Titles shown before a person’s name', usedIn: 'My Profile (owner) and Designation (person)' },
  { key: 'customerTypes', label: 'Customer Types', description: 'Classification of customers', usedIn: 'Sales → Customers' },
  { key: 'leadSources', label: 'Lead Sources', description: 'Where a lead or enquiry came from', usedIn: 'Sales → Leads and Enquiries' },
  { key: 'lostReasons', label: 'Lost Reasons', description: 'Why a lead or enquiry was lost', usedIn: 'Sales → Leads and Enquiries' },
  { key: 'contactMethods', label: 'Contact Methods', description: 'How a follow-up is made', usedIn: 'Sales → Follow-ups' },
  { key: 'dealerCategories', label: 'Dealer Categories', description: 'Kinds of dealer and distributor', usedIn: 'Sales → Dealers' },
  { key: 'tenderTypes', label: 'Tender Types', description: 'Kinds of tender and project', usedIn: 'Sales → Tenders' },
  { key: 'mainDepartments', label: 'Main Departments', description: 'Names offered for a main (top-level) department', usedIn: 'Company Profile → Department' },
  { key: 'sectors', label: 'Sectors', description: 'Industry sectors a company works in', usedIn: 'Company Profile → My Profile' },
]

const DEFAULTS: Record<DropdownKey, string[]> = {
  documentTypes: [
    'Aadhar', 'Bank Passbook', 'Firm Document', 'GST No Certificate', 'IEC Number Certificate', 'MSME Certificate', 'PAN Card',
    'TAN Number', 'TIN No Certificate', 'Rent Agreement', 'Tagline Registration', 'Trademark Certificate',
  ],
  companyTypes: ['Proprietorship', 'Partnership', 'LLP', 'Private Limited'],
  departments: [
    'Management', 'Administration', 'Sales & Marketing', 'Engineering & Production', 'Supply Chain & Warehouse', 'Finance & Accounts',
    'Legal & Compliance', 'HR & Administration', 'Quality & Maintenance', 'IT & Digital Systems', 'Business Extension', 'Government Information Centre',
  ],
  designations: [
    'General Manager', 'Sales Head', 'Sales Manager', 'Purchase Officer', 'Store Keeper', 'Production Supervisor', 'Accountant',
    'HR Executive', 'Service Engineer', 'Supervisor',
  ],
  salutations: ['Mr.', 'Mrs.', 'Ms.'],
  customerTypes: [],
  leadSources: [],
  lostReasons: [],
  contactMethods: [],
  dealerCategories: [],
  tenderTypes: [],
  mainDepartments: ['Management & Administration', 'Sales & Marketing', 'Engineering, Design & Production', 'Purchase, Supply Chain & Warehouse', 'Finance & Accounts', 'Legal & Compliance', 'HR & Administration', 'Assets & Maintenance', 'IT, ERP & Digital Systems', 'Business Extensions (Export, Import, Tender, Exhibition & After-Sales Service)', 'Government Information & Compliance Centre'],
  sectors: ['Agriculture', 'Agriculture machinery', 'Engineering', 'Manufacturing', 'Pharma', 'Chemicals', 'Food processing', 'Textiles', 'Automobile', 'Construction', 'Trading', 'IT and services', 'Other'],
}

const PREFIX: Record<DropdownKey, string> = { documentTypes: 'dt', companyTypes: 'ct', departments: 'dd', designations: 'dg', salutations: 'sl', customerTypes: 'cu', leadSources: 'ls', lostReasons: 'lr', contactMethods: 'cm', dealerCategories: 'dc', tenderTypes: 'tt', sectors: 'sc', mainDepartments: 'md' }

/** The pre-populated lists for a fresh install. Ids are stable so seeds stay deterministic. */
export function seedDropdowns(): DropdownLists {
  return Object.fromEntries(
    DROPDOWN_CATEGORIES.map(({ key }) => [key, DEFAULTS[key].map((label, i) => ({ id: `${PREFIX[key]}${i + 1}`, label, active: true }))]),
  ) as DropdownLists
}

/** Every list, falling back to the defaults for any missing one (e.g. after importing an old backup). */
export function allDropdowns(db: Database): DropdownLists {
  const stored = (db.dropdowns ?? {}) as Partial<DropdownLists>
  const seed = seedDropdowns()
  return Object.fromEntries(DROPDOWN_CATEGORIES.map(({ key }) => [key, Array.isArray(stored[key]) ? stored[key] : seed[key]])) as DropdownLists
}

export function dropdownItems(db: Database, key: DropdownKey): DropdownItem[] {
  return allDropdowns(db)[key]
}

/** Labels of the active items, in their saved order. */
export function activeLabels(db: Database, key: DropdownKey): string[] {
  return dropdownItems(db, key).filter((i) => i.active).map((i) => i.label)
}

/**
 * Options for a <select>. A record whose saved value has since been made
 * inactive (or never was in the list) still shows that value, so opening and
 * re-saving an old record never silently clears it.
 */
export function dropdownOptions(db: Database, key: DropdownKey, current?: unknown): Array<{ value: string; label: string }> {
  const options = activeLabels(db, key).map((label) => ({ value: label, label }))
  const value = typeof current === 'string' ? current.trim() : ''
  if (value && !options.some((o) => o.value === value)) {
    const known = dropdownItems(db, key).some((i) => i.label === value)
    options.push({ value, label: `${value} (${known ? 'inactive' : 'not in list'})` })
  }
  return options
}

/** Only Administrator and Director roles may change the master lists. */
export function canManageDropdowns(role: Role | null | undefined): boolean {
  if (!role) return false
  const name = role.name.trim().toLowerCase()
  return name === 'administrator' || name === 'admin' || name === 'director'
}

export const sameLabel = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
