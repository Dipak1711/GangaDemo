/** Tasks and approval requests. */
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Bell, Check, CheckCheck, ClipboardCheck, ListTodo, Pencil, Plus, RotateCcw, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { insert, list, rpc, update, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { BackLink, Fields, formatDay, formatWhen, label, Loading, missing, Panel, Status, toValues, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { cn } from '@/lib/utils'

function Tabs({ value, onChange, tabs }: { value: string; onChange: (v: string) => void; tabs: Array<[string, string]> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {tabs.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)} className={cn('rounded-lg px-3 py-1.5 text-sm font-semibold', value === key ? 'bg-surface text-navy-900 shadow-flat ring-1 ring-silver-200' : 'text-silver-600 hover:text-navy-900')}>{text}</button>
      ))}
    </div>
  )
}

const people = async (company: string): Promise<Array<[string, string]>> => (await rpc<Row[]>('company_users', { p_company: company })).map((u) => [u.user_id, u.name])

/* ------------------------------------------------------------------ tasks */

function taskFields(users: Array<[string, string]>, departments: Row[]): FieldDef[] {
  return [
    { key: 'title', label: 'Title', required: true, full: true },
    { key: 'assigned_to', label: 'Assigned to', type: 'select', options: users },
    { key: 'department_id', label: 'Department', type: 'select', options: departments.map((d) => [d.id, d.name]) },
    { key: 'priority', label: 'Priority', type: 'select', required: true, options: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']] },
    { key: 'status', label: 'Status', type: 'select', required: true, options: ['open', 'in_progress', 'blocked', 'completed', 'cancelled'].map((s) => [s, label(s)]) },
    { key: 'due_date', label: 'Due date', type: 'date' },
    { key: 'description', label: 'Description', type: 'textarea', full: true },
  ]
}

function TaskForm({ task, fields, onClose, onSaved }: { task: Row | null; fields: FieldDef[]; onClose: () => void; onSaved: (row: Row) => Promise<void> }) {
  const { company, userId, isAdmin, can } = useSession()
  const { run, busy } = useAction()
  const [draft, setDraft] = useState<Row>(task ?? { priority: 'normal', status: 'open', assigned_to: userId })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [comment, setComment] = useState('')
  const comments = useLoad(() => (task ? list('task_comments', { task_id: task.id }, 'created_at') : Promise.resolve([] as Row[])), [task?.id])
  const editable = task ? isAdmin || task.created_by === userId || task.assigned_to === userId : can('task.create')

  const save = async () => {
    const found = missing(fields, draft)
    setErrors(found)
    if (Object.keys(found).length) return
    const values = { ...toValues(fields, draft), assigned_to: draft.assigned_to || null, department_id: draft.department_id || null }
    let saved: Row | undefined
    const ok = await run(async () => { saved = task ? await update('tasks', { id: task.id }, values, task.row_version) : await insert('tasks', { ...values, company_id: company!.id }) }, 'Task saved.')
    if (ok && saved) await onSaved(saved)
  }
  const addComment = async () => {
    if (!comment.trim()) return
    if (await run(() => insert('task_comments', { task_id: task!.id, body: comment.trim() }))) { setComment(''); await comments.reload() }
  }

  return (
    <>
      <BackLink onClick={onClose}>All tasks</BackLink>
      <PageHeader title={task ? task.title : 'New task'} eyebrow="Tasks" icon={<ListTodo className="h-5 w-5" />} />
      <Panel action={editable ? <Button loading={busy} onClick={() => void save()}>{task ? 'Save changes' : 'Create task'}</Button> : null}>
        <Fields fields={fields} draft={draft} onChange={setDraft} errors={errors} disabled={!editable} />
      </Panel>
      {task ? (
        <Panel title="Comments">
          <ul className="mb-3 flex flex-col gap-2">
            {(comments.data ?? []).map((c) => (
              <li key={c.id} className="rounded-lg bg-silver-50 px-3 py-2 text-sm"><strong className="text-navy-900">{c.author_name || 'User'}</strong> <span className="text-xs text-silver-600">{formatWhen(c.created_at)}</span><p className="whitespace-pre-wrap text-navy-800">{c.body}</p></li>
            ))}
          </ul>
          <div className="flex items-end gap-2">
            <Textarea rows={2} aria-label="New comment" placeholder="Write a comment…" value={comment} onChange={(e) => setComment(e.target.value)} />
            <Button size="sm" loading={busy} disabled={!comment.trim()} onClick={() => void addComment()}>Post</Button>
          </div>
        </Panel>
      ) : null}
    </>
  )
}

export function TasksPage() {
  const { company, userId, can, isAdmin } = useSession()
  const { run, busy } = useAction()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState('mine')
  const { data, error, reload } = useLoad(async () => {
    const [tasks, users, departments] = await Promise.all([list('tasks', { company_id: company!.id }, '-created_at'), people(company!.id), list('departments', { company_id: company!.id }, 'code')])
    return { tasks, users, departments }
  }, [company?.id])
  if (!data) return <Loading error={error} />
  const fields = taskFields(data.users, data.departments.filter((d) => !d.archived_at))
  const task = data.tasks.find((t) => t.id === params.get('id'))
  if (task || params.has('new')) {
    return <TaskForm key={task ? `${task.id}:${task.row_version}` : 'new'} task={task ?? null} fields={fields} onClose={() => setParams({})} onSaved={async (row) => { await reload(); setParams({ id: row.id }, { replace: true }) }} />
  }
  const done = (t: Row) => t.status === 'completed' || t.status === 'cancelled'
  const shown = data.tasks.filter((t) => (tab === 'mine' ? t.assigned_to === userId && !done(t) : tab === 'created' ? t.created_by === userId : tab === 'open' ? !done(t) : true))
  const who = (id: string) => data.users.find(([u]) => u === id)?.[1] ?? '—'
  const today = new Date().toISOString().slice(0, 10)
  const canChange = (t: Row) => isAdmin || t.created_by === userId || t.assigned_to === userId
  const setStatus = (t: Row, status: string, message: string) => void run(async () => { await update('tasks', { id: t.id }, { status }, t.row_version); await reload() }, message)
  return (
    <>
      <PageHeader title="Tasks" eyebrow="Main" icon={<ListTodo className="h-5 w-5" />} actions={can('task.create') ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setParams({ new: '1' })}>New task</Button> : null} />
      <Tabs value={tab} onChange={setTab} tabs={[['mine', 'My tasks'], ['created', 'Created by me'], ['open', 'All open'], ['all', 'All']]} />
      <Panel>
        {shown.length === 0 ? <p className="text-sm text-silver-600">No tasks.</p> : (
          <ul className="divide-y divide-silver-200">
            {shown.map((t) => (
              <li key={t.id} className="flex items-center gap-1">
                <button type="button" onClick={() => setParams({ id: t.id })} className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 py-2 text-left text-sm hover:bg-silver-50">
                  <span><strong className="text-navy-900">{t.title}</strong> <span className="text-silver-600">· {who(t.assigned_to)}</span></span>
                  <span className="flex items-center gap-2 text-xs">
                    {t.due_date ? <span className={!done(t) && t.due_date < today ? 'font-semibold text-rose-700' : 'text-silver-600'}>{!done(t) && t.due_date < today ? 'Overdue ' : 'Due '}{formatDay(t.due_date)}</span> : null}
                    {t.priority === 'high' || t.priority === 'urgent' ? <Status value={t.priority} /> : null}
                    <Status value={t.status} />
                  </span>
                </button>
                {canChange(t) ? (
                  <span className="flex shrink-0 gap-0.5">
                    <Button size="icon" variant="ghost" aria-label="Edit task" title="Edit" onClick={() => setParams({ id: t.id })}><Pencil className="h-4 w-4" /></Button>
                    {done(t) ? (
                      <Button size="icon" variant="ghost" aria-label="Reopen task" title="Reopen" disabled={busy} onClick={() => setStatus(t, 'open', 'Task reopened.')}><RotateCcw className="h-4 w-4" /></Button>
                    ) : (
                      <>
                        <Button size="icon" variant="ghost" aria-label="Mark task done" title="Mark done" disabled={busy} onClick={() => setStatus(t, 'completed', 'Task completed.')}><Check className="h-4 w-4 text-emerald-600" /></Button>
                        <Button size="icon" variant="ghost" aria-label="Cancel task" title="Cancel task" disabled={busy} onClick={() => { if (window.confirm('Cancel this task? It stays in the history.')) setStatus(t, 'cancelled', 'Task cancelled.') }}><XCircle className="h-4 w-4 text-rose-600" /></Button>
                      </>
                    )}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  )
}

/* ------------------------------------------------------------------ approvals */

const requestFields: FieldDef[] = [
  { key: 'title', label: 'What needs approval', required: true, full: true },
  { key: 'amount', label: 'Amount (if any)', type: 'number' },
  { key: 'details', label: 'Details', type: 'textarea', full: true },
]

function NewRequest({ workflows, onClose, onDone }: { workflows: Row[]; onClose: () => void; onDone: (id: string) => Promise<void> }) {
  const { run, busy } = useAction()
  const [draft, setDraft] = useState<Row>({ workflow: workflows[0]?.id })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const fields: FieldDef[] = [{ key: 'workflow', label: 'Workflow', type: 'select', required: true, options: workflows.map((w) => [w.id, w.name]) }, ...requestFields]
  const submit = async () => {
    const found = missing(fields, draft)
    setErrors(found)
    if (Object.keys(found).length) return
    let id = ''
    const ok = await run(async () => { id = await rpc<string>('submit_approval', { p_workflow: draft.workflow, p_title: draft.title.trim(), p_details: draft.details ?? '', p_amount: draft.amount ? Number(draft.amount) : null }) }, 'Sent for approval.')
    if (ok) await onDone(id)
  }
  return (
    <>
      <BackLink onClick={onClose}>All approvals</BackLink>
      <PageHeader title="New request" eyebrow="Approvals" icon={<ClipboardCheck className="h-5 w-5" />} />
      <Panel action={<Button loading={busy} disabled={!workflows.length} onClick={() => void submit()}>Send for approval</Button>}>
        {workflows.length ? <Fields fields={fields} draft={draft} onChange={setDraft} errors={errors} /> : <p className="text-sm text-silver-600">No active workflow. An administrator can add one under Admin → Workflows.</p>}
      </Panel>
    </>
  )
}

function RequestDetail({ request, mine, onClose, onChanged }: { request: Row; mine: boolean; onClose: () => void; onChanged: () => Promise<void> }) {
  const { userId } = useSession()
  const { run, busy } = useAction()
  const { data } = useLoad(async () => {
    const [steps, actions] = await Promise.all([list('workflow_instance_steps', { instance_id: request.id }, 'step_no'), list('approval_actions', { instance_id: request.id }, 'id')])
    return { steps, actions }
  }, [request.id, request.updated_at])
  const [comment, setComment] = useState('')
  const [draft, setDraft] = useState<Row>(request)
  const requester = request.requested_by === userId

  const act = async (work: () => Promise<unknown>, done: string) => {
    if (await run(work, done)) { setComment(''); await onChanged() }
  }
  const decide = (action: string) => act(() => rpc('decide_approval', { p_instance: request.id, p_step: request.current_step, p_action: action, p_comment: comment }), `Request ${action}.`)

  return (
    <>
      <BackLink onClick={onClose}>All approvals</BackLink>
      <PageHeader title={request.title} eyebrow={`Approvals · ${request.workflow_name}`} icon={<ClipboardCheck className="h-5 w-5" />} actions={<Status value={request.status} />} />
      <Panel title={`Requested by ${request.requested_by_name || 'a user'} · ${formatWhen(request.created_at)}`}>
        {requester && request.status === 'returned' ? (
          <>
            <Fields fields={requestFields} draft={draft} onChange={setDraft} />
            <div className="mt-3 flex justify-end"><Button loading={busy} onClick={() => void act(() => rpc('resubmit_approval', { p_instance: request.id, p_title: String(draft.title).trim(), p_details: draft.details ?? '', p_amount: draft.amount ? Number(draft.amount) : null }), 'Sent again.')}>Send again</Button></div>
          </>
        ) : (
          <div className="text-sm text-navy-800">
            {request.amount !== null ? <p className="font-semibold">Amount: {Number(request.amount).toLocaleString('en-IN')}</p> : null}
            <p className="whitespace-pre-wrap">{request.details || 'No details given.'}</p>
          </div>
        )}
      </Panel>
      {mine ? (
        <Panel title="Your decision">
          <Textarea rows={2} aria-label="Comment" placeholder="Comment (needed to reject or return)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="success" loading={busy} onClick={() => void decide('approved')}>Approve</Button>
            <Button variant="outline" disabled={busy} onClick={() => void decide('returned')}>Return for correction</Button>
            <Button variant="danger" disabled={busy} onClick={() => void decide('rejected')}>Reject</Button>
          </div>
        </Panel>
      ) : null}
      <Panel title="Steps" action={requester && (request.status === 'pending' || request.status === 'returned') ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm('Cancel this request?')) void act(() => rpc('cancel_approval', { p_instance: request.id }), 'Request cancelled.') }}>Cancel request</Button> : null}>
        <ol className="flex flex-col gap-1 text-sm">
          {(data?.steps ?? []).map((s) => (
            <li key={s.step_no} className="flex items-center gap-2">
              <span className="font-semibold text-navy-900">{s.step_no}. {s.name}</span>
              {request.status === 'approved' || s.step_no < request.current_step ? <Status value="approved" /> : s.step_no === request.current_step ? <Status value={request.status} /> : null}
            </li>
          ))}
        </ol>
      </Panel>
      <Panel title="History">
        <ul className="divide-y divide-silver-200 text-sm">
          {(data?.actions ?? []).map((a) => (
            <li key={a.id} className="py-2"><strong className="text-navy-900">{a.user_name || 'User'}</strong> {a.action} <span className="text-xs text-silver-600">· step {a.step_no} · {formatWhen(a.at)}</span>{a.comment ? <p className="text-navy-800">{a.comment}</p> : null}</li>
          ))}
        </ul>
      </Panel>
    </>
  )
}

export function ApprovalsPage() {
  const { company, userId } = useSession()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState('waiting')
  const { data, error, reload } = useLoad(async () => {
    const [requests, waiting, workflows] = await Promise.all([
      list('workflow_instances', { company_id: company!.id }, '-created_at'),
      rpc<Row[]>('my_pending_approvals', { p_company: company!.id }),
      list('workflows', { company_id: company!.id, active: true }, 'name'),
    ])
    return { requests, waiting, workflows }
  }, [company?.id])
  if (!data) return <Loading error={error} />
  const request = data.requests.find((r) => r.id === params.get('id'))
  if (request) return <RequestDetail key={`${request.id}:${request.updated_at}`} request={request} mine={data.waiting.some((w) => w.id === request.id)} onClose={() => setParams({})} onChanged={reload} />
  if (params.has('new')) return <NewRequest workflows={data.workflows} onClose={() => setParams({})} onDone={async (id) => { await reload(); setParams({ id }, { replace: true }) }} />
  const shown = tab === 'waiting' ? data.waiting : tab === 'mine' ? data.requests.filter((r) => r.requested_by === userId) : data.requests
  return (
    <>
      <PageHeader title="Approvals" eyebrow="Main" icon={<ClipboardCheck className="h-5 w-5" />} actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setParams({ new: '1' })}>New request</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[['waiting', `Waiting for me (${data.waiting.length})`], ['mine', 'My requests'], ['all', 'All I can see']]} />
      <Panel>
        {shown.length === 0 ? <p className="text-sm text-silver-600">Nothing here.</p> : (
          <ul className="divide-y divide-silver-200">
            {shown.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setParams({ id: r.id })} className="flex w-full flex-wrap items-center justify-between gap-2 py-2 text-left text-sm hover:bg-silver-50">
                  <span><strong className="text-navy-900">{r.title}</strong> <span className="text-silver-600">· {r.workflow_name} · {r.requested_by_name}</span></span>
                  <span className="flex items-center gap-2 text-xs text-silver-600">{formatDay(r.created_at)} <Status value={r.status} /></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  )
}

/* ------------------------------------------------------------------ notifications */

export function NotificationsPage() {
  const { userId, company, switchCompany } = useSession()
  const navigate = useNavigate()
  const { run } = useAction()
  const { data, error, reload } = useLoad(() => list('notifications', { user_id: userId }, '-id', 100), [userId])
  if (!data) return <Loading error={error} />
  const read = (n: Row) => (n.read_at ? Promise.resolve() : update('notifications', { id: n.id }, { read_at: new Date().toISOString() }))
  const open = async (n: Row) => {
    await run(async () => {
      await read(n)
      if (n.company_id && n.company_id !== company?.id) await switchCompany(n.company_id)
    })
    navigate(n.link || '/')
  }
  return (
    <>
      <PageHeader title="Notifications" eyebrow="Main" icon={<Bell className="h-5 w-5" />} actions={data.some((n) => !n.read_at) ? <Button variant="outline" onClick={() => void run(async () => { for (const n of data) await read(n) }).then(() => reload())}>Mark all read</Button> : null} />
      <Panel>
        {data.length === 0 ? <p className="text-sm text-silver-600">No notifications.</p> : (
          <ul className="divide-y divide-silver-200">
            {data.map((n) => (
              <li key={n.id}>
                <div className="flex items-center gap-1">
                <button type="button" onClick={() => void open(n)} className="flex min-w-0 flex-1 items-center justify-between gap-2 py-2 text-left text-sm hover:bg-silver-50">
                  <span className={n.read_at ? 'text-silver-600' : 'font-semibold text-navy-900'}>{n.title}</span>
                  <span className="text-xs text-silver-600">{formatWhen(n.created_at)}</span>
                </button>
                {n.read_at ? null : <Button size="icon" variant="ghost" aria-label="Mark as read" title="Mark as read" onClick={() => void run(async () => { await read(n); await reload() })}><CheckCheck className="h-4 w-4" /></Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  )
}
