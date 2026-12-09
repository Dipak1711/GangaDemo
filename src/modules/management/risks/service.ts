/** What the A9 screens call. Scoring and status changes go through database functions so each one leaves a history row. */
import { insert, list, rpc, update, type Row } from '@/erp/db'
import { lookups } from '../strategy/service'

type Actor = { userId: string; companyId: string }

export interface Risk {
  id: string; company_id: string; row_version: number; code: string; title: string; description: string; category: string
  department_id: string | null; owner_employee_id: string | null; likelihood: number; impact: number; score: number
  status: 'identified' | 'assessed' | 'mitigating' | 'accepted' | 'closed'; next_review: string | null; confidential: boolean
  closing_note: string | null; archived_at: string | null
}
export interface RiskUpdate { id: string; risk_id: string; likelihood: number; impact: number; status: string; note: string; created_at: string; created_by: string | null }
export interface Mitigation { id: string; risk_id: string; action: string; owner_employee_id: string | null; due_date: string | null; status: 'planned' | 'in_progress' | 'done' | 'dropped'; row_version: number }
export interface Issue {
  id: string; company_id: string; row_version: number; code: string; title: string; description: string; severity: 'low' | 'medium' | 'high' | 'critical'
  department_id: string | null; owner_employee_id: string | null; risk_id: string | null; decision_id: string | null
  status: 'open' | 'in_progress' | 'resolved' | 'closed'; due_date: string | null; resolution: string | null; resolved_on: string | null; archived_at: string | null
}
export interface IssueUpdate { id: string; issue_id: string; status: string; note: string; created_at: string; created_by: string | null }

export const band = (score: number) => (score >= 15 ? 'High' : score >= 8 ? 'Medium' : 'Low')
export const bandClass = (score: number) => (score >= 15 ? 'bg-rose-100 text-rose-800' : score >= 8 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800')
export const issueOverdue = (i: Pick<Issue, 'status' | 'due_date'>) => (i.status === 'open' || i.status === 'in_progress') && !!i.due_date && i.due_date < new Date().toISOString().slice(0, 10)

export const risks = {
  async list(actor: Actor) {
    const where = { company_id: actor.companyId }
    const [rows, people] = await Promise.all([list('mgmt_risks', where, '-score'), lookups(actor)])
    return { risks: rows as unknown as Risk[], people }
  },
  async detail(actor: Actor, id: string) {
    const all = await risks.list(actor)
    const risk = all.risks.find((r) => r.id === id)
    if (!risk) throw new Error('This risk was not found, or you are not allowed to see it.')
    const [updates, mitigations, issues] = await Promise.all([
      list('mgmt_risk_updates', { company_id: actor.companyId, risk_id: id }, '-created_at'),
      list('mgmt_risk_mitigations', { company_id: actor.companyId, risk_id: id }, 'created_at'),
      list('mgmt_issues', { company_id: actor.companyId, risk_id: id }),
    ])
    return { ...all, risk, updates: updates as unknown as RiskUpdate[], mitigations: mitigations as unknown as Mitigation[], issues: issues as unknown as Issue[] }
  },
  async save(actor: Actor, input: Partial<Risk>): Promise<string> {
    if (!input.title?.trim()) throw new Error('Title is required.')
    const values = {
      title: input.title.trim(), description: (input.description ?? '').trim(), category: (input.category ?? '').trim(), department_id: input.department_id || null,
      owner_employee_id: input.owner_employee_id || null, next_review: input.next_review || null, confidential: Boolean(input.confidential),
    }
    if (input.id) { await update('mgmt_risks', { id: input.id }, values, input.row_version); return input.id }
    const likelihood = Number(input.likelihood ?? 3), impact = Number(input.impact ?? 3)
    return (await insert('mgmt_risks', { ...values, likelihood, impact, company_id: actor.companyId })).id
  },
  assess: (id: string, likelihood: number, impact: number, status: string, note: string) =>
    rpc('mgmt_risk_assess', { p_risk: id, p_likelihood: likelihood, p_impact: impact, p_status: status, p_note: note }),
  archive: (r: Risk) => update('mgmt_risks', { id: r.id }, { archived_at: r.archived_at ? null : new Date().toISOString() }, r.row_version),
  addMitigation: (actor: Actor, riskId: string, action: string, owner: string, due: string) => {
    if (!action.trim()) throw new Error('Describe the mitigation.')
    return insert('mgmt_risk_mitigations', { company_id: actor.companyId, risk_id: riskId, action: action.trim(), owner_employee_id: owner || null, due_date: due || null })
  },
  setMitigation: (m: Mitigation, status: string) => update('mgmt_risk_mitigations', { id: m.id }, { status }, m.row_version),
}

export const issues = {
  async list(actor: Actor) {
    const where = { company_id: actor.companyId }
    const [rows, riskRows, people] = await Promise.all([list('mgmt_issues', where, '-created_at'), list('mgmt_risks', where), lookups(actor)])
    return { issues: rows as unknown as Issue[], risks: riskRows as unknown as Risk[], people }
  },
  async detail(actor: Actor, id: string) {
    const all = await issues.list(actor)
    const issue = all.issues.find((i) => i.id === id)
    if (!issue) throw new Error('This issue was not found, or you are not allowed to see it.')
    const updates = await list('mgmt_issue_updates', { company_id: actor.companyId, issue_id: id }, '-created_at')
    return { ...all, issue, updates: updates as unknown as IssueUpdate[] }
  },
  async save(actor: Actor, input: Partial<Issue>): Promise<string> {
    if (!input.title?.trim()) throw new Error('Title is required.')
    const values: Row = {
      title: input.title.trim(), description: (input.description ?? '').trim(), severity: input.severity ?? 'medium', department_id: input.department_id || null,
      owner_employee_id: input.owner_employee_id || null, risk_id: input.risk_id || null, due_date: input.due_date || null,
    }
    if (input.id) { await update('mgmt_issues', { id: input.id }, values, input.row_version); return input.id }
    return (await insert('mgmt_issues', { ...values, company_id: actor.companyId })).id
  },
  setStatus: (id: string, status: string, note: string) => rpc('mgmt_issue_status', { p_issue: id, p_status: status, p_note: note }),
  archive: (i: Issue) => update('mgmt_issues', { id: i.id }, { archived_at: i.archived_at ? null : new Date().toISOString() }, i.row_version),
}
