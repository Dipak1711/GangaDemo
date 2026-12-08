import { lazy, type ComponentType, type ReactElement } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from '@/components/layout/AppLayout'
import { LoginPage } from '@/pages/LoginPage'
import { useAuth } from '@/store/AuthContext'

type Loader = () => Promise<Record<string, unknown>>
type Props = Record<string, unknown>

/** Lazy-load a named export, optionally pre-binding props. */
const L = (loader: Loader, name: string, props?: Props) =>
  lazy(() =>
    loader().then((m) => {
      const Component = m[name] as ComponentType<Props>
      return { default: props ? () => <Component {...props} /> : (Component as ComponentType) }
    }),
  )

const departments = () => import('@/pages/DepartmentPages')
const admin = () => import('@/pages/AdminPages')
const settings = () => import('@/pages/SettingsPages')
const profile = () => import('@/pages/ProfilePage')
const demo = () => import('@/erp/demo')
const work = () => import('@/erp/work')
const sales = () => import('@/erp/sales')
const organisation = () => import('@/modules/management/organisation/pages')

/** Screens shared with the Supabase version, working on browser data here. */
const DemoSession = L(demo, 'DemoSession')
const MASTERS = ['customers', 'vendors', 'items', 'categories', 'units', 'conversions', 'warehouses', 'transporters', 'tax-codes', 'countries', 'states', 'currencies']
const NEW_ROUTES: Array<[string, ComponentType]> = [
  ['/tasks', L(work, 'TasksPage')],
  ['/approvals', L(work, 'ApprovalsPage')],
  ['/notifications', L(work, 'NotificationsPage')],
  ['/documents', L(() => import('@/erp/documents'), 'DocumentsPage')],
  ['/management/organisation', L(organisation, 'OrganisationPage')],
  ['/management/responsibilities', L(organisation, 'ResponsibilitiesPage')],
  ['/management/announcements', L(organisation, 'AnnouncementsPage')],
  ['/quotations', L(sales, 'QuotationsPage')],
  ['/sales-orders', L(sales, 'SalesOrdersPage')],
  ...['employees', 'workflows', 'leads', 'enquiries', 'follow-ups', ...MASTERS].map((name): [string, ComponentType] => [`/${name}`, L(demo, 'Resource', { name })]),
]

const ROUTES: Array<[string, ComponentType]> = [
  ['/', L(() => import('@/pages/DashboardPage'), 'DashboardPage')],

  ['/company/profile', L(profile, 'ProfilePage')],
  ['/company/branches', L(() => import('@/pages/BranchesPage'), 'BranchesPage')],
  ['/company/departments', L(departments, 'DepartmentsPage')],
  ['/company/designations', L(departments, 'DesignationsPage')],

  ['/admin/users', L(admin, 'UsersPage')],
  ['/admin/roles', L(admin, 'RolesPage')],
  ['/admin/dropdowns', L(() => import('@/pages/DropdownListsPage'), 'DropdownListsPage')],
  ['/admin/activity', L(admin, 'ActivityPage')],

  ['/settings/config', L(settings, 'ConfigPage')],
  ['/settings/data', L(settings, 'DataPage')],
  ['/settings/recycle', L(settings, 'RecyclePage')],
  ['/settings/sitemap', L(settings, 'SitemapPage')],
]

export default function App(): ReactElement {
  const { user } = useAuth()
  if (!user) return <LoginPage />
  return (
    <Routes>
      <Route element={<AppLayout />}>
        {ROUTES.map(([path, Page]) => (
          <Route key={path} path={path} element={<Page />} />
        ))}
        <Route element={<DemoSession />}>
          {NEW_ROUTES.map(([path, Page]) => (
            <Route key={path} path={path} element={<Page />} />
          ))}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
