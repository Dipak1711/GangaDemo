/** What the A7 screens call. Content is saved to the tables; holding, minutes approval, closing and actions go through database functions. */
import { insert, list, remove, rpc, update, type Row } from '@/erp/db'
import { lookups } from '../strategy/service'
import type { ApprovalEvent, Choice } from '../strategy/types'

type Actor = { userId: string; companyId: string }

export interface Meeting {
  id: string; company_id: string; row_version: number; code: string; title: string; kind: 'board' | 'management' | 'review' | 'other'
  starts_at: string; ends_at: string; location: string; department_id: string | null; confidential: boolean
  status: 'scheduled' | 'held' | 'cancelled'; cancel_reason: string | null; minutes: string
  minutes_status: 'none' | 'draft' | 'submitted' | 'approved'; submitted_at: string | null; submitted_by: string | null
  decided_at: string | null; decided_by: string | null; decision_comment: string | null
}
export interface Attendee { id: string; meeting_id: string; employee_id: string; role: 'chair' | 'secretary' | 'required' | 'optional'; attended: boolean | null; row_version: number }
export interface AgendaItem { id: string; meeting_id: string; parent_id: string | null; sort_order: number; title: string; owner_employee_id: string | null; notes: string; row_version: number }
export interface Decision {
  id: string; company_id: string; row_version: number; code: string; meeting_id: string; agenda_item_id: string | null; text: string
  owner_employee_id: string | null; due_date: string | null; status: 'open' | 'done' | 'dropped'; closed_on: string | null; closing_note: string | null
}
export interface ActionLink { id: string; decision_id: string; task_id: string }

export const isOverdue = (d: Pick<Decision, 'status' | 'due_date'>) => d.status === 'open' && !!d.due_date && d.due_date < new Date().toISOString().slice(0, 10)

/** A date-time as the browser's date-time field expects it. */
export const toLocalInput = (iso: string) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }

async function base(actor: Actor) {
  const where = { company_id: actor.companyId }
  const [meetings, attendees, decisions, actions, employees, people] = await Promise.all([
    list('mgmt_meetings', where, '-starts_at'),
    list('mgmt_meeting_attendees', where),
    list('mgmt_decisions', where, '-created_at'),
    list('mgmt_decision_actions', where),
    list('employees', where),
    lookups(actor),
  ])
  return {
    meetings: meetings as unknown as Meeting[], attendees: attendees as unknown as Attendee[], decisions: decisions as unknown as Decision[],
    actions: actions as unknown as ActionLink[], people,
    /** People who have a login, so they can be given an action. */
    assignees: employees.filter((e: Row) => e.user_id && e.status !== 'exited').map((e: Row): Choice => [e.user_id, `${e.first_name} ${e.last_name ?? ''}`.trim()]),
    myEmployeeId: (employees.find((e: Row) => e.user_id === actor.userId)?.id as string | undefined) ?? null,
  }
}

export const meetings = {
  list: base,

  async detail(actor: Actor, id: string) {
    const all = await base(actor)
    const meeting = all.meetings.find((m) => m.id === id)
    if (!meeting) throw new Error('This meeting was not found, or you are not allowed to see it.')
    const where = { company_id: actor.companyId }
    const [agenda, events, tasks] = await Promise.all([
      list('mgmt_agenda_items', { ...where, meeting_id: id }, 'sort_order'),
      list('mgmt_approval_events', { ...where, entity_type: 'meeting_minutes', entity_id: id }, '-created_at'),
      list('tasks', where),
    ])
    return { ...all, meeting, agenda: agenda as unknown as AgendaItem[], events: events as unknown as ApprovalEvent[], tasks }
  },

  async save(actor: Actor, input: Partial<Meeting>): Promise<string> {
    if (!input.title?.trim()) throw new Error('Title is required.')
    if (!input.starts_at || !input.ends_at) throw new Error('Choose the start and end time.')
    const starts = new Date(input.starts_at), ends = new Date(input.ends_at)
    if (ends <= starts) throw new Error('The end must be after the start.')
    const values = {
      title: input.title.trim(), kind: input.kind ?? 'management', starts_at: starts.toISOString(), ends_at: ends.toISOString(),
      location: (input.location ?? '').trim(), department_id: input.department_id || null, confidential: Boolean(input.confidential),
    }
    if (input.id) { await update('mgmt_meetings', { id: input.id }, values, input.row_version); return input.id }
    return (await insert('mgmt_meetings', { ...values, company_id: actor.companyId })).id
  },
  setStatus: (id: string, status: 'held' | 'cancelled', comment = '') => rpc('mgmt_meeting_status', { p_id: id, p_status: status, p_comment: comment }),
  saveMinutes: (m: Meeting, minutes: string) => update('mgmt_meetings', { id: m.id }, { minutes }, m.row_version),
  submitMinutes: (id: string) => rpc('mgmt_minutes_submit', { p_id: id, p_comment: '' }),
  decideMinutes: (id: string, decision: 'approved' | 'rejected', comment: string) => rpc('mgmt_minutes_decide', { p_id: id, p_decision: decision, p_comment: comment }),

  addAttendee: (actor: Actor, meetingId: string, employeeId: string, role: string) =>
    insert('mgmt_meeting_attendees', { company_id: actor.companyId, meeting_id: meetingId, employee_id: employeeId, role }),
  removeAttendee: (id: string) => remove('mgmt_meeting_attendees', { id }),
  setAttended: (a: Attendee, attended: boolean) => update('mgmt_meeting_attendees', { id: a.id }, { attended }, a.row_version),

  async saveAgenda(actor: Actor, meetingId: string, input: Partial<AgendaItem>, order: number) {
    if (!input.title?.trim()) throw new Error('Agenda item needs a title.')
    const values = { title: input.title.trim(), owner_employee_id: input.owner_employee_id || null, notes: (input.notes ?? '').trim(), parent_id: input.parent_id || null }
    if (input.id) await update('mgmt_agenda_items', { id: input.id }, values, input.row_version)
    else await insert('mgmt_agenda_items', { ...values, company_id: actor.companyId, meeting_id: meetingId, sort_order: order })
  },
  removeAgenda: (id: string) => remove('mgmt_agenda_items', { id }),

  async saveDecision(actor: Actor, meetingId: string, input: Partial<Decision>) {
    if (!input.text?.trim()) throw new Error('Write the decision.')
    const values = { text: input.text.trim(), owner_employee_id: input.owner_employee_id || null, due_date: input.due_date || null, agenda_item_id: input.agenda_item_id || null }
    if (input.id) await update('mgmt_decisions', { id: input.id }, values, input.row_version)
    else await insert('mgmt_decisions', { ...values, company_id: actor.companyId, meeting_id: meetingId })
  },
  closeDecision: (id: string, status: 'done' | 'dropped', note: string) => rpc('mgmt_decision_close', { p_id: id, p_status: status, p_note: note }),
  addAction: (decisionId: string, title: string, assignee: string, due: string) =>
    rpc('mgmt_decision_action', { p_decision: decisionId, p_title: title.trim(), p_assignee: assignee, p_due: due || null }),
}
