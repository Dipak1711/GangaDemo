/** A2 screens: organisation overview, responsibilities, announcements and circulars. */
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Archive, ClipboardList, Megaphone, Network, Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { Table, TableShell, TBody, Td, Th, THead, TR } from '@/components/ui/Table'
import { useSession } from '@/erp/session'
import { BackLink, Fields, formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { announcements, organisation, responsibilities } from './service'
import { canArchive, canEdit, canPublish, checkAnnouncement, checkResponsibility, type Errors } from './rules'
import type { Actor, Announcement, DepartmentProfile, Responsibility } from './types'

function useActor(): Actor {
  const { userId, company } = useSession()
  return { userId, companyId: company!.id }
}

const empty = (text: string) => <p className="text-sm text-silver-600">{text}</p>
const head = (names: string[]) => <THead><tr>{names.map((n, i) => <Th key={i}>{n}</Th>)}</tr></THead>
const noRecords = (columns: number) => <tr><td colSpan={columns} className="px-4 py-10 text-center text-sm text-silver-600">No records.</td></tr>

/* ------------------------------------------------------------------ overview and department */

function DepartmentView({ id, name, onBack }: { id: string; name: string; onBack: () => void }) {
  const actor = useActor()
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(() => organisation.department(actor, id), [id, actor.companyId])
  const [draft, setDraft] = useState<DepartmentProfile | null>(null)
  if (!data) return <Loading error={error} />
  const shown = draft ?? data.profile
  const fields: FieldDef[] = [
    { key: 'head_employee_id', label: 'Department head', type: 'select', options: data.employees },
    { key: 'purpose', label: 'Purpose', type: 'textarea', full: true },
  ]
  const save = async () => {
    if (await run(() => organisation.saveDepartmentProfile(actor, shown), 'Saved.')) { setDraft(null); await reload() }
  }
  return (
    <>
      <BackLink onClick={onBack}>All departments</BackLink>
      <PageHeader title={name} eyebrow="Management · Organisation" icon={<Network className="h-5 w-5" />} />
      <Panel action={<Button loading={busy} disabled={!draft} onClick={() => void save()}>Save changes</Button>}>
        <Fields fields={fields} draft={shown} onChange={(next) => setDraft(next as DepartmentProfile)} />
      </Panel>
      <Panel title="Responsibilities" action={<Link className="text-sm font-semibold text-sapphire-700 hover:underline" to={`/management/responsibilities?department=${id}`}>Manage</Link>}>
        {data.responsibilities.length ? (
          <ul className="divide-y divide-silver-200 text-sm">
            {data.responsibilities.map((r) => <li key={r.id} className="py-2"><strong className="text-navy-900">{r.title}</strong>{r.details ? <p className="whitespace-pre-wrap text-navy-800">{r.details}</p> : null}</li>)}
          </ul>
        ) : empty('None recorded.')}
      </Panel>
      <Panel title="Employees and reporting">
        {data.members.length ? (
          <TableShell>
            <Table>
              {head(['Name', 'Designation', 'Reports to'])}
              <TBody>{data.members.map((m) => <TR key={m.id}><Td>{m.name}</Td><Td>{m.designation || '—'}</Td><Td>{m.reportsTo || '—'}</Td></TR>)}</TBody>
            </Table>
          </TableShell>
        ) : empty('No employee is posted here yet.')}
      </Panel>
    </>
  )
}

export function OrganisationPage() {
  const actor = useActor()
  const [params, setParams] = useSearchParams()
  const { data, error, reload } = useLoad(() => organisation.overview(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const open = data.departments.find((d) => d.id === params.get('department'))
  if (open) return <DepartmentView id={open.id} name={[open.code, open.name].filter(Boolean).join(' · ')} onBack={() => { setParams({}); void reload() }} />
  const stat = (text: string, value: number, to: string) => (
    <Link to={to} className="flex min-h-[96px] flex-col justify-between rounded-xl bg-surface p-4 shadow-card ring-1 ring-silver-200 hover:shadow-lift">
      <span className="text-sm font-semibold text-silver-600">{text}</span>
      <span className="text-[28px] font-extrabold text-navy-900">{value}</span>
    </Link>
  )
  return (
    <>
      <PageHeader title="Organisation" eyebrow="Management" icon={<Network className="h-5 w-5" />} actions={<Link className="text-sm font-semibold text-sapphire-700 hover:underline" to="/company/profile">Company profile</Link>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stat('Branches', data.branchCount, '/company/branches')}
        {stat('Departments', data.departments.length, '/company/departments')}
        {stat('Employees', data.employeeCount, '/employees')}
        {stat('Current announcements', data.publishedCount, '/management/announcements')}
      </div>
      <TableShell>
        <Table>
          {head(['Department', 'Head', 'Branches', 'Employees', 'Responsibilities'])}
          <TBody>
            {data.departments.map((d) => (
              <TR key={d.id} onClick={() => setParams({ department: d.id })}>
                <Td><button type="button" className="text-left font-semibold text-navy-900 hover:underline">{[d.code, d.name].filter(Boolean).join(' · ')}</button></Td>
                <Td>{d.headName || '—'}</Td>
                <Td>{d.branchNames.join(', ') || '—'}</Td>
                <Td>{d.employeeCount}</Td>
                <Td>{d.responsibilityCount}</Td>
              </TR>
            ))}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}

/* ------------------------------------------------------------------ responsibilities */

export function ResponsibilitiesPage() {
  const actor = useActor()
  const { run, busy } = useAction()
  const [params] = useSearchParams()
  const [department, setDepartment] = useState(params.get('department') ?? '')
  const [view, setView] = useState('current')
  const [draft, setDraft] = useState<Partial<Responsibility> | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const { data, error, reload } = useLoad(() => responsibilities.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />

  const named = (choices: Array<[string, string]>, id: string | null) => choices.find(([v]) => v === id)?.[1] ?? '—'
  const shown = data.rows.filter((r) => (view === 'archived' ? r.archived_at : !r.archived_at) && (!department || r.department_id === department))
  const fields: FieldDef[] = [
    { key: 'title', label: 'Responsibility', required: true, full: true },
    { key: 'department_id', label: 'Department', type: 'select', required: true, options: data.departments },
    { key: 'employee_id', label: 'Person', type: 'select', options: data.employees },
    { key: 'effective_from', label: 'From date', type: 'date', required: true },
    { key: 'effective_to', label: 'To date', type: 'date' },
    { key: 'details', label: 'Details', type: 'textarea', full: true },
  ]
  const start = (row: Partial<Responsibility>) => { setErrors({}); setDraft(row) }
  const save = async () => {
    const found = checkResponsibility(draft!)
    setErrors(found)
    if (Object.keys(found).length) return
    if (await run(() => responsibilities.save(actor, draft!), 'Saved.')) { setDraft(null); await reload() }
  }
  const archive = async (row: Responsibility) => {
    if (!window.confirm('Archive this responsibility? It stays in history.')) return
    if (await run(() => responsibilities.archive(row), 'Archived.')) await reload()
  }

  return (
    <>
      <PageHeader title="Responsibilities" eyebrow="Management" icon={<ClipboardList className="h-5 w-5" />} actions={draft ? null : <Button icon={<Plus className="h-4 w-4" />} onClick={() => start({ department_id: department, effective_from: new Date().toISOString().slice(0, 10) })}>Add responsibility</Button>} />
      {draft ? (
        <Panel title={draft.id ? 'Edit responsibility' : 'New responsibility'}>
          <Fields fields={fields} draft={draft} onChange={setDraft} errors={errors} />
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void save()}>Save</Button>
          </div>
        </Panel>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Select className="w-72" aria-label="Department" value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="">All departments</option>
          {data.departments.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </Select>
        <Select className="w-40" aria-label="Show" value={view} onChange={(e) => setView(e.target.value)}>
          <option value="current">Current</option>
          <option value="archived">Archived</option>
        </Select>
      </div>
      <TableShell>
        <Table>
          {head(['Responsibility', 'Department', 'Person', 'From', 'To', ''])}
          <TBody>
            {shown.map((r) => (
              <TR key={r.id}>
                <Td><strong className="text-navy-900">{r.title}</strong></Td>
                <Td>{named(data.departments, r.department_id)}</Td>
                <Td>{named(data.employees, r.employee_id)}</Td>
                <Td>{formatDay(r.effective_from)}</Td>
                <Td>{r.effective_to ? formatDay(r.effective_to) : '—'}</Td>
                <Td>
                  {r.archived_at ? null : (
                    <span className="flex justify-end gap-1">
                      <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => start(r)}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" aria-label="Archive" disabled={busy} onClick={() => void archive(r)}><Archive className="h-4 w-4" /></Button>
                    </span>
                  )}
                </Td>
              </TR>
            ))}
            {shown.length === 0 ? noRecords(6) : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}

/* ------------------------------------------------------------------ announcements and circulars */

function AnnouncementForm({ record, departments, onBack, onSaved }: { record: Announcement | null; departments: Array<[string, string]>; onBack: () => void; onSaved: (id: string) => Promise<void> }) {
  const actor = useActor()
  const { run, busy } = useAction()
  const [draft, setDraft] = useState<Partial<Announcement>>(record ?? { kind: 'announcement' })
  const [errors, setErrors] = useState<Errors>({})
  const editable = !record || canEdit(record)
  const fields: FieldDef[] = [
    { key: 'kind', label: 'Type', type: 'select', required: true, readOnlyOnEdit: true, options: [['announcement', 'Announcement'], ['circular', 'Circular']] },
    { key: 'department_id', label: 'For (empty = everyone)', type: 'select', options: departments },
    { key: 'expires_on', label: 'Expiry date', type: 'date' },
    { key: 'title', label: 'Title', required: true, full: true },
    { key: 'body', label: 'Text', type: 'textarea', required: true, full: true },
  ]
  const save = async (publish: boolean) => {
    const found = checkAnnouncement(draft, new Date().toISOString().slice(0, 10))
    setErrors(found)
    if (Object.keys(found).length) return
    if (publish && !window.confirm('Publish it? The text cannot be changed afterwards.')) return
    let id = ''
    const ok = await run(async () => {
      const saved = await announcements.save(actor, draft)
      id = saved.id
      if (publish) await announcements.publish(saved.id)
    }, publish ? 'Published.' : 'Draft saved.')
    // The draft is kept even if publishing fails, so it is opened either way.
    if (ok || id) await onSaved(id)
  }
  const archive = async () => {
    if (!window.confirm('Archive this? It stays in history.')) return
    if (await run(() => announcements.archive(record!), 'Archived.')) await onSaved(record!.id)
  }
  return (
    <>
      <BackLink onClick={onBack}>All announcements</BackLink>
      <PageHeader title={record ? record.code : 'New announcement'} eyebrow="Management · Announcements & circulars" icon={<Megaphone className="h-5 w-5" />} actions={record ? <Status value={record.status} /> : null} />
      <Panel title={record?.published_at ? `Published ${formatWhen(record.published_at)}` : undefined}>
        <Fields fields={fields} draft={draft} onChange={setDraft} errors={errors} disabled={!editable} isNew={!record} />
      </Panel>
      <Panel>
        <div className="flex flex-wrap justify-end gap-2">
          {record && canArchive(record) ? <Button variant="ghost" disabled={busy} onClick={() => void archive()}>Archive</Button> : null}
          {editable ? <Button variant="outline" disabled={busy} onClick={() => void save(false)}>Save draft</Button> : null}
          {!record || canPublish(record) ? <Button loading={busy} onClick={() => void save(true)}>Publish</Button> : null}
        </div>
      </Panel>
    </>
  )
}

export function AnnouncementsPage() {
  const actor = useActor()
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState('')
  const { data, error, reload } = useLoad(() => announcements.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const record = data.rows.find((r) => r.id === params.get('id'))
  if (record || params.has('new')) {
    return <AnnouncementForm key={record ? `${record.id}:${record.row_version}` : 'new'} record={record ?? null} departments={data.departments} onBack={() => setParams({})} onSaved={async (id) => { await reload(); setParams({ id }, { replace: true }) }} />
  }
  const shown = data.rows.filter((r) => (status ? r.status === status : r.status !== 'archived'))
  const audience = (id: string | null) => data.departments.find(([v]) => v === id)?.[1] ?? 'Everyone'
  return (
    <>
      <PageHeader title="Announcements & circulars" eyebrow="Management" icon={<Megaphone className="h-5 w-5" />} actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setParams({ new: '1' })}>New</Button>} />
      <Select className="w-52" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">Draft and published</option>
        {['draft', 'published', 'archived'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
      </Select>
      <TableShell>
        <Table>
          {head(['Number', 'Title', 'For', 'Published', 'Expires', 'Status'])}
          <TBody>
            {shown.map((r) => (
              <TR key={r.id} onClick={() => setParams({ id: r.id })}>
                <Td><button type="button" className="font-semibold text-navy-900 hover:underline">{r.code}</button></Td>
                <Td>{r.title}</Td>
                <Td>{audience(r.department_id)}</Td>
                <Td>{r.published_at ? formatDay(r.published_at) : '—'}</Td>
                <Td>{r.expires_on ? formatDay(r.expires_on) : '—'}</Td>
                <Td><Status value={r.status} /></Td>
              </TR>
            ))}
            {shown.length === 0 ? noRecords(6) : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}
