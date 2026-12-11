/**
 * G8 payroll coordination: salary structures and the monthly payroll inputs (attendance, leave, overtime, adjustments),
 * checked and approved here and handed to Finance (E). Accounting entries and payment stay with Finance; this is not a second payroll ledger.
 */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Banknote, Calculator, Printer, Send, Wallet } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { Sorted, SortHead, Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { insert, list, rpc, update, type Row } from '@/erp/db'
import { ResourcePage, type ChildDef, type ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { BackLink, formatDay, formatWhen, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'
import { CsvButton, downloadCsv, employeeField, HR_GROUP, money, monthLabel, monthStart, num, opts, person, text, usePeople } from './kit'

/* ------------------------------------------------------------------ salary structures */

const COMPONENTS: ChildDef = {
  title: 'Salary components', table: 'p2_g_19_salary_components', parentKey: 'structure_id', from: (s) => ({ company_id: s.company_id }), order: 'seq',
  fields: [text('name', 'Component', { required: true }), { key: 'kind', label: 'Kind', type: 'select', required: true, options: opts('earning', 'deduction') },
    { key: 'calc', label: 'Worked out as', type: 'select', required: true, options: [['fixed', 'Fixed amount'], ['percent_of_basic', '% of basic']] }, text('value', 'Amount or %', { type: 'number', required: true }), text('seq', 'Order', { type: 'number' })],
}

function StructureSummary({ record }: { record: Row; reload: () => Promise<void> }) {
  const { data } = useLoad(() => list('p2_g_19_salary_components', { structure_id: record.id }, 'seq'), [record.id, record.row_version])
  if (!data) return <Loading />
  const amount = (c: Row) => (c.calc === 'fixed' ? Number(c.value) : (Number(record.basic) * Number(c.value)) / 100)
  const earnings = Number(record.basic) + data.filter((c) => c.kind === 'earning').reduce((s, c) => s + amount(c), 0)
  const deductions = data.filter((c) => c.kind === 'deduction').reduce((s, c) => s + amount(c), 0)
  return (
    <Panel title="Monthly salary (full month)">
      <div className="grid gap-3 text-sm sm:grid-cols-3">
        <div><span className="text-silver-600">Gross</span><p className="text-lg font-bold text-navy-900">{money(earnings)}</p></div>
        <div><span className="text-silver-600">Fixed deductions</span><p className="text-lg font-bold text-rose-700">{money(deductions)}</p></div>
        <div><span className="text-silver-600">Net</span><p className="text-lg font-bold text-emerald-700">{money(earnings - deductions)}</p></div>
      </div>
      <p className="mt-2 text-xs text-silver-600">Statutory amounts (PF, ESI, professional tax, TDS) are worked out and booked by Finance; add them here as fixed deductions only if Finance asks for them in the inputs.</p>
    </Panel>
  )
}

export const STRUCTURES: ResourceDef = {
  key: 'hr-salary', table: 'p2_g_18_salary_structures', title: 'Salary structures', singular: 'Salary structure', icon: Wallet, group: HR_GROUP, companyOwned: true, order: 'effective_from',
  view: 'hr.payroll.read', create: 'hr.payroll.manage', edit: 'hr.payroll.manage', title_of: (r) => `Salary from ${formatDay(r.effective_from)}`,
  columns: [{ key: 'employee_id', label: 'Employee', render: (r, n) => n('employee_id', r.employee_id) }, { key: 'effective_from', label: 'From', render: (r) => formatDay(r.effective_from) },
    { key: 'effective_to', label: 'Until', render: (r) => (r.effective_to ? formatDay(r.effective_to) : 'Current') }, { key: 'basic', label: 'Basic', render: (r) => money(r.basic), sortValue: (r) => Number(r.basic) },
    { key: 'payment_mode', label: 'Paid by', render: (r) => r.payment_mode }],
  fields: [{ ...employeeField('employee_id', 'Employee', { required: true }), readOnlyOnEdit: true }, { ...text('effective_from', 'Effective from', { type: 'date', required: true }), readOnlyOnEdit: true }, text('effective_to', 'Effective until', { type: 'date' }),
    text('basic', 'Basic (per month)', { type: 'number', required: true }), { key: 'payment_mode', label: 'Paid by', type: 'select', required: true, options: opts('bank', 'cash', 'cheque') },
    text('bank_name', 'Bank'), text('bank_account', 'Account number'), text('ifsc', 'IFSC'), text('pan', 'PAN'), text('uan', 'UAN (PF)'), text('esic_no', 'ESIC number'), text('note', 'Note', { type: 'textarea', full: true })],
  defaults: { payment_mode: 'bank', effective_from: monthStart() },
  children: [COMPONENTS],
  extra: StructureSummary,
}
export const SalaryStructuresPage = () => <ResourcePage key="hr-salary" def={STRUCTURES} />

/* ------------------------------------------------------------------ payslip */

/** Opens a printable payslip built from a payroll line (the employee sees their own once the run is approved). */
export function printPayslip(line: Row, employee: Row | undefined, companyName: string, month: string) {
  const w = window.open('', '_blank', 'width=720,height=900')
  if (!w) return
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  const row = (k: string, v: string) => `<tr><td>${esc(k)}</td><td style="text-align:right">${esc(v)}</td></tr>`
  w.document.write(`<!doctype html><html><head><title>Payslip ${esc(monthLabel(month))}</title><style>body{font:14px system-ui,sans-serif;margin:32px;color:#0f172a}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}td{padding:6px 8px;border-bottom:1px solid #e2e8f0}.net td{font-weight:700;font-size:16px;border-top:2px solid #0f172a}small{color:#64748b}</style></head><body>
    <h1>${esc(companyName)}</h1><p>Payslip for <b>${esc(monthLabel(month))}</b></p>
    <p>${esc(person(employee))} · ${esc(employee?.code)}</p>
    <table>${row('Days in month', num(line.days_in_month))}${row('Payable days', num(line.payable_days))}${row('Paid leave days', num(line.paid_leave_days))}${row('Unpaid leave days', num(line.unpaid_leave_days))}${row('Absent days', num(line.absent_days))}${row('Overtime hours', num(line.ot_hours))}</table>
    <table>${row('Gross for the month (full)', money(line.fixed_gross))}${row('Earned gross', money(line.earned_gross))}${row('Overtime', money(line.ot_amount))}${row('Other additions', money(line.other_additions))}${row('Deductions', `− ${money(line.deductions)}`)}${row('Other deductions', `− ${money(line.other_deductions)}`)}<tr class="net"><td>Net pay</td><td style="text-align:right">${esc(money(line.net_pay))}</td></tr></table>
    ${line.adjustment_note ? `<p><small>${esc(line.adjustment_note)}</small></p>` : ''}
    <p><small>Payroll inputs from HR. Statutory deductions and payment are handled by Finance and may change the amount paid.</small></p>
    <script>window.print()</script></body></html>`)
  w.document.close()
}

/* ------------------------------------------------------------------ payroll runs */

function RunDetail({ run, reload }: { run: Row; reload: () => Promise<void> }) {
  const { can, company, userId } = useSession()
  const people = usePeople()
  const { run: act, busy } = useAction()
  const [comment, setComment] = useState('')
  const [edits, setEdits] = useState<Record<string, Row>>({})
  const { data: lines, error, reload: reloadLines } = useLoad(() => list('p2_g_21_payroll_lines', { run_id: run.id }), [run.id, run.row_version])
  if (!lines || !people.data) return <Loading error={error ?? people.error} />
  const manage = can('hr.payroll.manage')
  const approve = can('hr.payroll.approve')
  const draft = run.status === 'draft'
  const self = userId === run.prepared_by || userId === run.submitted_by
  const step = (status: string, done: string) => () => void act(async () => { await rpc('p2_g_payroll_set', { p_run: run.id, p_status: status, p_comment: comment }); setComment(''); await reload() }, done)
  const prepare = () => void act(async () => {
    if (lines.length && !window.confirm('Prepare again? Lines are rebuilt from attendance, leave and overtime, and adjustments typed here are cleared.')) return
    const n = await rpc<number>('p2_g_payroll_prepare', { p_run: run.id }); setEdits({}); await reload(); await reloadLines(); return n
  }, 'Inputs prepared from attendance, leave and overtime.')
  const saveLine = (l: Row) => void act(async () => {
    const e = edits[l.id]
    await update('p2_g_21_payroll_lines', { id: l.id }, { other_additions: Number(e.other_additions ?? l.other_additions) || 0, other_deductions: Number(e.other_deductions ?? l.other_deductions) || 0, adjustment_note: e.adjustment_note ?? l.adjustment_note }, l.row_version)
    setEdits(({ [l.id]: _, ...rest }) => rest); await reloadLines()
  }, 'Line saved.')
  const total = (k: string) => lines.reduce((s, l) => s + Number(l[k]), 0)
  const exportCsv = () => downloadCsv(`payroll-${String(run.month).slice(0, 7)}`,
    ['Code', 'Employee', 'Department', 'Days', 'Payable days', 'Present', 'Half days', 'Paid leave', 'Unpaid leave', 'Absent', 'Unmarked', 'OT hours', 'Gross (full)', 'Earned gross', 'OT amount', 'Deductions', 'Other additions', 'Other deductions', 'Net pay', 'Note'],
    lines.map((l) => [people.employee(l.employee_id)?.code, people.who(l.employee_id), people.department(l.employee_id), l.days_in_month, l.payable_days, l.present_days, l.half_days, l.paid_leave_days, l.unpaid_leave_days, l.absent_days, l.unmarked_days, l.ot_hours, l.fixed_gross, l.earned_gross, l.ot_amount, l.deductions, l.other_additions, l.other_deductions, l.net_pay, l.adjustment_note]))
  const cols = ['Payable', 'Paid / unpaid leave', 'Absent', 'Unmarked', 'OT h', 'Earned gross', 'OT', 'Deductions', 'Other +', 'Other −', 'Net', 'Note']
  return (
    <>
      <PageHeader title={`Payroll inputs · ${monthLabel(run.month)}`} eyebrow={HR_GROUP} icon={<Calculator className="h-5 w-5" />} actions={<CsvButton onClick={exportCsv} />} />
      <Panel title={<span className="flex items-center gap-2">Status <Status value={run.status} /></span>}>
        <div className="grid gap-1 text-sm text-silver-600 sm:grid-cols-2">
          <span>Prepared: {run.prepared_at ? formatWhen(run.prepared_at) : '—'}</span><span>Submitted: {run.submitted_at ? formatWhen(run.submitted_at) : '—'}</span>
          <span>Decided: {run.decided_at ? `${formatWhen(run.decided_at)}${run.decision_comment ? ` · ${run.decision_comment}` : ''}` : '—'}</span><span>Sent to Finance: {run.sent_at ? formatWhen(run.sent_at) : '—'}</span>
        </div>
        {run.status === 'submitted' && approve && !self ? <Textarea rows={2} className="mt-2" placeholder="Comment (needed when rejecting)" value={comment} onChange={(e) => setComment(e.target.value)} /> : null}
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {draft && manage ? <Button variant="outline" loading={busy} icon={<Calculator className="h-4 w-4" />} onClick={prepare}>{lines.length ? 'Prepare again' : 'Prepare inputs'}</Button> : null}
          {draft && manage && lines.length ? <Button loading={busy} onClick={step('submitted', 'Submitted for approval.')}>Submit for approval</Button> : null}
          {run.status === 'submitted' && approve && !self ? <><Button variant="outline" disabled={busy} onClick={step('rejected', 'Sent back to draft.')}>Reject</Button><Button loading={busy} onClick={step('approved', 'Payroll inputs approved.')}>Approve</Button></> : null}
          {run.status === 'submitted' && self ? <span className="text-sm text-silver-600">Waiting for another approver.</span> : null}
          {run.status === 'approved' && (manage || approve) ? <Button loading={busy} icon={<Send className="h-4 w-4" />} onClick={step('sent_to_finance', 'Marked as sent to Finance.')}>Send to Finance</Button> : null}
        </div>
        <p className="mt-2 text-xs text-silver-600">Unmarked days are paid; mark them absent in the register to deduct. Gross is prorated by payable days; overtime is the basic per hour (8-hour day) × hours × rate. After approval, export the inputs for Finance; employees see their payslip under My HR.</p>
      </Panel>
      <div className="grid gap-3 sm:grid-cols-4">
        {[['Employees', String(lines.length)], ['Earned gross', money(total('earned_gross'))], ['Overtime', money(total('ot_amount'))], ['Net pay', money(total('net_pay'))]].map(([k, v]) => <div key={k} className="rounded-xl bg-surface p-3 ring-1 ring-silver-200"><span className="text-xs text-silver-600">{k}</span><p className="text-lg font-bold text-navy-900">{v}</p></div>)}
      </div>
      <Sorted rows={lines} values={{ name: (l) => people.who(l.employee_id), net: (l) => Number(l.net_pay), payable: (l) => Number(l.payable_days) }}>
        {(rows, sort, onSort) => (
          <TableShell><Table>
            <SortHead sort={sort} onSort={onSort} columns={[{ key: 'name', label: 'Employee' }, ...cols.map((c) => ({ key: c === 'Net' ? 'net' : c === 'Payable' ? 'payable' : undefined, label: c, align: c === 'Note' ? ('left' as const) : ('right' as const) })), { label: '' }]} />
            <TBody>
              {rows.map((l) => {
                const e = edits[l.id]
                const editable = draft && manage
                return (
                  <TR key={l.id}>
                    <Td className="font-semibold whitespace-nowrap text-navy-900">{people.who(l.employee_id)} <span className="text-xs font-normal text-silver-600">{people.employee(l.employee_id)?.code}</span></Td>
                    <Td align="right">{num(l.payable_days)}/{l.days_in_month}</Td><Td align="right">{num(l.paid_leave_days)} / {num(l.unpaid_leave_days)}</Td><Td align="right">{num(l.absent_days)}</Td>
                    <Td align="right" className={Number(l.unmarked_days) ? 'text-amber-700' : ''}>{num(l.unmarked_days)}</Td><Td align="right">{num(l.ot_hours)}</Td>
                    <Td align="right">{money(l.earned_gross)}</Td><Td align="right">{money(l.ot_amount)}</Td><Td align="right">{money(l.deductions)}</Td>
                    <Td align="right">{editable ? <Input type="number" className="w-24 text-right" aria-label="Other additions" value={e?.other_additions ?? l.other_additions} onChange={(ev) => setEdits({ ...edits, [l.id]: { ...e, other_additions: ev.target.value } })} /> : money(l.other_additions)}</Td>
                    <Td align="right">{editable ? <Input type="number" className="w-24 text-right" aria-label="Other deductions" value={e?.other_deductions ?? l.other_deductions} onChange={(ev) => setEdits({ ...edits, [l.id]: { ...e, other_deductions: ev.target.value } })} /> : money(l.other_deductions)}</Td>
                    <Td align="right" className="font-bold">{money(l.net_pay)}</Td>
                    <Td>{editable ? <Input className="w-40" aria-label="Note" value={e?.adjustment_note ?? l.adjustment_note} onChange={(ev) => setEdits({ ...edits, [l.id]: { ...e, adjustment_note: ev.target.value } })} /> : l.adjustment_note || '—'}</Td>
                    <Td>{e ? <Button size="xs" loading={busy} onClick={() => saveLine(l)}>Save</Button> : run.status !== 'draft' ? <Button size="xs" variant="ghost" icon={<Printer className="h-3.5 w-3.5" />} onClick={() => printPayslip(l, people.employee(l.employee_id), company!.name, run.month)}>Payslip</Button> : null}</Td>
                  </TR>
                )
              })}
              {rows.length === 0 ? <tr><td colSpan={cols.length + 2} className="px-4 py-10 text-center text-sm text-silver-600">No lines yet. Prepare the inputs; only employees with a salary structure in force are included.</td></tr> : null}
            </TBody>
          </Table></TableShell>
        )}
      </Sorted>
    </>
  )
}

export function PayrollRunsPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const [params, setParams] = useSearchParams()
  const [month, setMonth] = useState(monthStart().slice(0, 7))
  const { data, error, reload } = useLoad(() => list('p2_g_20_payroll_runs', { company_id: company!.id }, 'month'), [company?.id])
  if (!data) return <Loading error={error} />
  const id = params.get('id')
  const current = id ? data.find((r) => r.id === id) : undefined
  if (current) return <><BackLink onClick={() => setParams({}, { replace: true })}>All payroll months</BackLink><RunDetail key={`${current.id}:${current.row_version}`} run={current} reload={reload} /></>
  const create = () => void run(async () => {
    const saved = await insert('p2_g_20_payroll_runs', { company_id: company!.id, month: `${month}-01` })
    await reload(); setParams({ id: saved.id })
  }, 'Payroll month started.')
  const rows = [...data].reverse()
  return (
    <>
      <PageHeader title="Payroll inputs" eyebrow={HR_GROUP} icon={<Banknote className="h-5 w-5" />} />
      {can('hr.payroll.manage') ? (
        <Panel title="Start a month">
          <div className="flex flex-wrap gap-2"><Input type="month" className="w-44" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" /><Button loading={busy} disabled={data.some((r) => String(r.month).startsWith(month))} onClick={create}>Start {monthLabel(`${month}-01`)}</Button></div>
        </Panel>
      ) : null}
      <TableShell><Table>
        <SortHead sort={null} onSort={() => undefined} columns={[{ label: 'Month' }, { label: 'Status' }, { label: 'Prepared' }, { label: 'Decided' }, { label: 'Sent to Finance' }]} />
        <TBody>
          {rows.map((r) => <TR key={r.id} onClick={() => setParams({ id: r.id })}><Td className="font-semibold text-navy-900">{monthLabel(r.month)}</Td><Td><Status value={r.status} /></Td><Td>{r.prepared_at ? formatWhen(r.prepared_at) : '—'}</Td><Td>{r.decided_at ? formatWhen(r.decided_at) : '—'}</Td><Td>{r.sent_at ? formatWhen(r.sent_at) : '—'}</Td></TR>)}
          {rows.length === 0 ? <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-silver-600">No payroll month yet.</td></tr> : null}
        </TBody>
      </Table></TableShell>
    </>
  )
}

