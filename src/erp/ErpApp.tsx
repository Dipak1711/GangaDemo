/** The Supabase version of the app: sign-in, layout, dashboard and pages. */
import { Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Activity, Bell, ClipboardCheck, FileText, KeyRound, LayoutDashboard, ListTodo, LogOut, Menu, Settings2, UserCog, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Field, Input, Select } from '@/components/ui/Form'
import { EmptyState, PageHeader, SearchInput } from '@/components/ui/Layout'
import { Modal } from '@/components/ui/Modal'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { client, list, rpc, type Row } from '@/erp/db'
import { SessionProvider, useSession } from '@/erp/session'
import { formatDay, formatWhen, label, Loading, Panel, useAction, useLoad } from '@/erp/ui'
import { ResourcePage } from '@/erp/resource'
import { RESOURCES } from '@/erp/resources'
import { DocumentsPage } from '@/erp/documents'
import { ApprovalsPage, NotificationsPage, TasksPage } from '@/erp/work'
import { ActivityPage, RolesPage, SettingsPage, UsersPage } from '@/erp/admin'
import { cn } from '@/lib/utils'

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

function SignIn({ message }: { message?: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(message ?? '')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setInfo('')
    const { error: failed } = await client().auth.signInWithPassword({ email: email.trim(), password })
    if (failed) setError(!failed.status || failed.status >= 500 ? 'Could not reach the server.' : failed.status === 429 ? 'Too many attempts. Wait a minute.' : 'Invalid email or password.')
    setBusy(false)
  }
  const forgot = async () => {
    if (!email.trim()) return setError('Enter your email first.')
    setError('')
    const { error: failed } = await client().auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
    if (failed) setError('Could not send the email. Try again later.')
    else setInfo('If that account exists, a reset link has been emailed.')
  }

  return (
    <AuthCard title="Welcome to Ganga">
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate>
        <Field label="Email" required><Input type="email" value={email} autoComplete="username" autoFocus onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password" required error={error}><Input type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} /></Field>
        {info ? <p className="text-xs font-medium text-emerald-700">{info}</p> : null}
        <Button type="submit" size="lg" loading={busy} disabled={!email || !password}>Sign in</Button>
        <button type="button" className="text-sm font-semibold text-sapphire-700 hover:underline" onClick={() => void forgot()}>Forgot password?</button>
      </form>
    </AuthCard>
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

interface NavEntry { to: string; text: string; icon: typeof Bell; show: boolean }

function Shell() {
  const session = useSession()
  const { company, companies, isAdmin, can, canAnywhere, name } = session
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [changing, setChanging] = useState(false)
  const { run } = useAction()
  useEffect(() => { setOpen(false); window.scrollTo({ top: 0 }) }, [location.pathname, location.search])

  const allowed = (view?: string, shared?: boolean) => (!view ? true : view === 'admin' ? isAdmin : shared ? canAnywhere(view) : can(view))
  const group = (title: string): NavEntry[] => RESOURCES.filter((r) => r.group === title).map((r) => ({ to: `/${r.key}`, text: r.title, icon: r.icon as typeof Bell, show: allowed(r.view, r.shared) }))
  const nav: Array<[string, NavEntry[]]> = [
    ['Main', [
      { to: '/', text: 'Dashboard', icon: LayoutDashboard, show: true },
      { to: '/tasks', text: 'Tasks', icon: ListTodo, show: true },
      { to: '/approvals', text: 'Approvals', icon: ClipboardCheck, show: true },
      { to: '/notifications', text: 'Notifications', icon: Bell, show: true },
      { to: '/documents', text: 'Documents', icon: FileText, show: true },
    ]],
    ['Organisation', group('Organisation')],
    ['Master data', group('Master data')],
    ['Admin', [
      { to: '/users', text: 'Users & access', icon: UserCog, show: isAdmin },
      { to: '/roles', text: 'Roles & permissions', icon: KeyRound, show: isAdmin },
      ...group('Admin'),
      { to: '/activity', text: 'Activity history', icon: Activity, show: can('audit.read') },
      { to: '/settings', text: 'Settings', icon: Settings2, show: isAdmin },
    ]],
  ]

  // Without a company there is nothing to work in yet; an administrator creates the first one.
  const noCompany = !company && location.pathname !== '/companies' && location.pathname !== '/users'

  return (
    <div className="app-canvas relative flex min-h-screen">
      {open ? <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setOpen(false)} /> : null}
      <aside className={cn('fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col bg-surface shadow-card transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')} aria-label="Main navigation">
        <div className="flex items-center gap-2.5 px-4 py-3">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-linear-to-br from-[#f58a4e] to-[#d9622a] font-black text-white">G</span>
          <p className="flex-1 text-[15px] font-extrabold text-navy-900">Ganga ERP</p>
          <button type="button" className="p-1 lg:hidden" aria-label="Close navigation" onClick={() => setOpen(false)}><X className="h-5 w-5" /></button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-4">
          {nav.map(([title, entries]) => {
            const visible = entries.filter((e) => e.show)
            if (!visible.length) return null
            return (
              <div key={title} className="mb-3">
                <p className="px-1.5 pb-1 text-[10.5px] font-bold tracking-[0.16em] text-silver-500 uppercase">{title}</p>
                {visible.map(({ to, text, icon: Icon }) => (
                  <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cn('flex items-center gap-2.5 rounded-lg px-1.5 py-1 text-[13px] font-medium', isActive ? 'bg-linear-to-r from-[#f58a4e] to-[#d9622a] font-semibold text-white' : 'text-silver-700 hover:bg-silver-100 hover:text-navy-900')}>
                    {({ isActive }) => (
                      <>
                        <span className={cn('grid h-7 w-7 place-items-center rounded-lg', isActive ? 'bg-white/25' : 'bg-silver-100 text-navy-700 ring-1 ring-silver-200 ring-inset')}><Icon className="h-4 w-4" /></span>
                        {text}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            )
          })}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 bg-surface/90 px-3 shadow-flat backdrop-blur lg:px-6">
          <button type="button" className="p-1.5 lg:hidden" aria-label="Open navigation" onClick={() => setOpen(true)}><Menu className="h-5 w-5" /></button>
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
        <main className="flex-1 px-4 py-4 lg:px-6 lg:py-5">
          <div key={`${location.pathname}:${company?.id}`} className="mx-auto flex w-full max-w-[1500px] flex-col gap-4">
            <ErrorBoundary resetKey={location.pathname}>
              <Suspense fallback={<Loading />}>
                {noCompany ? (
                  <EmptyState title={isAdmin ? 'Add your first company' : 'No company assigned to you'} description={isAdmin ? undefined : 'Ask an administrator for access.'} action={isAdmin ? <Link to="/companies?new=1" className="text-sm font-semibold text-sapphire-700 underline">Add company</Link> : undefined} />
                ) : (
                  <Routes>
                    <Route path="/" element={<Dashboard />} />
                    <Route path="/tasks" element={<TasksPage />} />
                    <Route path="/approvals" element={<ApprovalsPage />} />
                    <Route path="/notifications" element={<NotificationsPage />} />
                    <Route path="/documents" element={<DocumentsPage />} />
                    {RESOURCES.filter((r) => allowed(r.view, r.shared)).map((r) => <Route key={r.key} path={`/${r.key}`} element={<ResourcePage key={r.key} def={r} />} />)}
                    {isAdmin ? <Route path="/users" element={<UsersPage />} /> : null}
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
