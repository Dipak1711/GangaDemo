/**
 * Department C, Engineering, Design & Production: the menu group, its tabs and its routes.
 * One place describes it, so ErpApp only needs to add the group and the routes.
 */
import { lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'
import { Route } from 'react-router-dom'
import { CalendarRange, ClipboardList, Factory, Layers, PackageCheck, PencilRuler, Package, ShieldCheck } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { NavEntry } from '@/erp/Sidebar'
import { SectionTabs, type SectionTab } from '@/erp/SectionTabs'

type Page = LazyExoticComponent<ComponentType>
const pick = (load: () => Promise<Record<string, unknown>>, name: string): Page => lazy(() => load().then((m) => ({ default: m[name] as ComponentType })))
const pages = () => import('@/modules/production/pages')

interface TabDef { path: string; text: string; permission: string; page: Page }
interface SectionDef { text: string; icon: LucideIcon; tabs: TabDef[] }

const tab = (path: string, text: string, permission: string, name: string): TabDef => ({ path, text, permission, page: pick(pages, name) })

export const PRODUCTION_SECTIONS: SectionDef[] = [
  { text: 'Engineering & Products', icon: Package, tabs: [tab('products', 'Product Management', 'eng.read', 'ProductsPage'), tab('specs', 'Product Specifications', 'eng.read', 'SpecsPage')] },
  { text: 'Drawings & Design', icon: PencilRuler, tabs: [tab('drawings', 'Drawings', 'eng.read', 'DrawingsPage'), tab('drawing-approval', 'Revisions & Approvals', 'eng.approve', 'DrawingApprovalPage')] },
  { text: 'Bill of Materials', icon: Layers, tabs: [tab('bom', 'BOM Management', 'bom.read', 'BomPage'), tab('bom-revisions', 'BOM Revisions', 'bom.approve', 'BomApprovalPage')] },
  { text: 'Production Planning', icon: CalendarRange, tabs: [tab('schedule', 'Production Schedule', 'prod.read', 'SchedulePage'), tab('orders', 'Production Orders', 'prod.read', 'OrdersPage')] },
  { text: 'Production Operations', icon: Factory, tabs: [tab('job-cards', 'Job Cards', 'prod.read', 'JobCardsPage'), tab('consumption', 'Material Consumption', 'prod.read', 'ConsumptionPage'), tab('wip', 'Work-in-Progress', 'prod.read', 'WipPage'), tab('workforce', 'Workforce', 'prod.read', 'WorkforcePage')] },
  { text: 'Quality Control', icon: ShieldCheck, tabs: [tab('inspections', 'Inspections', 'quality.read', 'InspectionsPage'), tab('rejections', 'Rejections & Rework', 'quality.read', 'RejectionsPage')] },
  { text: 'Finished Goods & Costing', icon: PackageCheck, tabs: [tab('completion', 'Production Completion', 'prod.read', 'CompletionPage'), tab('costs', 'Cost Summaries', 'costing.read', 'CostsPage')] },
]

const href = (path: string) => `/production/${path}`

/** Sidebar entries for the group; each opens the first tab and stays lit on the others. */
export function productionNav(can: (permission: string) => boolean): NavEntry[] {
  return PRODUCTION_SECTIONS.map((s) => {
    const open = s.tabs.filter((t) => can(t.permission))
    return { to: href((open[0] ?? s.tabs[0]).path), text: s.text, icon: s.icon ?? ClipboardList, also: s.tabs.map((t) => href(t.path)), show: open.length > 0 }
  })
}

/** One route per tab the user may open, each with its section's tab strip. */
export function productionRoutes(can: (permission: string) => boolean, wrap: (element: ReactNode) => ReactNode = (e) => e) {
  return PRODUCTION_SECTIONS.flatMap((s) => {
    const strip: SectionTab[] = s.tabs.map((t) => ({ to: href(t.path), text: t.text, show: can(t.permission) }))
    return s.tabs.filter((t) => can(t.permission)).map((t) => {
      const Page = t.page
      return <Route key={t.path} path={href(t.path)} element={wrap(<SectionTabs tabs={strip}><Page /></SectionTabs>)} />
    })
  })
}
