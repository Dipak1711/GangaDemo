/** Validation and calculations. The database repeats the rules (supabase/migrations, files 69 to 71). */
import type { DataSource, Goal, GoalStatus, Target, TargetUpdate } from './types'

export type Errors = Record<string, string>

export const canSubmit = (s: GoalStatus) => s === 'draft'
export const canDecide = (s: GoalStatus) => s === 'submitted'
export const canRevise = (s: GoalStatus) => s === 'approved'
export const canClose = (s: GoalStatus) => s === 'approved'
export const canArchive = (s: GoalStatus) => s !== 'archived' && s !== 'submitted'

export function checkGoal(g: Partial<Goal>): Errors {
  const errors: Errors = {}
  if (!g.title?.trim()) errors.title = 'Title is required.'
  if (!g.level) errors.level = 'Level is required.'
  if (g.level === 'department' && !g.department_id) errors.department_id = 'Choose the department.'
  if (!g.financial_year) errors.financial_year = 'Financial year is required.'
  return errors
}

export function checkTarget(t: Partial<Target>, goal: Goal): Errors {
  const errors: Errors = {}
  if (!t.metric?.trim()) errors.metric = 'Measure is required.'
  if (!t.unit?.trim()) errors.unit = 'Unit is required.'
  if (t.target_value === undefined || t.target_value === null || String(t.target_value) === '') errors.target_value = 'Target value is required.'
  if (!t.period_start) errors.period_start = 'Start date is required.'
  if (!t.period_end) errors.period_end = 'End date is required.'
  if (t.period_start && t.period_end && t.period_end < t.period_start) errors.period_end = 'End date cannot be before the start date.'
  if (t.period_start && t.period_start < `${goal.financial_year}-04-01`) errors.period_start = 'The period must be inside the financial year of the goal.'
  if (t.period_end && t.period_end > `${goal.financial_year + 1}-03-31`) errors.period_end = 'The period must be inside the financial year of the goal.'
  return errors
}

/** The most recent value recorded for a target (latest date, then latest entry). */
export function latest(updates: TargetUpdate[]): TargetUpdate | undefined {
  return [...updates].sort((a, b) => (a.as_of === b.as_of ? a.created_at.localeCompare(b.created_at) : a.as_of.localeCompare(b.as_of))).pop()
}

/** Percentage of the target reached, or null when there is nothing to measure. */
export function attainment(t: Pick<Target, 'direction' | 'target_value'>, actual: number | undefined): number | null {
  if (actual === undefined) return null
  if (t.direction === 'higher_is_better') return t.target_value === 0 ? null : (actual / t.target_value) * 100
  return actual === 0 ? (t.target_value >= 0 ? 100 : null) : (t.target_value / actual) * 100
}

export const percent = (value: number | null) => (value === null ? 'No data' : `${Math.round(value)}%`)

/** What a person sees where the value comes from. */
export function sourceLabel(t: Pick<Target, 'source_key'>, sources: DataSource[]): string {
  if (!t.source_key) return 'Entered manually'
  return sources.find((s) => s.key === t.source_key)?.connected ? 'Connected' : 'Not connected'
}
