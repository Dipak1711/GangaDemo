/** C6 screens: quality inspections (stages, results, final approval) and rejections with corrective actions. */
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BadgeCheck, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select, Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { Table, TableShell, TBody, Td, Th, THead, TR } from '@/components/ui/Table'
import { list, rpc, update, type Row } from '@/erp/db'
import { ChildList, useRefOptions, type ChildDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { BackLink, Fields, formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const qtyText = (n: number) => Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 })
const person = (e: Row) => [e.first_name, e.last_name].filter(Boolean).join(' ')
const actionFields: FieldDef[] = [
  text('cause', 'Cause', { type: 'textarea', full: true }), text('action', 'Corrective action', { type: 'textarea', full: true }),
  { key: 'action_owner', label: 'Action owner', ref: { table: 'employees', companyOnly: true, label: person } }, text('action_due', 'Due', { type: 'date' }),
  { key: 'action_status', label: 'Action status', type: 'select', required: true, options: [['open', 'Open'], ['done', 'Done']] },
]

function NewInspection({ onOpened, onCancel }: { onOpened: (id: string) => void; onCancel: () => void }) {
  const { company } = useSession()
  const { run, busy } = useAction()
  const [form, setForm] = useState({ order: '', stage: 'in_process', card: '' })
  const { data } = useLoad(async () => {
    const [orders, cards, items] = await Promise.all([list('prod_orders', { company_id: company!.id, status: 'in_progress' }, 'code'), list('prod_job_cards', { company_id: company!.id }, 'seq'), list('items')])
    return { orders, cards, items }
  }, [company?.id])
  if (!data) return <Loading />
  const cards = data.cards.filter((c) => c.order_id === form.order && c.kind === 'normal' && c.status !== 'cancelled')
  const open = async () => { let id = ''; const ok = await run(async () => { id = await rpc<string>('prod_inspection_open', { p_order: form.order, p_stage: form.stage, p_job_card: form.stage === 'in_process' ? form.card : null }) }, 'Inspection started.'); if (ok) onOpened(id) }
  return (
    <Panel title="New inspection">
      <div className="flex flex-wrap items-end gap-2">
        <Select className="w-72" value={form.order} onChange={(e) => setForm({ ...form, order: e.target.value, card: '' })} aria-label="Production order"><option value="">Production order…</option>{data.orders.map((o) => <option key={o.id} value={o.id}>{o.code} · {data.items.find((i) => i.id === o.item_id)?.name}</option>)}</Select>
        <Select className="w-40" value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })} aria-label="Stage"><option value="in_process">In-process</option><option value="final">Final</option></Select>
        {form.stage === 'in_process' ? <Select className="w-56" value={form.card} onChange={(e) => setForm({ ...form, card: e.target.value })} aria-label="Operation"><option value="">Operation…</option>{cards.map((c) => <option key={c.id} value={c.id}>{c.seq} · {c.operation}</option>)}</Select> : null}
        <Button loading={busy} disabled={!form.order || (form.stage === 'in_process' && !form.card)} onClick={() => void open()}>Start</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
      {data.orders.length === 0 ? <p className="mt-2 text-sm text-silver-600">Inspections are recorded for orders in progress, and none is.</p> : null}
    </Panel>
  )
}

function InspectionDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(async () => {
    const insp = (await list('prod_inspections', { id }))[0]
    if (!insp) throw new Error('This inspection was not found, or you are not allowed to see it.')
    const [order, items] = await Promise.all([list('prod_orders', { id: insp.order_id }), list('items')])
    return { insp, order: order[0], item: items.find((i) => i.id === order[0]?.item_id) }
  }, [id])
  const [counts, setCounts] = useState({ accepted: '', rejected: '0', notes: '' })
  const [comment, setComment] = useState('')
  if (!data) return <Loading error={error} />
  const { insp, order, item } = data
  const manage = can('quality.manage')
  const open = insp.status === 'open'
  const results: ChildDef = { title: 'Results by parameter', table: 'prod_inspection_results', parentKey: 'inspection_id', from: (p) => ({ company_id: p.company_id }), order: 'created_at',
    fields: [text('parameter', 'Parameter', { required: true }), text('expected', 'Expected'), text('measured', 'Measured'), { key: 'passed', label: 'Passed', type: 'checkbox' }, text('note', 'Note')] }
  const rejections: ChildDef = { title: 'Rejections', table: 'prod_rejections', parentKey: 'inspection_id', from: (p) => ({ company_id: p.company_id }), order: 'created_at',
    fields: [text('qty', 'Quantity', { type: 'number', required: true }), text('reason', 'Reason', { required: true }), { key: 'disposition', label: 'What happens', type: 'select', required: true, options: [['rework', 'Rework'], ['scrap', 'Scrap'], ['accept_with_deviation', 'Accept with deviation']] }, ...actionFields.slice(0, 4)] }
  const finish = async (work: () => Promise<unknown>, msg: string) => { if (await run(work, msg)) await reload() }
  return (
    <>
      <BackLink onClick={onBack}>All inspections</BackLink>
      <PageHeader title={`${insp.code} · ${label(insp.stage)} inspection`} eyebrow="Quality Control" icon={<BadgeCheck className="h-5 w-5" />} />
      <Panel title={<span className="flex items-center gap-2">Inspection <Status value={insp.status} /> {insp.result ? <Status value={insp.result === 'pass' ? 'approved' : 'rejected'} /> : null}</span>}>
        <p className="text-sm text-navy-800">Order <Link className="font-semibold text-sapphire-700 hover:underline" to={`/production/orders?id=${order?.id}`}>{order?.code}</Link> · {item?.name} · presented {qtyText(insp.qty_checked)}</p>
        {insp.inspected_at ? <p className="mt-1 text-sm text-silver-600">Inspected {formatWhen(insp.inspected_at)} · accepted {qtyText(insp.qty_accepted)} · rejected {qtyText(insp.qty_rejected)}{insp.notes ? ` · ${insp.notes}` : ''}</p> : null}
        {insp.approved_at ? <p className="mt-1 text-sm text-emerald-700">Final quality approved {formatWhen(insp.approved_at)}{insp.approval_comment ? ` · ${insp.approval_comment}` : ''}</p> : null}
      </Panel>
      <ChildList def={results} parent={insp} editable={open && manage} />
      <ChildList def={rejections} parent={insp} editable={open && manage} />
      {open && manage ? (
        <Panel title="Record the result">
          <div className="flex flex-wrap items-end gap-2">
            <Input className="w-32" type="number" min="0" step="any" placeholder="Accepted" value={counts.accepted} onChange={(e) => setCounts({ ...counts, accepted: e.target.value })} aria-label="Accepted quantity" />
            <Input className="w-32" type="number" min="0" step="any" placeholder="Rejected" value={counts.rejected} onChange={(e) => setCounts({ ...counts, rejected: e.target.value })} aria-label="Rejected quantity" />
            <Input className="min-w-64 flex-1" placeholder="Notes" value={counts.notes} onChange={(e) => setCounts({ ...counts, notes: e.target.value })} aria-label="Notes" />
            <Button loading={busy} onClick={() => void finish(() => rpc('prod_inspection_complete', { p_id: insp.id, p_accepted: Number(counts.accepted || 0), p_rejected: Number(counts.rejected || 0), p_notes: counts.notes }), 'Inspection recorded.')}>Complete inspection</Button>
          </div>
          <p className="mt-2 text-xs text-silver-600">The rejections listed above must add up to the rejected quantity. Rejected units chosen for rework become rework job cards.</p>
        </Panel>
      ) : null}
      {insp.stage === 'final' && insp.status === 'completed' && manage ? (
        <Panel title="Final quality approval">
          <div className="flex flex-col gap-2">
            <Textarea rows={2} placeholder="Comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
            <div className="flex justify-end"><Button loading={busy} onClick={() => void finish(() => rpc('prod_inspection_approve', { p_id: insp.id, p_comment: comment }), 'Final quality approved.')}>Approve for completion</Button></div>
            <p className="text-xs text-silver-600">Someone other than the inspector approves, and only after any rework is finished. The order cannot be completed without it.</p>
          </div>
        </Panel>
      ) : null}
    </>
  )
}

