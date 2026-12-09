/** What the A6 screens call. Budgets are started, submitted, decided and revised through database functions. */
import { insert, list, remove, rpc, update } from '@/erp/db'
import { lookups } from '../strategy/service'
import type { ApprovalEvent } from '../strategy/types'

type Actor = { userId: string; companyId: string }

export interface Category { id: string; parent_id: string | null; name: string; active: boolean; row_version: number }
export interface Cycle { id: string; financial_year: number; status: 'open' | 'closed'; opens_on: string | null; closes_on: string | null; row_version: number }
export interface Budget {
  id: string; company_id: string; row_version: number; plan_group_id: string; revision_no: number; code: string; cycle_id: string; department_id: string; notes: string
  status: 'draft' | 'submitted' | 'approved' | 'rejected' | 'superseded' | 'archived'
  submitted_at: string | null; submitted_by: string | null; decided_at: string | null; decided_by: string | null; decision_comment: string | null
}
export interface Line { id: string; budget_id: string; category_id: string; initiative_id: string | null; period_month: number; amount: number; note: string; row_version: number }

export const MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar']
export const yearLabel = (fy: number) => `${fy}-${String((fy + 1) % 100).padStart(2, '0')}`
export const money = (n: number | string | null | undefined, currency = 'INR') =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(n ?? 0))

export const budgets = {
  async list(actor: Actor) {
    const where = { company_id: actor.companyId }
    const [rows, cycles, categories, totals, people] = await Promise.all([
      list('mgmt_budgets', where, '-created_at'), list('mgmt_budget_cycles', where, '-financial_year'), list('mgmt_budget_categories', where, 'name'),
      rpc<Array<{ budget_id: string; total: string; line_count: number }>>('mgmt_budget_totals', { p_company: actor.companyId }), lookups(actor),
    ])
    return {
      budgets: rows as unknown as Budget[], cycles: cycles as unknown as Cycle[], categories: categories as unknown as Category[], people,
      totals: Object.fromEntries(totals.map((t) => [t.budget_id, Number(t.total)])) as Record<string, number>,
    }
  },

  async detail(actor: Actor, id: string) {
    const all = await budgets.list(actor)
    const budget = all.budgets.find((b) => b.id === id)
    if (!budget) throw new Error('This budget was not found, or you are not allowed to see it.')
    const where = { company_id: actor.companyId }
    const [lines, events, initiatives] = await Promise.all([
      list('mgmt_budget_lines', { ...where, budget_id: id }, 'period_month'),
      list('mgmt_approval_events', { ...where, entity_type: 'budget' }, '-created_at'),
      list('mgmt_initiatives', where, 'title'),
    ])
    const group = all.budgets.filter((b) => b.plan_group_id === budget.plan_group_id).map((b) => b.id)
    return {
      ...all, budget, lines: (lines as unknown as Line[]).map((l) => ({ ...l, amount: Number(l.amount) })),
      events: (events as unknown as ApprovalEvent[]).filter((e) => group.includes(e.entity_id)),
      initiatives: initiatives.map((i) => [i.id as string, i.title as string] as [string, string]),
    }
  },

  start: (cycleId: string, departmentId: string) => rpc<string>('mgmt_budget_draft', { p_cycle: cycleId, p_department: departmentId }),
  saveNotes: (b: Budget, notes: string) => update('mgmt_budgets', { id: b.id }, { notes: notes.trim() }, b.row_version),
  submit: (id: string) => rpc('mgmt_budget_submit', { p_id: id, p_comment: '' }),
  decide: (id: string, decision: 'approved' | 'rejected', comment: string) => rpc('mgmt_budget_decide', { p_id: id, p_decision: decision, p_comment: comment }),
  revise: (id: string) => rpc<string>('mgmt_budget_revise', { p_id: id }),
  archive: (id: string, comment: string) => rpc('mgmt_budget_archive', { p_id: id, p_comment: comment }),

  async saveLine(actor: Actor, budgetId: string, input: Partial<Line>) {
    const amount = Number(input.amount)
    if (!input.category_id) throw new Error('Choose a category.')
    if (!input.period_month) throw new Error('Choose the month.')
    if (input.amount === undefined || Number.isNaN(amount) || amount < 0) throw new Error('Enter an amount of zero or more.')
    const values = { category_id: input.category_id, initiative_id: input.initiative_id || null, period_month: Number(input.period_month), amount, note: (input.note ?? '').trim() }
    if (input.id) await update('mgmt_budget_lines', { id: input.id }, values, input.row_version)
    else await insert('mgmt_budget_lines', { ...values, company_id: actor.companyId, budget_id: budgetId })
  },
  removeLine: (id: string) => remove('mgmt_budget_lines', { id }),

  addCycle(actor: Actor, year: number) {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error('Enter the year the financial year starts, such as 2026.')
    return insert('mgmt_budget_cycles', { company_id: actor.companyId, financial_year: year })
  },
  setCycle: (c: Cycle, status: 'open' | 'closed') => update('mgmt_budget_cycles', { id: c.id }, { status }, c.row_version),
  addCategory(actor: Actor, name: string, parentId?: string) {
    if (!name.trim()) throw new Error('Name the category.')
    return insert('mgmt_budget_categories', { company_id: actor.companyId, name: name.trim(), parent_id: parentId || null })
  },
  setCategory: (c: Category, active: boolean) => update('mgmt_budget_categories', { id: c.id }, { active }, c.row_version),
}
