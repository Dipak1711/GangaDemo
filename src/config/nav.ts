import type { LucideIcon } from 'lucide-react'
import {
  Activity, Archive, Building2, Cog, Database as DatabaseIcon, KeyRound, LayoutDashboard, LayoutGrid, ListOrdered,
  Network, Recycle, Settings2, ShieldCheck, Store, UserCog, UserRoundCheck,
} from 'lucide-react'

export type SectionId = 'main' | 'company' | 'admin' | 'settings'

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
  { id: 'company', title: 'Company Profile', icon: Building2 },
  { id: 'admin', title: 'Admin / Security', icon: ShieldCheck },
  { id: 'settings', title: 'Settings', icon: Cog },
]

const n = (section: SectionId, access: string, to: string, label: string, icon: LucideIcon): NavItem => ({ to, label, icon, section, access })

export const NAV_ITEMS: NavItem[] = [
  n('main', 'dashboard', '/', 'Dashboard', LayoutDashboard),

  n('company', 'company', '/company/profile', 'My Profile', Building2),
  n('company', 'company', '/company/branches', 'Branches', Store),
  n('company', 'company', '/company/departments', 'Department', Network),
  n('company', 'company', '/company/designations', 'Designation', UserRoundCheck),

  n('admin', 'admin', '/admin/users', 'User Assignments', UserCog),
  n('admin', 'admin', '/admin/roles', 'Roles & Permissions', KeyRound),
  n('admin', 'admin', '/admin/dropdowns', 'Drop-down Lists', ListOrdered),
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

