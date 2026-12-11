/**
 * G12 HR policies and notices, G13 helpdesk.
 * Policies, their approval and acknowledgements live in Management's policy register (mgmt_policies, A); announcements in mgmt_announcements.
 * This page shows the HR ones to employees instead of keeping a second copy.
 */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, CheckCircle2, LifeBuoy, Megaphone, Send } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Checkbox, Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { insert, list, rpc, type Row } from '@/erp/db'
import { ResourcePage, type ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'
import { col, employeeField, HR_GROUP, opts, statusCol, text, useMe, usePeople } from './kit'

/** A policy counts as HR's when its category says so or its owning department is HR. */
const HR_WORDS = /\b(hr|human|handbook|employee|leave|attendance|conduct|payroll|recruit|training|appraisal|code of conduct|posh|grievance|safety)\b/i

export function HrPoliciesPage() {
  const { company, can, userId } = useSession()
  const me = useMe()
  const { run, busy } = useAction()
  const [all, setAll] = useState(false)
  const { data, error, reload } = useLoad(async () => {
    const id = company!.id
    const [policies, versions, departments, announcements, holidays] = await Promise.all([
      can('policy.read') || can('policy.manage') ? list('mgmt_policies', { company_id: id }, 'code') : Promise.resolve([] as Row[]),
      can('policy.read') || can('policy.manage') ? list('mgmt_policy_versions', { company_id: id, status: 'approved' }) : Promise.resolve([] as Row[]),
      list('departments', { company_id: id }),
      list('mgmt_announcements', { company_id: id, status: 'published' }, 'published_at'),
      list('p2_g_16_holidays', { company_id: id }, 'holiday_date'),
    ])
    return { policies, versions, departments, announcements, holidays }
  }, [company?.id, userId])
  const { data: acks, reload: reloadAcks } = useLoad(async () => (me ? list('mgmt_policy_acknowledgements', { employee_id: me.id }) : []), [me?.id])
  if (!data) return <Loading error={error} />
  const dept = (id?: string) => data.departments.find((d) => d.id === id)
  const isHr = (p: Row) => HR_WORDS.test(p.category ?? '') || HR_WORDS.test(p.title ?? '') || /\b(hr|human)\b/i.test(dept(p.owner_department_id)?.name ?? '') || dept(p.owner_department_id)?.code === 'G'
  const shown = data.policies.filter((p) => !p.archived_at && data.versions.some((v) => v.policy_id === p.id) && (all || isHr(p)))
  const acknowledge = (v: Row) => void run(async () => { await rpc('mgmt_policy_acknowledge', { p_version: v.id }); await reloadAcks(); await reload() }, 'Acknowledged.')
  const year = new Date().getFullYear()
  const holidays = data.holidays.filter((h) => Number(String(h.holiday_date).slice(0, 4)) >= year)
  return (
    <>
      <PageHeader title="Policies & notices" eyebrow={HR_GROUP} icon={<BookOpen className="h-5 w-5" />}
        actions={can('policy.manage') ? <Link className="text-sm font-semibold text-sapphire-700 hover:underline" to="/management/policies">Manage in the policy register</Link> : null} />
      <Panel title="HR policies and handbook" action={<Checkbox label="Show all company policies" checked={all} onChange={(e) => setAll(e.target.checked)} />}>
        {!can('policy.read') && !can('policy.manage') ? <p className="text-sm text-silver-600">Your role does not include reading policies. Ask HR for access.</p> : shown.length === 0 ? (
          <p className="text-sm text-silver-600">No approved HR policy yet. HR adds policies in the policy register (category “HR”), and they appear here once approved.</p>
        ) : (
          <ul className="divide-y divide-silver-200">
            {shown.map((p) => {
              const v = data.versions.find((x) => x.policy_id === p.id)!
              const done = acks?.find((a) => a.version_id === v.id)
              return (
                <li key={p.id} className="flex flex-col gap-1 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-navy-900">{p.title} <span className="text-xs font-normal text-silver-600">{p.code} · v{v.version_no}{p.category ? ` · ${p.category}` : ''}{v.effective_from ? ` · in force from ${formatDay(v.effective_from)}` : ''}</span></span>
                    {done ? <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Acknowledged {formatDay(done.acknowledged_at ?? done.created_at)}</span>
                      : me ? <Button size="sm" variant="outline" loading={busy} onClick={() => acknowledge(v)}>I have read this</Button> : null}
                  </div>
                  {v.summary ? <p className="text-sm text-navy-800">{v.summary}</p> : null}
                  {v.body ? <details className="text-sm"><summary className="cursor-pointer text-sapphire-700">Read the full text</summary><p className="mt-1 whitespace-pre-wrap text-navy-800">{v.body}</p></details> : null}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
      <Panel title={<span className="flex items-center gap-2"><Megaphone className="h-4 w-4" /> Notices and circulars</span>}
        action={can('management.manage') ? <Link className="text-sm font-semibold text-sapphire-700 hover:underline" to="/management/announcements">Write a notice</Link> : null}>
        {data.announcements.length === 0 ? <p className="text-sm text-silver-600">No notices.</p> : (
          <ul className="divide-y divide-silver-200">
            {[...data.announcements].reverse().filter((a) => !a.expires_on || a.expires_on >= new Date().toISOString().slice(0, 10)).slice(0, 15).map((a) => (
              <li key={a.id} className="py-2"><p className="font-semibold text-navy-900">{a.title} <span className="text-xs font-normal text-silver-600">{a.code} · {label(a.kind)} · {formatDay(a.published_at)}</span></p><p className="text-sm whitespace-pre-wrap text-navy-800">{a.body}</p></li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Holiday list" action={can('hr.leave.manage') ? <Link className="text-sm font-semibold text-sapphire-700 hover:underline" to="/hr/leave/holidays">Edit holidays</Link> : null}>
        {holidays.length === 0 ? <p className="text-sm text-silver-600">No holidays listed yet.</p> : (
          <ul className="grid gap-1 text-sm sm:grid-cols-2">{holidays.map((h) => <li key={h.id} className="flex justify-between gap-2 rounded px-2 py-1 odd:bg-silver-50"><span>{h.name}{h.optional ? <span className="text-xs text-silver-600"> (optional)</span> : null}</span><span className="text-silver-600">{formatDay(h.holiday_date)}</span></li>)}</ul>
        )}
      </Panel>
    </>
  )
}

/* ------------------------------------------------------------------ helpdesk */

/** The conversation on a request; internal notes are seen only by HR and the person handling it. */
export function RequestNotes({ record, reload, handler }: { record: Row; reload: () => Promise<void>; handler: boolean }) {
  const { userId } = useSession()
  const people = usePeople()
  const { run, busy } = useAction()
  const [note, setNote] = useState('')
  const [internal, setInternal] = useState(false)
  const { data, reload: again } = useLoad(() => list('p2_g_28_hr_request_notes', { request_id: record.id }, 'created_at'), [record.id, record.row_version])
  const closed = ['closed', 'rejected'].includes(record.status)
  const send = () => void run(async () => {
    if (!note.trim()) throw new Error('Write a note first.')
    await insert('p2_g_28_hr_request_notes', { company_id: record.company_id, request_id: record.id, note: note.trim(), internal: handler && internal })
    setNote(''); setInternal(false); await again(); await reload()
  }, 'Note added.')
  const author = (n: Row) => (n.created_by === userId ? 'You' : (people.data?.employees.find((e) => e.user_id === n.created_by) ? people.who(people.data.employees.find((e) => e.user_id === n.created_by)!.id) : 'HR'))
  return (
    <Panel title={<span className="flex items-center gap-2">Conversation <Status value={record.status} /></span>}>
      {record.resolution ? <p className="mb-2 rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900 ring-1 ring-emerald-200"><b>Resolution:</b> {record.resolution}</p> : null}
      {!data ? <Loading /> : data.length === 0 ? <p className="text-sm text-silver-600">No notes yet.</p> : (
        <ul className="flex flex-col gap-2">
          {data.map((n) => (
            <li key={n.id} className={`rounded-lg p-2 text-sm ring-1 ${n.internal ? 'bg-amber-50 ring-amber-200' : n.status ? 'bg-silver-50 ring-silver-200' : 'bg-surface ring-silver-200'}`}>
              <span className="text-xs text-silver-600">{author(n)} · {formatWhen(n.created_at)}{n.internal ? ' · internal' : ''}</span>
              <p className="whitespace-pre-wrap text-navy-900">{n.note}</p>
            </li>
          ))}
        </ul>
      )}
      {closed ? null : (
        <div className="mt-3 flex flex-col gap-2">
          <Textarea rows={2} placeholder="Write a reply…" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex items-center justify-between gap-2">
            {handler ? <Checkbox label="Internal note (not shown to the employee)" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> : <span />}
            <Button size="sm" loading={busy} icon={<Send className="h-4 w-4" />} onClick={send}>Send</Button>
          </div>
        </div>
      )}
    </Panel>
  )
}

const CATEGORIES = opts('general', 'leave_attendance', 'payroll', 'documents_letters', 'policy', 'it_assets', 'complaint', 'grievance', 'other')
const PRIORITIES = opts('low', 'normal', 'high', 'urgent')

export const HELPDESK: ResourceDef = {
  key: 'hr-helpdesk', table: 'p2_g_27_hr_requests', title: 'HR helpdesk', singular: 'HR request', icon: LifeBuoy, group: HR_GROUP, companyOwned: true, order: 'created_at',
  create: 'hr.helpdesk.manage', edit: '*', locked: (r) => r.status === 'closed', title_of: (r) => `${r.code} · ${r.subject}`,
  columns: [col('code', 'Request'), { key: 'employee_id', label: 'Employee', render: (r, n) => n('employee_id', r.employee_id) }, col('subject', 'Subject'), { key: 'category', label: 'Category', render: (r) => label(r.category) },
    { key: 'priority', label: 'Priority', render: (r) => <Status value={r.priority} /> }, { key: 'assigned_to', label: 'Assigned to', render: (r, n) => (r.assigned_to ? n('assigned_to', r.assigned_to) : '—') }, statusCol()],
  fields: [{ ...employeeField('employee_id', 'Employee', { required: true }), readOnlyOnEdit: true }, { key: 'category', label: 'Category', type: 'select', required: true, options: CATEGORIES },
    text('subject', 'Subject', { required: true }), { key: 'priority', label: 'Priority', type: 'select', required: true, options: PRIORITIES }, { key: 'confidential', label: 'Confidential (complaint or grievance)', type: 'checkbox', readOnlyOnEdit: true },
    { ...employeeField('assigned_to', 'Assigned to'), nullable: true }, { key: 'status', label: 'Status', type: 'select', required: true, options: opts('open', 'in_progress', 'on_hold', 'resolved', 'closed', 'rejected') },
    text('details', 'Details', { type: 'textarea', full: true }), text('resolution', 'Resolution (needed to resolve)', { type: 'textarea', full: true })],
  defaults: { category: 'general', priority: 'normal', status: 'open' },
  extra: ({ record, reload }) => <RequestNotes record={record} reload={reload} handler />,
}
export const HelpdeskPage = () => <ResourcePage key="hr-helpdesk" def={HELPDESK} />

/** Requests the signed-in employee raised: only the fields the requester writes. */
export const MY_REQUESTS: ResourceDef = {
  key: 'hr-my-requests', table: 'p2_g_27_hr_requests', title: 'My HR requests', singular: 'HR request', icon: LifeBuoy, group: HR_GROUP, companyOwned: true, order: 'created_at',
  create: '*', edit: '*', locked: (r) => r.status !== 'open', title_of: (r) => `${r.code} · ${r.subject}`,
  columns: HELPDESK.columns.filter((c) => c.key !== 'employee_id' && c.key !== 'assigned_to'),
  fields: [{ key: 'category', label: 'Category', type: 'select', required: true, options: CATEGORIES, readOnlyOnEdit: true }, text('subject', 'Subject', { required: true }),
    { key: 'priority', label: 'Priority', type: 'select', required: true, options: PRIORITIES, readOnlyOnEdit: true }, { key: 'confidential', label: 'Confidential (only HR handles it)', type: 'checkbox', readOnlyOnEdit: true },
    text('details', 'Details', { type: 'textarea', full: true })],
  defaults: { category: 'general', priority: 'normal' },
  extra: ({ record, reload }) => <RequestNotes record={record} reload={reload} handler={false} />,
}

