/** What the A4 screens call. Content is saved to the tables; every change of status goes through a database function. */
import { insert, list, remove, rpc, update } from '@/erp/db'
import { lookups } from '../strategy/service'
import type { ApprovalEvent, Choice } from '../strategy/types'
import { checkGoal, checkTarget, type Errors } from './rules'
import type { DataSource, Goal, Target, TargetUpdate } from './types'

type Actor = { userId: string; companyId: string }

function refuse(errors: Errors) {
  const first = Object.values(errors)[0]
  if (first) throw new Error(first)
}

async function objectives(actor: Actor): Promise<Choice[]> {
  const rows = await list('mgmt_plan_objectives', { company_id: actor.companyId }, 'title')
  return rows.map((o): Choice => [o.id, o.title])
}

export const goals = {
  async list(actor: Actor) {
    const where = { company_id: actor.companyId }
    const [rows, targets, updates, sources, people, myEmployee] = await Promise.all([
      list('mgmt_goals', where, '-created_at'),
      list('mgmt_targets', where),
      list('mgmt_target_updates', where),
      list('mgmt_data_sources'),
      lookups(actor),
      list('employees', { company_id: actor.companyId, user_id: actor.userId }),
    ])
    return {
      goals: rows as unknown as Goal[],
      targets: targets as unknown as Target[],
      updates: updates as unknown as TargetUpdate[],
      sources: sources as unknown as DataSource[],
      people,
      myEmployeeId: (myEmployee[0]?.id as string | undefined) ?? null,
    }
  },

  async detail(actor: Actor, id: string) {
    const where = { company_id: actor.companyId }
    const all = await goals.list(actor)
    const goal = all.goals.find((g) => g.id === id)
    if (!goal) throw new Error('This goal was not found, or you are not allowed to see it.')
    const revisions = all.goals.filter((g) => g.plan_group_id === goal.plan_group_id)
    const [events, objectiveChoices] = await Promise.all([list('mgmt_approval_events', { ...where, entity_type: 'goal' }, '-created_at'), objectives(actor)])
    const targets = all.targets.filter((t) => t.goal_id === id)
    return {
      ...all,
      goal,
      revisions,
      targets,
      updates: all.updates.filter((u) => targets.some((t) => t.id === u.target_id)),
      events: (events as unknown as ApprovalEvent[]).filter((e) => revisions.some((r) => r.id === e.entity_id)),
      objectives: objectiveChoices,
    }
  },

  async create(actor: Actor, input: Partial<Goal>): Promise<string> {
    refuse(checkGoal(input))
    const row = await insert('mgmt_goals', {
      company_id: actor.companyId, title: input.title!.trim(), description: (input.description ?? '').trim(), level: input.level,
      department_id: input.level === 'department' ? input.department_id : null, objective_id: input.objective_id || null,
      owner_employee_id: input.owner_employee_id || null, financial_year: Number(input.financial_year), parent_group_id: input.parent_group_id || null,
    })
    return row.id
  },

  async save(goal: Goal, input: Partial<Goal>) {
    refuse(checkGoal({ ...goal, ...input }))
    await update('mgmt_goals', { id: goal.id }, {
      title: input.title!.trim(), description: (input.description ?? '').trim(),
      department_id: goal.level === 'department' ? input.department_id : null, objective_id: input.objective_id || null,
      owner_employee_id: input.owner_employee_id || null, financial_year: Number(input.financial_year), parent_group_id: input.parent_group_id || null,
    }, goal.row_version)
  },

  async saveTarget(actor: Actor, goal: Goal, input: Partial<Target>) {
    refuse(checkTarget(input, goal))
    const values = {
      metric: input.metric!.trim(), unit: input.unit!.trim(), direction: input.direction ?? 'higher_is_better',
      baseline: input.baseline === null || input.baseline === undefined || String(input.baseline) === '' ? null : Number(input.baseline),
      target_value: Number(input.target_value), period_type: input.period_type ?? 'annual', period_start: input.period_start, period_end: input.period_end,
      source_key: input.source_key || null,
    }
    if (input.id) await update('mgmt_targets', { id: input.id }, values, input.row_version)
    else await insert('mgmt_targets', { ...values, company_id: actor.companyId, goal_id: goal.id })
  },
  removeTarget: (id: string) => remove('mgmt_targets', { id }),

  submit: (id: string, comment = '') => rpc('mgmt_goal_submit', { p_id: id, p_comment: comment }),
  decide: (id: string, decision: 'approved' | 'rejected', comment: string) => rpc('mgmt_goal_decide', { p_id: id, p_decision: decision, p_comment: comment }),
  revise: (id: string) => rpc<string>('mgmt_goal_revise', { p_id: id }),
  close: (id: string, comment: string) => rpc('mgmt_goal_close', { p_id: id, p_comment: comment }),
  archive: (id: string, comment: string) => rpc('mgmt_goal_archive', { p_id: id, p_comment: comment }),
  addActual: (targetId: string, asOf: string, actual: number | string, note: string) =>
    rpc('mgmt_add_target_update', { p_target: targetId, p_as_of: asOf, p_actual: actual === '' ? null : Number(actual), p_note: note.trim() }),
}
