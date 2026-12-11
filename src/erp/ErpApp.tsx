/** The Supabase version of the app: sign-in, layout, dashboard and pages. */
import { Suspense, lazy, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Activity, Bell, ClipboardCheck, FileText, KeyRound, LayoutDashboard, ListTodo, LogOut, Menu, Settings2, UserCog, Boxes, Building2, LayoutGrid, PanelLeft, ShieldCheck, Briefcase, ClipboardList, Megaphone, Network, Compass, Target, Flag, Crosshair, Gauge, CalendarClock, Gavel, ShieldAlert, AlertTriangle, Landmark, BarChart3, Handshake, Warehouse, UsersRound, Globe, Store, LifeBuoy, Factory } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Field, Input, Select } from '@/components/ui/Form'
import { EmptyState, PageHeader, SearchInput } from '@/components/ui/Layout'
import { Modal } from '@/components/ui/Modal'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { client, list, rpc, type Row } from '@/erp/db'
import { SignIn } from '@/erp/SignIn'
import { SessionProvider, useSession } from '@/erp/session'
import { formatDay, formatWhen, label, Loading, Panel, useAction, useLoad } from '@/erp/ui'
import { ResourcePage } from '@/erp/resource'
import { MY_PAGES, MyCalendarPage, MyTodayPage, PersonalRemindersProvider, PersonalTools, usePersonalReminders } from '@/erp/personal'
import { MyNotePage, usePersonalNotes } from '@/erp/notes'
import { CRM_CUSTOMERS } from '@/modules/sales/customers'
import { CRM_LEADS } from '@/modules/sales/leads'
import { CRM_ENQUIRIES } from '@/modules/sales/enquiries'
import { SALES_QUOTATIONS } from '@/modules/sales/quotations'
import { SALES_ORDERS } from '@/modules/sales/orders'
import { SALES_DEALERS, SALES_TERRITORIES } from '@/modules/sales/dealers'
import { SALES_TENDERS } from '@/modules/sales/tenders'
import { SALES_CAMPAIGNS } from '@/modules/sales/campaigns'
import { SALES_CASES } from '@/modules/sales/cases'
import { ChannelPage, CentralOpsPage } from '@/modules/sales/ChannelPages'
const SalesDashboardPage = lazy(() => import('@/modules/sales/Analytics').then((m) => ({ default: m.SalesDashboardPage })))
const SalesTargetsPage = lazy(() => import('@/modules/sales/Analytics').then((m) => ({ default: m.TargetsPage })))
const SalesReportsPage = lazy(() => import('@/modules/sales/Analytics').then((m) => ({ default: m.ReportsPage })))
const SalesApprovalsPage = lazy(() => import('@/modules/sales/ApprovalsPage').then((m) => ({ default: m.ApprovalsPage })))
const FollowUpsPage = lazy(() => import('@/modules/sales/FollowUpsPage').then((m) => ({ default: m.FollowUpsPage })))
import { RESOURCES } from '@/erp/resources'
import { DocumentsPage } from '@/erp/documents'
import { ApprovalsPage, NotificationsPage, TasksPage } from '@/erp/work'
import { AccessPage, ActivityPage, RolesPage, SettingsPage, UsersPage } from '@/erp/admin'
import { SectionTabs, type SectionTab } from '@/erp/SectionTabs'
import { productionNav, productionRoutes } from '@/modules/production/nav'
import { purchaseNav, purchaseRoutes } from '@/modules/purchase/nav'
import { hrNav, hrRoutes } from '@/modules/hr/nav'
import { Sidebar, type NavGroup, type NavEntry } from '@/erp/Sidebar'
import { cn } from '@/lib/utils'

