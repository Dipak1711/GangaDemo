/** Validation and status rules. The database repeats them (supabase/migrations, files 60 to 68). */
import type { AnnualPlan, Approval, Initiative, Milestone, Objective, Plan } from './types'

export type Errors = Record<string, string>

export const fy = (year: number) => `FY ${year}-${String(year + 1).slice(2)}`
export const period = (p: Pick<Plan, 'start_year' | 'duration_years'>) =>
  p.duration_years === 1 ? fy(p.start_year) : `${fy(p.start_year)} to ${fy(p.start_year + p.duration_years - 1)}`
export const planDates = (p: Pick<Plan, 'start_year' | 'duration_years'>) => ({ from: `${p.start_year}-04-01`, to: `${p.start_year + p.duration_years}-03-31` })

export const isDraft = (status: Approval) => status === 'draft'
export const canSubmit = (status: Approval) => status === 'draft'
export const canDecide = (status: Approval) => status === 'submitted'
export const canRevise = (status: Approval) => status === 'approved'
export const canArchive = (status: Approval) => status !== 'archived' && status !== 'submitted'

export function checkPlan(p: Partial<Plan>): Errors {
  const errors: Errors = {}
  if (!p.title?.trim()) errors.title = 'Title is required.'
  if (!p.start_year) errors.start_year = 'Start year is required.'
  if (!p.duration_years) errors.duration_years = 'Duration is required.'
  return errors
}

export function checkObjective(o: Partial<Objective>, plan: Plan): Errors {
  const errors: Errors = {}
  const { from, to } = planDates(plan)
  if (!o.title?.trim()) errors.title = 'Title is required.'
  if (o.target_date && (o.target_date < from || o.target_date > to)) errors.target_date = 'The target date must be inside the plan period.'
  return errors
}

export function checkAnnual(a: Partial<AnnualPlan>, plan: Plan, existing: AnnualPlan[]): Errors {
  const errors: Errors = {}
  if (!a.financial_year) errors.financial_year = 'Financial year is required.'
  else if (a.financial_year < plan.start_year || a.financial_year > plan.start_year + plan.duration_years - 1) errors.financial_year = 'The year must be inside the plan period.'
  else if (existing.some((x) => x.financial_year === a.financial_year && x.id !== a.id)) errors.financial_year = 'This year already has an annual plan.'
  return errors
}

export function checkInitiative(i: Partial<Initiative>, annual: AnnualPlan): Errors {
  const errors: Errors = {}
  if (!i.title?.trim()) errors.title = 'Title is required.'
  if (!i.start_date) errors.start_date = 'Start date is required.'
  if (!i.end_date) errors.end_date = 'End date is required.'
  if (i.start_date && i.end_date && i.end_date < i.start_date) errors.end_date = 'End date cannot be before the start date.'
  if (i.start_date && i.start_date < `${annual.financial_year}-04-01`) errors.start_date = `The start date must be inside ${fy(annual.financial_year)}.`
  if (i.end_date && i.end_date > `${annual.financial_year + 1}-03-31`) errors.end_date = `The end date must be inside ${fy(annual.financial_year)}.`
  return errors
}

export function checkMilestone(m: Partial<Milestone>, initiative: Initiative): Errors {
  const errors: Errors = {}
  if (!m.title?.trim()) errors.title = 'Title is required.'
  if (!m.due_date) errors.due_date = 'Due date is required.'
  else if (m.due_date < initiative.start_date || m.due_date > initiative.end_date) errors.due_date = 'The due date must be inside the dates of the initiative.'
  return errors
}
