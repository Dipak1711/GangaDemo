/** A3 Strategic Planning. Field names match the database tables (supabase/migrations 60 to 68). */

export interface Actor {
  userId: string
  companyId: string
}

export type Approval = 'draft' | 'submitted' | 'approved' | 'rejected' | 'superseded' | 'archived'
export type Progress = 'not_started' | 'on_track' | 'at_risk' | 'delayed' | 'completed' | 'cancelled'
export const PROGRESS: Progress[] = ['not_started', 'on_track', 'at_risk', 'delayed', 'completed', 'cancelled']

interface Stamped {
  id: string
  company_id: string
  row_version: number
}

interface Decided {
  status: Approval
  submitted_at: string | null
  submitted_by: string | null
  decided_at: string | null
  decided_by: string | null
  decision_comment: string | null
}

export interface VisionVersion extends Stamped, Decided {
  version_no: number
  vision: string
  mission: string
  created_at: string
}

export interface VisionValue extends Stamped {
  version_id: string
  sort_order: number
  title: string
  description: string
}

export interface Plan extends Stamped, Decided {
  plan_group_id: string
  revision_no: number
  code: string
  title: string
  summary: string
  start_year: number
  duration_years: number
  created_at: string
}

export interface Objective extends Stamped {
  plan_id: string
  parent_id: string | null
  sort_order: number
  title: string
  description: string
  expected_outcome: string
  department_id: string | null
  responsible_employee_id: string | null
  target_date: string | null
  progress_status: Progress
}

export interface AnnualPlan extends Stamped {
  plan_id: string
  financial_year: number
  summary: string
}

export interface Initiative extends Stamped {
  annual_plan_id: string
  parent_id: string | null
  objective_id: string | null
  title: string
  description: string
  department_id: string | null
  owner_employee_id: string | null
  start_date: string
  end_date: string
  progress_status: Progress
}

export interface Milestone extends Stamped {
  initiative_id: string
  title: string
  due_date: string
  progress_status: Progress
  completed_on: string | null
}

export interface ProgressNote {
  id: string
  entity_type: 'objective' | 'initiative' | 'milestone'
  entity_id: string
  status: Progress
  note: string
  created_by: string | null
  created_at: string
}

export interface ApprovalEvent {
  id: string
  entity_type: string
  entity_id: string
  action: string
  actor_id: string | null
  comment: string
  created_at: string
}

export type Choice = [string, string]
