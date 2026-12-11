/** Departments and Designations on Supabase, in the look of the old pages. */
import { useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, Building2, CornerDownRight, FileText, GitBranch, Layers, Network, Save, Store, Trash2, UserRoundCheck } from 'lucide-react'
import type { Database, PartyDocument } from '@/types'
import { CrudPage, type Row } from '@/components/Crud'
import { DocumentManagerWithHistory } from '@/components/common/DocumentManagerWithHistory'
import { FormActions } from '@/components/common/FormActions'
import { Button } from '@/components/ui/Button'
import { Checkbox, Field, Input, Select } from '@/components/ui/Form'
import { FormSection } from '@/components/ui/FormSection'
import { PageHeader } from '@/components/ui/Layout'
import { insert, list, remove, update } from '@/erp/db'
import { useSession } from '@/erp/session'
import { Loading, useAction, useLoad } from '@/erp/ui'
import { cn, nameOf, revealPageError } from '@/lib/utils'
import { departmentTree, deptName, mainCodeFor, subCodeFor, type DeptLike } from '@/lib/departments'
import { strong } from '@/pages/common'
import { useToast } from '@/store/ToastContext'
import { loadDepartmentPapers, saveDepartmentPapers } from './papers'

const noDb = {} as Database
const sameLabel = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ')
const OTHER = '__other__'

/* ================================================================== departments */

type BranchLite = { id: string; name: string }

/** Which form section an error belongs to, for the "Please fix" message. */
const SECTION_OF: Record<string, string> = { is_main: 'Department type', parent_id: 'Department type', name: 'Department details', code: 'Department details', documents: 'Department documents' }

