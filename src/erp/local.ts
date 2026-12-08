/**
 * Demo mode: the same screens as the Supabase version, kept in this browser.
 * Companies, branches, departments, designations, users and roles are read from
 * the demo's own data; everything else is stored here. The checks here only shape
 * how approvals work. Access rules are in the database (supabase/), not here.
 */
import type { Row } from '@/erp/db'
import type { Database } from '@/types'
import { loadDatabase, readSession } from '@/lib/storage'
import { loadFile, saveFile } from '@/lib/fileStore'

const KEY = 'ganga_erp_m1'

interface Store {
  seq: Record<string, number>
  tables: Record<string, Row[]>
}

const now = () => new Date().toISOString()
const newId = () => crypto.randomUUID()
const fail = (message: string): never => {
  throw new Error(message)
}

function seed(): Store {
  const rows = (list: Row[]) => list.map((r) => ({ status: 'active', row_version: 1, created_at: now(), ...r, id: r.id ?? newId() }))
  const india = newId()
  const workflows = loadDatabase().companies.map((c) => ({ id: newId(), company_id: c.id, name: 'General approval', description: 'Any request', active: true }))
  return {
    seq: {},
    tables: {
      countries: rows([{ id: india, name: 'India', iso_code: 'IN' }]),
      states: rows(['Gujarat', 'Maharashtra', 'Rajasthan', 'Madhya Pradesh'].map((name) => ({ name, country_id: india, gst_code: '' }))),
      currencies: rows([{ code: 'INR', name: 'Indian Rupee', symbol: '₹' }, { code: 'USD', name: 'US Dollar', symbol: '$' }]),
      units: rows([['NOS', 'Number'], ['KG', 'Kilogram'], ['G', 'Gram'], ['L', 'Litre'], ['M', 'Metre']].map(([code, name]) => ({ code, name }))),
      tax_codes: rows([5, 12, 18, 28].map((rate) => ({ code: `GST${rate}`, name: `GST ${rate}%`, rate, effective_from: '2017-07-01' }))),
      workflows: rows(workflows),
      workflow_steps: rows(workflows.map((w) => ({ workflow_id: w.id, company_id: w.company_id, step_no: 1, name: 'Director approval', approver_type: 'role', role_id: 'role5', user_id: null, min_amount: null }))),
    },
  }
}

function read(): Store {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw) as Store
  } catch {
    /* unreadable data is replaced below */
  }
  const fresh = seed()
  write(fresh)
  return fresh
}

function write(store: Store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store))
  } catch {
    fail('The browser is out of space for demo data.')
  }
}

const table = (store: Store, name: string) => (store.tables[name] ??= [])
const next = (store: Store, key: string) => (store.seq[key] = (store.seq[key] ?? 0) + 1)
const code = (store: Store, key: string, prefix: string) => `${prefix}-${String(next(store, key)).padStart(4, '0')}`

/* ------------------------------------------------------------------ who is asking */

function who() {
  const db = loadDatabase()
  const user = db.users.find((u) => u.id === readSession())
  return { db, id: user?.id ?? '', name: user?.name ?? '' }
}
type Who = ReturnType<typeof who>

/** Tables that belong to the demo itself. */
const FROM_DEMO: Record<string, (db: Database) => Row[]> = {
  companies: (db) => db.companies,
  branches: (db) => db.branches.map((b) => ({ id: b.id, company_id: b.companyId, name: b.name, code: b.code })),
  departments: (db) => db.departments.map((d) => ({ id: d.id, company_id: d.companyId, branch_ids: d.branchIds, code: d.code, name: d.name })),
  designations: (db) => db.designations.map((d) => ({ id: d.id, company_id: db.branches.find((b) => b.id === d.branchId)?.companyId, department_id: d.departmentId, name: d.name })),
  roles: (db) => db.roles,
  dropdown_items: (db) => db.dropdowns.documentTypes.map((d, i) => ({ id: d.id, list_key: 'documentTypes', label: d.label, active: d.active, sort_order: i })),
}

// Everyone sees every record in the demo; notifications still go to one person.
const visible = (name: string, row: Row, me: Who) => name !== 'notifications' || row.user_id === me.id