const OrganisationPage = lazy(() => import('@/modules/management/organisation/pages').then((m) => ({ default: m.OrganisationPage })))
const ResponsibilitiesPage = lazy(() => import('@/modules/management/organisation/pages').then((m) => ({ default: m.ResponsibilitiesPage })))
const VisionPage = lazy(() => import('@/modules/management/strategy/pages').then((m) => ({ default: m.VisionPage })))
const StrategicPlansPage = lazy(() => import('@/modules/management/strategy/pages').then((m) => ({ default: m.StrategicPlansPage })))
const InitiativesPage = lazy(() => import('@/modules/management/strategy/pages').then((m) => ({ default: m.InitiativesPage })))
const GoalsPage = lazy(() => import('@/modules/management/goals/pages').then((m) => ({ default: m.GoalsPage })))
const TargetsPage = lazy(() => import('@/modules/management/goals/pages').then((m) => ({ default: m.TargetsPage })))
const PerformancePage = lazy(() => import('@/modules/management/performance/pages').then((m) => ({ default: m.PerformancePage })))
const ReviewsPage = lazy(() => import('@/modules/management/performance/pages').then((m) => ({ default: m.ReviewsPage })))
const MeetingsPage = lazy(() => import('@/modules/management/meetings/pages').then((m) => ({ default: m.MeetingsPage })))
const DecisionsPage = lazy(() => import('@/modules/management/meetings/pages').then((m) => ({ default: m.DecisionsPage })))
const PoliciesPage = lazy(() => import('@/modules/management/policies/pages').then((m) => ({ default: m.PoliciesPage })))
const PolicyApprovalPage = lazy(() => import('@/modules/management/policies/pages').then((m) => ({ default: m.PolicyApprovalPage })))
const RisksPage = lazy(() => import('@/modules/management/risks/pages').then((m) => ({ default: m.RisksPage })))
const IssuesPage = lazy(() => import('@/modules/management/risks/pages').then((m) => ({ default: m.IssuesPage })))
const DropdownListsPage = lazy(() => import('@/modules/company/DropdownListsPage').then((m) => ({ default: m.DropdownListsPage })))
const BranchesPage = lazy(() => import('@/modules/company/BranchesPage').then((m) => ({ default: m.BranchesPage })))
const DepartmentsPage = lazy(() => import('@/modules/company/OrgPages').then((m) => ({ default: m.DepartmentsPage })))
const DesignationsPage = lazy(() => import('@/modules/company/OrgPages').then((m) => ({ default: m.DesignationsPage })))
const ProfilePage = lazy(() => import('@/modules/company/ProfilePage').then((m) => ({ default: m.ProfilePage })))
const BudgetsPage = lazy(() => import('@/modules/management/budgets/pages').then((m) => ({ default: m.BudgetsPage })))
const BudgetApprovalPage = lazy(() => import('@/modules/management/budgets/pages').then((m) => ({ default: m.BudgetApprovalPage })))
const MgmtDashboardPage = lazy(() => import('@/modules/management/dashboard/pages').then((m) => ({ default: m.MgmtDashboardPage })))
const MgmtReportsPage = lazy(() => import('@/modules/management/dashboard/pages').then((m) => ({ default: m.MgmtReportsPage })))
const AnnouncementsPage = lazy(() => import('@/modules/management/organisation/pages').then((m) => ({ default: m.AnnouncementsPage })))

/* ------------------------------------------------------------------ sign-in */

function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="app-canvas grid min-h-screen place-items-center p-6">
      <div className="w-full max-w-[400px] rounded-3xl bg-surface p-8 shadow-panel">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-[14px] bg-linear-to-br from-[#f58a4e] to-[#d9622a] text-lg font-black text-white">G</span>
          <h1 className="text-xl font-extrabold text-navy-900">{title}</h1>
        </div>
        {children}
      </div>
    </div>
  )
}