function DepartmentForm({ initial, isNew, rows, mainNames, branches, canEdit, busy, onClose, onSave, onArchive }: {
  initial: Row; isNew: boolean; rows: Row[]; mainNames: string[]; branches: BranchLite[]; canEdit: boolean; busy: boolean
  onClose: () => void; onSave: (record: Row) => void; onArchive: (record: Row) => void
}) {
  const toast = useToast()
  const [d, setDraft] = useState<Row>(() => structuredClone(initial))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [confirmArchive, setConfirmArchive] = useState(false)

  const mains = rows.filter((r) => r.depth === 0)
  const children = rows.filter((r) => r.parent_id === d.id)
  const codesExcept = rows.filter((r) => r.id !== d.id).map((r) => String(r.code ?? ''))
  const parent = mains.find((m) => m.id === d.parent_id)

  const patch = (next: Partial<Row>) => {
    setDraft((cur) => ({ ...cur, ...next }))
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in next))))
  }
  /** The code follows the choices only while it is empty or still the one filled in for you; a code typed by hand is kept. */
  const withCode = (cur: Row, next: string): Partial<Row> => (!String(cur.code ?? '').trim() || cur.code === cur._autoCode ? { code: next, _autoCode: next } : {})
  const subCode = (parentId: string) => subCodeFor(String(mains.find((m) => m.id === parentId)?.code ?? ''), codesExcept)

  const setType = (isMain: boolean) => {
    if (isMain === d.is_main) return
    // A new record starts its name again (the main list and a sub-department name differ); an existing one keeps it.
    const name = isNew ? { name: '' } : {}
    if (isMain) patch({ is_main: true, parent_id: null, _customName: false, ...name, ...withCode(d, isNew ? '' : mainCodeFor(String(d.name ?? ''), codesExcept)) })
    else patch({ is_main: false, _customName: false, ...name, ...(d.parent_id ? withCode(d, subCode(d.parent_id)) : withCode(d, '')) })
  }
  const setParent = (id: string) => patch({ parent_id: id || null, ...(id ? withCode(d, subCode(id)) : {}) })
  const setMainName = (name: string) => patch({ name, ...withCode(d, name.trim() ? mainCodeFor(name, codesExcept) : '') })

  // Main-department names already used by another department are not offered again.
  const taken = new Set(rows.filter((r) => r.id !== d.id).map((r) => String(r.name).toLowerCase()))
  const offered = mainNames.filter((n) => !taken.has(n.toLowerCase()) || sameLabel(n, String(d.name ?? '')))
  const custom = Boolean(d._customName) || (Boolean(d.name) && !offered.some((n) => sameLabel(n, String(d.name))))
  const chosen = (d.branchIds ?? []) as string[]

  const save = () => {
    const e: Record<string, string> = {}
    const name = String(d.name ?? '').trim()
    if (!d.is_main && !d.parent_id) e.parent_id = 'Choose the main department it belongs to.'
    if (!d.is_main && children.length) e.is_main = 'This department has sub-departments, so it must stay a main department.'
    if (!name) e.name = 'Department name is required.'
    else if (rows.some((x) => x.id !== d.id && sameLabel(x.name, name))) e.name = 'This company already has this department.'
    const code = String(d.code ?? '').trim().toUpperCase()
    if (code && rows.some((x) => x.id !== d.id && String(x.code).toUpperCase() === code)) e.code = 'This code is already used.'
    if (d._pendingDocument) e.documents = 'A file is chosen but not added yet. Click “+ Add Document” (or “Save new version”), or clear the file, then save.'
    if (Object.keys(e).length) {
      setErrors(e)
      toast.error(`Please fix: ${[...new Set(Object.keys(e).map((k) => SECTION_OF[k] ?? k))].join(', ')}.`)
      window.setTimeout(revealPageError, 60)
      return
    }
    const { _pendingDocument: _p, _customName: _c, _autoCode: _a, ...rest } = d
    onSave({ ...rest, name, code })
  }

  const typeCard = (isMain: boolean, title: string, text: string, icon: ReactNode) => {
    const on = d.is_main === isMain
    return (
      <button type="button" role="radio" aria-checked={on} onClick={() => setType(isMain)}
        className={cn('flex items-start gap-3 rounded-xl p-3 text-left ring-1 transition', on ? 'bg-sapphire-50 ring-2 ring-sapphire-500' : 'bg-surface ring-silver-200 hover:ring-silver-400')}>
        <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg', on ? 'bg-sapphire-600 text-white' : 'bg-silver-100 text-silver-600')}>{icon}</span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-navy-900">{title}</span>
          <span className="block text-xs text-silver-600">{text}</span>
        </span>
        <span className={cn('ml-auto mt-1 h-4 w-4 shrink-0 rounded-full ring-1', on ? 'bg-sapphire-600 ring-4 ring-sapphire-200' : 'ring-silver-300')} aria-hidden="true" />
      </button>
    )
  }

  const shownName = String(d.name ?? '').trim()
  return (
    <>
      <div>
        <Button variant="ghost" size="sm" icon={<ArrowLeft className="h-4 w-4" />} onClick={onClose}>All departments</Button>
      </div>
      <PageHeader title={isNew ? 'Add department' : initial.name || 'Department'} eyebrow={`Departments${d.code ? ` · ${d.code}` : ''}`} icon={<Network className="h-5 w-5" />} />
      <form className="flex flex-col gap-4" onSubmit={(ev) => { ev.preventDefault(); save() }} noValidate>
        <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-4 border-0 p-0">
          {/* 1. Main or sub-department, and its parent */}
          <FormSection title="1. Department type" icon={<Layers className="h-3.5 w-3.5" />} cols={2}>
            <Field label="Primary / Main department" required error={errors.is_main} className="col-span-full">
              <div role="radiogroup" aria-label="Primary / Main department" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {typeCard(true, 'Yes — main department', 'A top-level department, e.g. Sales & Marketing (code A, B, C …).', <Building2 className="h-4 w-4" />)}
                {typeCard(false, 'No — sub-department', 'Works under a main department, e.g. Domestic Sales (code A.1, A.2 …).', <GitBranch className="h-4 w-4" />)}
              </div>
            </Field>
            {!d.is_main ? (
              <Field label="Parent main department" htmlFor="dept-parent" required error={errors.parent_id}>
                <Select id="dept-parent" value={d.parent_id ?? ''} invalid={Boolean(errors.parent_id)} onChange={(ev) => setParent(ev.target.value)}>
                  <option value="">Choose the main department…</option>
                  {mains.filter((m) => m.id !== d.id).map((m) => <option key={m.id} value={m.id}>{deptName(m as DeptLike)}</option>)}
                </Select>
              </Field>
            ) : null}
          </FormSection>

          {/* 2. Name and code */}
          <FormSection title="2. Department details" icon={<Network className="h-3.5 w-3.5" />} cols={2}>
            <Field label={d.is_main ? 'Department name' : 'Sub-department name'} htmlFor="dept-name" required error={errors.name}
              hint={d.is_main ? 'Pick from the standard list, or choose “Other / add new…” to type your own.' : undefined}>
              {d.is_main ? (
                <div className="flex flex-col gap-2">
                  <Select id="dept-name" value={custom ? OTHER : d.name ?? ''} invalid={Boolean(errors.name)} onChange={(ev) => {
                    if (ev.target.value === OTHER) patch({ _customName: true, name: '', ...withCode(d, '') })
                    else { patch({ _customName: false }); setMainName(ev.target.value) }
                  }}>
                    <option value="">Choose a main department…</option>
                    {offered.map((n) => <option key={n} value={n}>{n}</option>)}
                    <option value={OTHER}>Other / add new…</option>
                  </Select>
                  {custom ? <Input autoFocus aria-label="New department name" value={d.name ?? ''} onChange={(ev) => setMainName(ev.target.value)} placeholder="Type the department name" invalid={Boolean(errors.name)} /> : null}
                </div>
              ) : (
                <Input id="dept-name" value={d.name ?? ''} onChange={(ev) => patch({ name: ev.target.value })} placeholder="e.g. Domestic Sales" invalid={Boolean(errors.name)} />
              )}
            </Field>
            <Field label="Code" htmlFor="dept-code" error={errors.code} hint={d.is_main ? 'Filled in for you (A, B, C …). You can change it.' : 'Filled in for you (A.1, A.2 …). You can change it.'}>
              <Input id="dept-code" value={d.code ?? ''} onChange={(ev) => patch({ code: ev.target.value.toUpperCase() })} placeholder={d.is_main ? 'A' : 'A.1'} invalid={Boolean(errors.code)} className="font-mono" />
            </Field>
            {shownName ? (
              <div className="col-span-full flex flex-wrap items-center gap-2 rounded-lg bg-silver-50 px-3 py-2 text-sm ring-1 ring-silver-200">
                <span className="text-xs font-semibold tracking-wide text-silver-600 uppercase">Shows as</span>
                {!d.is_main && parent ? <><span className="text-silver-700">{deptName(parent as DeptLike)}</span><CornerDownRight className="h-3.5 w-3.5 text-silver-500" /></> : null}
                <span className="font-semibold text-navy-900">{shownName}</span>
                {d.code ? <span className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-sapphire-700 ring-1 ring-silver-200">{String(d.code).toUpperCase()}</span> : null}
              </div>
            ) : null}
            {!isNew && children.length ? (
              <p className="col-span-full text-xs text-silver-600">Sub-departments: {children.map((c) => c.name).join(', ')}</p>
            ) : null}
          </FormSection>

          {/* 3. Branches */}
          <FormSection title="3. Branches where it works" icon={<Store className="h-3.5 w-3.5" />} cols={2}>
            <div className="col-span-full flex flex-col gap-2">
              {branches.length ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs text-silver-600">
                    <span>{chosen.length} of {branches.length} selected</span>
                    {canEdit ? (
                      <button type="button" className="font-semibold text-sapphire-700 hover:underline" onClick={() => patch({ branchIds: chosen.length === branches.length ? [] : branches.map((b) => b.id) })}>
                        {chosen.length === branches.length ? 'Clear all' : 'Select all'}
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {branches.map((b) => (
                      <Checkbox key={b.id} label={b.name} checked={chosen.includes(b.id)}
                        className={cn('rounded-lg px-3 py-2 ring-1', chosen.includes(b.id) ? 'bg-sapphire-50 ring-sapphire-300' : 'ring-silver-200')}
                        onChange={(ev) => patch({ branchIds: ev.target.checked ? [...chosen, b.id] : chosen.filter((id) => id !== b.id) })} />
                    ))}
                  </div>
                </>
              ) : <p className="text-sm text-silver-600">No branches yet. Add branches first under Company Profile → Branches.</p>}
            </div>
          </FormSection>

          {/* 4. Documents */}
          <FormSection title="4. Department documents" icon={<FileText className="h-3.5 w-3.5" />} cols={2}>
            <div className="col-span-full">
              <DocumentManagerWithHistory section="department" value={d.documents} onChange={(next) => patch({ documents: next })} readOnly={!canEdit} onPendingChange={(pending) => setDraft((cur) => ({ ...cur, _pendingDocument: pending }))} />
              {errors.documents ? <p className="field-error mt-2 text-xs font-medium text-rose-700">{errors.documents}</p> : null}
            </div>
          </FormSection>
        </fieldset>
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
        <FormActions
          left={canEdit && !isNew ? (
            confirmArchive ? (
              <span className="flex flex-wrap items-center gap-2 text-sm text-rose-900">
                <span>{children.length ? `${initial.name} has sub-departments. Move or archive them first.` : `Archive ${initial.name}? It is hidden from the list but kept on record.`}</span>
                <Button size="sm" variant="outline" onClick={() => setConfirmArchive(false)}>Keep</Button>
                {children.length ? null : <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" />} loading={busy} onClick={() => onArchive(initial)}>Archive</Button>}
              </span>
            ) : (
              <Button variant="ghost" size="sm" className="text-rose-700" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmArchive(true)}>Archive department</Button>
            )
          ) : null}
        >
          <Button variant="outline" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</Button>
          {canEdit ? <Button icon={<Save className="h-4 w-4" />} loading={busy} onClick={save}>{isNew ? 'Add department' : 'Save changes'}</Button> : null}
        </FormActions>
      </form>
    </>
  )
}

export function DepartmentsPage() {
  const { company, can, userId } = useSession()
  const companyId = company!.id
  const { run, busy } = useAction()
  // The open form is part of the address, so the browser's Back button returns to the list.
  const [params, setParams] = useSearchParams()
  const { data, error, reload } = useLoad(async () => {
    const [departments, branches, links, papers, mainNames] = await Promise.all([
      list('departments', { company_id: companyId, archived_at: null }, 'code'), list('branches', { company_id: companyId, archived_at: null }, 'code'),
      list('branch_departments', { company_id: companyId }), loadDepartmentPapers({ userId, companyId }, companyId),
      list('dropdown_items', { list_key: 'mainDepartments', active: true }, 'sort_order'),
    ])
    return { departments, branches, links, papers, mainNames: mainNames.map((m) => m.label as string) }
  }, [companyId])
  const rows: Row[] = useMemo(() => {
    if (!data) return []
    const tree = departmentTree(data.departments.map((d) => ({ id: d.id as string, code: d.code as string, name: d.name as string, parent_id: d.parent_id as string | null, row: d })))
    return tree.map((t) => ({
      id: t.id, code: t.code, name: t.name, parent_id: t.parent_id ?? null, is_main: t.depth === 0, depth: t.depth, parentName: t.parentName, row_version: t.row.row_version,
      branchIds: data.links.filter((l) => l.department_id === t.id).map((l) => l.branch_id as string), documents: data.papers[t.id] ?? [],
    }))
  }, [data])
  if (!data) return <Loading error={error} />
  const canEdit = can('department.manage')
  const branches: BranchLite[] = data.branches.map((b) => ({ id: b.id as string, name: b.name as string }))
  const branchNames = (ids: string[]) => ids.map((id) => nameOf(branches, id)).join(', ') || '—'
  const mains = rows.filter((r) => r.depth === 0)
  const closeForm = () => setParams({}, { replace: true })

  const saveRecord = async (record: Row, isNew: boolean) => {
    const values = { name: String(record.name).trim(), code: String(record.code ?? '').trim().toUpperCase(), parent_id: record.is_main ? null : (record.parent_id || null) }
    let id = record.id as string
    if (isNew) id = (await insert('departments', { ...values, company_id: companyId })).id
    else await update('departments', { id }, values, record.row_version)
    const chosen = (record.branchIds ?? []) as string[]
    const before = (rows.find((r) => r.id === id)?.branchIds as string[] | undefined) ?? []
    for (const b of before) if (!chosen.includes(b)) await remove('branch_departments', { branch_id: b, department_id: id })
    for (const b of chosen) if (!before.includes(b)) await insert('branch_departments', { company_id: companyId, branch_id: b, department_id: id })
    await saveDepartmentPapers(companyId, id, (rows.find((r) => r.id === id)?.documents ?? []) as PartyDocument[], (record.documents ?? []) as PartyDocument[])
    await reload()
  }
  const archive = async (row: Row) => { await update('departments', { id: row.id }, { archived_at: new Date().toISOString() }, row.row_version); await reload() }

  const selected = rows.find((r) => r.id === params.get('id'))
  const isAdding = canEdit && params.has('new')
  const editing = isAdding ? { id: 'new', code: '', name: '', is_main: true, parent_id: null, branchIds: [], documents: [] } : selected
  if (editing) {
    return (
      <DepartmentForm key={editing.id} initial={editing} isNew={isAdding} rows={rows} mainNames={data.mainNames} branches={branches} canEdit={canEdit} busy={busy} onClose={closeForm}
        onSave={(record) => void run(async () => { await saveRecord(record, isAdding); closeForm() }, isAdding ? 'Department added.' : `${record.name} saved.`)}
        onArchive={(record) => void run(async () => { await archive(record); closeForm() }, `${record.name} archived.`)} />
    )
  }

  return (
    <CrudPage
      collection="departments" entity="Department" title="Departments" icon={<Network className="h-5 w-5" />} eyebrow="Company Profile"
      onOpen={(row) => setParams(row ? { id: row.id } : { new: '1' })}
      tree
      source={{
        db: noDb, rows, canEdit,
        save: (record, isNew) => saveRecord(record, isNew),
        remove: (row) => archive(row),
        blocked: (row) => (rows.some((r) => r.parent_id === row.id) ? `${row.name} has sub-departments. Move or archive them first.` : null),
      }}
      blank={() => ({ id: 'new', code: '', name: '', is_main: true, parent_id: null, branchIds: [], documents: [] })}
      columns={[
        { key: 'code', label: 'Code', render: (r) => <span className={r.depth ? 'pl-4 font-mono text-silver-700' : 'font-mono font-semibold'}>{r.code || '—'}</span> },
        {
          key: 'name', label: 'Department', text: (r) => (r.depth ? `${r.parentName} › ${r.name}` : r.name), sortValue: (r) => r.name,
          render: (r) => (r.depth ? (
            <span className="flex items-center gap-1.5 pl-4"><CornerDownRight className="h-3.5 w-3.5 shrink-0 text-silver-500" /><span className="text-navy-900">{r.name}</span><span className="hidden text-xs text-silver-500 lg:inline">· sub-department of {r.parentName}</span></span>
          ) : strong(r.name)),
        },
        { key: 'branchIds', label: 'Branches', render: (r) => branchNames(r.branchIds ?? []), text: (r) => branchNames(r.branchIds ?? []), hideBelow: 'md' },
      ]}
      fields={[]}
      filters={[
        { key: 'branch', label: 'Branch', options: () => branches.map((b) => ({ value: b.id, label: b.name })), test: (r, v) => (r.branchIds ?? []).includes(v) },
        { key: 'department', label: 'Department', options: () => mains.map((m) => ({ value: m.id, label: deptName(m as DeptLike) })), test: (r, v) => r.id === v || r.parent_id === v },
      ]}
    />
  )
}

/* ================================================================== designations (titles only) */

export function DesignationsPage() {
  const { company, can } = useSession()
  const companyId = company!.id
  const { data, error, reload } = useLoad(() => list('designations', { company_id: companyId, archived_at: null }, 'level'), [companyId])
  if (!data) return <Loading error={error} />
  const rows: Row[] = data.map((d) => ({ id: d.id, name: d.name, level: d.level, row_version: d.row_version }))
  return (
    <CrudPage
      collection="designations" entity="Designation" title="Designations" icon={<UserRoundCheck className="h-5 w-5" />} eyebrow="Company Profile"
      source={{
        db: noDb, rows, canEdit: can('designation.manage'),
        save: async (record, isNew) => {
          const values = { name: String(record.name).trim(), level: Number(record.level) }
          if (isNew) await insert('designations', { ...values, company_id: companyId })
          else await update('designations', { id: record.id }, values, record.row_version)
          await reload()
        },
        remove: async (row) => { await update('designations', { id: row.id }, { archived_at: new Date().toISOString() }, row.row_version); await reload() },
      }}
      blank={() => ({ id: 'new', name: '', level: 5 })}
      columns={[
        { key: 'name', label: 'Designation', render: (r) => strong(r.name) },
        { key: 'level', label: 'Level', align: 'right' },
      ]}
      fields={[
        { key: 'name', label: 'Designation', required: true },
        { key: 'level', label: 'Level (smaller is senior)', type: 'number', required: true, min: 0 },
      ]}
      validate={(d) => {
        const e: Record<string, string> = {}
        if (!String(d.name ?? '').trim()) e.name = 'Designation is required.'
        else if (rows.some((x) => x.id !== d.id && sameLabel(x.name, String(d.name)))) e.name = 'This designation already exists.'
        return e
      }}
      modalSize="md"
    />
  )
}
