/** Follow-ups: planned and finished calls, visits, meetings and emails, grouped by when they are due. */
import { useState } from 'react'
import { Check, Pencil, Phone, Plus, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Field, Input, Select, Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { insert, list, rpc, update, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { formatWhen, label, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'

const KINDS = ['call', 'meeting', 'visit', 'email', 'whatsapp', 'note']
const stamp = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const plus = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(10, 0, 0, 0); return stamp(d) }

interface Draft { id?: string; row_version?: number; target: 'customer' | 'lead' | 'enquiry'; target_id: string; kind: string; subject: string; notes: string; due_at: string; assigned_user_id: string; next_action: string; remind_before_minutes: string }

const blank = (userId: string): Draft => ({ target: 'customer', target_id: '', kind: 'call', subject: '', notes: '', due_at: plus(1), assigned_user_id: userId, next_action: '', remind_before_minutes: '' })

export function FollowUpsPage() {
  const { company, userId, can } = useSession()
  const companyId = company!.id
  const { run, busy } = useAction()
  const [tab, setTab] = useState<'mine' | 'all'>('mine')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [finish, setFinish] = useState<{ row: Row; outcome: string; next: string } | null>(null)
  const { data, error: loadError, reload } = useLoad(async () => {
    const [rows, users, customers, leads, enquiries] = await Promise.all([
      list('crm_activities', { company_id: companyId, system_entry: false }, 'due_at', 500),
      rpc<Row[]>('company_users', { p_company: companyId }),
      list('customers', {}, 'name'), list('leads', { company_id: companyId }, 'code'), list('enquiries', { company_id: companyId }, 'code'),
    ])
    return { rows, users: users.map((u): [string, string] => [u.user_id, u.name]), customers, leads, enquiries }
  }, [companyId])
  if (!data) return <Loading error={loadError} />
  const manage = can('crm.activity.manage')
  const who = (id: string | null) => data.users.find(([u]) => u === id)?.[1] ?? '—'
  const about = (r: Row) => r.enquiry_id ? `Enquiry ${data.enquiries.find((e) => e.id === r.enquiry_id)?.code ?? ''}` : r.lead_id ? `Lead ${data.leads.find((l) => l.id === r.lead_id)?.code ?? ''}` : data.customers.find((c) => c.id === r.customer_id)?.name ?? ''
  const options = (t: Draft['target']): Array<[string, string]> => t === 'customer' ? data.customers.filter((c) => c.status === 'active').map((c) => [c.id, `${c.code} · ${c.name}`]) : t === 'lead' ? data.leads.map((l) => [l.id, `${l.code} · ${l.name}`]) : data.enquiries.map((e) => [e.id, e.code])

  const start = new Date(); start.setHours(0, 0, 0, 0)
  const end = new Date(start); end.setDate(end.getDate() + 1)
  const week = new Date(start); week.setDate(week.getDate() + 8)
  const shown = data.rows.filter((r) => tab === 'all' || r.assigned_user_id === userId)
  const open = shown.filter((r) => r.status === 'planned')
  const at = (r: Row) => (r.due_at ? new Date(r.due_at) : null)
  const groups: Array<[string, Row[]]> = [
    ['Overdue', open.filter((r) => at(r) && at(r)! < start)],
    ['Today', open.filter((r) => at(r) && at(r)! >= start && at(r)! < end)],
    ['Next 7 days', open.filter((r) => at(r) && at(r)! >= end && at(r)! < week)],
    ['Later or not dated', open.filter((r) => !at(r) || at(r)! >= week)],
    ['Done or cancelled', shown.filter((r) => r.status !== 'planned').slice(-30).reverse()],
  ]

  const edit = (r: Row) => setDraft({ id: r.id, row_version: r.row_version, target: r.enquiry_id ? 'enquiry' : r.lead_id ? 'lead' : 'customer', target_id: r.enquiry_id ?? r.lead_id ?? r.customer_id, kind: r.kind, subject: r.subject, notes: r.notes, due_at: r.due_at ? stamp(new Date(r.due_at)) : '', assigned_user_id: r.assigned_user_id ?? '', next_action: r.next_action, remind_before_minutes: r.remind_before_minutes === null ? '' : String(r.remind_before_minutes) })
  const save = async () => {
    if (!draft) return
    if (!draft.subject.trim()) return setError('Say what the follow-up is about.')
    if (!draft.target_id) return setError('Choose the customer, lead or enquiry.')
    setError('')
    const values = { kind: draft.kind, subject: draft.subject.trim(), notes: draft.notes.trim(), due_at: draft.due_at ? new Date(draft.due_at).toISOString() : null, assigned_user_id: draft.assigned_user_id || null, next_action: draft.next_action.trim(), remind_before_minutes: draft.remind_before_minutes === '' ? null : Number(draft.remind_before_minutes) }
    const ok = await run(async () => {
      if (draft.id) await update('crm_activities', { id: draft.id }, values, draft.row_version)
      else await insert('crm_activities', { ...values, company_id: companyId, customer_id: draft.target === 'customer' ? draft.target_id : null, lead_id: draft.target === 'lead' ? draft.target_id : null, enquiry_id: draft.target === 'enquiry' ? draft.target_id : null })
    }, 'Follow-up saved.')
    if (ok) { setDraft(null); await reload() }
  }
  const complete = async () => {
    if (!finish) return
    const r = finish.row
    const ok = await run(async () => {
      await update('crm_activities', { id: r.id }, { status: 'done', outcome: finish.outcome.trim() }, r.row_version)
      if (finish.next) await insert('crm_activities', { company_id: companyId, customer_id: r.customer_id, lead_id: r.lead_id, enquiry_id: r.enquiry_id, kind: r.kind, subject: r.next_action || `Follow up: ${r.subject}`, due_at: new Date(finish.next).toISOString(), assigned_user_id: r.assigned_user_id })
    }, 'Follow-up completed.')
    if (ok) { setFinish(null); await reload() }
  }
  const cancel = (r: Row) => { if (window.confirm('Cancel this follow-up? It stays in the history.')) void run(async () => { await update('crm_activities', { id: r.id }, { status: 'cancelled' }, r.row_version); await reload() }, 'Follow-up cancelled.') }

  return (
    <>
      <PageHeader title="Follow-ups" eyebrow="Sales & Marketing" icon={<Phone className="h-5 w-5" />} actions={manage && !draft ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => { setError(''); setDraft(blank(userId)) }}>New follow-up</Button> : null} />
      <div className="flex gap-1.5">
        {([['mine', 'Assigned to me'], ['all', 'All I can see']] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === k ? 'bg-surface text-navy-900 shadow-flat ring-1 ring-silver-200' : 'text-silver-600 hover:text-navy-900'}`}>{t}</button>)}
      </div>
      {draft ? (
        <Panel title={draft.id ? 'Edit follow-up' : 'New follow-up'}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="About"><Select value={draft.target} disabled={Boolean(draft.id)} onChange={(e) => setDraft({ ...draft, target: e.target.value as Draft['target'], target_id: '' })}><option value="customer">A customer</option><option value="lead">A lead</option><option value="enquiry">An enquiry</option></Select></Field>
            <Field label={label(draft.target)}><Select value={draft.target_id} disabled={Boolean(draft.id)} onChange={(e) => setDraft({ ...draft, target_id: e.target.value })}><option value="">Choose…</option>{options(draft.target).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select></Field>
            <Field label="Method"><Select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>{KINDS.map((k) => <option key={k} value={k}>{label(k)}</option>)}</Select></Field>
            <Field label="Subject" error={error}><Input value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} /></Field>
            <Field label="Due"><Input type="datetime-local" value={draft.due_at} onChange={(e) => setDraft({ ...draft, due_at: e.target.value })} /></Field>
            <Field label="Responsible"><Select value={draft.assigned_user_id} onChange={(e) => setDraft({ ...draft, assigned_user_id: e.target.value })}><option value="">Me</option>{data.users.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select></Field>
            <Field label="Remind before (minutes)"><Input type="number" min={0} value={draft.remind_before_minutes} onChange={(e) => setDraft({ ...draft, remind_before_minutes: e.target.value })} /></Field>
            <Field label="Next action"><Input value={draft.next_action} onChange={(e) => setDraft({ ...draft, next_action: e.target.value })} /></Field>
            <div className="sm:col-span-2"><Field label="Notes"><Textarea rows={2} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></Field></div>
          </div>
          <div className="mt-3 flex justify-end gap-2"><Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button loading={busy} onClick={() => void save()}>Save follow-up</Button></div>
        </Panel>
      ) : null}
      {finish ? (
        <Panel title={`Complete: ${finish.row.subject}`}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="What was discussed or decided"><Textarea rows={2} value={finish.outcome} onChange={(e) => setFinish({ ...finish, outcome: e.target.value })} /></Field></div>
            <Field label="Next follow-up (optional)"><Input type="datetime-local" value={finish.next} onChange={(e) => setFinish({ ...finish, next: e.target.value })} /></Field>
          </div>
          <div className="mt-3 flex justify-end gap-2"><Button variant="outline" onClick={() => setFinish(null)}>Cancel</Button><Button loading={busy} onClick={() => void complete()}>Mark done</Button></div>
        </Panel>
      ) : null}
      {groups.map(([title, rows]) => (
        <Panel key={title} title={`${title} (${rows.length})`}>
          {rows.length === 0 ? <p className="text-sm text-silver-600">Nothing here.</p> : (
            <ul className="divide-y divide-silver-200 text-sm">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span><strong className="text-navy-900">{r.subject}</strong> <span className="text-silver-600">· {label(r.kind)} · {about(r)} · {who(r.assigned_user_id)}</span>{r.outcome ? <span className="text-navy-800"> · {r.outcome}</span> : null}</span>
                  <span className="flex items-center gap-1">
                    <span className={`text-xs ${title === 'Overdue' ? 'font-semibold text-rose-700' : 'text-silver-600'}`}>{formatWhen(r.due_at)}</span>
                    {r.status !== 'planned' ? <Status value={r.status} /> : null}
                    {manage && r.status === 'planned' ? (
                      <>
                        <Button size="icon" variant="ghost" aria-label="Edit" title="Edit" onClick={() => { setError(''); edit(r) }}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" aria-label="Mark done" title="Mark done" onClick={() => setFinish({ row: r, outcome: '', next: '' })}><Check className="h-4 w-4 text-emerald-600" /></Button>
                        <Button size="icon" variant="ghost" aria-label="Cancel" title="Cancel" disabled={busy} onClick={() => cancel(r)}><XCircle className="h-4 w-4 text-rose-600" /></Button>
                      </>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ))}
    </>
  )
}
