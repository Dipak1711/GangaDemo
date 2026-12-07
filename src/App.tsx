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

const ROUTES: Array<[string, ComponentType]> = [
  ['/', L(() => import('@/pages/DashboardPage'), 'DashboardPage')],

  ['/company/profile', L(profile, 'ProfilePage')],
  ['/company/owners', L(profile, 'OwnerProfilePage')],
  ['/company/branches', L(() => import('@/pages/BranchesPage'), 'BranchesPage')],
  ['/company/departments', L(departments, 'DepartmentsPage')],
  ['/company/designations', L(departments, 'DesignationsPage')],

  ['/admin/organizations', L(admin, 'OrganizationsPage')],
  ['/admin/users', L(admin, 'UsersPage')],
  ['/admin/roles', L(admin, 'RolesPage')],
  ['/admin/dropdowns', L(() => import('@/pages/DropdownListsPage'), 'DropdownListsPage')],
  ['/admin/activity', L(admin, 'ActivityPage')],
  ['/admin/switch', L(admin, 'SwitchProfilePage')],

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
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
