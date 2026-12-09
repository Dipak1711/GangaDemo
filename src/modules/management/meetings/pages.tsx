/** A7 screens: meetings (agenda, attendance, minutes, decisions, actions) and the decisions list. */
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarClock, Gavel, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Checkbox, Input, Select, Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { useSession } from '@/erp/session'
import { BackLink, Fields, formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { Decision as DecisionBox, empty, head, History, named, noRecords, useActor, type Choice2 } from '../strategy/pages'
import { isOverdue, meetings, toLocalInput, type AgendaItem, type Decision, type Meeting } from './service'
import { indent, inTree, MAX_DEPTH, parentChoices } from '../tree'

const when = (m: Pick<Meeting, 'starts_at' | 'ends_at'>) => `${formatWhen(m.starts_at)} to ${new Date(m.ends_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`
const MEETING_STATUS = (m: Meeting) => (m.status === 'held' ? 'completed' : m.status)

/* ================================================================== meeting detail */

function MeetingDetail({ id }: { id: string }) {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const { data, error, reload } = useLoad(() => meetings.detail(actor, id), [id, actor.companyId])
  const [details, setDetails] = useState<Partial<Meeting> | null>(null)
  const [minutes, setMinutes] = useState<string | null>(null)
  const [attendee, setAttendee] = useState({ employee: '', role: 'required' })
  const [agenda, setAgenda] = useState<Partial<AgendaItem> | null>(null)
  const [decision, setDecision] = useState<Partial<Decision> | null>(null)
  const [action, setAction] = useState<{ decision: string; title: string; assignee: string; due: string } | null>(null)
  const [closing, setClosing] = useState<{ id: string; status: 'done' | 'dropped'; note: string } | null>(null)
  const [cancelling, setCancelling] = useState<string | null>(null)
  if (!data) return <Loading error={error} />
  const { meeting, people } = data
  const manage = can('meeting.manage')
  const approve = can('meeting.approve_minutes')
  const open = meeting.status !== 'cancelled' && meeting.minutes_status !== 'submitted' && meeting.minutes_status !== 'approved'
  const planning = manage && meeting.status === 'scheduled'
  const minutesEditable = manage && meeting.status === 'held' && (meeting.minutes_status === 'none' || meeting.minutes_status === 'draft')
  const act = async (work: () => Promise<unknown>, done: string) => { if (await run(work, done)) await reload() }
  const attendees = data.attendees.filter((a) => a.meeting_id === id)
  const decisions = data.decisions.filter((d) => d.meeting_id === id)
  const agendaTree = inTree(data.agenda, (a) => a.parent_id, (a, b) => a.sort_order - b.sort_order)
  const counters: number[] = []
  const agendaNumbered = agendaTree.map((a) => { counters.length = a.depth + 1; counters[a.depth] = (counters[a.depth] ?? 0) + 1; return { ...a, number: counters.join('.') } })
  const agendaChoices: Choice2[] = agendaNumbered.map((a) => [a.id, `${a.number} ${a.title}`])

  const saveDetails = async () => { if (await run(() => meetings.save(actor, details!), 'Saved.')) { setDetails(null); await reload() } }
  const shown = details ?? meeting

  return (
    <>
      <BackLink onClick={() => setParams({})}>All meetings</BackLink>
      <PageHeader title={`${meeting.code} · ${meeting.title}`} eyebrow={`Management · Meetings · ${label(meeting.kind)}`} icon={<CalendarClock className="h-5 w-5" />} actions={<Status value={MEETING_STATUS(meeting)} />} />

      <Panel title="Details" action={planning ? <Button disabled={!details} loading={busy} onClick={() => void saveDetails()}>Save changes</Button> : null}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900 sm:col-span-2 xl:col-span-3">Title<Input disabled={!planning} value={shown.title ?? ''} onChange={(e) => setDetails({ ...shown, title: e.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Starts<Input type="datetime-local" disabled={!planning} value={toLocalInput(shown.starts_at!)} onChange={(e) => setDetails({ ...shown, starts_at: e.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Ends<Input type="datetime-local" disabled={!planning} value={toLocalInput(shown.ends_at!)} onChange={(e) => setDetails({ ...shown, ends_at: e.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Location<Input disabled={!planning} value={shown.location ?? ''} onChange={(e) => setDetails({ ...shown, location: e.target.value })} /></label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Department
            <Select disabled={!planning} value={shown.department_id ?? ''} onChange={(e) => setDetails({ ...shown, department_id: e.target.value || null })}>
              <option value="">Company-wide</option>{people.departments.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </Select>
          </label>
          <Checkbox className="self-end pb-2" label="Confidential: only people invited can see it" disabled={!planning} checked={Boolean(shown.confidential)} onChange={(e) => setDetails({ ...shown, confidential: e.target.checked })} />
        </div>
        <p className="mt-2 text-sm text-silver-600">{when(meeting)}{meeting.cancel_reason ? ` · Cancelled: ${meeting.cancel_reason}` : ''}</p>
        {manage && meeting.status === 'scheduled' ? (
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            {cancelling === null ? <Button variant="outline" onClick={() => setCancelling('')}>Cancel meeting</Button> : (
              <div className="flex w-full flex-col gap-2 sm:w-96">
                <Textarea rows={2} placeholder="Reason for cancelling" value={cancelling} onChange={(e) => setCancelling(e.target.value)} />
                <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setCancelling(null)}>Back</Button><Button loading={busy} onClick={() => void act(() => meetings.setStatus(id, 'cancelled', cancelling), 'Cancelled.')}>Cancel meeting</Button></div>
              </div>
            )}
            <Button loading={busy} onClick={() => void act(() => meetings.setStatus(id, 'held'), 'Marked as held.')}>Mark as held</Button>
          </div>
        ) : null}
      </Panel>

      <Panel title="Attendees">
        <TableShell>
          <Table>
            {head(['Person', 'Role', ...(meeting.status === 'held' ? ['Attended'] : []), ''])}
            <TBody>
              {attendees.map((a) => (
                <TR key={a.id}>
                  <Td>{named(people.employees, a.employee_id)}</Td>
                  <Td>{label(a.role)}</Td>
                  {meeting.status === 'held' ? <Td><Checkbox label="" aria-label="Attended" disabled={!manage || !open} checked={Boolean(a.attended)} onChange={(e) => void act(() => meetings.setAttended(a, e.target.checked), 'Saved.')} /></Td> : null}
                  <Td>{manage && open && meeting.status === 'scheduled' ? <Button size="icon" variant="ghost" aria-label="Remove" disabled={busy} onClick={() => void act(() => meetings.removeAttendee(a.id), 'Removed.')}><Trash2 className="h-4 w-4" /></Button> : null}</Td>
                </TR>
              ))}
              {attendees.length === 0 ? noRecords(4) : null}
            </TBody>
          </Table>
        </TableShell>
        {planning ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Select className="w-64" aria-label="Person" value={attendee.employee} onChange={(e) => setAttendee({ ...attendee, employee: e.target.value })}>
              <option value="">Invite…</option>{people.employees.filter(([v]) => !attendees.some((a) => a.employee_id === v)).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </Select>
            <Select className="w-40" aria-label="Role" value={attendee.role} onChange={(e) => setAttendee({ ...attendee, role: e.target.value })}>
              {['chair', 'secretary', 'required', 'optional'].map((r) => <option key={r} value={r}>{label(r)}</option>)}
            </Select>
            <Button size="sm" icon={<Plus className="h-4 w-4" />} disabled={!attendee.employee} loading={busy} onClick={() => void act(async () => { await meetings.addAttendee(actor, id, attendee.employee, attendee.role); setAttendee({ employee: '', role: attendee.role }) }, 'Invited.')}>Invite</Button>
          </div>
        ) : null}
      </Panel>

      <Panel title="Agenda" action={manage && open && !agenda ? <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setAgenda({})}>Add item</Button> : null}>
        {agenda ? (
          <div className="mb-3 grid gap-2 sm:grid-cols-3">
            <Input aria-label="Item" placeholder="Agenda item" value={agenda.title ?? ''} onChange={(e) => setAgenda({ ...agenda, title: e.target.value })} />
            <Select aria-label="Owner" value={agenda.owner_employee_id ?? ''} onChange={(e) => setAgenda({ ...agenda, owner_employee_id: e.target.value || null })}>
              <option value="">Owner…</option>{people.employees.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </Select>
            <Select aria-label="Sits under" value={agenda.parent_id ?? ''} onChange={(e) => setAgenda({ ...agenda, parent_id: e.target.value || null })}>
              <option value="">Top level</option>{parentChoices(data.agenda, (a) => a.parent_id, (a) => a.title, agenda.id).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </Select>
            <Input aria-label="Notes" placeholder="Notes" value={agenda.notes ?? ''} onChange={(e) => setAgenda({ ...agenda, notes: e.target.value })} />
            <div className="flex justify-end gap-2 sm:col-span-3">
              <Button variant="outline" onClick={() => setAgenda(null)}>Cancel</Button>
              <Button loading={busy} onClick={() => void run(() => meetings.saveAgenda(actor, id, agenda, data.agenda.length), 'Saved.').then(async (ok) => { if (ok) { setAgenda(null); await reload() } })}>Save</Button>
            </div>
          </div>
        ) : null}
        {data.agenda.length ? (
          <ol className="divide-y divide-silver-200 text-sm">
            {agendaNumbered.map((a) => (
              <li key={a.id} className="py-2" style={indent(a.depth)}>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span><span className="tnum text-silver-600">{a.number}</span> <strong className="text-navy-900">{a.title}</strong>{a.owner_employee_id ? <span className="text-silver-600"> · {named(people.employees, a.owner_employee_id)}</span> : null}{a.notes ? <span className="text-navy-800"> · {a.notes}</span> : null}</span>
                  {manage && open ? (
                    <span className="flex gap-1">
                      {a.depth < MAX_DEPTH - 1 ? <Button size="icon" variant="ghost" aria-label="Add sub-item" onClick={() => setAgenda({ parent_id: a.id })}><Plus className="h-4 w-4" /></Button> : null}
                      <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => setAgenda(a)}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" aria-label="Remove" disabled={busy} onClick={() => void act(() => meetings.removeAgenda(a.id), 'Removed.')}><Trash2 className="h-4 w-4" /></Button>
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ol>
        ) : empty('No agenda yet.')}
      </Panel>

      {meeting.status === 'held' ? (
        <Panel title="Minutes" action={<Status value={meeting.minutes_status === 'draft' ? 'pending' : meeting.minutes_status === 'none' ? 'draft' : meeting.minutes_status} />}>
          {minutesEditable ? (
            <>
              <Textarea rows={8} value={minutes ?? meeting.minutes} onChange={(e) => setMinutes(e.target.value)} />
              {meeting.decision_comment && meeting.minutes_status === 'draft' ? <p className="mt-2 text-sm text-rose-700">Returned: {meeting.decision_comment}</p> : null}
              <div className="mt-3 flex justify-end gap-2">
                <Button variant="outline" disabled={busy || minutes === null} onClick={() => void act(async () => { await meetings.saveMinutes(meeting, minutes!); setMinutes(null) }, 'Minutes saved.')}>Save minutes</Button>
                <Button loading={busy} disabled={!(minutes ?? meeting.minutes).trim()} onClick={() => { if (window.confirm('Submit the minutes for approval? They cannot be edited afterwards.')) void act(async () => { if (minutes !== null) await meetings.saveMinutes(meeting, minutes); await meetings.submitMinutes(id); setMinutes(null) }, 'Submitted for approval.') }}>Submit for approval</Button>
              </div>
            </>
          ) : <p className="whitespace-pre-wrap text-sm text-navy-900">{meeting.minutes || 'No minutes.'}</p>}
          {meeting.minutes_status === 'approved' ? <p className="mt-2 text-sm text-silver-600">Approved by {people.who(meeting.decided_by)} on {formatDay(meeting.decided_at)}</p> : null}
          {meeting.minutes_status === 'submitted' && approve ? <div className="mt-3"><DecisionBox busy={busy} onDecide={(d, c) => void act(() => meetings.decideMinutes(id, d, c), d === 'approved' ? 'Approved.' : 'Returned.')} /></div> : null}
          {meeting.minutes_status === 'submitted' && !approve ? <p className="mt-2 text-sm text-silver-600">Waiting for approval.</p> : null}
        </Panel>
      ) : null}

      {meeting.status === 'held' ? (
        <Panel title="Decisions" action={manage && !decision ? <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setDecision({})}>Add decision</Button> : null}>
          {decision ? (
            <div className="mb-3 grid gap-2 sm:grid-cols-3">
              <Textarea className="sm:col-span-3" rows={2} aria-label="Decision" placeholder="Decision" disabled={meeting.minutes_status === 'approved' && !!decision.id} value={decision.text ?? ''} onChange={(e) => setDecision({ ...decision, text: e.target.value })} />
              <Select aria-label="Owner" value={decision.owner_employee_id ?? ''} onChange={(e) => setDecision({ ...decision, owner_employee_id: e.target.value || null })}>
                <option value="">Owner…</option>{people.employees.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </Select>
              <Input type="date" aria-label="Due" value={decision.due_date ?? ''} onChange={(e) => setDecision({ ...decision, due_date: e.target.value })} />
              <Select aria-label="Agenda item" value={decision.agenda_item_id ?? ''} onChange={(e) => setDecision({ ...decision, agenda_item_id: e.target.value || null })}>
                <option value="">Agenda item…</option>{agendaChoices.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </Select>
              <div className="flex justify-end gap-2 sm:col-span-3">
                <Button variant="outline" onClick={() => setDecision(null)}>Cancel</Button>
                <Button loading={busy} onClick={() => void run(() => meetings.saveDecision(actor, id, decision), 'Saved.').then(async (ok) => { if (ok) { setDecision(null); await reload() } })}>Save</Button>
              </div>
            </div>
          ) : null}
          {decisions.length === 0 ? empty('No decisions recorded.') : (
            <ul className="divide-y divide-silver-200 text-sm">
              {decisions.map((d) => {
                const linked = data.actions.filter((a) => a.decision_id === d.id)
                return (
                  <li key={d.id} className="flex flex-col gap-2 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <strong className="text-navy-900">{d.code}</strong> <Status value={d.status === 'open' ? (isOverdue(d) ? 'blocked' : 'open') : d.status} />{isOverdue(d) ? <span className="text-rose-700"> overdue</span> : null}
                        <p className="whitespace-pre-wrap text-navy-900">{d.text}</p>
                        <p className="text-xs text-silver-600">{named(people.employees, d.owner_employee_id)}{d.due_date ? ` · due ${formatDay(d.due_date)}` : ''}{d.closed_on ? ` · closed ${formatDay(d.closed_on)}: ${d.closing_note}` : ''}</p>
                      </div>
                      {manage && d.status === 'open' ? (
                        <span className="flex gap-1">
                          <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => setDecision(d)}><Pencil className="h-4 w-4" /></Button>
                          <Button size="sm" variant="outline" onClick={() => setAction({ decision: d.id, title: '', assignee: '', due: '' })}>Add action</Button>
                          <Button size="sm" variant="outline" onClick={() => setClosing({ id: d.id, status: 'done', note: '' })}>Close</Button>
                        </span>
                      ) : null}
                    </div>
                    {linked.length ? (
                      <ul className="ml-4 border-l border-silver-200 pl-3">
                        {linked.map((l) => { const t = data.tasks.find((x) => x.id === l.task_id); return <li key={l.id}>{t ? `${t.title} · ${label(t.status)}${t.due_date ? ` · due ${formatDay(t.due_date)}` : ''}` : 'Task'} <Link className="text-sapphire-700 hover:underline" to="/tasks">Tasks</Link></li> })}
                      </ul>
                    ) : null}
                    {action?.decision === d.id ? (
                      <div className="grid gap-2 sm:grid-cols-4">
                        <Input aria-label="Action" placeholder="Action" className="sm:col-span-2" value={action.title} onChange={(e) => setAction({ ...action, title: e.target.value })} />
                        <Select aria-label="Assign to" value={action.assignee} onChange={(e) => setAction({ ...action, assignee: e.target.value })}>
                          <option value="">Assign to…</option>{data.assignees.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                        </Select>
                        <Input type="date" aria-label="Due" value={action.due} onChange={(e) => setAction({ ...action, due: e.target.value })} />
                        <div className="flex justify-end gap-2 sm:col-span-4">
                          <Button variant="outline" onClick={() => setAction(null)}>Cancel</Button>
                          <Button loading={busy} disabled={!action.assignee} onClick={() => void run(() => meetings.addAction(d.id, action.title, action.assignee, action.due), 'Action created in Tasks.').then(async (ok) => { if (ok) { setAction(null); await reload() } })}>Create task</Button>
                        </div>
                      </div>
                    ) : null}
                    {closing?.id === d.id ? (
                      <div className="grid gap-2 sm:grid-cols-4">
                        <Select aria-label="Outcome" value={closing.status} onChange={(e) => setClosing({ ...closing, status: e.target.value as 'done' | 'dropped' })}><option value="done">Done</option><option value="dropped">Dropped</option></Select>
                        <Input aria-label="Note" className="sm:col-span-2" placeholder="How was it closed?" value={closing.note} onChange={(e) => setClosing({ ...closing, note: e.target.value })} />
                        <div className="flex gap-2"><Button variant="outline" onClick={() => setClosing(null)}>Cancel</Button><Button loading={busy} onClick={() => void run(() => meetings.closeDecision(closing.id, closing.status, closing.note), 'Closed.').then(async (ok) => { if (ok) { setClosing(null); await reload() } })}>Close</Button></div>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>
      ) : null}

      <Panel title="History">{<History events={data.events} people={people} />}</Panel>
    </>
  )
}

/* ================================================================== list */

function MeetingList() {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [, setParams] = useSearchParams()
  const [status, setStatus] = useState('')
  const [draft, setDraft] = useState<Partial<Meeting> | null>(null)
  const { data, error } = useLoad(() => meetings.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const now = new Date().toISOString()
  const shown = data.meetings.filter((m) => (status === 'upcoming' ? m.status === 'scheduled' && m.ends_at >= now : status ? m.status === status : true))
  const fields: FieldDef[] = [
    { key: 'title', label: 'Title', required: true, full: true },
    { key: 'kind', label: 'Type', type: 'select', required: true, options: [['management', 'Management'], ['board', 'Board'], ['review', 'Review'], ['other', 'Other']] },
    { key: 'department_id', label: 'Department (empty = company-wide)', type: 'select', options: data.people.departments },
    { key: 'location', label: 'Location' },
    { key: 'confidential', label: 'Confidential: only people invited can see it', type: 'checkbox' },
  ]
  const create = async () => {
    let id = ''
    if (await run(async () => { id = await meetings.save(actor, draft!) }, 'Meeting scheduled.')) setParams({ id })
  }
  return (
    <>
      <PageHeader title="Meetings" eyebrow="Management" icon={<CalendarClock className="h-5 w-5" />}
        actions={can('meeting.manage') && !draft ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setDraft({ kind: 'management' })}>New meeting</Button> : null} />
      {draft ? (
        <Panel title="New meeting">
          <Fields fields={fields} draft={draft} onChange={(next) => setDraft(next as Partial<Meeting>)} />
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Starts<Input type="datetime-local" value={draft.starts_at ?? ''} onChange={(e) => setDraft({ ...draft, starts_at: e.target.value })} /></label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-navy-900">Ends<Input type="datetime-local" value={draft.ends_at ?? ''} onChange={(e) => setDraft({ ...draft, ends_at: e.target.value })} /></label>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void create()}>Schedule</Button>
          </div>
        </Panel>
      ) : null}
      <Select className="w-52" aria-label="Show" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All meetings</option><option value="upcoming">Upcoming</option><option value="held">Held</option><option value="cancelled">Cancelled</option>
      </Select>
      <TableShell>
        <Table>
          {head(['Meeting', 'Title', 'When', 'For', 'Attendees', 'Minutes', 'Status'])}
          <TBody>
            {shown.map((m) => (
              <TR key={m.id} onClick={() => setParams({ id: m.id })}>
                <Td><button type="button" className="font-semibold text-navy-900 hover:underline">{m.code}</button></Td>
                <Td>{m.title}{m.confidential ? <span className="text-xs text-rose-700"> · confidential</span> : null}</Td>
                <Td>{formatWhen(m.starts_at)}</Td>
                <Td>{m.department_id ? named(data.people.departments, m.department_id) : 'Company-wide'}</Td>
                <Td>{data.attendees.filter((a) => a.meeting_id === m.id).length}</Td>
                <Td>{m.status === 'held' ? label(m.minutes_status) : '—'}</Td>
                <Td><Status value={MEETING_STATUS(m)} /></Td>
              </TR>
            ))}
            {shown.length === 0 ? noRecords(7) : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}

export function MeetingsPage() {
  const [params] = useSearchParams()
  const id = params.get('id')
  return id ? <MeetingDetail key={id} id={id} /> : <MeetingList />
}

/* ================================================================== decisions */

export function DecisionsPage() {
  const actor = useActor()
  const [filter, setFilter] = useState({ status: 'open', owner: '' })
  const { data, error } = useLoad(() => meetings.list(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const rows = data.decisions.filter((d) => (!filter.status || (filter.status === 'overdue' ? isOverdue(d) : d.status === filter.status)) && (!filter.owner || d.owner_employee_id === filter.owner))
  return (
    <>
      <PageHeader title="Decisions and actions" eyebrow="Management · Meetings" icon={<Gavel className="h-5 w-5" />} />
      <div className="flex flex-wrap gap-2">
        <Select className="w-44" aria-label="Status" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
          <option value="">All</option><option value="open">Open</option><option value="overdue">Overdue</option><option value="done">Done</option><option value="dropped">Dropped</option>
        </Select>
        <Select className="w-56" aria-label="Owner" value={filter.owner} onChange={(e) => setFilter({ ...filter, owner: e.target.value })}>
          <option value="">All owners</option>{data.people.employees.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </Select>
      </div>
      <TableShell>
        <Table>
          {head(['Decision', 'Text', 'Meeting', 'Owner', 'Due', 'Actions', 'Status'])}
          <TBody>
            {rows.map((d) => {
              const m = data.meetings.find((x) => x.id === d.meeting_id)
              return (
                <TR key={d.id}>
                  <Td><strong className="text-navy-900">{d.code}</strong></Td>
                  <Td><p className="max-w-md whitespace-pre-wrap">{d.text}</p></Td>
                  <Td>{m ? <Link className="text-sapphire-700 hover:underline" to={`/management/meetings?id=${m.id}`}>{m.code}</Link> : '—'}</Td>
                  <Td>{named(data.people.employees, d.owner_employee_id)}</Td>
                  <Td>{d.due_date ? <>{formatDay(d.due_date)}{isOverdue(d) ? <span className="text-rose-700"> · overdue</span> : null}</> : '—'}</Td>
                  <Td>{data.actions.filter((a) => a.decision_id === d.id).length}</Td>
                  <Td><Status value={d.status} /></Td>
                </TR>
              )
            })}
            {rows.length === 0 ? noRecords(7) : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}