const matches = (row: Row, filters: Row) => Object.entries(filters).every(([k, v]) => (v === null ? row[k] === null || row[k] === undefined : row[k] === v))

function select(store: Store, me: Who, name: string, filters: Row = {}): Row[] {
  const rows = FROM_DEMO[name]?.(me.db) ?? table(store, name)
  return rows.filter((r) => matches(r, filters) && visible(name, r, me))
}

/* ------------------------------------------------------------------ reading and writing */

export function list(name: string, filters: Row, order: string | undefined, limit: number): Row[] {
  const rows = [...select(read(), who(), name, filters)]
  if (order) {
    const column = order.replace(/^-/, '')
    const direction = order.startsWith('-') ? -1 : 1
    rows.sort((a, b) => direction * String(a[column] ?? '').localeCompare(String(b[column] ?? ''), undefined, { numeric: true }))
  }
  return rows.slice(0, limit)
}

const UNIQUE: Record<string, string[]> = {
  units: ['code'], countries: ['name'], states: ['country_id', 'name'], currencies: ['code'], tax_codes: ['code', 'effective_from'],
  workflows: ['company_id', 'name'], workflow_steps: ['workflow_id', 'step_no'], warehouses: ['company_id', 'code'],
  storage_locations: ['warehouse_id', 'code'], branch_departments: ['branch_id', 'department_id'], mgmt_department_profiles: ['department_id'],
}
const NUMBERED: Record<string, string> = { customers: 'CUS', vendors: 'VEN', items: 'ITM', transporters: 'TRN' }
// Numbered separately for each company.
const NUMBERED_PER_COMPANY: Record<string, string> = { leads: 'LEAD', enquiries: 'ENQ', follow_ups: 'FUP', quotations: 'QUO', sales_orders: 'SO' }

function check(store: Store, me: Who, name: string, row: Row) {
  const columns = UNIQUE[name]
  const same = (a: unknown, b: unknown) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase()
  if (columns && table(store, name).some((r) => r.id !== row.id && columns.every((c) => same(r[c], row[c])))) fail('A record with these details already exists.')
  if (name === 'unit_conversions' && (row.from_unit_id === row.to_unit_id || !(row.factor > 0))) fail('Choose two different units and a factor above zero.')
  if (name === 'workflow_steps' && ((row.approver_type === 'role' && !row.role_id) || (row.approver_type === 'user' && !row.user_id))) fail('Choose who approves this step.')
  if (name === 'employees' && row.user_id && table(store, name).some((r) => r.id !== row.id && r.company_id === row.company_id && r.user_id === row.user_id)) fail('That login is already linked to another employee.')
  if (name === 'employee_assignments') {
    const department = me.db.departments.find((d) => d.id === row.department_id)
    if (department?.branchIds.length && !department.branchIds.includes(row.branch_id)) fail('That department does not work in the chosen branch.')
  }
}

function notify(store: Store, me: Who, userId: string | null | undefined, companyId: string, title: string, link: string) {
  if (!userId || userId === me.id) return
  table(store, 'notifications').push({ id: next(store, 'notification'), user_id: userId, company_id: companyId, title, link, read_at: null, created_at: now() })
}

export function insert(name: string, values: Row): Row {
  const store = read()
  const me = who()
  const row: Row = { id: newId(), ...values, row_version: 1, created_at: now(), created_by: me.id, updated_at: now() }
  if (NUMBERED[name]) row.code = code(store, name, NUMBERED[name])
  if (NUMBERED_PER_COMPANY[name]) row.code = code(store, `${name}:${row.company_id}`, NUMBERED_PER_COMPANY[name])
  if (name === 'mgmt_announcements') row.code = code(store, `${row.kind}:${row.company_id}`, row.kind === 'circular' ? 'CIR' : 'ANN')
  if (name === 'employees') Object.assign(row, { code: code(store, `employee:${row.company_id}`, 'EMP'), user_id: row.user_id ?? null })
  if (name === 'documents') Object.assign(row, { code: code(store, `document:${row.company_id}`, 'DOC'), owner_id: me.id, archived_at: null })
  if (name === 'employee_assignments') Object.assign(row, { is_primary: true, effective_to: null })
  if (name === 'task_comments') row.author_name = me.name
  check(store, me, name, row)
  table(store, name).push(row)
  if (name === 'tasks') notify(store, me, row.assigned_to, row.company_id, `Task assigned: ${row.title}`, `/tasks?id=${row.id}`)
  write(store)
  return row
}

