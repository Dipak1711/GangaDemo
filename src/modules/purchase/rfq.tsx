/** RFQs, vendor quotations, comparison and vendor selection. Prices here are confidential (purchase.rfq.read). */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Scale } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { insert, list, remove, rpc, update, type Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { ActionRow, money, PurchaseTimeline, qty, StatusPanel, useLookups, type ActionDef } from './shared'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const num = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v))

function QuotationCard({ q, lines, rfq, reload }: { q: Row; lines: Row[]; rfq: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const lookups = useLookups()
  const editable = can('purchase.rfq.manage') && rfq.status === 'sent' && ['invited', 'received'].includes(q.status)
  const prices = useLoad(() => list('vendor_quotation_lines', { quotation_id: q.id }), [q.id, q.row_version, q.status])
  const [head, setHead] = useState<Row>(q)
  const [grid, setGrid] = useState<Record<string, Row>>({})
  const priced = (lineId: string): Row => grid[lineId] ?? prices.data?.find((p) => p.rfq_line_id === lineId) ?? {}
  const edit = (lineId: string, patch: Row) => setGrid({ ...grid, [lineId]: { ...priced(lineId), ...patch } })
  const save = () => void run(async () => {
    await update('vendor_quotations', { id: q.id }, { quote_no: head.quote_no ?? '', quote_date: head.quote_date || null, valid_until: head.valid_until || null, currency_id: head.currency_id || null, exchange_rate: Number(head.exchange_rate || 1), delivery_days: num(head.delivery_days), payment_terms: head.payment_terms ?? '', delivery_terms: head.delivery_terms ?? '', notes: head.notes ?? '' }, q.row_version)
    for (const [lineId, p] of Object.entries(grid)) {
      const values = { qty_offered: num(p.qty_offered), unit_price: Number(p.unit_price ?? 0), discount_percent: Number(p.discount_percent ?? 0), tax_percent: Number(p.tax_percent ?? 0), lead_time_days: num(p.lead_time_days), remarks: p.remarks ?? '' }
      if (p.id) await update('vendor_quotation_lines', { id: p.id }, values, p.row_version)
      else if (p.unit_price !== undefined && p.unit_price !== '') await insert('vendor_quotation_lines', { ...values, company_id: q.company_id, quotation_id: q.id, rfq_line_id: lineId })
    }
    setGrid({}); await reload()
  }, 'Quotation saved.')
  const actions: ActionDef[] = editable ? [
    { text: 'Mark received', fn: 'pur_quote_set_status', args: { p_id: q.id, p_status: 'received', p_note: '' }, done: 'Quotation received.', outline: false },
    { text: 'Vendor declined', fn: 'pur_quote_set_status', args: (r) => ({ p_id: q.id, p_status: 'declined', p_note: r }), done: 'Marked as declined.', reason: true },
  ] : []
  const cell = 'w-20 rounded border border-silver-300 px-1 py-0.5 text-right text-sm'
  return (
    <div className="rounded-lg border border-silver-200 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-navy-900">{lookups.name('vendor', q.vendor_id)} <span className="font-normal text-silver-600">· {q.code}</span></span>
        <span className="flex items-center gap-2"><Status value={q.status} />{q.status === 'invited' && can('purchase.rfq.manage') && ['draft', 'sent'].includes(rfq.status) ? <Button size="sm" variant="ghost" onClick={() => void run(async () => { await remove('vendor_quotations', { id: q.id }); await reload() }, 'Vendor removed.')}>Remove</Button> : null}</span>
      </div>
      {q.status === 'declined' ? <p className="text-sm text-silver-600">Declined. {q.notes}</p> : rfq.status === 'draft' ? <p className="text-sm text-silver-600">Send the RFQ to start entering quotations.</p> : (
        <>
          <div className="mb-3 grid gap-2 md:grid-cols-4">
            {([['quote_no', 'Vendor quote no.', 'text'], ['quote_date', 'Quote date', 'date'], ['valid_until', 'Valid until', 'date'], ['delivery_days', 'Delivery (days)', 'number'], ['exchange_rate', 'Exchange rate', 'number'], ['payment_terms', 'Payment terms', 'text'], ['delivery_terms', 'Delivery terms', 'text']] as const).map(([k, l, t]) => (
              <label key={k} className="text-xs text-silver-600">{l}<Input type={t} disabled={!editable} value={head[k] ?? ''} onChange={(e) => setHead({ ...head, [k]: e.target.value })} /></label>
            ))}
            <label className="text-xs text-silver-600">Currency<Select disabled={!editable} value={head.currency_id ?? ''} onChange={(e) => setHead({ ...head, currency_id: e.target.value })}><option value="">Choose…</option>{(lookups.data?.currencies ?? []).filter((c) => c.status === 'active').map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</Select></label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Line</th><th className="text-right">Qty asked</th><th className="text-right">Qty offered</th><th className="text-right">Unit price</th><th className="text-right">Disc %</th><th className="text-right">Tax %</th><th className="text-right">Lead days</th></tr></thead>
              <tbody>
                {lines.map((l) => { const p = priced(l.id); return (
                  <tr key={l.id} className="border-t border-silver-200">
                    <td className="py-1">{l.item_id ? lookups.name('item', l.item_id) : l.description}</td><td className="text-right">{qty(l.qty)}</td>
                    {(['qty_offered', 'unit_price', 'discount_percent', 'tax_percent', 'lead_time_days'] as const).map((k) => <td key={k} className="text-right"><input className={cell} type="number" min="0" disabled={!editable} value={p[k] ?? ''} onChange={(e) => edit(l.id, { [k]: e.target.value })} /></td>)}
                  </tr>
                ) })}
              </tbody>
            </table>
          </div>
          {editable ? <div className="mt-3 flex flex-wrap items-center gap-2"><Button size="sm" loading={busy} onClick={save}>Save quotation</Button><ActionRow actions={actions} reload={reload} /></div> : null}
        </>
      )}
    </div>
  )
}

function Comparison({ rfq, quotes, lines, comparison, reload }: { rfq: Row; quotes: Row[]; lines: Row[]; comparison: Row[]; reload: () => Promise<void> }) {
  const { can } = useSession()
  const lookups = useLookups()
  const [pick, setPick] = useState('')
  const [reason, setReason] = useState('')
  const received = quotes.filter((q) => ['received', 'selected'].includes(q.status))
  const prices = useLoad(() => list('vendor_quotation_lines', { company_id: rfq.company_id }, 'created_at', 5000), [rfq.id, quotes.map((q) => q.row_version + q.status).join()])
  if (received.length === 0) return null
  const net = (qId: string, lineId: string) => { const p = prices.data?.find((x) => x.quotation_id === qId && x.rfq_line_id === lineId); return p ? Number(p.unit_price) * (1 - Number(p.discount_percent) / 100) : null }
  const cmp = (qId: string) => comparison.find((c) => c.quotation_id === qId)
  const award = can('purchase.rfq.manage') && rfq.status === 'sent'
  return (
    <Panel title="Comparison">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Net price per unit (before tax)</th>{received.map((q) => <th key={q.id} className="text-right">{lookups.name('vendor', q.vendor_id)}</th>)}</tr></thead>
          <tbody>
            {lines.map((l) => {
              const row = received.map((q) => net(q.id, l.id)); const low = Math.min(...row.filter((x): x is number => x !== null))
              return <tr key={l.id} className="border-t border-silver-200"><td className="py-1">{l.item_id ? lookups.name('item', l.item_id) : l.description}</td>{row.map((v, i) => <td key={i} className={`text-right ${v !== null && v === low ? 'font-bold text-emerald-700' : ''}`}>{v === null ? '—' : money(v)}</td>)}</tr>
            })}
            <tr className="border-t-2 border-silver-300 font-semibold"><td className="py-1.5">Total with tax (company currency)</td>{received.map((q) => <td key={q.id} className={`text-right ${cmp(q.id)?.is_lowest ? 'text-emerald-700' : ''}`}>{money(cmp(q.id)?.total)}{cmp(q.id)?.is_lowest ? ' · lowest' : ''}</td>)}</tr>
            <tr><td className="py-1 text-silver-600">Lines quoted</td>{received.map((q) => <td key={q.id} className="text-right">{cmp(q.id)?.lines_quoted}/{cmp(q.id)?.lines_total}</td>)}</tr>
            <tr><td className="py-1 text-silver-600">Delivery (days)</td>{received.map((q) => <td key={q.id} className="text-right">{cmp(q.id)?.delivery_days ?? '—'}</td>)}</tr>
            <tr><td className="py-1 text-silver-600">Payment terms</td>{received.map((q) => <td key={q.id} className="text-right">{cmp(q.id)?.payment_terms || '—'}</td>)}</tr>
            <tr><td className="py-1 text-silver-600">Vendor approval</td>{received.map((q) => <td key={q.id} className="text-right">{lookups.data?.vendors.find((v) => v.id === q.vendor_id)?.qualification ?? '—'}</td>)}</tr>
          </tbody>
        </table>
      </div>
      {award ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Select aria-label="Vendor to select" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Select the vendor…</option>{received.filter((q) => q.status === 'received').map((q) => <option key={q.id} value={q.id}>{lookups.name('vendor', q.vendor_id)}</option>)}</Select>
          <Input className="w-72" aria-label="Reason" placeholder="Reason (needed if not the lowest)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <ActionRow reload={reload} actions={pick ? [{ text: 'Select this vendor', fn: 'pur_rfq_award', args: { p_rfq: rfq.id, p_quotation: pick, p_reason: reason }, done: 'Vendor selected.', outline: false }] : []} />
        </div>
      ) : null}
    </Panel>
  )
}

function RfqExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const navigate = useNavigate()
  const lookups = useLookups()
  const [vendor, setVendor] = useState('')
  const state = useLoad(async () => {
    const [quotes, lines, comparison, pos] = await Promise.all([
      list('vendor_quotations', { rfq_id: record.id }, 'created_at'), list('rfq_lines', { rfq_id: record.id }, 'sort_order'),
      record.status === 'draft' ? Promise.resolve([] as Row[]) : rpc<Row[]>('pur_rfq_comparison', { p_rfq: record.id }),
      can('purchase.po.read') ? list('purchase_orders', { rfq_id: record.id }) : Promise.resolve([] as Row[]),
    ])
    return { quotes, lines, comparison, pos }
  }, [record.id, record.row_version, record.status])
  const refresh = async () => { await state.reload(); await reload() }
  const st: string = record.status
  const manage = can('purchase.rfq.manage')
  const actions: ActionDef[] = []
  if (manage && st === 'draft') actions.push({ text: 'Send to vendors', fn: 'pur_rfq_send', args: { p_id: record.id }, done: 'RFQ sent.', outline: false })
  if (manage && ['draft', 'sent'].includes(st)) {
    actions.push({ text: 'Close without award', fn: 'pur_rfq_set_status', args: (r) => ({ p_id: record.id, p_status: 'closed', p_note: r }), done: 'Closed.', reason: true })
    actions.push({ text: 'Cancel', fn: 'pur_rfq_set_status', args: (r) => ({ p_id: record.id, p_status: 'cancelled', p_note: r }), done: 'Cancelled.', reason: true })
  }
  const invited = new Set((state.data?.quotes ?? []).map((q) => q.vendor_id))
  const po = state.data?.pos.find((p) => p.status !== 'cancelled')
  return (
    <>
      <StatusPanel status={st} facts={<>{record.award_reason ? <span>Reason for the selection: {record.award_reason}</span> : null}{record.due_date ? <span>Quotations due {formatDay(record.due_date)}</span> : null}</>}>
        <ActionRow actions={actions} reload={refresh}>
          {st === 'awarded' && can('purchase.po.manage') && !po ? <Button size="sm" loading={busy} onClick={() => void run(async () => { const id = await rpc<string>('pur_po_from_quotation', { p_rfq: record.id }); navigate(`/purchase/orders?id=${id}`) }, 'Purchase order created.')}>Create purchase order</Button> : null}
          {po ? <Button size="sm" variant="outline" onClick={() => navigate(`/purchase/orders?id=${po.id}`)}>Open {po.code}</Button> : null}
        </ActionRow>
      </StatusPanel>
      <Panel title="Vendors and quotations">
        {state.data === undefined ? <Loading error={state.error} /> : (
          <div className="flex flex-col gap-3">
            {manage && ['draft', 'sent'].includes(st) ? (
              <div className="flex flex-wrap items-center gap-2">
                <Select aria-label="Vendor to invite" value={vendor} onChange={(e) => setVendor(e.target.value)}><option value="">Invite a vendor…</option>{(lookups.data?.vendors ?? []).filter((v) => v.status === 'active' && !invited.has(v.id)).map((v) => <option key={v.id} value={v.id}>{v.name}{v.qualification !== 'approved' ? ` (${v.qualification})` : ''}</option>)}</Select>
                <Button size="sm" loading={busy} disabled={!vendor} onClick={() => void run(async () => { await insert('vendor_quotations', { company_id: record.company_id, rfq_id: record.id, vendor_id: vendor }); setVendor(''); await refresh() }, 'Vendor invited.')}>Invite</Button>
              </div>
            ) : null}
            {state.data.quotes.length === 0 ? <p className="text-sm text-silver-600">No vendor invited yet.</p> : state.data.quotes.map((q) => <QuotationCard key={`${q.id}:${q.row_version}:${q.status}`} q={q} lines={state.data!.lines} rfq={record} reload={refresh} />)}
          </div>
        )}
      </Panel>
      {state.data ? <Comparison rfq={record} quotes={state.data.quotes} lines={state.data.lines} comparison={state.data.comparison} reload={refresh} /> : null}
      <PurchaseTimeline type="rfq" id={record.id} />
    </>
  )
}

