/** One list-and-form screen, driven by a description of the table. */
import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Archive, ArchiveRestore, Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import { PageHeader, SearchInput } from '@/components/ui/Layout'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Form'
import { SortTh, Table, TableShell, TBody, Td, Th, THead, TR } from '@/components/ui/Table'
import { sortable, sortRows, textOf, useSort, type SortValue } from '@/lib/sort'
import { FormActions } from '@/components/common/FormActions'
import { insert, list, remove, rpc, update, type Filters, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { BackLink, Fields, formatDay, formatWhen, Loading, missing, Panel, toValues, useAction, useLoad, type FieldDef } from '@/erp/ui'

export interface Column {
  label: string
  key: string
  render?: (row: Row, names: (field: string, id: string) => string) => ReactNode
  /** Set false for a column that should not sort when its heading is clicked. */
  sortable?: boolean
  /** What the column sorts by, when that is not what it shows. */
  sortValue?: (row: Row) => SortValue
}

export interface ChildDef {
  title: string
  table: string
  parentKey: string
  fields: FieldDef[]
  /** Extra values for a new row, taken from the parent record. */
  from?: (parent: Row, companyId?: string) => Row
  /** Only rows of the company being worked in, for tables shared across companies. */
  filter?: (companyId?: string) => Filters
  /** Columns that identify a row; default is id. */
  ids?: string[]
  /** Rows are archived instead of removed. */
  archives?: boolean
  noEdit?: boolean
  noRemove?: boolean
  order?: string
  /** Shown only to people who hold this permission (for confidential details such as bank accounts). */
  need?: string
}

export interface ResourceDef {
  key: string
  table: string
  title: string
  singular: string
  icon: ComponentType<{ className?: string }>
  group: string
  /** Records belong to the company being worked in. */
  companyOwned?: boolean
  order: string
  columns: Column[]
  fields: FieldDef[]
  defaults?: Row
  /** Permission to see the page; none means every signed-in user. */
  view?: string
  /** '*' lets any signed-in user try; the database decides (self-service forms). */
  create: string
  edit: string
  /** Shared by all companies, so the permission may come from any of them. */
  shared?: boolean
  archive?: 'archived_at' | 'status'
  title_of?: (row: Row) => string
  /** Only some records are listed (for example products out of all items). */
  filter?: (row: Row) => boolean
  /** A record that can no longer be edited (for example an approved one). */
  locked?: (row: Row) => boolean
  children?: ChildDef[]
  extra?: ComponentType<{ record: Row; reload: () => Promise<void> }>
  /** Warns about records that look like the one being typed. */
  similar?: { rpc: string; args: (draft: Row, record: Row | null) => Row; show: (row: Row) => string }
}

/** Where the database (migration 97) lets an entry be deleted: master data any time, workflow records only at their first stage. */
const DELETABLE = new Set(['item_categories', 'units', 'unit_conversions', 'countries', 'states', 'currencies', 'tax_codes', 'transporters', 'warehouses', 'storage_locations', 'designations', 'departments', 'items', 'vendors', 'customers', 'sales_territories', 'p2_g_16_holidays'])
const DELETABLE_EARLY: Record<string, string[]> = {
  bom_headers: ['draft'], eng_specifications: ['draft'], eng_drawings: ['draft'], prod_plans: ['draft'], prod_orders: ['draft'],
  sales_quotations: ['draft'], sales_orders: ['draft'], leads: ['new', 'contacted'], enquiries: ['new'], marketing_campaigns: ['planned'],
  service_cases: ['open'], tenders: ['identified'], dealer_profiles: ['applied'],
}
const canDelete = (def: { table: string }, row: Row) => DELETABLE.has(def.table) || Boolean(DELETABLE_EARLY[def.table]?.includes(row.status))

const isArchived = (def: { archive?: string }, row: Row) => (def.archive === 'archived_at' ? Boolean(row.archived_at) : def.archive === 'status' ? row.status === 'archived' : false)

/** Choices for every field that points at another table. */
export function useRefOptions(fields: FieldDef[], companyId: string | undefined, version = 0) {
  const refs = fields.filter((f) => f.ref)
  const { data } = useLoad(async () => {
    const out: Record<string, Array<[string, string]>> = {}
    await Promise.all(refs.map(async (f) => {
      const ref = f.ref!
      const filters: Filters = { ...ref.filter }
      if (ref.companyOnly && companyId) filters.company_id = companyId
      // Names of people come from a function, because profiles themselves are private.
      const rows = ref.table === 'company_users'
        ? (companyId ? (await rpc<Row[]>('company_users', { p_company: companyId })).map((u) => ({ id: u.user_id, name: u.name })) : [])
        : await list(ref.table, filters)
      out[f.key] = rows.filter((r) => !ref.where || ref.where(r)).map((r): [string, string] => [ref.value ? ref.value(r) : r.id, ref.label(r)]).sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }))
    }))
    return out
  }, [companyId, version, refs.map((f) => f.key).join()])
  return data ?? {}
}

