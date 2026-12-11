/**
 * Department G, HR & Administration: the menu group, its tabs and its routes, in one place so ErpApp only adds the group and the routes.
 * A tab is listed for those it is `shown` to; its route may be `open` to more people (every employee's own requests,
 * a manager deciding a request from a notification, an interviewer entering feedback). The database decides what each person sees.
 */
import { lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'
import { Route } from 'react-router-dom'
import { BarChart3, BookOpen, CalendarCheck, DoorOpen, GraduationCap, Palmtree, Star, UserPlus, UserRound, Users, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { NavEntry } from '@/erp/Sidebar'
import { SectionTabs, type SectionTab } from '@/erp/SectionTabs'

type Page = LazyExoticComponent<ComponentType>
const pages = () => import('@/modules/hr/pages')
const pick = (name: string): Page => lazy(() => pages().then((m) => ({ default: (m as Record<string, unknown>)[name] as ComponentType })))

/** '*' is every signed-in user; a list means any one of them. */
type Need = string | string[]
interface TabDef { path: string; text: string; show: Need; open: Need; page: Page }
interface SectionDef { text: string; icon: LucideIcon; tabs: TabDef[] }

const tab = (path: string, text: string, show: Need, name: string, open: Need = show): TabDef => ({ path, text, show, open, page: pick(name) })

export const HR_SECTIONS: SectionDef[] = [
  { text: 'HR Dashboard', icon: BarChart3, tabs: [tab('dashboard', 'Dashboard', 'hr.dashboard.read', 'HrDashboardPage'), tab('reports', 'Reports', 'hr.dashboard.read', 'HrReportsPage')] },
  { text: 'My HR', icon: UserRound, tabs: [
    tab('my/profile', 'Profile', '*', 'MyProfilePage'), tab('my/attendance', 'Attendance', '*', 'MyAttendancePage'), tab('my/leave', 'Leave', '*', 'MyLeavePage'),
    tab('my/payslips', 'Payslips', '*', 'MyPayslipsPage'), tab('my/training', 'Training', '*', 'MyTrainingPage'), tab('my/appraisal', 'Appraisal', '*', 'MyAppraisalPage'),
    tab('my/requests', 'HR requests', '*', 'MyRequestsPage'), tab('my/team', 'My team', '*', 'MyTeamPage')] },
  { text: 'Employees', icon: Users, tabs: [tab('employees', 'Employee records', 'employee.read', 'HrEmployeesPage'), tab('employees/documents', 'Documents & expiry', 'employee.read', 'HrDocumentsPage'), tab('employees/teams', 'Teams', 'employee.read', 'TeamsPage')] },
  { text: 'Recruitment', icon: UserPlus, tabs: [
    tab('recruitment/requests', 'Manpower requests', 'hr.recruit.read', 'RequestsPage'), tab('recruitment/openings', 'Job openings', 'hr.recruit.read', 'OpeningsPage'),
    tab('recruitment/candidates', 'Candidates', 'hr.recruit.read', 'CandidatesPage'), tab('recruitment/interviews', 'Interviews', 'hr.recruit.read', 'InterviewsPage', '*')] },
  { text: 'Onboarding & Exit', icon: DoorOpen, tabs: [tab('lifecycle/onboarding', 'Onboarding', 'hr.lifecycle.manage', 'OnboardingPage'), tab('lifecycle/exits', 'Exits', 'hr.lifecycle.manage', 'ExitsPage', '*')] },
  { text: 'Attendance & Shifts', icon: CalendarCheck, tabs: [
    tab('attendance/register', 'Daily register', 'hr.attendance.read', 'AttendanceRegisterPage'), tab('attendance/month', 'Monthly summary', 'hr.attendance.read', 'AttendanceMonthPage'),
    tab('attendance/corrections', 'Corrections', 'hr.attendance.read', 'CorrectionsPage', '*'), tab('attendance/overtime', 'Overtime', 'hr.attendance.read', 'OvertimePage', '*'),
    tab('attendance/shifts', 'Shifts', 'hr.attendance.read', 'ShiftsPage'), tab('attendance/shift-assignments', 'Shift assignments', 'hr.attendance.read', 'ShiftAssignmentsPage', '*')] },
  { text: 'Leave & Holidays', icon: Palmtree, tabs: [
    tab('leave/applications', 'Applications', 'hr.leave.read', 'LeaveApplicationsPage', '*'), tab('leave/balances', 'Balances', 'hr.leave.read', 'LeaveBalancesPage'),
    tab('leave/calendar', 'Leave calendar', 'hr.leave.read', 'LeaveCalendarPage'), tab('leave/types', 'Leave types', 'hr.leave.read', 'LeaveTypesPage'), tab('leave/holidays', 'Holidays', 'hr.leave.read', 'HolidaysPage', '*')] },
  { text: 'Payroll Coordination', icon: Wallet, tabs: [tab('payroll/runs', 'Payroll inputs', 'hr.payroll.read', 'PayrollRunsPage'), tab('payroll/structures', 'Salary structures', 'hr.payroll.read', 'SalaryStructuresPage')] },
  { text: 'Training & Skills', icon: GraduationCap, tabs: [
    tab('training/programs', 'Programmes', 'hr.training.read', 'TrainingPage', '*'), tab('training/skills', 'Skills & qualifications', 'hr.training.read', 'SkillsPage', '*'), tab('training/matrix', 'Skill matrix', 'hr.training.read', 'SkillMatrixPage')] },
  { text: 'Appraisals', icon: Star, tabs: [tab('performance/appraisals', 'Appraisals', 'hr.appraisal.read', 'AppraisalsPage', '*'), tab('performance/cycles', 'Appraisal cycles', 'hr.appraisal.read', 'CyclesPage')] },
  { text: 'Policies & Helpdesk', icon: BookOpen, tabs: [tab('policies', 'Policies & notices', '*', 'HrPoliciesPage'), tab('helpdesk', 'Helpdesk', 'hr.helpdesk.manage', 'HelpdeskPage', '*')] },
]

const href = (path: string) => `/hr/${path}`
const allows = (can: (permission: string) => boolean, need: Need) => need === '*' || (Array.isArray(need) ? need.some(can) : can(need))

/** Sidebar entries for the group; each opens the first tab the user may see and stays lit on the others. */
export function hrNav(can: (permission: string) => boolean): NavEntry[] {
  return HR_SECTIONS.map((s) => {
    const shown = s.tabs.filter((t) => allows(can, t.show))
    return { to: href((shown[0] ?? s.tabs[0]).path), text: s.text, icon: s.icon, also: s.tabs.map((t) => href(t.path)), show: shown.length > 0 }
  })
}

/** One route per tab the user may open, each with its section's tab strip. */
export function hrRoutes(can: (permission: string) => boolean, wrap: (element: ReactNode) => ReactNode = (e) => e) {
  return HR_SECTIONS.flatMap((s) => {
    const strip: SectionTab[] = s.tabs.map((t) => ({ to: href(t.path), text: t.text, show: allows(can, t.show) }))
    return s.tabs.filter((t) => allows(can, t.open)).map((t) => {
      const Page = t.page
      return <Route key={t.path} path={href(t.path)} element={wrap(<SectionTabs tabs={strip}><Page /></SectionTabs>)} />
    })
  })
}