export const RFQS: ResourceDef = {
  key: 'purchase-rfqs', table: 'rfqs', title: 'RFQs and quotations', singular: 'RFQ', icon: Scale, group: 'Purchase & Warehouse', order: '-created_at', companyOwned: true,
  view: 'purchase.rfq.read', create: 'purchase.rfq.manage', edit: 'purchase.rfq.manage', locked: (r) => r.status !== 'draft',
  columns: [
    { key: 'code', label: 'RFQ' }, { key: 'title', label: 'Title' }, { key: 'due_date', label: 'Quotations due', render: (r) => formatDay(r.due_date) }, { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    text('title', 'Title', { required: true, full: true }), text('due_date', 'Quotations due by', { type: 'date' }),
    { key: 'requisition_id', label: 'From requisition', readOnlyOnEdit: true, ref: { table: 'purchase_requisitions', companyOnly: true, label: (r) => `${r.code} · ${r.purpose || r.requirement_type}`, where: (r) => ['approved', 'partially_ordered'].includes(r.status) } },
    text('terms', 'Terms and conditions for vendors', { type: 'textarea', full: true }),
  ],
  children: [{
    title: 'Items to quote', table: 'rfq_lines', parentKey: 'rfq_id', order: 'sort_order', from: (p) => ({ company_id: p.company_id }),
    fields: [
      { key: 'item_id', label: 'Item', ref: { table: 'items', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } }, text('description', 'Description'),
      text('qty', 'Quantity', { type: 'number', required: true }), { key: 'unit_id', label: 'Unit', ref: { table: 'units', label: (r) => r.code } }, text('required_by', 'Required by', { type: 'date' }),
    ],
  }],
  extra: RfqExtra,
}
