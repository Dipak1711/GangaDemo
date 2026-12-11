/** The page components of Department D, one per tab. */
import { ResourcePage } from '@/erp/resource'
import { PurchaseDashboardPage } from './dashboard'
import { AlertsPage, AvailabilityPage, LedgerPage, REORDER_LEVELS, ReservationsPage, StockLevelsPage, ValuationPage, WAREHOUSES } from './inventory'
import { InvoicesPage, ReturnsPage } from './invoices'
import { ORDERS, PurchaseApprovalsPage } from './orders'
import { GoodsReceiptsPage, InspectionsPage, SHIPMENTS } from './receiving'
import { PlanningPage, REQUISITIONS } from './requisitions'
import { ProcurementReportsPage } from './reports'
import { RFQS } from './rfq'
import { StockDocPage } from './stockops'
import { VENDORS, VendorPerformancePage } from './vendors'

export const DashboardPage = PurchaseDashboardPage
export const VendorsPage = () => <ResourcePage key="purchase-vendors" def={VENDORS} />
export const VendorScorecardPage = VendorPerformancePage
export const RequisitionsPage = () => <ResourcePage key="purchase-requisitions" def={REQUISITIONS} />
export const PurchasePlanningPage = PlanningPage
export const RfqsPage = () => <ResourcePage key="purchase-rfqs" def={RFQS} />
export const OrdersPage = () => <ResourcePage key="purchase-orders" def={ORDERS} />
export const ApprovalsPage = PurchaseApprovalsPage
export const GrnsPage = GoodsReceiptsPage
export const InspectionPage = InspectionsPage
export const ShipmentsPage = () => <ResourcePage key="purchase-shipments" def={SHIPMENTS} />
export const InvoicePage = InvoicesPage
export const SupplierReturnsPage = ReturnsPage
export const StockPage = StockLevelsPage
export const StockLedgerPage = LedgerPage
export const ReservationPage = ReservationsPage
export const MaterialAvailabilityPage = AvailabilityPage
export const StockAlertsPage = AlertsPage
export const ReorderLevelsPage = () => <ResourcePage key="inventory-levels" def={REORDER_LEVELS} />
export const WarehousePage = () => <ResourcePage key="inventory-warehouses" def={WAREHOUSES} />
export const StockValuationPage = ValuationPage
export const IssuesPage = () => <StockDocPage type="issue" />
export const MaterialReturnsPage = () => <StockDocPage type="return" />
export const TransfersPage = () => <StockDocPage type="transfer" />
export const AdjustmentsPage = () => <StockDocPage type="adjustment" />
export const AuditsPage = () => <StockDocPage type="audit" />
export const ReportsPage = ProcurementReportsPage