export function update(name: string, filters: Row, values: Row, version?: number): Row {
  const store = read()
  const me = who()
  const current = select(store, me, name, filters)[0] ?? fail('Nothing was changed. You may not be allowed to do this.')
  if (version !== undefined && current.row_version !== version) fail('This record was changed by someone else. Reload and try again.')
  const row: Row = { ...current, ...values, row_version: (current.row_version ?? 0) + 1, updated_at: now() }
  check(store, me, name, row)
  if (name === 'mgmt_announcements' && current.status !== 'draft' && ['title', 'body', 'department_id', 'expires_on'].some((k) => row[k] !== current[k])) fail('Published text cannot be changed. Archive it and issue a new one.')
  if (name === 'tasks') {
    row.completed_at = row.status === 'completed' ? (row.completed_at ?? now()) : null
    if (row.assigned_to !== current.assigned_to) notify(store, me, row.assigned_to, row.company_id, `Task assigned: ${row.title}`, `/tasks?id=${row.id}`)
    else if (row.status !== current.status) notify(store, me, row.created_by, row.company_id, `Task ${row.status.replace('_', ' ')}: ${row.title}`, `/tasks?id=${row.id}`)
  }
  const rows = table(store, name)
  rows[rows.indexOf(current)] = row
  write(store)
  return row
}

export function remove(name: string, filters: Row): void {
  const store = read()
  store.tables[name] = table(store, name).filter((r) => !matches(r, filters))
  write(store)
}

/* ------------------------------------------------------------------ approvals */

function approves(store: Store, db: Database, request: Row, stepNo: number, userId: string): boolean {
  const step = table(store, 'workflow_instance_steps').find((s) => s.instance_id === request.id && s.step_no === stepNo)
  const user = db.users.find((u) => u.id === userId && u.status === 'Active')
  // The requester never approves their own request.
  if (!step || !user || userId === request.requested_by) return false
  if (step.approver_type === 'user') return step.user_id === userId
  if (step.approver_type === 'role') return user.roleId === step.role_id
  const employees = table(store, 'employees').filter((e) => e.company_id === request.company_id)
  const requester = employees.find((e) => e.user_id === request.requested_by)
  const post = table(store, 'employee_assignments').find((a) => a.employee_id === requester?.id && !a.effective_to)
  return employees.some((e) => e.id === post?.reporting_manager_id && e.user_id === userId)
}

function record(store: Store, me: Who, request: Row, stepNo: number, action: string, comment = '') {
  table(store, 'approval_actions').push({ id: next(store, 'action'), instance_id: request.id, company_id: request.company_id, step_no: stepNo, action, comment, user_id: me.id, user_name: me.name, at: now() })
}

function tellApprovers(store: Store, me: Who, request: Row) {
  for (const u of me.db.users) if (approves(store, me.db, request, request.current_step, u.id)) notify(store, me, u.id, request.company_id, `Approval needed: ${request.title}`, `/approvals?id=${request.id}`)
}

/** Copies the workflow's steps onto the request and makes sure each one has an approver. */
function startSteps(store: Store, me: Who, request: Row) {
  const steps = table(store, 'workflow_steps')
    .filter((s) => s.workflow_id === request.workflow_id && (s.min_amount === null || s.min_amount === undefined || (request.amount ?? 0) >= s.min_amount))
    .sort((a, b) => a.step_no - b.step_no)
  if (!steps.length) fail('This workflow has no step that applies.')
  store.tables.workflow_instance_steps = table(store, 'workflow_instance_steps').filter((s) => s.instance_id !== request.id)
  steps.forEach((s, i) => table(store, 'workflow_instance_steps').push({ instance_id: request.id, company_id: request.company_id, step_no: i + 1, name: s.name, approver_type: s.approver_type, role_id: s.role_id, user_id: s.user_id }))
  steps.forEach((s, i) => {
    if (!me.db.users.some((u) => approves(store, me.db, request, i + 1, u.id))) fail(`Nobody can approve the step "${s.name}". Check the workflow, roles or reporting manager.`)
  })
}