export function InspectionsPage() {
  const { company, can } = useSession()
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState(false)
  const { data, error } = useLoad(async () => {
    const [insp, orders] = await Promise.all([list('prod_inspections', { company_id: company!.id }, '-created_at'), list('prod_orders', { company_id: company!.id })])
    return { insp, orders }
  }, [company?.id, params.get('id')])
  const id = params.get('id')
  if (id) return <InspectionDetail id={id} onBack={() => setParams({}, { replace: true })} />
  if (!data) return <Loading error={error} />
  return (
    <>
      <PageHeader title="Inspections" eyebrow="Engineering & Production" icon={<BadgeCheck className="h-5 w-5" />} actions={can('quality.manage') && !adding ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>New inspection</Button> : null} />
      {adding ? <NewInspection onCancel={() => setAdding(false)} onOpened={(newId) => { setAdding(false); setParams({ id: newId }) }} /> : null}
      <TableShell><Table>
        <THead><tr>{['Inspection', 'Order', 'Stage', 'Presented', 'Accepted', 'Rejected', 'Result', 'Status'].map((h) => <Th key={h}>{h}</Th>)}</tr></THead>
        <TBody>
          {data.insp.map((i) => (
            <TR key={i.id} onClick={() => setParams({ id: i.id })}>
              <Td><button type="button" className="font-semibold text-navy-900 hover:underline">{i.code}</button></Td>
              <Td>{data.orders.find((o) => o.id === i.order_id)?.code}</Td><Td>{label(i.stage)}</Td><Td>{qtyText(i.qty_checked)}</Td><Td>{i.status === 'open' ? '—' : qtyText(i.qty_accepted)}</Td><Td>{i.status === 'open' ? '—' : qtyText(i.qty_rejected)}</Td>
              <Td>{i.result ? <Status value={i.result === 'pass' ? 'approved' : 'rejected'} /> : '—'}</Td><Td><Status value={i.status} /></Td>
            </TR>
          ))}
          {data.insp.length === 0 ? <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-silver-600">No inspections.</td></tr> : null}
        </TBody>
      </Table></TableShell>
    </>
  )
}

/* ------------------------------------------------------------------ rejections and corrective actions */

export function RejectionsPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const [editing, setEditing] = useState<Row | null>(null)
  const options = useRefOptions(actionFields, company?.id)
  const { data, error, reload } = useLoad(async () => {
    const [rej, insp, cards] = await Promise.all([list('prod_rejections', { company_id: company!.id }, '-created_at'), list('prod_inspections', { company_id: company!.id }), list('prod_job_cards', { company_id: company!.id })])
    return { rej, insp, cards }
  }, [company?.id])
  if (!data) return <Loading error={error} />
  const save = async () => {
    if (!editing) return
    const v = { cause: editing.cause ?? '', action: editing.action ?? '', action_owner: editing.action_owner || null, action_due: editing.action_due || null, action_status: editing.action_status }
    if (await run(() => update('prod_rejections', { id: editing.id }, v, editing.row_version), 'Saved.')) { setEditing(null); await reload() }
  }
  const owner = (id: string | null) => options.action_owner?.find(([v]) => v === id)?.[1] ?? '—'
  return (
    <>
      <PageHeader title="Rejections & Rework" eyebrow="Engineering & Production" />
      {editing ? (
        <Panel title="Corrective action">
          <Fields fields={actionFields} draft={editing} onChange={setEditing} options={options} />
          <div className="mt-3 flex justify-end gap-2"><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button loading={busy} onClick={() => void save()}>Save</Button></div>
        </Panel>
      ) : null}
      <TableShell><Table>
        <THead><tr>{['Inspection', 'Quantity', 'Reason', 'What happened', 'Rework', 'Cause', 'Corrective action', 'Owner', 'Due', 'Action'].map((h) => <Th key={h}>{h}</Th>)}</tr></THead>
        <TBody>
          {data.rej.map((r) => {
            const insp = data.insp.find((i) => i.id === r.inspection_id)
            const card = data.cards.find((c) => c.id === r.rework_job_card_id)
            return (
              <TR key={r.id} onClick={can('quality.manage') ? () => setEditing(r) : undefined}>
                <Td><Link className="font-semibold text-sapphire-700 hover:underline" to={`/production/inspections?id=${r.inspection_id}`} onClick={(e) => e.stopPropagation()}>{insp?.code}</Link></Td>
                <Td>{qtyText(r.qty)}</Td><Td>{r.reason}</Td><Td>{label(r.disposition)}</Td><Td>{card ? <Status value={card.status} /> : '—'}</Td>
                <Td>{r.cause || '—'}</Td><Td>{r.action || '—'}</Td><Td>{owner(r.action_owner)}</Td><Td>{formatDay(r.action_due)}</Td><Td><Status value={r.action_status === 'done' ? 'completed' : 'open'} /></Td>
              </TR>
            )
          })}
          {data.rej.length === 0 ? <tr><td colSpan={10} className="px-4 py-10 text-center text-sm text-silver-600">No rejections.</td></tr> : null}
        </TBody>
      </Table></TableShell>
    </>
  )
}
