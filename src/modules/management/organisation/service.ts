/**
 * What the A2 screens call. Data goes through erp/db (browser storage in the
 * demo, Supabase later). Departments, branches and employees belong to the
 * Foundation and are only read here.
 */
import { insert, list, rpc, update, type Row } from '@/erp/db'
import { checkAnnouncement, checkResponsibility, type Errors } from './rules'
import type { Actor, Announcement, DepartmentProfile, Member, Overview, Responsibility } from './types'
import { departmentTree, deptName, type DeptLike } from '@/lib/departments'

const today = () => new Date().toISOString().slice(0, 10)
const fullName = (e: Row | undefined) => (e ? `${e.first_name} ${e.last_name ?? ''}`.trim() : '')
const choice = (d: Row): [string, string] => [d.id, [d.code, d.name].filter(Boolean).join(' · ')]

function refuse(errors: Errors) {
  const first = Object.values(errors)[0]
  if (first) throw new Error(first)
}

async function people({ companyId }: Actor) {
  const [employees, posts, designations] = await Promise.all([
    list('employees', { company_id: companyId }),
    list('employee_assignments', { company_id: companyId }),
    list('designations', { company_id: companyId }),
  ])
  const current = posts.filter((p) => p.is_primary && !p.effective_to)
  return { employees: employees.filter((e) => e.status !== 'exited'), current, designations }
}

const activeDepartments = async ({ companyId }: Actor) => (await list('departments', { company_id: companyId }, 'code')).filter((d) => !d.archived_at)

export const organisation = {
  async overview(actor: Actor): Promise<Overview> {
    const where = { company_id: actor.companyId }
    const [departments, branches, links, profiles, responsibilities, announcements, staff] = await Promise.all([
      activeDepartments(actor),
      list('branches', where),
      list('branch_departments', where),
      list('mgmt_department_profiles', where),
      list('mgmt_responsibilities', where),
      list('mgmt_announcements', where),
      people(actor),
    ])
    return {
      branches: branches.filter((b) => !b.archived_at).map((b): [string, string] => [b.id, b.name]),
      branchCount: branches.length,
      employeeCount: staff.employees.length,
      publishedCount: announcements.filter((a) => a.status === 'published' && (!a.expires_on || a.expires_on >= today())).length,
      departments: departmentTree(departments as unknown as DeptLike[]).map((d) => ({
        id: d.id,
        code: d.code ?? '',
        name: d.name,
        parent_id: d.parent_id ?? null,
        depth: d.depth,
        parentName: d.parentName,
        branchIds: links.filter((l) => l.department_id === d.id).map((l) => l.branch_id as string),
        headName: fullName(staff.employees.find((e) => e.id === profiles.find((p) => p.department_id === d.id)?.head_employee_id)),
        branchNames: branches.filter((b) => links.some((l) => l.department_id === d.id && l.branch_id === b.id)).map((b) => b.name),
        employeeCount: staff.current.filter((p) => p.department_id === d.id).length,
        responsibilityCount: responsibilities.filter((r) => r.department_id === d.id && !r.archived_at).length,
      })),
    }
  },

  async department(actor: Actor, departmentId: string) {
    const [profiles, responsibilities, staff] = await Promise.all([
      list('mgmt_department_profiles', { company_id: actor.companyId, department_id: departmentId }),
      list('mgmt_responsibilities', { company_id: actor.companyId, department_id: departmentId }, '-effective_from'),
      people(actor),
    ])
    const named = (id: string) => fullName(staff.employees.find((e) => e.id === id))
    const members: Member[] = staff.current
      .filter((p) => p.department_id === departmentId)
      .map((p) => ({ id: p.employee_id, name: named(p.employee_id), designation: staff.designations.find((d) => d.id === p.designation_id)?.name ?? '', reportsTo: named(p.reporting_manager_id) }))
      .filter((m) => m.name)
    return {
      profile: (profiles[0] ?? { department_id: departmentId, head_employee_id: null, purpose: '' }) as DepartmentProfile,
      responsibilities: responsibilities.filter((r) => !r.archived_at) as unknown as Responsibility[],
      members,
      employees: staff.employees.map((e): [string, string] => [e.id, fullName(e)]),
    }
  },

  async saveDepartmentProfile(actor: Actor, profile: DepartmentProfile): Promise<void> {
    const values = { head_employee_id: profile.head_employee_id || null, purpose: profile.purpose.trim() }
    if (profile.id) await update('mgmt_department_profiles', { id: profile.id }, values, profile.row_version)
    else await insert('mgmt_department_profiles', { ...values, company_id: actor.companyId, department_id: profile.department_id })
  },
}

export const responsibilities = {
  async list(actor: Actor) {
    const [rows, departments, employees] = await Promise.all([
      list('mgmt_responsibilities', { company_id: actor.companyId }, '-effective_from'),
      activeDepartments(actor),
      list('employees', { company_id: actor.companyId }, 'code'),
    ])
    const tree = departmentTree(departments as unknown as DeptLike[])
    return {
      rows: rows as unknown as Responsibility[],
      // Sub-departments are listed under their main department.
      departments: tree.map((d): [string, string] => [d.id, d.depth ? `\u00a0\u00a0\u21b3 ${deptName(d)}` : deptName(d)]),
      tree: tree.map((d) => ({ id: d.id, code: d.code ?? '', name: d.name, parent_id: d.parent_id ?? null })),
      employees: employees.filter((e) => e.status !== 'exited').map((e): [string, string] => [e.id, fullName(e)]),
    }
  },

  async save(actor: Actor, input: Partial<Responsibility>): Promise<void> {
    refuse(checkResponsibility(input))
    const values = {
      department_id: input.department_id, employee_id: input.employee_id || null, title: input.title!.trim(), details: (input.details ?? '').trim(),
      effective_from: input.effective_from, effective_to: input.effective_to || null,
    }
    if (input.id) await update('mgmt_responsibilities', { id: input.id }, values, input.row_version)
    else await insert('mgmt_responsibilities', { ...values, company_id: actor.companyId, archived_at: null })
  },

  async archive(row: Responsibility): Promise<void> {
    await update('mgmt_responsibilities', { id: row.id }, { archived_at: new Date().toISOString() }, row.row_version)
  },
}

export const announcements = {
  async list(actor: Actor) {
    const [rows, departments] = await Promise.all([
      list('mgmt_announcements', { company_id: actor.companyId }, '-created_at'),
      activeDepartments(actor),
    ])
    return { rows: rows as unknown as Announcement[], departments: departments.map(choice) }
  },

  /** Creates a draft or changes one. Published text is never changed. */
  async save(actor: Actor, input: Partial<Announcement>): Promise<Announcement> {
    refuse(checkAnnouncement(input, today()))
    const values = { title: input.title!.trim(), body: input.body!.trim(), department_id: input.department_id || null, expires_on: input.expires_on || null }
    const row = input.id
      ? await update('mgmt_announcements', { id: input.id }, values, input.row_version)
      : await insert('mgmt_announcements', { ...values, kind: input.kind, company_id: actor.companyId, status: 'draft', published_at: null })
    return row as unknown as Announcement
  },

  async publish(id: string): Promise<void> {
    await rpc('publish_announcement', { p_announcement: id })
  },

  async archive(row: Announcement): Promise<void> {
    await update('mgmt_announcements', { id: row.id }, { status: 'archived' }, row.row_version)
  },
}
