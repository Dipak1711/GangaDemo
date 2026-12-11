/** A2 Company Organization & Administration. Field names match the database tables. */

export interface Actor {
  userId: string
  companyId: string
}

export interface DepartmentSummary {
  id: string
  code: string
  name: string
  /** The main department, for a sub-department. */
  parent_id: string | null
  /** 0 for a main department, 1 for a sub-department. */
  depth: 0 | 1
  parentName: string
  branchIds: string[]
  headName: string
  branchNames: string[]
  employeeCount: number
  responsibilityCount: number
}

export interface Overview {
  branches: Array<[string, string]>
  branchCount: number
  employeeCount: number
  publishedCount: number
  departments: DepartmentSummary[]
}

export interface Member {
  id: string
  name: string
  designation: string
  reportsTo: string
}

export interface DepartmentProfile {
  id?: string
  department_id: string
  head_employee_id: string | null
  purpose: string
  row_version?: number
}

export interface Responsibility {
  id: string
  department_id: string
  employee_id: string | null
  title: string
  details: string
  effective_from: string
  effective_to: string | null
  archived_at: string | null
  row_version: number
}

export type AnnouncementKind = 'announcement' | 'circular'
export type AnnouncementStatus = 'draft' | 'published' | 'archived'

export interface Announcement {
  id: string
  /** ANN-0001 or CIR-0001, given when it is created. */
  code: string
  kind: AnnouncementKind
  title: string
  body: string
  /** Empty means the whole company. */
  department_id: string | null
  status: AnnouncementStatus
  published_at: string | null
  expires_on: string | null
  row_version: number
}
