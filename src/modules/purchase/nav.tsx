/**
 * Department D, Purchase, Supply Chain and Warehouse: the menu group, its tabs and its routes.
 * One place describes it, so ErpApp only adds the group and the routes. A tab's permission may list alternatives with "|".
 */
import { lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'
import { Route } from 'react-router-dom'
import { ArrowLeftRight, BarChart3, Boxes, ClipboardList, FileBarChart, PackageCheck, Receipt, Scale, ShoppingBag, Truck } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { NavEntry } from '@/erp/Sidebar'
import { SectionTabs, type SectionTab } from '@/erp/SectionTabs'
import { anyOf } from './shared'

type Page = LazyExoticComponent<ComponentType>
const pages = () => import('@/modules/purchase/pages')
const pick = (name: string): Page => lazy(() => pages().then((m) => ({ default: (m as unknown as Record<string, ComponentType>)[name] })))

interface TabDef { base: 'purchase' | 'inventory'; path: string; text: string; permission: string; page: Page }
interface SectionDef { text: string; icon: LucideIcon; tabs: TabDef[] }
const tab = (base: TabDef['base'], path: string, text: string, permission: string, name: string): TabDef => ({ base, path, text, permission, page: pick(name) })
const p = (path: string, text: string, permission: string, name: string) => tab('purchase', path, text, permission, name)
const i = (path: string, text: string, permission: string, name: string) => tab('inventory', path, text, permission, name)

export const PURCHASE_SECTIONS: SectionDef[] = [
  { text: 'Purchase Dashboard', icon: BarChart3, tabs: [p('dashboard', 'Dashboard', 'purchase.report.read|purchase.requisition.read|purchase.grn.read|purchase.po.read|inventory.read', 'DashboardPage')] },
  { text: 'Vendors', icon: Truck, tabs: [p('vendors', 'Vendors', 'vendors.read', 'VendorsPage'), p('vendor-performance', 'Performance', 'purchase.report.read', 'VendorScorecardPage')] },
  { text: 'Requisitions & Planning', icon: ClipboardList, tabs: [p('requisitions', 'Requisitions', 'purchase.requisition.read', 'RequisitionsPage'), p('planning', 'Purchase planning', 'inventory.read|purchase.requisition.manage', 'PurchasePlanningPage')] },
  { text: 'RFQ & Quotations', icon: Scale, tabs: [p('rfqs', 'RFQs and comparison', 'purchase.rfq.read', 'RfqsPage')] },
  { text: 'Purchase Orders', icon: ShoppingBag, tabs: [p('orders', 'Purchase orders', 'purchase.po.read', 'OrdersPage'), p('approvals', 'Approvals', 'purchase.requisition.approve|purchase.po.approve|inventory.approve', 'ApprovalsPage')] },
  { text: 'Receiving & Quality', icon: PackageCheck, tabs: [p('grns', 'Goods receipts', 'purchase.grn.read', 'GrnsPage'), p('inspections', 'Inspection', 'purchase.grn.read|quality.read', 'InspectionPage'), p('shipments', 'Inward shipments', 'purchase.grn.read', 'ShipmentsPage')] },
  { text: 'Invoices & Returns', icon: Receipt, tabs: [p('invoices', 'Supplier invoices', 'purchase.invoice.read', 'InvoicePage'), p('returns', 'Returns and claims', 'purchase.return.read', 'SupplierReturnsPage')] },
  { text: 'Inventory', icon: Boxes, tabs: [
    i('stock', 'Stock levels', 'inventory.read', 'StockPage'), i('ledger', 'Stock ledger', 'inventory.read', 'StockLedgerPage'), i('reservations', 'Reservations', 'inventory.read', 'ReservationPage'),
    i('availability', 'Availability', 'inventory.read', 'MaterialAvailabilityPage'), i('alerts', 'Alerts', 'inventory.read', 'StockAlertsPage'), i('levels', 'Reorder levels', 'inventory.read', 'ReorderLevelsPage'),
    i('warehouses', 'Warehouses and bins', 'warehouses.read', 'WarehousePage'), i('valuation', 'Valuation', 'inventory.valuation.read', 'StockValuationPage'),
  ] },
  { text: 'Stock Operations', icon: ArrowLeftRight, tabs: [i('issues', 'Material issue', 'inventory.read', 'IssuesPage'), i('returns', 'Returns', 'inventory.read', 'MaterialReturnsPage'), i('transfers', 'Transfers', 'inventory.read', 'TransfersPage'), i('adjustments', 'Adjustments', 'inventory.read', 'AdjustmentsPage'), i('audits', 'Audits', 'inventory.read', 'AuditsPage')] },
  { text: 'Procurement Reports', icon: FileBarChart, tabs: [p('reports', 'Reports and analytics', 'purchase.report.read|inventory.read', 'ReportsPage')] },
]

const href = (t: TabDef) => `/${t.base}/${t.path}`

export function purchaseNav(can: (permission: string) => boolean): NavEntry[] {
  return PURCHASE_SECTIONS.map((s) => {
    const open = s.tabs.filter((t) => anyOf(can, t.permission))
    return { to: href(open[0] ?? s.tabs[0]), text: s.text, icon: s.icon, also: s.tabs.map(href), show: open.length > 0 }
  })
}

export function purchaseRoutes(can: (permission: string) => boolean, wrap: (element: ReactNode) => ReactNode = (e) => e) {
  return PURCHASE_SECTIONS.flatMap((s) => {
    const strip: SectionTab[] = s.tabs.map((t) => ({ to: href(t), text: t.text, show: anyOf(can, t.permission) }))
    return s.tabs.filter((t) => anyOf(can, t.permission)).map((t) => {
      const Page = t.page
      return <Route key={href(t)} path={href(t)} element={wrap(<SectionTabs tabs={strip}><Page /></SectionTabs>)} />
    })
  })
}
