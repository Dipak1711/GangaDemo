/** A4 Goals and Targets. Field names match the database tables (supabase/migrations 69 to 71). */

export type GoalStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'superseded' | 'closed' | 'archived'

export interface Goal {
  id: string
  company_id: string
  row_version: number
  plan_group_id: string
  parent_group_id: string | null
  revision_no: number
  code: string
  title: string
  description: string
  level: 'company' | 'department'
  department_id: string | null
  objective_id: string | null
  owner_employee_id: string | null
  financial_year: number
  status: GoalStatus
  submitted_at: string | null
  submitted_by: string | null
  decided_at: string | null
  decided_by: string | null
  decision_comment: string | null
}

export interface Target {
  id: string
  company_id: string
  row_version: number
  goal_id: string
  metric: string
  unit: string
  direction: 'higher_is_better' | 'lower_is_better'
  baseline: number | null
  target_value: number
  period_type: 'annual' | 'quarterly' | 'monthly'
  period_start: string
  period_end: string
  source_key: string | null
}

export interface TargetUpdate {
  id: string
  target_id: string
  as_of: string
  actual: number
  origin: 'manual' | 'connected'
  note: string
  created_by: string | null
  created_at: string
}

export interface DataSource {
  key: string
  module: string
  label: string
  unit: string
  connected: boolean
}
