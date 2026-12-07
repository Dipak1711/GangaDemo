import type { LucideIcon } from 'lucide-react'
import {
  Activity, Archive, Building, Building2, Cog, Database as DatabaseIcon, KeyRound, LayoutDashboard, LayoutGrid, ListOrdered, Lock,
  Network, Recycle, Settings2, ShieldCheck, Store, UserCog, UserRound, UserRoundCheck,
} from 'lucide-react'

export type SectionId = 'main' | 'company' | 'admin' | 'settings'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  description: string
  section: SectionId
  /** Role access group. */
  access: string
}

export interface NavSection {
  id: SectionId
  title: string
  icon: LucideIcon
  tone: string
}

export const SECTIONS: NavSection[] = [
  { id: 'main', title: 'Main Menu', icon: LayoutGrid, tone: 'bg-[#dbeafe] text-[#1d4ed8] dark:bg-[#1e3a8a]/40 dark:text-[#93c5fd]' },
  { id: 'company', title: 'Company Profile', icon: Building2, tone: 'bg-cyan-100 text-cyan-700' },
  { id: 'admin', title: 'Admin / Security', icon: ShieldCheck, tone: 'bg-rose-100 text-rose-700' },
  { id: 'settings', title: 'Settings', icon: Cog, tone: 'bg-amber-100 text-amber-700' },
]

const n = (section: SectionId, access: string, to: string, label: string, icon: LucideIcon, description: string): NavItem => ({ to, label, icon, description, section, access })

export const NAV_ITEMS: NavItem[] = [
  n('main', 'dashboard', '/', 'Dashboard', LayoutDashboard, 'Business health at a glance'),

  n('company', 'company', '/company/profile', 'My Profile', Building2, 'Company identity, GST and contact details'),
  n('company', 'company', '/company/owners', 'Owner Profile', UserRound, 'Proprietor, partners or directors'),
  n('company', 'company', '/company/branches', 'Branches', Store, 'Offices, works and depots'),
  n('company', 'company', '/company/departments', 'Department', Network, 'Departments per branch'),
  n('company', 'company', '/company/designations', 'Designation', UserRoundCheck, 'Designations and responsible persons'),

  n('admin', 'admin', '/admin/organizations', 'Company Profiles', Building, 'Organisations'),
  n('admin', 'admin', '/admin/users', 'User Assignments', UserCog, 'Users and their roles'),
  n('admin', 'admin', '/admin/roles', 'Roles & Permissions', KeyRound, 'Access matrix per module'),
  n('admin', 'admin', '/admin/dropdowns', 'Drop-down Lists', ListOrdered, 'Master options used in drop-downs across the app'),
  n('admin', 'admin', '/admin/activity', 'Activity Log', Activity, 'Audit trail'),
  n('admin', 'admin', '/admin/switch', 'Switch Profile', Lock, 'Change active company'),

  n('settings', 'settings', '/settings/config', 'ERP Configuration', Settings2, 'Financial year and currency'),
  n('settings', 'settings', '/settings/data', 'Backup & Data', DatabaseIcon, 'Export, import and reset'),
  n('settings', 'settings', '/settings/recycle', 'Recycling', Recycle, 'Restore deleted records'),
  n('settings', 'settings', '/settings/sitemap', 'Sitemap', Archive, 'Every screen in one place'),
]

export function navItemFor(pathname: string): NavItem | undefined {
  const clean = pathname.replace(/\/+$/, '') || '/'
  return NAV_ITEMS.find((item) => item.to === clean)
}