function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (password.length < 8) return setError('Use at least 8 characters.')
    setBusy(true)
    const { error: failed } = await client().auth.updateUser({ password })
    setBusy(false)
    if (failed) setError(failed.message)
    else onDone()
  }
  return (
    <AuthCard title="Set a new password">
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
        <Field label="New password" error={error}><Input type="password" value={password} autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} /></Field>
        <Button type="submit" loading={busy}>Save password</Button>
      </form>
    </AuthCard>
  )
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const { email } = useSession()
  const { run, busy } = useAction()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const save = async () => {
    const ok = await run(async () => {
      if (next.length < 8) throw new Error('Use at least 8 characters.')
      const check = await client().auth.signInWithPassword({ email, password: current })
      if (check.error) throw new Error('Current password is incorrect.')
      const { error } = await client().auth.updateUser({ password: next })
      if (error) throw new Error(error.message)
    }, 'Password changed.')
    if (ok) onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" title="Change password" footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!current || !next} onClick={() => void save()}>Update password</Button></>}>
      <div className="flex flex-col gap-4">
        <Field label="Current password"><Input type="password" value={current} autoComplete="current-password" onChange={(e) => setCurrent(e.target.value)} /></Field>
        <Field label="New password"><Input type="password" value={next} autoComplete="new-password" onChange={(e) => setNext(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

/* ------------------------------------------------------------------ dashboard, notifications, search */

function Dashboard() {
  const { company, userId, name, can } = useSession()
  // Personal calendar, due banner and note: the user's own, whatever company is open.
  const reminders = usePersonalReminders()
  const notes = usePersonalNotes(userId)
  const { data, error } = useLoad(async () => {
    const soon = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
    const [tasks, waiting, notifications, documents, activity] = await Promise.all([
      list('tasks', { company_id: company!.id, assigned_to: userId }, 'due_date'),
      rpc<Row[]>('my_pending_approvals', { p_company: company!.id }),
      list('notifications', { user_id: userId, read_at: null }, '-id', 20),
      list('documents', { company_id: company!.id }, 'expiry_date'),
      can('audit.read') ? list('audit_log', { company_id: company!.id }, '-id', 8) : Promise.resolve([] as Row[]),
    ])
    return {
      tasks: tasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled'),
      waiting,
      notifications,
      expiring: documents.filter((d) => !d.archived_at && d.expiry_date && d.expiry_date <= soon),
      activity,
    }
  }, [company?.id])
  if (!data) return <Loading error={error} />

  const stat = (text: string, value: number, to: string) => (
    <Link to={to} className="flex min-h-[110px] flex-col justify-between rounded-xl bg-surface p-4 shadow-card ring-1 ring-silver-200 hover:shadow-lift">
      <span className="text-sm font-semibold text-silver-600">{text}</span>
      <span className="text-[32px] font-extrabold text-navy-900">{value}</span>
    </Link>
  )
  const rows = (items: Array<{ key: string | number; to: string; title: ReactNode; side?: ReactNode }>, empty: string) =>
    items.length ? (
      <ul className="divide-y divide-silver-200">
        {items.map((i) => <li key={i.key}><Link to={i.to} className="flex items-center justify-between gap-2 py-2 text-sm hover:bg-silver-50"><span className="text-navy-900">{i.title}</span><span className="text-xs text-silver-600">{i.side}</span></Link></li>)}
      </ul>
    ) : <p className="text-sm text-silver-600">{empty}</p>

  return (
    <>
      <PageHeader title="Dashboard" eyebrow={`Hello, ${name.split(' ')[0]}`} icon={<LayoutDashboard className="h-5 w-5" />} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stat('My open tasks', data.tasks.length, '/tasks')}
        {stat('Waiting for my approval', data.waiting.length, '/approvals')}
        {stat('Unread notifications', data.notifications.length, '/notifications')}
        {stat('Documents expiring in 30 days', data.expiring.length, '/documents')}
      </div>
      <PersonalTools reminders={reminders} notes={notes} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="My tasks">{rows(data.tasks.slice(0, 8).map((t) => ({ key: t.id, to: `/tasks?id=${t.id}`, title: t.title, side: t.due_date ? formatDay(t.due_date) : label(t.status) })), 'No open tasks.')}</Panel>
        <Panel title="Pending approvals">{rows(data.waiting.slice(0, 8).map((r) => ({ key: r.id, to: `/approvals?id=${r.id}`, title: r.title, side: r.requested_by_name })), 'Nothing waiting.')}</Panel>
        <Panel title="Notifications">{rows(data.notifications.slice(0, 8).map((n) => ({ key: n.id, to: '/notifications', title: n.title, side: formatWhen(n.created_at) })), 'No new notifications.')}</Panel>
        <Panel title="Expiring documents">{rows(data.expiring.slice(0, 8).map((d) => ({ key: d.id, to: `/documents?id=${d.id}`, title: d.title, side: formatDay(d.expiry_date) })), 'None.')}</Panel>
        {can('audit.read') ? <Panel title="Recent activity" className="lg:col-span-2">{rows(data.activity.map((a) => ({ key: a.id, to: '/activity', title: `${label(a.action)} · ${label(a.table_name)}`, side: formatWhen(a.at) })), 'No activity.')}</Panel> : null}
      </div>
    </>
  )
}

const RESULT_LINK: Record<string, string> = { employee: '/employees', customer: '/customers', vendor: '/vendors', item: '/items', document: '/documents', task: '/tasks' }

function GlobalSearch() {
  const { company } = useSession()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [term, setTerm] = useState('')
  const [results, setResults] = useState<Row[] | null>(null)
  useEffect(() => setTerm(''), [pathname])
  useEffect(() => {
    setResults(null)
    if (term.trim().length < 2 || !company) return
    let current = true
    const timer = window.setTimeout(() => {
      rpc<Row[]>('search_all', { p_company: company.id, p_term: term }).then((r) => current && setResults(r)).catch(() => current && setResults([]))
    }, 300)
    return () => { current = false; window.clearTimeout(timer) }
  }, [term, company])
  return (
    <div className="relative w-full max-w-md">
      <SearchInput value={term} onChange={setTerm} placeholder="Search…" ariaLabel="Search the ERP" />
      {results ? (
        <div className="absolute top-11 right-0 left-0 z-50 max-h-80 overflow-y-auto rounded-xl bg-surface p-1.5 shadow-panel ring-1 ring-silver-200">
          {results.length === 0 ? <p className="px-2 py-1.5 text-sm text-silver-600">No results.</p> : results.map((r) => (
            <button key={`${r.kind}${r.id}`} type="button" className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-silver-100" onClick={() => { setTerm(''); navigate(`${RESULT_LINK[r.kind]}?id=${r.id}`) }}>
              <span className="text-navy-900">{r.title}</span>
              <span className="text-xs text-silver-600">{label(r.kind)} · {r.detail}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------------ layout */

function Shell() {
  const session = useSession()
  const { company, companies, isAdmin, can, canAnywhere, name } = session
  const location = useLocation()
  const [open, setOpen] = useState(false)
  // the narrow menu is a display preference of this computer
  const [mini, setMini] = useState(() => localStorage.getItem('ganga.sidebar') === 'mini')
  const toggleMini = () => { localStorage.setItem('ganga.sidebar', mini ? 'full' : 'mini'); setMini(!mini) }
  const [changing, setChanging] = useState(false)
  const { run } = useAction()
  useEffect(() => { setOpen(false); window.scrollTo({ top: 0 }) }, [location.pathname, location.search])

  const allowed = (view?: string, shared?: boolean) => (!view ? true : view === 'admin' ? isAdmin : shared ? canAnywhere(view) : can(view))
  const group = (title: string): NavEntry[] => RESOURCES.filter((r) => r.group === title).map((r) => ({ to: `/${r.key}`, text: r.title, icon: r.icon as typeof Bell, show: allowed(r.view, r.shared) }))
  const tab = (to: string, text: string, show: boolean): SectionTab => ({ to: `/management/${to}`, text, show })
  const MGMT_SECTIONS = [
    { text: 'Organisation', icon: Network, tabs: [tab('organisation', 'Organisation', can('management.read')), tab('responsibilities', 'Responsibilities', can('management.read')), tab('announcements', 'Announcements', can('management.read'))] },
    { text: 'Strategy', icon: Target, tabs: [tab('vision', 'Vision and mission', can('strategy.read')), tab('plans', 'Strategic plans', can('strategy.read')), tab('initiatives', 'Initiatives', can('strategy.read'))] },
    { text: 'Goals', icon: Crosshair, tabs: [tab('goals', 'Goals', can('goals.read')), tab('targets', 'Targets', can('goals.read'))] },
    { text: 'Performance', icon: Activity, tabs: [tab('performance', 'Department performance', can('perf.read')), tab('reviews', 'Reviews', can('perf.read'))] },
    { text: 'Meetings', icon: CalendarClock, tabs: [tab('meetings', 'Meetings', can('meeting.read')), tab('decisions', 'Decisions and actions', can('meeting.read'))] },
    { text: 'Policies', icon: FileText, tabs: [tab('policies', 'Policies and SOPs', can('policy.read')), tab('policy-approval', 'Approval', can('policy.approve'))] },
    { text: 'Risks and issues', icon: ShieldAlert, tabs: [tab('risks', 'Risks', can('risk.read')), tab('issues', 'Issues', can('issue.read'))] },
    { text: 'Budgets', icon: Landmark, tabs: [tab('budgets', 'Budgets', can('budget.read')), tab('budget-approval', 'Approval', can('budget.approve'))] },
    { text: 'Dashboard and reports', icon: BarChart3, tabs: [tab('dashboard', 'Dashboard', can('dashboard.read')), tab('reports', 'Reports', can('report.read'))] },
  ]
  const stab = (to: string, text: string, show: boolean): SectionTab => ({ to: `/sales/${to}`, text, show })
  const SALES_SECTIONS = [
    { text: 'Sales Dashboard', icon: BarChart3, tabs: [stab('dashboard', 'Dashboard', can('sales.dashboard.read'))] },
    { text: 'CRM & Customers', icon: UsersRound, tabs: [stab('customers', 'Customers', canAnywhere('crm.customer.read')), stab('leads', 'Leads', can('crm.lead.read')), stab('enquiries', 'Enquiries', can('crm.enquiry.read')), stab('follow-ups', 'Follow-ups', can('crm.activity.manage'))] },
    { text: 'Sales Operations', icon: FileText, tabs: [stab('quotations', 'Quotations', can('crm.quotation.read')), stab('orders', 'Sales Orders', can('crm.order.read')), stab('approvals', 'Pricing & Approvals', can('crm.quotation.approve') || can('crm.order.approve'))] },
    { text: 'Sales Channels', icon: Globe, tabs: [stab('international', 'International', canAnywhere('crm.customer.read')), stab('domestic', 'Domestic', canAnywhere('crm.customer.read')), stab('dealers', 'Dealers & Distributors', can('crm.dealer.read')), stab('territories', 'Territories', can('crm.dealer.read')), stab('government', 'Government & Institutional', canAnywhere('crm.customer.read')), stab('tenders', 'Tenders & Projects', can('crm.tender.read'))] },
    { text: 'Central Sales Operations', icon: Store, tabs: [stab('central', 'Overview', canAnywhere('crm.customer.read'))] },
    { text: 'Marketing', icon: Megaphone, tabs: [stab('campaigns', 'Campaigns & Exhibitions', can('crm.campaign.read'))] },
    { text: 'Customer Service', icon: LifeBuoy, tabs: [stab('cases', 'Complaints, Returns & Service', can('crm.case.read'))] },
    { text: 'Targets & Performance', icon: Target, tabs: [stab('targets', 'Targets', can('sales.dashboard.read'))] },
    { text: 'Reports & Analytics', icon: BarChart3, tabs: [stab('reports', 'Reports', can('sales.dashboard.read'))] },
  ]
  const salesSection = (path: string, element: ReactNode) => <SectionTabs tabs={SALES_SECTIONS.find((x) => x.tabs.some((t) => t.to === `/sales/${path}`))!.tabs}>{element}</SectionTabs>
  const section = (path: string, element: ReactNode) => <SectionTabs tabs={MGMT_SECTIONS.find((x) => x.tabs.some((t) => t.to === `/management/${path}`))!.tabs}>{element}</SectionTabs>
  const nav: NavGroup[] = [
    { title: 'Company Profile', icon: Building2, open: true, entries: group('Organisation') },
    { title: 'Main Menu', icon: LayoutGrid, open: true, entries: [
      { to: '/', text: 'Dashboard', icon: LayoutDashboard, show: true, also: Object.values(MY_PAGES) },
      { to: '/tasks', text: 'Tasks', icon: ListTodo, show: true },
      { to: '/approvals', text: 'Approvals', icon: ClipboardCheck, show: true },
      { to: '/notifications', text: 'Notifications', icon: Bell, show: true },
      { to: '/documents', text: 'Documents', icon: FileText, show: true },
    ] },
    { title: 'Management', icon: Briefcase, entries: MGMT_SECTIONS.map((x) => ({ to: x.tabs[0].to, text: x.text, icon: x.icon, also: x.tabs.map((t) => t.to), show: x.tabs.some((t) => t.show) })) },
    { title: 'Sales & Marketing', icon: Handshake, entries: SALES_SECTIONS.map((x) => ({ to: x.tabs[0].to, text: x.text, icon: x.icon, also: x.tabs.map((t) => t.to), show: x.tabs.some((t) => t.show) })) },
    { title: 'Engineering & Production', icon: Factory, entries: productionNav(can) },
    { title: 'Purchase & Warehouse', icon: Warehouse, entries: purchaseNav(can) },
    { title: 'G – HR & Administration', icon: UsersRound, entries: hrNav(can) },
    { title: 'Master Data', icon: Boxes, entries: group('Master data') },
    { title: 'Admin / Security', icon: ShieldCheck, entries: [
      { to: '/users', text: 'Users & access', icon: UserCog, show: isAdmin },
      { to: '/access', text: 'Access control', icon: LayoutGrid, show: isAdmin },
      { to: '/roles', text: 'Roles & permissions', icon: KeyRound, show: isAdmin },
      ...group('Admin'),
      { to: '/activity', text: 'Activity history', icon: Activity, show: can('audit.read') },
      { to: '/settings', text: 'Settings', icon: Settings2, show: isAdmin },
    ] },
  ]

  // Without a company there is nothing to work in yet; an administrator creates the first one.
  const noCompany = !company && location.pathname !== '/companies' && location.pathname !== '/users'

  return (
    <div className="app-canvas relative flex min-h-screen">
      <Sidebar groups={nav} open={open} mini={mini} onClose={() => setOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 bg-surface/90 px-3 shadow-flat backdrop-blur lg:px-6">
          <button type="button" className="p-1.5 lg:hidden" aria-label="Open navigation" onClick={() => setOpen(true)}><Menu className="h-5 w-5" /></button>
          <button type="button" className="hidden rounded-lg p-1.5 text-navy-700 hover:bg-silver-100 lg:block" aria-label={mini ? 'Widen menu' : 'Narrow menu'} title={mini ? 'Widen menu' : 'Narrow menu'} onClick={toggleMini}><PanelLeft className="h-5 w-5" /></button>
          {company ? <GlobalSearch /> : null}
          <div className="ml-auto flex items-center gap-2">
            {companies.length ? (
              <Select className="max-w-52" aria-label="Company" value={company?.id ?? ''} onChange={(e) => void run(() => session.switchCompany(e.target.value))}>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            ) : null}
            <Link to="/notifications" aria-label="Notifications" className="rounded-lg p-2 text-navy-700 hover:bg-silver-100"><Bell className="h-4 w-4" /></Link>
            <Button variant="ghost" size="sm" title="Change password" onClick={() => setChanging(true)}><span className="hidden max-w-36 truncate sm:inline">{name}</span><KeyRound className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" aria-label="Sign out" onClick={() => void session.signOut()}><LogOut className="h-4 w-4" /></Button>
          </div>
        </header>
        {/* The personal reminders live for the whole session, so the "It is time" alert rings on any page. */}
        <PersonalRemindersProvider userId={session.userId}>
        <main className="flex-1 px-4 py-4 lg:px-6 lg:py-5">
          <div key={`${location.pathname}:${company?.id}`} className="mx-auto flex w-full max-w-[1500px] flex-col gap-4">
            <ErrorBoundary resetKey={location.pathname}>
              <Suspense fallback={<Loading />}>
                {noCompany ? (
                  <EmptyState title={isAdmin ? 'Add your first company' : 'No company assigned to you'} description={isAdmin ? undefined : 'Ask an administrator for access.'} action={isAdmin ? <Link to="/companies?new=1" className="text-sm font-semibold text-sapphire-700 underline">Add company</Link> : undefined} />
                ) : (
                  <Routes>
                    <Route path="/" element={<Dashboard />} />
                    <Route path={MY_PAGES.calendar} element={<MyCalendarPage />} />
                    <Route path={MY_PAGES.today} element={<MyTodayPage />} />
                    <Route path={MY_PAGES.note} element={<MyNotePage />} />
                    <Route path="/tasks" element={<TasksPage />} />
                    <Route path="/approvals" element={<ApprovalsPage />} />
                    <Route path="/notifications" element={<NotificationsPage />} />
                    <Route path="/documents" element={<DocumentsPage />} />
                    {can('management.read') ? <Route path="/management/organisation" element={section('organisation', <OrganisationPage />)} /> : null}
                    {can('management.read') ? <Route path="/management/responsibilities" element={section('responsibilities', <ResponsibilitiesPage />)} /> : null}
                    {can('strategy.read') ? <Route path="/management/vision" element={section('vision', <VisionPage />)} /> : null}
                    {can('strategy.read') ? <Route path="/management/plans" element={section('plans', <StrategicPlansPage />)} /> : null}
                    {can('strategy.read') ? <Route path="/management/initiatives" element={section('initiatives', <InitiativesPage />)} /> : null}
                    {can('goals.read') ? <Route path="/management/goals" element={section('goals', <GoalsPage />)} /> : null}
                    {can('goals.read') ? <Route path="/management/targets" element={section('targets', <TargetsPage />)} /> : null}
                    {can('perf.read') ? <Route path="/management/performance" element={section('performance', <PerformancePage />)} /> : null}
                    {can('perf.read') ? <Route path="/management/reviews" element={section('reviews', <ReviewsPage />)} /> : null}
                    {can('meeting.read') ? <Route path="/management/meetings" element={section('meetings', <MeetingsPage />)} /> : null}
                    {can('meeting.read') ? <Route path="/management/decisions" element={section('decisions', <DecisionsPage />)} /> : null}
                    {can('policy.read') ? <Route path="/management/policies" element={section('policies', <PoliciesPage />)} /> : null}
                    {can('policy.approve') ? <Route path="/management/policy-approval" element={section('policy-approval', <PolicyApprovalPage />)} /> : null}
                    {can('risk.read') ? <Route path="/management/risks" element={section('risks', <RisksPage />)} /> : null}
                    {can('issue.read') ? <Route path="/management/issues" element={section('issues', <IssuesPage />)} /> : null}
                    {can('dashboard.read') ? <Route path="/management/dashboard" element={section('dashboard', <MgmtDashboardPage />)} /> : null}
                    {can('report.read') ? <Route path="/management/reports" element={section('reports', <MgmtReportsPage />)} /> : null}
                    {can('budget.read') ? <Route path="/management/budgets" element={section('budgets', <BudgetsPage />)} /> : null}
                    {can('budget.approve') ? <Route path="/management/budget-approval" element={section('budget-approval', <BudgetApprovalPage />)} /> : null}
                    {can('management.read') ? <Route path="/management/announcements" element={section('announcements', <AnnouncementsPage />)} /> : null}
                    {canAnywhere('crm.customer.read') ? <Route path="/sales/customers" element={salesSection('customers', <ResourcePage key="sales-customers" def={CRM_CUSTOMERS} />)} /> : null}
                    {can('crm.quotation.read') ? <Route path="/sales/quotations" element={salesSection('quotations', <ResourcePage key="sales-quotations" def={SALES_QUOTATIONS} />)} /> : null}
                    {canAnywhere('crm.customer.read') ? <Route path="/sales/international" element={salesSection('international', <ChannelPage key="B1" code="B1" title="International Sales" />)} /> : null}
                    {canAnywhere('crm.customer.read') ? <Route path="/sales/domestic" element={salesSection('domestic', <ChannelPage key="B2" code="B2" title="Domestic Sales" />)} /> : null}
                    {canAnywhere('crm.customer.read') ? <Route path="/sales/government" element={salesSection('government', <ChannelPage key="B4" code="B4" title="Government & Institutional Sales" />)} /> : null}
                    {canAnywhere('crm.customer.read') ? <Route path="/sales/central" element={salesSection('central', <CentralOpsPage />)} /> : null}
                    {can('crm.dealer.read') ? <Route path="/sales/dealers" element={salesSection('dealers', <ResourcePage key="sales-dealers" def={SALES_DEALERS} />)} /> : null}
                    {can('crm.dealer.read') ? <Route path="/sales/territories" element={salesSection('territories', <ResourcePage key="sales-territories" def={SALES_TERRITORIES} />)} /> : null}
                    {can('crm.tender.read') ? <Route path="/sales/tenders" element={salesSection('tenders', <ResourcePage key="sales-tenders" def={SALES_TENDERS} />)} /> : null}
                    {can('sales.dashboard.read') ? <Route path="/sales/dashboard" element={salesSection('dashboard', <SalesDashboardPage />)} /> : null}
                    {can('sales.dashboard.read') ? <Route path="/sales/targets" element={salesSection('targets', <SalesTargetsPage />)} /> : null}
                    {can('sales.dashboard.read') ? <Route path="/sales/reports" element={salesSection('reports', <SalesReportsPage />)} /> : null}
                    {can('crm.campaign.read') ? <Route path="/sales/campaigns" element={salesSection('campaigns', <ResourcePage key="sales-campaigns" def={SALES_CAMPAIGNS} />)} /> : null}
                    {can('crm.case.read') ? <Route path="/sales/cases" element={salesSection('cases', <ResourcePage key="sales-cases" def={SALES_CASES} />)} /> : null}
                    {can('crm.order.read') ? <Route path="/sales/orders" element={salesSection('orders', <ResourcePage key="sales-orders" def={SALES_ORDERS} />)} /> : null}
                    {can('crm.quotation.approve') || can('crm.order.approve') ? <Route path="/sales/approvals" element={salesSection('approvals', <SalesApprovalsPage />)} /> : null}
                    {can('crm.lead.read') ? <Route path="/sales/leads" element={salesSection('leads', <ResourcePage key="sales-leads" def={CRM_LEADS} />)} /> : null}
                    {can('crm.enquiry.read') ? <Route path="/sales/enquiries" element={salesSection('enquiries', <ResourcePage key="sales-enquiries" def={CRM_ENQUIRIES} />)} /> : null}
                    {can('crm.activity.manage') ? <Route path="/sales/follow-ups" element={salesSection('follow-ups', <FollowUpsPage />)} /> : null}
                    {productionRoutes(can)}
                    {purchaseRoutes(can)}
                    {hrRoutes(can)}
                    {RESOURCES.some((r) => r.key === 'companies' && allowed(r.view, r.shared)) ? <Route path="/companies" element={<ProfilePage />} /> : null}
                    {RESOURCES.some((r) => r.key === 'branches' && allowed(r.view, r.shared)) ? <Route path="/branches" element={<BranchesPage />} /> : null}
                    {RESOURCES.some((r) => r.key === 'departments' && allowed(r.view, r.shared)) ? <Route path="/departments" element={<DepartmentsPage />} /> : null}
                    {RESOURCES.some((r) => r.key === 'designations' && allowed(r.view, r.shared)) ? <Route path="/designations" element={<DesignationsPage />} /> : null}
                    {RESOURCES.some((r) => r.key === 'dropdowns' && allowed(r.view, r.shared)) ? <Route path="/dropdowns" element={<DropdownListsPage />} /> : null}
                    {RESOURCES.filter((r) => !['dropdowns', 'companies', 'branches', 'departments', 'designations'].includes(r.key) && allowed(r.view, r.shared)).map((r) => <Route key={r.key} path={`/${r.key}`} element={<ResourcePage key={r.key} def={r} />} />)}
                    {isAdmin ? <Route path="/users" element={<UsersPage />} /> : null}
                    {isAdmin ? <Route path="/access" element={<AccessPage />} /> : null}
                    {isAdmin ? <Route path="/roles" element={<RolesPage />} /> : null}
                    {isAdmin ? <Route path="/settings" element={<SettingsPage />} /> : null}
                    {can('audit.read') ? <Route path="/activity" element={<ActivityPage />} /> : null}
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                )}
              </Suspense>
            </ErrorBoundary>
          </div>
        </main>
        </PersonalRemindersProvider>
      </div>
      {changing ? <PasswordDialog onClose={() => setChanging(false)} /> : null}
    </div>
  )
}

export default function ErpApp() {
  return (
    <SessionProvider
      fallback={(state, done) =>
        state.status === 'recovery' ? <NewPassword onDone={done} /> : state.status === 'signedOut' ? <SignIn message={state.message} /> : <div className="grid min-h-screen place-items-center"><Loading /></div>
      }
    >
      <Shell />
    </SessionProvider>
  )
}
