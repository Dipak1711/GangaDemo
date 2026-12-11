/** Pieces shared by the Department G (HR & Administration) screens. */
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Ban, Check, Download, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Textarea } from '@/components/ui/Form'
import { list, rpc, type Row } from '@/erp/db'
import type { Column } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatWhen, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'

export const HR_GROUP = 'HR & Administration'

export const person = (e?: Row | null) => (e ? [e.first_name, e.last_name].filter(Boolean).join(' ') || e.code : '—')
export const empLabel = (e: Row) => `${person(e)} · ${e.code}`
export const text = (key: string, labelText: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label: labelText, ...extra })
export const opts = (...codes: string[]): Array<[string, string]> => codes.map((c) => [c, label(c)])
export const col = (key: string, labelText: string, extra: Partial<Column> = {}): Column => ({ key, label: labelText, ...extra })
export const statusCol = (key = 'status', labelText = 'Status'): Column => ({ key, label: labelText, render: (r) => (r[key] ? <Status value={r[key]} /> : '—') })
/** Choices of current employees of the company the user may see. */
export const employeeField = (key: string, labelText: string, extra: Partial<FieldDef> = {}): FieldDef =>
  ({ key, label: labelText, ref: { table: 'employees', companyOnly: true, label: empLabel, where: (r) => r.status !== 'exited' }, ...extra })
export const refField = (key: string, labelText: string, table: string, extra: Partial<FieldDef> = {}): FieldDef =>
  ({ key, label: labelText, ref: { table, companyOnly: true, label: (r) => (r.code && r.name ? `${r.name} (${r.code})` : r.name ?? r.title ?? r.code), where: (r) => !r.archived_at }, ...extra })
export const EMPLOYMENT_TYPES = opts('permanent', 'probation', 'contract', 'trainee', 'intern', 'consultant', 'temporary')

