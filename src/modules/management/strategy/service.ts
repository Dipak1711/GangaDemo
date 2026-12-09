/**
 * What the A3 screens call. Content is saved straight to the tables; every change of
 * status (submit, approve, reject, revise, archive, progress) goes through a database
 * function, because the database is the one that checks who may do it and in which state.
 */
import { insert, list, remove, rpc, update, type Row } from '@/erp/db'
import { checkAnnual, checkInitiative, checkMilestone, checkObjective, checkPlan, type Errors } from './rules'
import type {
  Actor, AnnualPlan, ApprovalEvent, Choice, Initiative, Milestone, Objective, Plan, Progress, ProgressNote, VisionValue, VisionVersion,
} from './types'

const fullName = (e: Row | undefined) => (e ? `${e.first_name} ${e.last_name ?? ''}`.trim() : '')
const choice = (d: Row): Choice => [d.id, [d.code, d.name].filter(Boolean).join(' · ')]

function refuse(errors: Errors) {
  const first = Object.values(errors)[0]
  if (first) throw new Error(first)
}

/** Departments, employees and a way to turn a user id into a name. */
export async function lookups({ companyId, userId }: Actor) {
  const [departments, employees] = await Promise.all([
    list('departments', { company_id: companyId }, 'code'),
    list('employees', { company_id: companyId }, 'code'),
  ])
  let accounts: Row[] = []
  try { accounts = await list('user_profiles', {}) } catch { /* only administrators can read these */ }
  const active = employees.filter((e) => e.status !== 'exited')
  return {
    departments: departments.filter((d) => !d.archived_at).map(choice),
    employees: active.map((e): Choice => [e.id, fullName(e)]),
    who(id: string | null | undefined) {
      if (!id) return '—'
      const person = fullName(employees.find((e) => e.user_id === id))
      if (person) return person
      return accounts.find((a) => a.id === id)?.email ?? (id === userId ? 'You' : 'A user')
    },
  }
}
export type Lookups = Awaited<ReturnType<typeof lookups>>

const stamp = <T extends { row_version?: number }>(row: T) => row.row_version

/* ---------------------------------------------------------------- vision and mission */

export const vision = {
  async load(actor: Actor) {
    const where = { company_id: actor.companyId }
    const [versions, values, events, people] = await Promise.all([
      list('mgmt_vision_versions', where, '-version_no'),
      list('mgmt_vision_values', where, 'sort_order'),
      list('mgmt_approval_events', { ...where, entity_type: 'vision_version' }, '-created_at'),
      lookups(actor),
    ])
    return { versions: versions as unknown as VisionVersion[], values: values as unknown as VisionValue[], events: events as unknown as ApprovalEvent[], people }
  },

  async start(actor: Actor): Promise<string> {
    return rpc<string>('mgmt_vision_draft', { p_company: actor.companyId })
  },

  /** Saves the texts and makes the list of values match what is on screen. */
  async saveDraft(actor: Actor, version: VisionVersion, texts: { vision: string; mission: string }, items: Array<Partial<VisionValue>>, existing: VisionValue[]) {
    if (items.some((i) => !i.title?.trim())) throw new Error('Every core value needs a title.')
    await update('mgmt_vision_versions', { id: version.id }, { vision: texts.vision.trim(), mission: texts.mission.trim() }, stamp(version))
    for (const old of existing) if (!items.some((i) => i.id === old.id)) await remove('mgmt_vision_values', { id: old.id })
    let order = 0
    for (const item of items) {
      const values = { title: item.title!.trim(), description: (item.description ?? '').trim(), sort_order: order++ }
      if (item.id) await update('mgmt_vision_values', { id: item.id }, values)
      else await insert('mgmt_vision_values', { ...values, company_id: actor.companyId, version_id: version.id })
    }
  },

  submit: (id: string, comment = '') => rpc('mgmt_submit', { p_type: 'vision_version', p_id: id, p_comment: comment }),
  decide: (id: string, decision: 'approved' | 'rejected', comment: string) => rpc('mgmt_decide', { p_type: 'vision_version', p_id: id, p_decision: decision, p_comment: comment }),
  archive: (id: string, comment: string) => rpc('mgmt_archive', { p_type: 'vision_version', p_id: id, p_comment: comment }),
}

