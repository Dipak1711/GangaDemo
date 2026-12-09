/** What the A5 screens call: indicators, readings and reviews. Readings and review status changes go through database functions. */
import { insert, list, rpc, update } from '@/erp/db'
import { lookups } from '../strategy/service'
import type { ApprovalEvent } from '../strategy/types'
import type { DataSource } from '../goals/types'

type Actor = { userId: string; companyId: string }

export interface Indicator {
  id: string; company_id: string; row_version: number; code: string; department_id: string; name: string; unit: string
  frequency: 'monthly' | 'quarterly'; direction: 'higher_is_better' | 'lower_is_better'; target_id: string | null; source_key: string | null; archived_at: string | null
}
export interface Reading { id: string; indicator_id: string; period_start: string; period_end: string; value: number; origin: string; note: string; created_by: string | null; created_at: string }
export interface Review {
  id: string; company_id: string; row_version: number; code: string; department_id: string; period_start: string; period_end: string
  summary: string; issues: string; actions: string; status: 'draft' | 'submitted' | 'acknowledged' | 'returned'
  submitted_at: string | null; submitted_by: string | null; decided_at: string | null; decided_by: string | null; decision_comment: string | null
}

/** One value for each period: where a period was corrected, the newest entry counts. */
export function currentReadings(readings: Reading[]): Reading[] {
  const byPeriod = new Map<string, Reading>()
  for (const r of [...readings].sort((a, b) => a.created_at.localeCompare(b.created_at))) byPeriod.set(`${r.indicator_id}:${r.period_start}`, r)
  return [...byPeriod.values()].sort((a, b) => b.period_start.localeCompare(a.period_start))
}

export const performance = {
  async overview(actor: Actor) {
    const where = { company_id: actor.companyId }
    const [indicators, reviews, people] = await Promise.all([list('mgmt_perf_indicators', where, 'code'), list('mgmt_perf_reviews', where, '-period_start'), lookups(actor)])
    return { indicators: indicators as unknown as Indicator[], reviews: reviews as unknown as Review[], people }
  },

  async department(actor: Actor, departmentId: string) {
    const where = { company_id: actor.companyId }
    const [indicators, readings, reviews, events, targets, goals, sources, people] = await Promise.all([
      list('mgmt_perf_indicators', { ...where, department_id: departmentId }, 'code'),
      list('mgmt_perf_readings', where, '-period_start'),
      list('mgmt_perf_reviews', { ...where, department_id: departmentId }, '-period_start'),
      list('mgmt_approval_events', { ...where, entity_type: 'perf_review' }, '-created_at'),
      list('mgmt_targets', where),
      list('mgmt_goals', where),
      list('mgmt_data_sources'),
      lookups(actor),
    ])
    const own = indicators as unknown as Indicator[]
    const goalLabel = (goalId: string) => goals.find((g) => g.id === goalId)?.code ?? ''
    return {
      indicators: own,
      readings: (readings as unknown as Reading[]).filter((r) => own.some((i) => i.id === r.indicator_id)),
      reviews: reviews as unknown as Review[],
      events: (events as unknown as ApprovalEvent[]).filter((e) => reviews.some((r) => r.id === e.entity_id)),
      targets: targets.filter((t) => goals.find((g) => g.id === t.goal_id)?.status === 'approved').map((t): [string, string] => [t.id, `${goalLabel(t.goal_id)} · ${t.metric}`]),
      sources: sources as unknown as DataSource[],
      people,
    }
  },

  async pendingReviews(actor: Actor) {
    const where = { company_id: actor.companyId }
    const [reviews, people] = await Promise.all([list('mgmt_perf_reviews', where, '-submitted_at'), lookups(actor)])
    return { reviews: reviews as unknown as Review[], people }
  },

  async saveIndicator(actor: Actor, departmentId: string, input: Partial<Indicator>) {
    if (!input.name?.trim()) throw new Error('Name is required.')
    if (!input.unit?.trim()) throw new Error('Unit is required.')
    if (!input.frequency) throw new Error('Choose how often it is measured.')
    const values = { name: input.name.trim(), unit: input.unit.trim(), direction: input.direction ?? 'higher_is_better', target_id: input.target_id || null, source_key: input.source_key || null }
    if (input.id) await update('mgmt_perf_indicators', { id: input.id }, values, input.row_version)
    else await insert('mgmt_perf_indicators', { ...values, company_id: actor.companyId, department_id: departmentId, frequency: input.frequency })
  },
  archiveIndicator: (i: Indicator) => update('mgmt_perf_indicators', { id: i.id }, { archived_at: new Date().toISOString() }, i.row_version),
  addReading: (indicatorId: string, periodStart: string, value: string, note: string) =>
    rpc('mgmt_add_reading', { p_indicator: indicatorId, p_period_start: periodStart, p_value: value === '' ? null : Number(value), p_note: note.trim() }),

  async saveReview(actor: Actor, departmentId: string, input: Partial<Review>): Promise<string> {
    if (!input.period_start || !input.period_end) throw new Error('Choose the period.')
    if (input.period_end < input.period_start) throw new Error('The end date cannot be before the start date.')
    const values = { period_start: input.period_start, period_end: input.period_end, summary: (input.summary ?? '').trim(), issues: (input.issues ?? '').trim(), actions: (input.actions ?? '').trim() }
    if (input.id) { await update('mgmt_perf_reviews', { id: input.id }, values, input.row_version); return input.id }
    return (await insert('mgmt_perf_reviews', { ...values, company_id: actor.companyId, department_id: departmentId })).id
  },
  submitReview: (id: string, comment = '') => rpc('mgmt_review_submit', { p_id: id, p_comment: comment }),
  decideReview: (id: string, decision: 'acknowledged' | 'returned', comment: string) => rpc('mgmt_review_decide', { p_id: id, p_decision: decision, p_comment: comment }),
}