/** Local dates as YYYY-MM-DD (not UTC, so late evening stays today). */
export const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const monthStart = (d = new Date()) => ymd(new Date(d.getFullYear(), d.getMonth(), 1))
export const monthLabel = (m: string) => new Date(`${m.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
export const money = (n: number | string | null | undefined) => (n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
export const num = (n: number | string | null | undefined) => (n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }))
export const hhmm = (t?: string | null) => (t ? t.slice(0, 5) : '—')

/**
 * Employees with their current post, for names and filters. What comes back is what the database lets the user see.
 * `me` is the signed-in person's own employee record in this company, if any.
 */
export function usePeople() {
  const { company, userId } = useSession()
  const { data, error, reload } = useLoad(async () => {
    const id = company!.id
    const [employees, posts, departments, designations, branches] = await Promise.all([
      list('employees', { company_id: id }, 'code'),
      list('employee_assignments', { company_id: id, effective_to: null }),
      list('departments', { company_id: id }, 'code'),
      list('designations', { company_id: id }, 'name'),
      list('branches', { company_id: id }, 'code'),
    ])
    return { employees, posts: posts.filter((p) => p.is_primary), departments, designations, branches }
  }, [company?.id])
  const byId = new Map((data?.employees ?? []).map((e) => [e.id, e]))
  const post = (employeeId: string) => data?.posts.find((p) => p.employee_id === employeeId)
  const name = (rows: Row[] | undefined, id?: string | null) => (id ? rows?.find((r) => r.id === id)?.name ?? '—' : '—')
  return {
    data, error, reload,
    me: data ? data.employees.find((e) => e.user_id === userId && e.status !== 'exited') ?? null : undefined,
    employee: (id?: string | null) => (id ? byId.get(id) : undefined),
    who: (id?: string | null) => (id ? person(byId.get(id)) : '—'),
    post,
    department: (employeeId: string) => name(data?.departments, post(employeeId)?.department_id),
    designation: (employeeId: string) => name(data?.designations, post(employeeId)?.designation_id),
    manager: (employeeId: string) => { const m = post(employeeId)?.reporting_manager_id; return m ? person(byId.get(m)) : '—' },
    departmentName: (id?: string | null) => name(data?.departments, id),
  }
}

/** The signed-in person's employee record in this company: null when the login is not linked, undefined while loading. */
export function useMe() {
  const { company, userId } = useSession()
  const { data } = useLoad(async () => (await list('employees', { company_id: company!.id, user_id: userId }))[0] ?? null, [company?.id, userId])
  return data
}

export type DecisionKind = 'leave' | 'correction' | 'overtime' | 'shift' | 'manpower'

/**
 * Status of a request and the buttons the user may press: approve or reject (approvers), cancel (the requester).
 * Someone who sees a request without the read permission is its employee's manager, so they are shown the buttons too;
 * the database makes the final decision either way.
 */
export function DecisionPanel({ kind, record, reload, approve, read, mine }: {
  kind: DecisionKind; record: Row; reload: () => Promise<void>; approve: string; read: string; mine: boolean
}) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const [comment, setComment] = useState('')
  const s = record.status as string
  const decide = (decision: 'approved' | 'rejected' | 'cancelled') => async () => {
    if (decision === 'cancelled' && !window.confirm('Cancel this request?')) return
    if (await run(() => rpc('p2_g_decide', { p_kind: kind, p_id: record.id, p_decision: decision, p_comment: comment }), `Request ${decision}.`)) { setComment(''); await reload() }
  }
  const approver = !mine && (can(approve) || !can(read))
  const cancellable = s === 'submitted' || (kind === 'leave' && s === 'approved' && record.from_date > new Date().toISOString().slice(0, 10))
  return (
    <Panel title={<span className="flex items-center gap-2">Approval <Status value={s} /></span>}>
      {record.decided_at ? <p className="mb-2 text-sm text-silver-600">{label(s)} on {formatWhen(record.decided_at)}{record.decision_comment ? ` · ${record.decision_comment}` : ''}</p> : null}
      {s === 'submitted' && approver ? (
        <div className="flex flex-col gap-2">
          <Textarea rows={2} placeholder="Comment (needed when rejecting)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} icon={<X className="h-4 w-4" />} onClick={() => void decide('rejected')()}>Reject</Button>
            <Button loading={busy} icon={<Check className="h-4 w-4" />} onClick={() => void decide('approved')()}>Approve</Button>
          </div>
        </div>
      ) : s === 'submitted' ? <p className="text-sm text-silver-600">Waiting for approval by the reporting manager or HR.</p> : null}
      {mine && cancellable ? <div className="mt-3 flex justify-end"><Button variant="ghost" disabled={busy} icon={<Ban className="h-4 w-4" />} onClick={() => void decide('cancelled')()}>Cancel request</Button></div> : null}
    </Panel>
  )
}

/** A downloadable CSV of what is on screen (opens in Excel). */
export function downloadCsv(name: string, header: string[], rows: Array<Array<string | number | null | undefined>>) {
  const cell = (v: string | number | null | undefined) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const csv = '﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: `${name}.csv` })
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function CsvButton({ onClick }: { onClick: () => void }) {
  return <Button variant="outline" size="sm" icon={<Download className="h-4 w-4" />} onClick={onClick}>Export</Button>
}

/** A small figure card for HR dashboards. */
export function Figure({ label: title, value, hint, tone = 'navy', to }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'navy' | 'green' | 'orange' | 'red' | 'blue'; to?: string }) {
  const colour = { navy: 'text-navy-900', green: 'text-emerald-700', orange: 'text-amber-700', red: 'text-rose-700', blue: 'text-sky-700' }[tone]
  const body = (
    <>
      <span className="text-[12.5px] font-semibold text-silver-600">{title}</span>
      <span className={`text-[28px] leading-tight font-extrabold ${colour}`}>{value}</span>
      {hint ? <span className="text-xs text-silver-600">{hint}</span> : null}
    </>
  )
  const cls = 'flex min-h-[96px] flex-col justify-between gap-1 rounded-xl bg-surface p-4 shadow-card ring-1 ring-silver-200'
  return to ? <Link to={to} className={`${cls} hover:shadow-lift`}>{body}</Link> : <div className={cls}>{body}</div>
}

/** Shows a message instead of the page when the login is not linked to an employee. */
export function NeedsEmployee({ me, children }: { me: Row | null | undefined; children: (me: Row) => ReactNode }) {
  if (me === undefined) return <Loading />
  if (!me) return <Panel><p className="text-sm text-silver-600">Your login is not linked to an employee record in this company. Ask HR or an administrator to link it.</p></Panel>
  return <>{children(me)}</>
}

/** The approval panel for a request an employee makes about themself (leave, correction, overtime, shift change). */
export function SelfRequestDecision({ kind, record, reload, approve, read }: { kind: DecisionKind; record: Row; reload: () => Promise<void>; approve: string; read: string }) {
  const me = useMe()
  if (me === undefined) return <Loading />
  return <DecisionPanel kind={kind} record={record} reload={reload} approve={approve} read={read} mine={Boolean(me && record.employee_id && me.id === record.employee_id)} />
}

/** An employee choice that may be left empty: the database then fills in the signed-in person's own record. */
export const selfField = (key = 'employee_id', labelText = 'Employee (leave empty for yourself)'): FieldDef =>
  ({ ...employeeField(key, labelText), nullable: true, readOnlyOnEdit: true })
