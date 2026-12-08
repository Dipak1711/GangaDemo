import type { Access, Branch, Database, Department, Designation, Role, User } from '@/types'
import { addDaysISO, todayISO } from '@/lib/utils'
import { seedDropdowns } from '@/lib/dropdowns'
import { blankCompany } from '@/lib/company'
import { departmentsFor } from '@/lib/departments'

export const DB_VERSION = 1

/** Access groups used by roles and the sidebar. */
export const ACCESS_GROUPS: Array<{ id: string; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'company', label: 'Company Profile' },
  { id: 'admin', label: 'Admin / Security' },
  { id: 'settings', label: 'Settings' },
]

export function createSeedDatabase(): Database {
  const today = todayISO()
  const iso = (days: number) => `${addDaysISO(today, -days)}T10:30:00.000Z`

  /* -------------------------------- company -------------------------------- */
  const company: Database['companies'][number] = {
    id: 'org1', code: 'CO01',
    name: 'Ganga Agro Machinery Pvt. Ltd.', brand: 'Ganga', tagline: 'Tractors · Implements · Genuine Spares',
    owner: 'Hasmukh Patel', ownerSalutation: 'Mr.', companyType: 'Private Limited', gstin: '24AABCG1234F1Z5', pan: 'AABCG1234F', msme: 'UDYAM-GJ-24-0012345',
    email: 'accounts@gangaagro.example', mobile: '+91 98250 12345', address1: 'Plot 14, GIDC Industrial Estate', address2: 'Gondal Road',
    city: 'Rajkot', taluka: 'Rajkot', district: 'Rajkot', state: 'Gujarat', country: 'India', pin: '360004',
    website: 'www.gangaagro.example', whatsapp: '+91 98250 12345', facebook: '', instagram: '', linkedin: '', youtube: '',
    currency: 'INR',
    owners: [
      { id: 'own1', code: 'OWN-01', salutation: 'Mr.', name: 'Hasmukh Patel', designation: 'Managing Director', mobile: '+91 98250 12345', email: 'hasmukh@gangaagro.example', share: 60 },
      { id: 'own2', code: 'OWN-02', salutation: 'Mrs.', name: 'Sunita Patel', designation: 'Director', mobile: '+91 98250 54321', email: 'sunita@gangaagro.example', share: 40 },
    ],
    contacts: [
      { id: 'ct1', department: 'Management', label: 'Head office', email: 'accounts@gangaagro.example', mobile: '+91 98250 12345', whatsapp: '+91 98250 12345' },
      { id: 'ct2', department: 'Sales & Marketing', label: 'Priya Shah', email: 'sales@gangaagro.example', mobile: '+91 98250 11001', whatsapp: '+91 98250 11001' },
      { id: 'ct3', department: 'Finance & Accounts', label: 'Nirali Joshi', email: 'finance@gangaagro.example', mobile: '+91 98250 11005', whatsapp: '' },
    ],
    socialLinks: [{ id: 'sl1', platform: 'IndiaMART', url: 'https://www.indiamart.com/ganga-agro' }],
  }

  const companies: Database['companies'] = [
    company,
    blankCompany({ id: 'org2', code: 'CO02', name: 'Ganga Spares & Services', brand: 'Ganga Spares', companyType: 'Partnership', gstin: '24AABCG5678K1Z2', city: 'Jasdan', taluka: 'Jasdan', district: 'Rajkot' }),
  ]

  /* -------------------------------- branches -------------------------------- */
  const branches: Branch[] = [
    {
      id: 'br1', companyId: 'org1', code: 'BR01', name: 'Rajkot Head Office', contact: '+91 281 2345678', address: 'GIDC Industrial Estate, Rajkot', status: 'Open',
      description: 'Owned premises. Head office, accounts and main stores.', telephone: '+91 281 2345678', fax: '+91 281 2345679',
      contacts: [
        { id: 'bc1', name: 'Hasmukh Patel', mobile: '+91 98250 12345', whatsapp: '+91 98250 12345', email: 'hasmukh@gangaagro.example' },
        { id: 'bc2', name: 'Priya Shah', mobile: '+91 98250 11001', whatsapp: '+91 98250 11001', email: 'sales@gangaagro.example' },
      ],
      documents: [], country: 'India', state: 'Gujarat', district: 'Rajkot', taluka: 'Rajkot', city: 'Rajkot', pin: '360004', address2: 'Gondal Road',
    },
    {
      id: 'br2', companyId: 'org1', code: 'BR02', name: 'Jasdan Works', contact: '+91 2821 223344', address: 'Bhadla Road, Jasdan', status: 'Open',
      description: 'Rented factory shed. Fabrication and tractor assembly.', telephone: '+91 2821 223344', fax: '',
      contacts: [{ id: 'bc3', name: 'Dinesh Vaghela', mobile: '+91 98250 11004', whatsapp: '+91 98250 11004', email: 'works@gangaagro.example' }],
      documents: [], country: 'India', state: 'Gujarat', district: 'Rajkot', taluka: 'Jasdan', city: 'Jasdan', pin: '360050', address2: '',
    },
    {
      id: 'br3', companyId: 'org1', code: 'BR03', name: 'Morbi Depot', contact: '+91 2822 334455', address: 'Highway Chokdi, Morbi', status: 'Open',
      description: 'Rented godown. Spares depot and service point.', telephone: '+91 2822 334455', fax: '',
      contacts: [{ id: 'bc4', name: 'Bharat Chauhan', mobile: '+91 98250 11007', whatsapp: '+91 98250 11007', email: 'morbi@gangaagro.example' }],
      documents: [], country: 'India', state: 'Gujarat', district: 'Morbi', taluka: 'Morbi', city: 'Morbi', pin: '363641', address2: '',
    },
    {
      id: 'br4', companyId: 'org1', code: 'BR04', name: 'Ahmedabad Sales Office', contact: '+91 79 40012345', address: 'SG Highway, Ahmedabad', status: 'Closed',
      description: 'Closed. Lease was not renewed; records kept for reference.', telephone: '+91 79 40012345', fax: '',
      contacts: [], documents: [], country: 'India', state: 'Gujarat', district: 'Ahmedabad', taluka: 'Ahmedabad City', city: 'Ahmedabad', pin: '380054', address2: '',
    },
  ]
  const departments: Department[] = companies.flatMap((c) => departmentsFor(c.id))
  const letter = (code: string) => departments.find((d) => d.companyId === 'org1' && d.code === code)!
  for (const [code, branchIds] of [['B', ['br1']], ['C', ['br2']], ['D', ['br1']], ['E', ['br1']], ['G', ['br1']], ['J', ['br3']]] as Array<[string, string[]]>) letter(code).branchIds = branchIds
  const designations: Designation[] = [
    { id: 'ds1', branchId: 'br1', departmentId: letter('B').id, name: 'Sales Manager', person: 'Priya Shah', contact: '+91 98250 11001' },
    { id: 'ds2', branchId: 'br1', departmentId: letter('D').id, name: 'Purchase Officer', person: 'Kunal Mehta', contact: '+91 98250 11002' },
    { id: 'ds3', branchId: 'br1', departmentId: letter('D').id, name: 'Store Keeper', person: 'Rajesh Solanki', contact: '+91 98250 11003' },
    { id: 'ds4', branchId: 'br2', departmentId: letter('C').id, name: 'Production Supervisor', person: 'Dinesh Vaghela', contact: '+91 98250 11004' },
    { id: 'ds5', branchId: 'br1', departmentId: letter('E').id, name: 'Accountant', person: 'Nirali Joshi', contact: '+91 98250 11005' },
    { id: 'ds6', branchId: 'br1', departmentId: letter('G').id, name: 'HR Executive', person: 'Meera Pandya', contact: '+91 98250 11006' },
    { id: 'ds7', branchId: 'br3', departmentId: letter('J').id, name: 'Service Engineer', person: 'Bharat Chauhan', contact: '+91 98250 11007' },
  ]

  /* ----------------------------------- admin ----------------------------------- */
  const access = (map: Partial<Record<string, Access>>, fallback: Access = 'none'): Record<string, Access> =>
    Object.fromEntries(ACCESS_GROUPS.map((g) => [g.id, map[g.id] ?? fallback]))
  const roles: Role[] = [
    { id: 'role1', name: 'Administrator', description: 'Full access to every module and security setting', access: access({}, 'edit') },
    { id: 'role2', name: 'Sales Manager', description: 'Read-only view of the company profile', access: access({ dashboard: 'view', company: 'view' }) },
    { id: 'role3', name: 'Accountant', description: 'Read-only view of the company profile', access: access({ dashboard: 'view', company: 'view' }) },
    { id: 'role4', name: 'Store Keeper', description: 'Dashboard only', access: access({ dashboard: 'view' }) },
    { id: 'role5', name: 'Director', description: 'Company-wide oversight; manages master drop-down lists', access: access({ admin: 'view', settings: 'view' }, 'edit') },
  ]
  const users: User[] = [
    { id: 'u1', username: 'admin', password: 'admin123', name: 'Hasmukh Patel', roleId: 'role1', email: 'admin@gangaagro.example', status: 'Active', companyId: 'org1' },
    { id: 'u2', username: 'manager', password: 'manager123', name: 'Priya Shah', roleId: 'role2', email: 'priya@gangaagro.example', status: 'Active', companyId: 'org1' },
    { id: 'u3', username: 'accounts', password: 'accounts123', name: 'Nirali Joshi', roleId: 'role3', email: 'nirali@gangaagro.example', status: 'Active', companyId: 'org1' },
    { id: 'u4', username: 'store', password: 'store123', name: 'Rajesh Solanki', roleId: 'role4', email: 'rajesh@gangaagro.example', status: 'Active', companyId: 'org1' },
    { id: 'u5', username: 'director', password: 'director123', name: 'Kiran Patel', roleId: 'role5', email: 'director@gangaagro.example', status: 'Active', companyId: 'org1' },
  ]

  const now = new Date()
  const financialYearStart = `${now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1}-04-01`

  return {
    version: DB_VERSION, seededAt: now.toISOString(), financialYearStart, dropdowns: seedDropdowns(),
    companies, branches, departments, designations, roles, users,
    activity: [{ id: 'act1', at: iso(14), user: 'Hasmukh Patel', action: 'System', entity: 'erp', detail: 'Demo data installed' }],
    trash: [],
  }
}