/* ---------------------------------------------------------------- strategic plans */

export const plans = {
  async list(actor: Actor) {
    const where = { company_id: actor.companyId }
    const [rows, objectives] = await Promise.all([
      list('mgmt_strategic_plans', where, '-created_at'),
      list('mgmt_plan_objectives', where),
    ])
    return { plans: rows as unknown as Plan[], objectiveCounts: objectives.reduce<Record<string, number>>((n, o) => ({ ...n, [o.plan_id]: (n[o.plan_id] ?? 0) + 1 }), {}) }
  },

  async detail(actor: Actor, id: string) {
    const where = { company_id: actor.companyId }
    const [all, people] = await Promise.all([list('mgmt_strategic_plans', where, '-revision_no'), lookups(actor)])
    const plan = all.find((p) => p.id === id) as unknown as Plan | undefined
    if (!plan) throw new Error('This plan was not found, or you are not allowed to see it.')
    const [objectives, annual, initiatives, milestones, notes, events] = await Promise.all([
      list('mgmt_plan_objectives', { ...where, plan_id: id }, 'sort_order'),
      list('mgmt_annual_plans', { ...where, plan_id: id }, 'financial_year'),
      list('mgmt_initiatives', where, 'start_date'),
      list('mgmt_milestones', where, 'due_date'),
      list('mgmt_progress_notes', where, '-created_at'),
      list('mgmt_approval_events', { ...where, entity_type: 'strategic_plan' }, '-created_at'),
    ])
    const annualIds = new Set(annual.map((a) => a.id))
    const own = initiatives.filter((i) => annualIds.has(i.annual_plan_id))
    const ownIds = new Set(own.map((i) => i.id))
    const mine = milestones.filter((m) => ownIds.has(m.initiative_id))
    const entityIds = new Set([...objectives, ...own, ...mine].map((r) => r.id))
    const revisions = (all as unknown as Plan[]).filter((p) => p.plan_group_id === plan.plan_group_id)
    return {
      plan,
      revisions,
      objectives: objectives as unknown as Objective[],
      annual: annual as unknown as AnnualPlan[],
      initiatives: own as unknown as Initiative[],
      milestones: mine as unknown as Milestone[],
      notes: (notes as unknown as ProgressNote[]).filter((n) => entityIds.has(n.entity_id)),
      events: (events as unknown as ApprovalEvent[]).filter((e) => revisions.some((r) => r.id === e.entity_id)),
      people,
    }
  },

  async create(actor: Actor, input: Partial<Plan>): Promise<string> {
    refuse(checkPlan(input))
    return rpc<string>('mgmt_plan_draft', { p_company: actor.companyId, p_title: input.title!.trim(), p_start_year: Number(input.start_year), p_duration: Number(input.duration_years) })
  },

  async savePlan(plan: Plan, input: Partial<Plan>) {
    refuse(checkPlan(input))
    await update('mgmt_strategic_plans', { id: plan.id }, { title: input.title!.trim(), summary: (input.summary ?? '').trim(), start_year: Number(input.start_year), duration_years: Number(input.duration_years) }, plan.row_version)
  },

  async saveObjective(actor: Actor, plan: Plan, input: Partial<Objective>) {
    refuse(checkObjective(input, plan))
    const values = {
      title: input.title!.trim(), description: (input.description ?? '').trim(), expected_outcome: (input.expected_outcome ?? '').trim(),
      department_id: input.department_id || null, responsible_employee_id: input.responsible_employee_id || null, target_date: input.target_date || null, parent_id: input.parent_id || null,
    }
    if (input.id) await update('mgmt_plan_objectives', { id: input.id }, values, input.row_version)
    else await insert('mgmt_plan_objectives', { ...values, company_id: actor.companyId, plan_id: plan.id })
  },
  removeObjective: (id: string) => remove('mgmt_plan_objectives', { id }),

  async saveAnnual(actor: Actor, plan: Plan, existing: AnnualPlan[], input: Partial<AnnualPlan>) {
    refuse(checkAnnual(input, plan, existing))
    const values = { financial_year: Number(input.financial_year), summary: (input.summary ?? '').trim() }
    if (input.id) await update('mgmt_annual_plans', { id: input.id }, values, input.row_version)
    else await insert('mgmt_annual_plans', { ...values, company_id: actor.companyId, plan_id: plan.id })
  },
  removeAnnual: (id: string) => remove('mgmt_annual_plans', { id }),

  async saveInitiative(actor: Actor, annual: AnnualPlan, input: Partial<Initiative>) {
    refuse(checkInitiative(input, annual))
    const values = {
      title: input.title!.trim(), description: (input.description ?? '').trim(), objective_id: input.objective_id || null,
      department_id: input.department_id || null, owner_employee_id: input.owner_employee_id || null, start_date: input.start_date, end_date: input.end_date, parent_id: input.parent_id || null,
    }
    if (input.id) await update('mgmt_initiatives', { id: input.id }, values, input.row_version)
    else await insert('mgmt_initiatives', { ...values, company_id: actor.companyId, annual_plan_id: annual.id })
  },
  removeInitiative: (id: string) => remove('mgmt_initiatives', { id }),

  async saveMilestone(actor: Actor, initiative: Initiative, input: Partial<Milestone>) {
    refuse(checkMilestone(input, initiative))
    const values = { title: input.title!.trim(), due_date: input.due_date }
    if (input.id) await update('mgmt_milestones', { id: input.id }, values, input.row_version)
    else await insert('mgmt_milestones', { ...values, company_id: actor.companyId, initiative_id: initiative.id })
  },
  removeMilestone: (id: string) => remove('mgmt_milestones', { id }),

  submit: (id: string, comment = '') => rpc('mgmt_submit', { p_type: 'strategic_plan', p_id: id, p_comment: comment }),
  decide: (id: string, decision: 'approved' | 'rejected', comment: string) => rpc('mgmt_decide', { p_type: 'strategic_plan', p_id: id, p_decision: decision, p_comment: comment }),
  revise: (id: string) => rpc<string>('mgmt_revise', { p_type: 'strategic_plan', p_id: id }),
  archive: (id: string, comment: string) => rpc('mgmt_archive', { p_type: 'strategic_plan', p_id: id, p_comment: comment }),
  addProgress: (type: 'objective' | 'initiative' | 'milestone', id: string, status: Progress, note: string) =>
    rpc('mgmt_add_progress', { p_type: type, p_id: id, p_status: status, p_note: note.trim() }),
}

/* ---------------------------------------------------------------- initiatives across approved plans */

export const initiatives = {
  async list(actor: Actor) {
    const where = { company_id: actor.companyId }
    const [allPlans, annual, rows, people] = await Promise.all([
      list('mgmt_strategic_plans', where, '-created_at'),
      list('mgmt_annual_plans', where, 'financial_year'),
      list('mgmt_initiatives', where, 'start_date'),
      lookups(actor),
    ])
    const approved = (allPlans as unknown as Plan[]).filter((p) => p.status === 'approved')
    const planOf = (annualId: string) => approved.find((p) => p.id === (annual.find((a) => a.id === annualId)?.plan_id))
    return {
      rows: (rows as unknown as Initiative[])
        .map((i) => ({ initiative: i, plan: planOf(i.annual_plan_id), year: annual.find((a) => a.id === i.annual_plan_id)?.financial_year ?? 0 }))
        .filter((r): r is { initiative: Initiative; plan: Plan; year: number } => Boolean(r.plan)),
      people,
    }
  },
}
