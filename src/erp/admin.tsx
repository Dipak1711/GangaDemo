/** Users and their access, roles, activity history and settings. */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Activity, ChevronDown, Eye, EyeOff, KeyRound, LayoutGrid, Lock, Pencil, Plus, Settings2, UserCog } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { insert, list, remove, rpc, update, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { cn } from '@/lib/utils'
import { BackLink, Fields, formatWhen, label, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'

/* ------------------------------------------------------------------ users */

function UserDetail({ user, onClose, onChanged }: { user: Row; onClose: () => void; onChanged: () => Promise<void> }) {
  const { userId, companies } = useSession()
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(async () => {
    const [assignments, roles, employees] = await Promise.all([list('user_role_assignments', { user_id: user.id }, '-granted_at'), list('roles', {}, 'name'), list('employees', {}, 'code')])
    return { assignments, roles, employees }
  }, [user.id])
  const [grant, setGrant] = useState<Row>({})
  const [link, setLink] = useState('')
  const self = user.id === userId
  if (!data) return <Loading error={error} />
  const live = data.assignments.filter((a) => !a.revoked_at)
  const roleName = (id: string) => data.roles.find((r) => r.id === id)?.name ?? '—'
  const companyName = (id: string) => companies.find((c) => c.id === id)?.name ?? '—'
  const linked = data.employees.filter((e) => e.user_id === user.id)
  const person = (e: Row) => `${e.code} ${e.first_name} ${e.last_name} · ${companyName(e.company_id)}`.trim()

  const done = async (work: () => Promise<unknown>, message: string) => {
    if (await run(work, message)) { await reload(); await onChanged() }
  }

  return (
    <>
      <BackLink onClick={onClose}>All users</BackLink>
      <PageHeader title={user.display_name || user.email} eyebrow={`Users · ${user.email}`} icon={<UserCog className="h-5 w-5" />} actions={<Status value={user.status} />} />
      <Panel
        title="Account"
        action={self ? null : <Button size="sm" variant={user.status === 'active' ? 'danger' : 'success'} loading={busy} onClick={() => { if (window.confirm(user.status === 'active' ? 'Disable this account? The person loses access at once.' : 'Enable this account?')) void done(() => rpc('set_user_status', { p_user: user.id, p_status: user.status === 'active' ? 'disabled' : 'active' }), 'Account updated.') }}>{user.status === 'active' ? 'Disable account' : 'Enable account'}</Button>}
      >
        <p className="text-sm text-silver-600">Created {formatWhen(user.created_at)}</p>
      </Panel>
      <Panel title="Company access">
        {live.length ? (
          <ul className="divide-y divide-silver-200 text-sm">
            {live.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                <span><strong className="text-navy-900">{companyName(a.company_id)}</strong> · {roleName(a.role_id)}</span>
                {self ? null : <Button size="sm" variant="ghost" disabled={busy} onClick={() => void done(() => rpc('revoke_role', { p_assignment: a.id }), 'Role removed.')}>Remove</Button>}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-silver-600">No access to any company.</p>}
        {self ? null : (
          <div className="mt-3 flex flex-wrap gap-2">
            <Select className="w-64" aria-label="Company" value={grant.company ?? ''} onChange={(e) => setGrant({ ...grant, company: e.target.value })}>
              <option value="">Company…</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Select className="w-56" aria-label="Role" value={grant.role ?? ''} onChange={(e) => setGrant({ ...grant, role: e.target.value })}>
              <option value="">Role…</option>
              {data.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
            <Button loading={busy} disabled={!grant.company || !grant.role} onClick={() => void done(() => rpc('grant_role', { p_user: user.id, p_role: grant.role, p_company: grant.company }), 'Access given.')}>Give access</Button>
          </div>
        )}
      </Panel>
      <Panel title="Employee record">
        {linked.map((e) => (
          <div key={e.id} className="flex items-center justify-between gap-2 py-1 text-sm">
            <span>{person(e)}</span>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void done(() => update('employees', { id: e.id }, { user_id: null }, e.row_version), 'Unlinked.')}>Unlink</Button>
          </div>
        ))}
        <div className="mt-2 flex flex-wrap gap-2">
          <Select className="w-96" aria-label="Employee to link" value={link} onChange={(e) => setLink(e.target.value)}>
            <option value="">Link to an employee…</option>
            {data.employees.filter((e) => !e.user_id && !linked.some((l) => l.company_id === e.company_id)).map((e) => <option key={e.id} value={e.id}>{person(e)}</option>)}
          </Select>
          <Button variant="outline" loading={busy} disabled={!link} onClick={() => { const e = data.employees.find((x) => x.id === link)!; void done(() => update('employees', { id: e.id }, { user_id: user.id }, e.row_version), 'Linked.'); setLink('') }}>Link</Button>
        </div>
      </Panel>
    </>
  )
}

/** The database creates the account and gives the role in one step. */
const createUser = (v: Row) => rpc('create_user', { p_email: v.email, p_password: v.password, p_name: v.name, p_role: v.role_id, p_company: v.company_id })

function AddUser({ onClose, onAdded }: { onClose: () => void; onAdded: () => Promise<void> }) {
  const { companies, company } = useSession()
  const { run, busy } = useAction()
  const { data, error } = useLoad(() => list('roles', {}, 'name'), [])
  const [draft, setDraft] = useState<Row>({ company_id: company?.id ?? '' })
  if (!data) return <Loading error={error} />
  const complete = ['name', 'email', 'password', 'role_id', 'company_id'].every((key) => String(draft[key] ?? '').trim())
  const save = async () => {
    if (await run(() => createUser(draft), 'User added.')) { await onAdded(); onClose() }
  }
  return (
    <Panel title="New user">
      <Fields
        draft={draft}
        onChange={setDraft}
        fields={[
          { key: 'name', label: 'Name', required: true },
          { key: 'email', label: 'Email', required: true },
          { key: 'password', label: 'Password (8 or more characters)', required: true },
          { key: 'role_id', label: 'Role', type: 'select', required: true, options: data.map((r): [string, string] => [r.id, r.name]) },
          { key: 'company_id', label: 'Company', type: 'select', required: true, options: companies.map((c): [string, string] => [c.id, c.name]) },
        ]}
      />
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button loading={busy} disabled={!complete} onClick={() => void save()}>Add user</Button>
      </div>
    </Panel>
  )
}

export function UsersPage() {
  const [adding, setAdding] = useState(false)
  const [params, setParams] = useSearchParams()
  const { data, error, reload } = useLoad(() => list('user_profiles', {}, 'email'), [])
  if (!data) return <Loading error={error} />
  const user = data.find((u) => u.id === params.get('id'))
  if (user) return <UserDetail key={`${user.id}:${user.row_version}`} user={user} onClose={() => setParams({})} onChanged={reload} />
  return (
    <>
      <PageHeader title="Users & access" eyebrow="Admin" icon={<UserCog className="h-5 w-5" />} actions={adding ? null : <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add user</Button>} />
      {adding ? <AddUser onClose={() => setAdding(false)} onAdded={reload} /> : null}
      <Panel>
        <ul className="divide-y divide-silver-200">
          {data.map((u) => (
            <li key={u.id}>
              <button type="button" onClick={() => setParams({ id: u.id })} className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm hover:bg-silver-50">
                <span><strong className="text-navy-900">{u.display_name || u.email}</strong> <span className="text-silver-600">· {u.email}</span></span>
                <Status value={u.status} />
              </button>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}

/* ------------------------------------------------------------------ roles */

const SCOPES: Array<[string, string]> = [['', 'No access'], ['own', 'Own records'], ['department', 'Own department'], ['branch', 'Own branch'], ['company', 'Whole company']]

export function RolesPage() {
  const { isAdmin } = useSession()
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(async () => {
    const [roles, permissions, grants] = await Promise.all([list('roles', {}, 'name'), list('permissions', {}, 'key'), list('role_permissions')])
    return { roles, permissions, grants }
  }, [])
  const [selected, setSelected] = useState('')
  const [newName, setNewName] = useState('')
  if (!data) return <Loading error={error} />
  const role = data.roles.find((r) => r.id === selected) ?? data.roles[0]
  const scopeOf = (key: string) => data.grants.find((g) => g.role_id === role?.id && g.permission_key === key)?.scope ?? ''

  const setScope = async (key: string, scope: string) => {
    const where = { role_id: role.id, permission_key: key }
    await run(() => (!scope ? remove('role_permissions', where) : scopeOf(key) ? update('role_permissions', where, { scope }) : insert('role_permissions', { ...where, scope })))
    await reload()
  }
  const add = async () => {
    let created: Row | undefined
    if (await run(async () => { created = await insert('roles', { name: newName.trim() }) }, 'Role added.')) { setNewName(''); await reload(); setSelected(created!.id) }
  }

  return (
    <>
      <PageHeader title="Roles & permissions" eyebrow="Admin" icon={<KeyRound className="h-5 w-5" />} />
      <Panel>
        <div className="flex flex-wrap items-center gap-2">
          <Select className="w-64" aria-label="Role" value={role?.id ?? ''} onChange={(e) => setSelected(e.target.value)}>
            {data.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
          {isAdmin ? (
            <>
              <Input className="w-56" placeholder="New role name" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <Button variant="outline" icon={<Plus className="h-4 w-4" />} loading={busy} disabled={!newName.trim()} onClick={() => void add()}>Add role</Button>
            </>
          ) : null}
        </div>
      </Panel>
      {role ? (
        <Panel title={role.name}>
          <ul className="divide-y divide-silver-200">
            {data.permissions.map((p) => (
              <li key={p.key} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                <span className="text-navy-900">{p.description} <span className="font-mono text-xs text-silver-500">{p.key}</span></span>
                <Select className="w-48" aria-label={p.description} value={scopeOf(p.key)} disabled={!isAdmin || busy} onChange={(e) => void setScope(p.key, e.target.value)}>
                  {SCOPES.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
                </Select>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </>
  )
}

/* ------------------------------------------------------------------ activity */

const changed = (entry: Row) => {
  const before = entry.old_values ?? {}
  const after = entry.new_values ?? {}
  return Object.keys({ ...before, ...after })
    .filter((k) => !['updated_at', 'updated_by', 'row_version', 'created_at', 'created_by'].includes(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    .map((k) => ({ key: k, from: before[k], to: after[k] }))
}
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v))

/* ------------------------------------------------------------------ access by page */

type Level = 'hidden' | 'read' | 'write'
const LEVELS: Array<{ value: Level; label: string; icon: typeof Eye; hint: string; on: string }> = [
  { value: 'hidden', label: 'Hidden', icon: EyeOff, hint: 'Removed from the menu; the page cannot be opened', on: 'bg-silver-200 text-navy-900' },
  { value: 'read', label: 'Read', icon: Eye, hint: 'Can open and look, cannot change anything', on: 'bg-sapphire-100 text-sapphire-700' },
  { value: 'write', label: 'Write', icon: Pencil, hint: 'Can open, enter and change data', on: 'bg-emerald-100 text-emerald-700' },
]

function Segmented({ value, options, onChange, label }: { value: string; options: typeof LEVELS; onChange: (value: Level) => void; label: string }) {
  return (
    <div className="inline-flex rounded-xl bg-silver-100 p-1" role="radiogroup" aria-label={label}>
      {options.map(({ value: option, label: text, icon: Icon, hint, on }) => (
        <button key={option} type="button" role="radio" aria-checked={value === option} title={hint} onClick={() => onChange(option)} className={cn('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors', value === option ? on : 'text-silver-600 hover:text-navy-900')}>
          <Icon className="h-3.5 w-3.5" />{text}
        </button>
      ))}
    </div>
  )
}

/** One role at a time: what it can do on every page. Changes are kept until saved. */
export function AccessPage() {
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(async () => {
    const [roles, pages, links, grants] = await Promise.all([list('roles', {}, 'name'), list('app_pages', {}, 'sort_order'), list('page_permissions'), list('role_permissions')])
    return { roles, pages, links, grants }
  }, [])
  const [roleId, setRoleId] = useState('')
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({})
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  if (!data) return <Loading error={error} />

  const roles = data.roles.filter((r) => r.name !== 'Administrator')
  const role = roles.find((r) => r.id === roleId) ?? roles[0]
  const writeKeys = (page: Row) => data.links.filter((l) => l.page_key === page.key && l.permission_key !== page.read_permission).map((l) => l.permission_key as string)
  const optionsFor = (page: Row) => LEVELS.filter((l) => (l.value !== 'hidden' || page.read_permission) && (l.value !== 'write' || writeKeys(page).length > 0))

  /** What the database holds now. 'custom' means some, but not all, of the page's write permissions. */
  const savedLevel = (r: Row, page: Row): string => {
    const held = new Set(data.grants.filter((g) => g.role_id === r.id).map((g) => g.permission_key as string))
    const write = writeKeys(page)
    const readOk = !page.read_permission || held.has(page.read_permission)
    if (write.length && write.every((k) => held.has(k)) && readOk) return 'write'
    if (write.some((k) => held.has(k))) return 'custom'
    return readOk ? 'read' : 'hidden'
  }
  const levelOf = (r: Row, page: Row) => drafts[r.id]?.[page.key] ?? savedLevel(r, page)
  const changed = (r: Row) => data.pages.filter((p) => drafts[r.id]?.[p.key] && drafts[r.id][p.key] !== savedLevel(r, p))
  const dirty = roles.filter((r) => changed(r).length)

  const setLevel = (page: Row, level: string) => setDrafts((all) => ({ ...all, [role.id]: { ...all[role.id], [page.key]: level } }))
  // A page that cannot be hidden, or has nothing to write, stays Read.
  const target = (page: Row, level: Level): Level => (optionsFor(page).some((o) => o.value === level) ? level : 'read')
  const setMany = (pages: Row[], level: Level) => pages.forEach((page) => setLevel(page, target(page, level)))
  /** The level every page of the group is at, or '' when they differ. */
  const groupLevel = (pages: Row[]): string => (['write', 'read', 'hidden'] as Level[]).find((level) => pages.every((page) => levelOf(role, page) === target(page, level))) ?? ''
  const save = async () => {
    const done = await run(async () => {
      for (const r of dirty) for (const page of changed(r)) await rpc('set_role_page_access', { p_role: r.id, p_page: page.key, p_level: drafts[r.id][page.key] })
    }, 'Access saved.')
    if (done) { setDrafts({}); await reload() }
  }

  const counts = { write: 0, read: 0, hidden: 0 }
  if (role) for (const page of data.pages) { const level = levelOf(role, page); if (level in counts) counts[level as Level] += 1 }
  const modules = [...new Set(data.pages.map((p) => p.module as string))]

  return (
    <>
      <PageHeader title="Access control" eyebrow="Admin" icon={<LayoutGrid className="h-5 w-5" />} />
      <Panel>
        <p className="flex items-center gap-2 text-sm text-navy-800"><Lock className="h-4 w-4 shrink-0 text-silver-600" /><span><strong>Administrator</strong> always has full access and cannot be changed, so nobody can lock the administrator out.</span></p>
      </Panel>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap rounded-xl bg-silver-100 p-1" role="tablist" aria-label="Role">
          {roles.map((r) => (
            <button key={r.id} type="button" role="tab" aria-selected={r.id === role?.id} onClick={() => setRoleId(r.id)} className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors', r.id === role?.id ? 'bg-surface text-navy-900 shadow-flat' : 'text-silver-600 hover:text-navy-900')}>
              {r.name}{changed(r).length ? ' •' : ''}
            </button>
          ))}
        </div>
        {role ? (
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold" aria-live="polite">
            <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-700">{counts.write} Write</span>
            <span className="rounded-full bg-sapphire-100 px-2.5 py-1 text-sapphire-700">{counts.read} Read</span>
            <span className="rounded-full bg-silver-200 px-2.5 py-1 text-navy-800">{counts.hidden} Hidden</span>
          </div>
        ) : null}
      </div>

      {role ? (
        <Panel
          title="Pages"
          action={
            <span className="flex items-center gap-3 text-xs text-silver-600">
              Set all:
              {LEVELS.map((l) => <button key={l.value} type="button" className="font-semibold text-sapphire-700 hover:underline" onClick={() => setMany(data.pages, l.value)}>{l.label}</button>)}
            </span>
          }
        >
          {modules.map((module) => {
            const pages = data.pages.filter((p) => p.module === module)
            const isClosed = Boolean(closed[module])
            const tally = { write: 0, read: 0, hidden: 0 }
            for (const page of pages) { const level = levelOf(role, page); if (level in tally) tally[level as Level] += 1 }
            return (
              <div key={module} className="border-b border-silver-200 py-1 last:border-b-0">
                <div className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <button type="button" aria-expanded={!isClosed} onClick={() => setClosed((c) => ({ ...c, [module]: !isClosed }))} className="flex items-center gap-2 rounded-lg px-1 py-1 text-left hover:bg-silver-50">
                    <ChevronDown className={cn('h-4 w-4 shrink-0 text-silver-500 transition-transform', isClosed && '-rotate-90')} />
                    <span className="text-sm font-bold text-navy-900">{module}</span>
                    <span className="text-xs text-silver-600">{pages.length} page{pages.length === 1 ? '' : 's'} · {tally.write} Write · {tally.read} Read · {tally.hidden} Hidden</span>
                  </button>
                  <Segmented label={`All ${module} pages for ${role.name}`} value={groupLevel(pages)} options={LEVELS} onChange={(value) => setMany(pages, value)} />
                </div>
                {isClosed ? null : (
                  <ul className="mb-2 ml-6 divide-y divide-silver-100 border-l border-silver-200 pl-3">
                    {pages.map((page) => {
                      const level = levelOf(role, page)
                      const note = !page.read_permission ? 'always readable' : writeKeys(page).length === 0 ? 'view-only page' : ''
                      return (
                        <li key={page.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                          <span className="text-sm font-semibold text-navy-900">{page.title}{note ? <span className="ml-2 text-xs font-normal text-silver-600">{note}</span> : null}{level === 'custom' ? <span className="ml-2 text-xs font-normal text-silver-600">custom</span> : null}</span>
                          <Segmented label={`${page.title} access for ${role.name}`} value={level} options={optionsFor(page)} onChange={(value) => setLevel(page, value)} />
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )
          })}
        </Panel>
      ) : null}

      {dirty.length ? (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-end gap-3 rounded-xl bg-surface px-4 py-3 shadow-lift ring-1 ring-silver-200" role="status">
          <span className="mr-auto text-sm text-navy-800">Unsaved changes for <strong>{dirty.map((r) => r.name).join(', ')}</strong></span>
          <Button variant="outline" disabled={busy} onClick={() => setDrafts({})}>Discard</Button>
          <Button loading={busy} onClick={() => void save()}>Save changes</Button>
        </div>
      ) : null}
    </>
  )
}

export function ActivityPage() {
  const { company } = useSession()
  const { data, error } = useLoad(async () => {
    const [entries, users] = await Promise.all([list('audit_log', { company_id: company!.id }, '-id', 200), rpc<Row[]>('company_users', { p_company: company!.id })])
    return { entries, users }
  }, [company?.id])
  if (!data) return <Loading error={error} />
  const who = (id: string) => data.users.find((u) => u.user_id === id)?.name ?? (id ? 'Former user' : 'System')
  return (
    <>
      <PageHeader title="Activity history" eyebrow="Admin" icon={<Activity className="h-5 w-5" />} />
      <Panel>
        {data.entries.length === 0 ? <p className="text-sm text-silver-600">No activity.</p> : (
          <ul className="divide-y divide-silver-200">
            {data.entries.map((e) => (
              <li key={e.id} className="py-1.5 text-sm">
                <details>
                  <summary className="cursor-pointer text-navy-800"><strong>{who(e.user_id)}</strong> · {label(e.action === 'insert' ? 'added' : e.action === 'update' ? 'changed' : 'removed')} {label(e.table_name).toLowerCase()} <span className="text-xs text-silver-600">· {formatWhen(e.at)}</span></summary>
                  <ul className="mt-1 ml-4 text-xs text-silver-700">
                    {changed(e).slice(0, 25).map((c) => <li key={c.key}><strong>{label(c.key)}:</strong> {e.action === 'update' ? `${show(c.from)} → ${show(c.to)}` : show(c.to ?? c.from)}</li>)}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  )
}

/* ------------------------------------------------------------------ settings */

export function SettingsPage() {
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(async () => (await list('app_settings'))[0], [])
  const [draft, setDraft] = useState<Row | null>(null)
  if (!data) return <Loading error={error} />
  return (
    <>
      <PageHeader title="Settings" eyebrow="Admin" icon={<Settings2 className="h-5 w-5" />} />
      <Panel action={<Button loading={busy} disabled={!draft?.financial_year_start} onClick={() => void run(() => update('app_settings', { id: true }, { financial_year_start: draft!.financial_year_start }), 'Saved.').then((ok) => { if (ok) { setDraft(null); void reload() } })}>Save</Button>}>
        <Fields fields={[{ key: 'financial_year_start', label: 'Financial year starts', type: 'date', required: true }]} draft={draft ?? data} onChange={setDraft} />
      </Panel>
    </>
  )
}