const FUNCTIONS: Record<string, (store: Store, me: Who, args: Row) => unknown> = {
  company_users: (_store, me) => me.db.users.filter((u) => u.status === 'Active').map((u) => ({ user_id: u.id, name: u.name })),

  my_pending_approvals: (store, me, { p_company }) =>
    table(store, 'workflow_instances').filter((r) => r.company_id === p_company && r.status === 'pending' && approves(store, me.db, r, r.current_step, me.id)),

  submit_approval: (store, me, { p_workflow, p_title, p_details, p_amount }) => {
    const workflow = table(store, 'workflows').find((w) => w.id === p_workflow && w.active) ?? fail('You cannot use this workflow.')
    const request: Row = { id: newId(), company_id: workflow.company_id, workflow_id: workflow.id, workflow_name: workflow.name, title: p_title, details: p_details ?? '', amount: p_amount, status: 'pending', current_step: 1, requested_by: me.id, requested_by_name: me.name, created_at: now(), updated_at: now() }
    table(store, 'workflow_instances').push(request)
    startSteps(store, me, request)
    record(store, me, request, 1, 'submitted')
    tellApprovers(store, me, request)
    return request.id
  },

  decide_approval: (store, me, { p_instance, p_step, p_action, p_comment }) => {
    const request = table(store, 'workflow_instances').find((r) => r.id === p_instance)
    if (!request || request.status !== 'pending' || request.current_step !== p_step) return fail('This request has already moved on. Reload the page.')
    if (!approves(store, me.db, request, p_step, me.id)) fail('You are not an approver of this step.')
    if (p_action !== 'approved' && !String(p_comment ?? '').trim()) fail('Give a reason when rejecting or returning.')
    record(store, me, request, p_step, p_action, p_comment)
    request.updated_at = now()
    if (p_action === 'approved' && table(store, 'workflow_instance_steps').some((s) => s.instance_id === request.id && s.step_no > p_step)) {
      request.current_step += 1
      tellApprovers(store, me, request)
    } else {
      request.status = p_action
      notify(store, me, request.requested_by, request.company_id, `Request ${p_action}: ${request.title}`, `/approvals?id=${request.id}`)
    }
    return request.status
  },

  resubmit_approval: (store, me, { p_instance, p_title, p_details, p_amount }) => {
    const request = table(store, 'workflow_instances').find((r) => r.id === p_instance)
    if (!request || request.requested_by !== me.id || request.status !== 'returned') return fail('Only the requester can resubmit a returned request.')
    Object.assign(request, { title: p_title, details: p_details ?? '', amount: p_amount, status: 'pending', current_step: 1, updated_at: now() })
    startSteps(store, me, request)
    record(store, me, request, 1, 'resubmitted')
    tellApprovers(store, me, request)
  },

  cancel_approval: (store, me, { p_instance }) => {
    const request = table(store, 'workflow_instances').find((r) => r.id === p_instance)
    if (!request || request.requested_by !== me.id || !['pending', 'returned'].includes(request.status)) return fail('Only the requester can cancel an open request.')
    Object.assign(request, { status: 'cancelled', updated_at: now() })
    record(store, me, request, request.current_step, 'cancelled')
  },

  transfer_employee: (store, me, args) => {
    const current = table(store, 'employee_assignments').find((a) => a.employee_id === args.p_employee && !a.effective_to) ?? fail('This employee has no current post.')
    if (args.p_effective_from <= current.effective_from) fail('The new post must start after the current one.')
    const day = new Date(`${args.p_effective_from}T00:00:00Z`)
    day.setUTCDate(day.getUTCDate() - 1)
    const row = { id: newId(), company_id: current.company_id, employee_id: args.p_employee, branch_id: args.p_branch, department_id: args.p_department, designation_id: args.p_designation, reporting_manager_id: args.p_manager, effective_from: args.p_effective_from, effective_to: null, is_primary: true, reason: args.p_reason, row_version: 1, created_at: now() }
    check(store, me, 'employee_assignments', row)
    current.effective_to = day.toISOString().slice(0, 10)
    table(store, 'employee_assignments').push(row)
  },

  add_document_version: (store, me, { p_document, p_path, p_file_name, p_mime, p_size, p_note }) => {
    const document = select(store, me, 'documents', { id: p_document })[0] ?? fail('You are not allowed to add to this document.')
    const version_no = table(store, 'document_versions').filter((v) => v.document_id === document.id).length + 1
    table(store, 'document_versions').push({ id: newId(), document_id: document.id, company_id: document.company_id, version_no, storage_path: p_path, file_name: p_file_name, mime: p_mime, size: p_size, note: p_note, uploaded_by: me.id, uploaded_at: now() })
  },

  log_document_access: () => undefined,

  publish_announcement: (store, me, { p_announcement }) => {
    const item = table(store, 'mgmt_announcements').find((a) => a.id === p_announcement)
    if (!item || item.status !== 'draft') return fail('Only a draft can be published.')
    if (item.expires_on && item.expires_on < now().slice(0, 10)) fail('Expiry date cannot be in the past.')
    Object.assign(item, { status: 'published', published_at: now(), row_version: item.row_version + 1 })
    // A department's notice goes to the logins of the employees posted there.
    const posted = new Set(table(store, 'employee_assignments').filter((a) => !a.effective_to && a.department_id === item.department_id).map((a) => a.employee_id))
    const logins = new Set(table(store, 'employees').filter((e) => posted.has(e.id)).map((e) => e.user_id))
    for (const u of me.db.users) {
      if (u.status === 'Active' && (!item.department_id || logins.has(u.id))) notify(store, me, u.id, item.company_id, `${item.kind === 'circular' ? 'Circular' : 'Announcement'} ${item.code}: ${item.title}`, `/management/announcements?id=${item.id}`)
    }
  },
}

