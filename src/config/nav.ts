import type { LucideIcon } from 'lucide-react'
import {
  Activity, Archive, Building2, Cog, Database as DatabaseIcon, KeyRound, LayoutDashboard, LayoutGrid, ListOrdered,
  Network, Recycle, Settings2, ShieldCheck, Store, UserCog, UserRoundCheck,
  Bell, Boxes, ClipboardCheck, Coins, FileText, FolderTree, Globe, ListTodo, Map, Package, Percent, Route, Ruler, Shuffle, Truck, UserRound, Users, Warehouse,
  FileSpreadsheet, MessageSquare, PhoneCall, ShoppingCart, Sprout, Briefcase, ClipboardList, Megaphone,
} from 'lucide-react'

export type SectionId = 'main' | 'management' | 'sales' | 'company' | 'masters' | 'admin' | 'settings'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  section: SectionId
  /** Role access group. */
  access: string
}

export interface NavSection {
  id: SectionId
  title: string
  icon: LucideIcon
}

export const SECTIONS: NavSection[] = [
  { id: 'main', title: 'Main Menu', icon: LayoutGrid },
  { id: 'management', title: 'Management', icon: Briefcase },
  { id: 'sales', title: 'Sales & CRM', icon: ShoppingCart },
  { id: 'company', title: 'Company Profile', icon: Building2 },
  { id: 'masters', title: 'Master Data', icon: Boxes },
  { id: 'admin', title: 'Admin / Security', icon: ShieldCheck },
  { id: 'settings', title: 'Settings', icon: Cog },
]

const n = (section: SectionId, access: string, to: string, label: string, icon: LucideIcon): NavItem => ({ to, label, icon, section, access })

export const NAV_ITEMS: NavItem[] = [
  n('main', 'dashboard', '/', 'Dashboard', LayoutDashboard),

  n('main', 'dashboard', '/tasks', 'Tasks', ListTodo),
  n('main', 'dashboard', '/approvals', 'Approvals', ClipboardCheck),
  n('main', 'dashboard', '/notifications', 'Notifications', Bell),
  n('main', 'dashboard', '/documents', 'Documents', FileText),

  n('management', 'dashboard', '/management/organisation', 'Organisation', Network),
  n('management', 'dashboard', '/management/responsibilities', 'Responsibilities', ClipboardList),
  n('management', 'dashboard', '/management/announcements', 'Announcements', Megaphone),

  n('sales', 'dashboard', '/leads', 'Leads', Sprout),
  n('sales', 'dashboard', '/enquiries', 'Enquiries', MessageSquare),
  n('sales', 'dashboard', '/follow-ups', 'Follow-ups', PhoneCall),
  n('sales', 'dashboard', '/quotations', 'Quotations', FileSpreadsheet),
  n('sales', 'dashboard', '/sales-orders', 'Sales orders', ShoppingCart),

  n('company', 'company', '/company/profile', 'My Profile', Building2),
  n('company', 'company', '/company/branches', 'Branches', Store),
  n('company', 'company', '/company/departments', 'Department', Network),
  n('company', 'company', '/company/designations', 'Designation', UserRoundCheck),

  n('company', 'dashboard', '/employees', 'Employees', Users),

  n('masters', 'dashboard', '/customers', 'Customers', UserRound),
  n('masters', 'dashboard', '/vendors', 'Vendors', Truck),
  n('masters', 'dashboard', '/items', 'Products & materials', Package),
  n('masters', 'dashboard', '/categories', 'Item categories', FolderTree),
  n('masters', 'dashboard', '/units', 'Units', Ruler),
  n('masters', 'dashboard', '/conversions', 'Unit conversions', Shuffle),
  n('masters', 'dashboard', '/warehouses', 'Warehouses', Warehouse),
  n('masters', 'dashboard', '/transporters', 'Transporters', Boxes),
  n('masters', 'dashboard', '/tax-codes', 'Tax codes', Percent),
  n('masters', 'dashboard', '/countries', 'Countries', Globe),
  n('masters', 'dashboard', '/states', 'States', Map),
  n('masters', 'dashboard', '/currencies', 'Currencies', Coins),

  n('admin', 'admin', '/admin/users', 'User Assignments', UserCog),
  n('admin', 'admin', '/admin/roles', 'Roles & Permissions', KeyRound),
  n('admin', 'admin', '/admin/dropdowns', 'Drop-down Lists', ListOrdered),
  n('admin', 'dashboard', '/workflows', 'Workflows', Route),
  n('admin', 'admin', '/admin/activity', 'Activity Log', Activity),

  n('settings', 'settings', '/settings/config', 'ERP Configuration', Settings2),
  n('settings', 'settings', '/settings/data', 'Backup & Data', DatabaseIcon),
  n('settings', 'settings', '/settings/recycle', 'Recycling', Recycle),
  n('settings', 'settings', '/settings/sitemap', 'Sitemap', Archive),
]

export function navItemFor(pathname: string): NavItem | undefined {
  const clean = pathname.replace(/\/+$/, '') || '/'
  return NAV_ITEMS.find((item) => item.to === clean)
}