const namer = (options: Record<string, Array<[string, string]>>, fields: FieldDef[]) => (field: string, id: string) => {
  const choices = fields.find((f) => f.key === field)?.options ?? options[field] ?? []
  return choices.find(([v]) => v === id)?.[1] ?? (id || '—')
}

export function ChildList({ def, parent, editable }: { def: ChildDef; parent: Row; editable: boolean }) {
  const { company } = useSession()
  const { run, busy } = useAction()
  const ids = def.ids ?? ['id']
  const { data, error, reload } = useLoad(() => list(def.table, { [def.parentKey]: parent.id, ...def.filter?.(company?.id) }, def.order), [def.table, parent.id, company?.id])
  const options = useRefOptions(def.fields, parent.company_id ?? company?.id)
  const [draft, setDraft] = useState<Row | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const name = namer(options, def.fields)
  const rows = (data ?? []).filter((r) => !r.archived_at)
  const keyOf = (row: Row) => Object.fromEntries(ids.map((k) => [k, row[k]]))

  const save = async () => {
    if (!draft) return
    const found = missing(def.fields, draft)
    setErrors(found)
    if (Object.keys(found).length) return
    const values = toValues(def.fields.filter((f) => !draft.id || !f.readOnlyOnEdit), draft)
    const ok = await run(
      () => (draft.id ? update(def.table, { id: draft.id }, values, draft.row_version) : insert(def.table, { ...values, ...def.from?.(parent, company?.id), [def.parentKey]: parent.id })),
      'Saved.',
    )
    if (ok) { setDraft(null); await reload() }
  }
  const drop = async (row: Row) => {
    if (!window.confirm('Remove this entry?')) return
    const ok = await run(() => (def.archives ? update(def.table, keyOf(row), { archived_at: new Date().toISOString() }) : remove(def.table, keyOf(row))), 'Removed.')
    if (ok) await reload()
  }

  return (
    <Panel title={def.title} action={editable && !draft ? <Button size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => { setErrors({}); setDraft({}) }}>Add</Button> : null}>
      {data === undefined ? <Loading error={error} /> : rows.length === 0 && !draft ? <p className="text-sm text-silver-600">Nothing added yet.</p> : null}
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className="w-8 px-2 py-1.5 text-left text-[11px] font-bold text-silver-600">#</th>{def.fields.map((f) => <th key={f.key} className="px-2 py-1.5 text-left text-[11px] font-bold tracking-wide text-silver-600 uppercase">{f.label}</th>)}<th className="px-2 py-1.5 text-right text-[11px] font-bold tracking-wide text-silver-600 uppercase">Actions</th></tr></thead>
            <tbody className="divide-y divide-silver-200">
              {rows.map((row, n) => (
                <tr key={ids.map((k) => row[k]).join()}>
                  <td className="px-2 py-1.5 text-silver-600">{n + 1}</td>
                  {def.fields.map((f) => <td key={f.key} className="px-2 py-1.5 text-navy-800">{f.ref || f.options ? name(f.key, row[f.key]) : f.type === 'checkbox' ? (row[f.key] ? 'Yes' : 'No') : (row[f.key] ?? '') === '' ? '—' : f.type === 'datetime' ? formatWhen(row[f.key]) : f.type === 'date' ? formatDay(row[f.key]) : String(row[f.key])}</td>)}
                  <td className="px-2 py-1.5 text-right whitespace-nowrap">
                    {editable ? (
                      <>
                        {def.noEdit ? null : <Button size="icon" variant="ghost" className="text-sky-700 hover:bg-sky-50" aria-label="Edit entry" onClick={() => { setErrors({}); setDraft(row) }}><Pencil className="h-4 w-4" /></Button>}
                        {def.noRemove ? null : <Button size="icon" variant="ghost" aria-label="Remove entry" disabled={busy} onClick={() => void drop(row)}><Trash2 className="h-4 w-4 text-rose-600" /></Button>}
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {draft ? (
        <form className="mt-3 rounded-lg bg-silver-50 p-3 ring-1 ring-silver-200" onSubmit={(e) => { e.preventDefault(); void save() }} noValidate>
          <Fields fields={def.fields} draft={draft} onChange={setDraft} errors={errors} options={options} isNew={!draft.id} />
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
            <Button size="sm" type="submit" loading={busy}>Save entry</Button>
          </div>
        </form>
      ) : null}
    </Panel>
  )
}

/** Shows existing records that look like what is being typed, so a duplicate is noticed before saving. */
function SimilarPanel({ def, draft, record }: { def: ResourceDef; draft: Row; record: Row | null }) {
  const spec = def.similar!
  const [matches, setMatches] = useState<Row[]>([])
  const key = JSON.stringify(spec.args(draft, record))
  useEffect(() => {
    let current = true
    const timer = window.setTimeout(() => { rpc<Row[]>(spec.rpc, JSON.parse(key)).then((r) => current && setMatches(r)).catch(() => current && setMatches([])) }, 400)
    return () => { current = false; window.clearTimeout(timer) }
  }, [key, spec.rpc])
  if (!matches.length) return null
  return (
    <Panel title="Possible duplicates">
      <ul className="divide-y divide-silver-200 text-sm">
        {matches.map((m) => <li key={m.id} className="py-1.5 text-navy-800">{spec.show(m)}</li>)}
      </ul>
    </Panel>
  )
}

function RecordForm({ def, record, onClose, onSaved, viewOnly = false }: { def: ResourceDef; record: Row | null; onClose: () => void; onSaved: (row: Row) => Promise<void>; viewOnly?: boolean }) {
  const session = useSession()
  const { run, busy } = useAction()
  const isNew = !record
  const [draft, setDraft] = useState<Row>(record ?? def.defaults ?? {})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const options = useRefOptions(def.fields, session.company?.id)
  const holds = (key: string) => key === '*' || (def.shared ? session.canAnywhere : session.can)(key)
  const editable = isNew ? holds(def.create) : holds(def.edit) && !def.locked?.(record!) && !viewOnly
  const archived = record ? isArchived(def, record) : false

  const save = async () => {
    const found = missing(def.fields, draft)
    setErrors(found)
    if (Object.keys(found).length) return
    const values = toValues(def.fields.filter((f) => isNew || !f.readOnlyOnEdit), draft)
    let saved: Row | undefined
    const ok = await run(async () => {
      saved = isNew
        ? await insert(def.table, { ...values, ...(def.companyOwned ? { company_id: session.company!.id } : {}) })
        : await update(def.table, { id: record.id }, values, record.row_version)
    }, `${def.singular} saved.`)
    if (ok && saved) await onSaved(saved)
  }

  const toggleArchive = async () => {
    if (!record || !window.confirm(archived ? 'Restore this record?' : 'Archive this record? It stays in history.')) return
    const values = def.archive === 'archived_at' ? { archived_at: archived ? null : new Date().toISOString() } : { status: archived ? 'active' : 'archived' }
    let saved: Row | undefined
    const ok = await run(async () => { saved = await update(def.table, { id: record.id }, values, record.row_version) }, archived ? 'Restored.' : 'Archived.')
    if (ok && saved) await onSaved(saved)
  }

  const Extra = def.extra
  const heading = record ? (def.title_of?.(record) ?? record.name ?? record.code ?? def.singular) : `Add ${def.singular.toLowerCase()}`
  return (
    <>
      <BackLink onClick={onClose}>All {def.title.toLowerCase()}</BackLink>
      <PageHeader title={heading} eyebrow={record?.code ? `${def.title} · ${record.code}` : def.title} icon={<def.icon className="h-5 w-5" />} />
      <Panel>
        <form id="record-form" onSubmit={(e) => { e.preventDefault(); void save() }} noValidate>
          <Fields fields={def.fields} draft={draft} onChange={setDraft} errors={errors} options={options} disabled={!editable} isNew={isNew} />
        </form>
      </Panel>
      {def.similar && editable ? <SimilarPanel def={def} draft={draft} record={record} /> : null}
      {record ? (
        <>
          {def.children?.filter((child) => !child.need || holds(child.need)).map((child) => <ChildList key={child.table} def={child} parent={record} editable={editable} />)}
          {Extra ? <Extra record={record} reload={async () => { const fresh = (await list(def.table, { id: record.id }))[0]; if (fresh) await onSaved(fresh) }} /> : null}
        </>
      ) : null}
      <FormActions
        left={record && def.archive && editable ? (
          <Button variant="ghost" icon={archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />} disabled={busy} onClick={() => void toggleArchive()}>{archived ? 'Restore' : 'Archive'}</Button>
        ) : null}
      >
        <Button variant="outline" onClick={onClose}>{editable ? 'Cancel' : 'Close'}</Button>
        {editable ? <Button type="submit" form="record-form" loading={busy}>{isNew ? `Add ${def.singular.toLowerCase()}` : 'Save changes'}</Button> : null}
      </FormActions>
    </>
  )
}

export function ResourcePage({ def }: { def: ResourceDef }) {
  const session = useSession()
  const { run, busy } = useAction()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [page, setPage] = useState(0)
  const [size, setSize] = useState(10)
  const companyId = session.company?.id
  const { data, error, reload } = useLoad(() => list(def.table, def.companyOwned ? { company_id: companyId ?? null } : {}, def.order), [def.table, companyId])
  const options = useRefOptions(def.fields, companyId, data?.length)
  const name = namer(options, def.fields)
  const holds = (key: string) => key === '*' || (def.shared ? session.canAnywhere : session.can)(key)
  const id = params.get('id')
  const adding = params.has('new') && holds(def.create)
  const canEdit = holds(def.edit)
  const toggleArchive = async (row: Row) => {
    const archived = isArchived(def, row)
    if (!window.confirm(archived ? 'Restore this record?' : 'Archive this record? It stays in history.')) return
    const values = def.archive === 'archived_at' ? { archived_at: archived ? null : new Date().toISOString() } : { status: archived ? 'active' : 'archived' }
    if (await run(() => update(def.table, { id: row.id }, values, row.row_version), archived ? 'Restored.' : 'Archived.')) await reload()
  }

  const deleteRow = async (row: Row) => {
    if (!window.confirm('Delete this record permanently? This cannot be undone. If it is already used elsewhere, archive it instead.')) return
    if (await run(() => remove(def.table, { id: row.id }), 'Deleted.')) await reload()
  }

  const { sort, cycle } = useSort(() => setPage(0))
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase()
    const found = (data ?? []).filter((r) => (!def.filter || def.filter(r)) && (showArchived || !isArchived(def, r)) && (!term || JSON.stringify(Object.values(r)).toLowerCase().includes(term)))
    // Header sorting: none keeps the table's own order.
    const col = sort && def.columns.find((c) => c.key === sort.key)
    if (!sort || !col) return found
    const field = def.fields.find((f) => f.key === col.key)
    const value = (row: Row): SortValue => {
      if (col.sortValue) return col.sortValue(row)
      if (field && (field.ref || field.options) && row[col.key]) return name(col.key, String(row[col.key]))
      if (sortable(row[col.key])) return row[col.key] as SortValue
      return col.render ? textOf(col.render(row, name)) : ''
    }
    return sortRows(found, value, sort.dir)
  }, [data, search, showArchived, def, sort, name])

  if (data === undefined) return <Loading error={error} />
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const at = Math.min(page, pages - 1)
  const shown = rows.slice(at * size, at * size + size)
  const record = id ? data.find((r) => r.id === id) : undefined
  if (adding || record) {
    return (
      <RecordForm
        key={record ? `${record.id}:${record.row_version}:${params.get('mode') ?? ''}` : 'new'}
        viewOnly={params.get('mode') === 'view'}
        def={def}
        record={record ?? null}
        onClose={() => setParams({}, { replace: true })}
        onSaved={async (saved) => {
          await reload()
          if (def.table === 'companies') await session.reload()
          setParams({ id: saved.id }, { replace: true })
        }}
      />
    )
  }

  return (
    <>
      <PageHeader
        title={def.title}
        eyebrow={def.group}
        icon={<def.icon className="h-5 w-5" />}
        actions={holds(def.create) ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setParams({ new: '1' })}>Add {def.singular.toLowerCase()}</Button> : null}
      />
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(0) }} placeholder={`Search ${def.title.toLowerCase()}…`} className="w-full sm:w-80" />
        {def.archive ? <Checkbox label="Show archived" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> : null}
        <span className="ml-auto text-xs text-silver-600">{rows.length} of {data.length}</span>
      </div>
      <TableShell>
        <Table>
          <THead><tr><Th className="w-12">#</Th>{def.columns.map((c) => (c.sortable === false ? <Th key={c.key}>{c.label}</Th> : <SortTh key={c.key} label={c.label} sortKey={c.key} sort={sort} onSort={cycle} />))}<Th className="text-right">Actions</Th></tr></THead>
          <TBody>
            {shown.map((row, n) => (
              <TR key={row.id} onClick={() => setParams({ id: row.id })}>
                <Td className="text-silver-600">{at * size + n + 1}</Td>
                {def.columns.map((c, i) => {
                  const content = c.render ? c.render(row, name) : (row[c.key] ?? '') === '' ? '—' : String(row[c.key])
                  return <Td key={c.key}>{i === 0 ? <button type="button" className="text-left font-semibold text-navy-900 hover:underline">{content}</button> : content}</Td>
                })}
                <Td>
                    <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                      <Button size="icon" variant="ghost" className="text-slate-600 hover:bg-slate-100" aria-label="View" title="View" onClick={() => setParams({ id: row.id, mode: 'view' })}><Eye className="h-4 w-4" /></Button>
                      {canEdit ? <Button size="icon" variant="ghost" className="text-sky-700 hover:bg-sky-50" aria-label="Edit" title="Edit" onClick={() => setParams({ id: row.id })}><Pencil className="h-4 w-4" /></Button> : null}
                      {def.archive && canEdit ? <Button size="icon" variant="ghost" className={isArchived(def, row) ? 'text-emerald-700 hover:bg-emerald-50' : 'text-amber-700 hover:bg-amber-50'} aria-label={isArchived(def, row) ? 'Restore' : 'Archive'} title={isArchived(def, row) ? 'Restore' : 'Archive'} disabled={busy} onClick={() => void toggleArchive(row)}>{isArchived(def, row) ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}</Button> : null}
                      {!canEdit || !canDelete(def, row) || def.locked?.(row) ? null : <Button size="icon" variant="ghost" className="text-rose-700 hover:bg-rose-50" aria-label="Delete" title="Delete" disabled={busy} onClick={() => void deleteRow(row)}><Trash2 className="h-4 w-4" /></Button>}
                    </span>
                  </Td>
              </TR>
            ))}
            {rows.length === 0 ? <tr><td colSpan={def.columns.length + 2} className="px-4 py-10 text-center text-sm text-silver-600">No records.</td></tr> : null}
          </TBody>
        </Table>
      </TableShell>
      {rows.length > 10 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-silver-600">
          <span>Showing {at * size + 1}–{Math.min(rows.length, at * size + size)} of {rows.length}</span>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1">Rows <select className="rounded border border-silver-300 bg-white px-1 py-0.5" value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(0) }}>{[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
            <Button size="sm" variant="outline" disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</Button>
            <span>Page {at + 1} of {pages}</span>
            <Button size="sm" variant="outline" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</Button>
          </div>
        </div>
      ) : null}
    </>
  )
}