export function rpc(name: string, args: Row): unknown {
  const store = read()
  const result = FUNCTIONS[name]?.(store, who(), args)
  write(store)
  return result
}

/* ------------------------------------------------------------------ files, search, counts */

// The path is used as the key; the prefix keeps these apart from the demo's own files.
const fileKey = (path: string) => `m1:${path}`
export const upload = (path: string, file: Blob) => saveFile(fileKey(path), file)
export async function download(path: string): Promise<Blob> {
  return (await loadFile(fileKey(path))) ?? fail('This file is no longer stored in the browser.')
}
/** Files the demo's clean-up must not delete. */
export const storedFileKeys = (): string[] => table(read(), 'document_versions').map((v) => fileKey(v.storage_path))

export const clearModuleData = () => localStorage.removeItem(KEY)

const SEARCHED: Array<[string, string, string, (row: Row) => string]> = [
  ['employees', 'Employee', '/employees', (r) => `${r.first_name} ${r.last_name ?? ''}`.trim()],
  ['customers', 'Customer', '/customers', (r) => r.name],
  ['vendors', 'Vendor', '/vendors', (r) => r.name],
  ['items', 'Item', '/items', (r) => r.name],
  ['documents', 'Document', '/documents', (r) => r.title],
  ['tasks', 'Task', '/tasks', (r) => r.title],
  ['leads', 'Lead', '/leads', (r) => r.name],
  ['quotations', 'Quotation', '/quotations', (r) => `${r.code} ${r.customer_name}`],
  ['sales_orders', 'Sales order', '/sales-orders', (r) => `${r.code} ${r.customer_name}`],
]
export function searchIndex(companyId: string) {
  const store = read()
  const me = who()
  return SEARCHED.flatMap(([name, group, path, title]) =>
    select(store, me, name)
      .filter((r) => (!r.company_id || r.company_id === companyId) && !r.archived_at && r.status !== 'archived')
      .map((r) => ({ id: String(r.id), label: title(r), sub: String(r.code ?? ''), to: `${path}?id=${r.id}`, group })),
  )
}

export function waitingCounts(companyId: string) {
  const store = read()
  const me = who()
  return {
    notifications: select(store, me, 'notifications', { read_at: null }).length,
    approvals: (FUNCTIONS.my_pending_approvals(store, me, { p_company: companyId }) as Row[]).length,
  }
}
