/** Supplier invoices with three-way matching (order, receipt, invoice), and supplier returns, claims and replacements. */
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Receipt, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { DocumentPanel } from '@/erp/documents'
import { list, rpc, type Row } from '@/erp/db'
import { ResourcePage, type ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { ActionRow, byName, isoDay, money, PurchaseTimeline, qty, StatusPanel, useLookups, type ActionDef } from './shared'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const vendorRef = (): FieldDef['ref'] => ({ table: 'vendors', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status !== 'blocked' && r.status !== 'archived' })
const RESULT: Record<string, string> = { ok: 'Matches', price_variance: 'Price differs from the order', qty_exceeds_received: 'More than received and passed', no_receipt: 'Nothing received yet', not_on_order: 'Not on an order', pending: 'Not matched yet' }

function InvoiceExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const lookups = useLookups()
  const state = useLoad(async () => {
    const [lines, poLines, grnLines, grns, others] = await Promise.all([
      list('purchase_invoice_lines', { invoice_id: record.id }, 'created_at'),
      record.po_id ? list('purchase_order_lines', { po_id: record.po_id }, 'sort_order') : Promise.resolve([] as Row[]),
      list('grn_lines', { company_id: record.company_id }, 'created_at', 5000), list('grns', { company_id: record.company_id, status: 'posted' }, 'created_at', 2000),
      list('purchase_invoices', { company_id: record.company_id }, 'created_at', 2000),
    ])
    const otherLines = await list('purchase_invoice_lines', { company_id: record.company_id }, 'created_at', 5000)
    return { lines, poLines, grnLines, grns, others, otherLines }
  }, [record.id, record.row_version, record.status])
  const d = state.data
  const st: string = record.status
  const manage = can('purchase.invoice.manage')
  const refresh = async () => { await state.reload(); await reload() }
  const actions: ActionDef[] = []
  if (manage) {
    if (['received', 'matched', 'mismatch', 'held'].includes(st)) actions.push({ text: st === 'received' ? 'Run three-way match' : 'Match again', fn: 'pur_invoice_match', args: { p_id: record.id }, done: 'Match checked.', outline: st !== 'received' })
    if (st === 'matched') actions.push({ text: 'Release to Finance', fn: 'pur_invoice_release', args: { p_id: record.id, p_reason: '' }, done: 'Released to Finance.', outline: false })
    if (st === 'mismatch' && can('purchase.po.approve')) actions.push({ text: 'Accept the differences and release', fn: 'pur_invoice_release', args: (r) => ({ p_id: record.id, p_reason: r }), done: 'Released to Finance.', reason: true })
    if (['received', 'matched', 'mismatch'].includes(st)) actions.push({ text: 'Hold', fn: 'pur_invoice_set_status', args: (r) => ({ p_id: record.id, p_status: 'held', p_note: r }), done: 'Invoice held.', reason: true })
    if (st === 'held') actions.push({ text: 'Resume', fn: 'pur_invoice_set_status', args: { p_id: record.id, p_status: 'received', p_note: '' }, done: 'Resumed.' })
    if (['received', 'matched', 'mismatch', 'held'].includes(st)) actions.push({ text: 'Cancel', fn: 'pur_invoice_set_status', args: (r) => ({ p_id: record.id, p_status: 'cancelled', p_note: r }), done: 'Invoice cancelled.', reason: true })
  }
  const billable = (lineId: string) => (d?.grnLines ?? []).filter((l) => l.po_line_id === lineId && d!.grns.some((g) => g.id === l.grn_id)).reduce((s, l) => s + (l.qc_status === 'not_required' ? Number(l.qty_received) : l.qc_status === 'pending' || l.qc_status === 'rejected' ? 0 : Number(l.qty_accepted)), 0)
  const before = (lineId: string) => (d?.otherLines ?? []).filter((l) => l.po_line_id === lineId && l.invoice_id !== record.id && d!.others.some((i) => i.id === l.invoice_id && i.status !== 'cancelled')).reduce((s, l) => s + Number(l.qty), 0)
  return (
    <>
      <StatusPanel status={st} facts={<>{record.hold_reason ? <span>On hold: {record.hold_reason}</span> : null}{record.override_reason ? <span>Released despite differences: {record.override_reason}</span> : null}{st === 'approved' ? <span>Released to Finance on {formatDay(record.released_at)}. Finance records the entry and the payment.</span> : null}</>}>
        <ActionRow actions={actions} reload={refresh} />
      </StatusPanel>
      <Panel title="Three-way match: order, receipt, invoice">
        {d === undefined ? <Loading error={state.error} /> : d.lines.length === 0 ? <p className="text-sm text-silver-600">Enter the invoice lines first.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Line</th><th className="text-right">Ordered</th><th className="text-right">Received and passed</th><th className="text-right">Invoiced before</th><th className="text-right">This invoice</th><th className="text-right">Order price</th><th className="text-right">Invoice price</th><th>Result</th></tr></thead>
              <tbody>
                {d.lines.map((l) => { const pl = d.poLines.find((x) => x.id === l.po_line_id); return (
                  <tr key={l.id} className="border-t border-silver-200">
                    <td className="py-1">{l.description || (pl ? lookups.name('item', pl.item_id) : '—')}</td><td className="text-right">{pl ? qty(pl.qty) : '—'}</td><td className="text-right">{pl ? qty(billable(pl.id)) : '—'}</td><td className="text-right">{pl ? qty(before(pl.id)) : '—'}</td>
                    <td className="text-right">{qty(l.qty)}</td><td className="text-right">{pl ? money(Number(pl.unit_price) * (1 - Number(pl.discount_percent) / 100)) : '—'}</td><td className="text-right">{money(l.unit_price)}</td>
                    <td className={l.match_result === 'ok' ? 'text-emerald-700' : l.match_result === 'pending' ? 'text-silver-600' : 'font-semibold text-rose-700'}>{RESULT[l.match_result]}</td>
                  </tr>
                ) })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <DocumentPanel companyId={record.company_id} entityType="purchase_invoice" entityId={record.id} />
      <PurchaseTimeline type="invoice" id={record.id} />
    </>
  )
}

export const INVOICES: ResourceDef = {
  key: 'purchase-invoices', table: 'purchase_invoices', title: 'Supplier invoices', singular: 'Invoice', icon: Receipt, group: 'Purchase & Warehouse', order: '-created_at', companyOwned: true,
  view: 'purchase.invoice.read', create: 'purchase.invoice.manage', edit: 'purchase.invoice.manage', locked: (r) => ['approved', 'cancelled'].includes(r.status),
  columns: [
    { key: 'code', label: 'Entry' }, { key: 'invoice_no', label: 'Supplier invoice' }, { key: 'vendor_id', label: 'Vendor', render: (r, n) => n('vendor_id', r.vendor_id) },
    { key: 'invoice_date', label: 'Date', render: (r) => formatDay(r.invoice_date) }, { key: 'due_date', label: 'Due', render: (r) => (r.due_date ? <span className={r.due_date < isoDay() && !['approved', 'cancelled'].includes(r.status) ? 'font-semibold text-rose-700' : ''}>{formatDay(r.due_date)}</span> : '—') },
    { key: 'total_amount', label: 'Total', render: (r) => money(r.total_amount) }, { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    { key: 'vendor_id', label: 'Vendor', required: true, readOnlyOnEdit: true, ref: vendorRef() },
    { key: 'po_id', label: 'Purchase order', ref: { table: 'purchase_orders', companyOnly: true, label: (r) => r.code, where: (r) => ['issued', 'partially_received', 'received', 'closed'].includes(r.status) } },
    text('invoice_no', 'Supplier invoice number', { required: true }), text('invoice_date', 'Invoice date', { type: 'date', required: true }), text('due_date', 'Due date', { type: 'date' }),
    { key: 'currency_id', label: 'Currency', required: true, ref: { table: 'currencies', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } }, text('exchange_rate', 'Exchange rate', { type: 'number' }),
    text('subtotal', 'Amount before tax (as invoiced)', { type: 'number' }), text('tax_amount', 'Tax (as invoiced)', { type: 'number' }), text('total_amount', 'Invoice total', { type: 'number', required: true }),
    text('notes', 'Notes', { type: 'textarea', full: true }),
  ],
  defaults: { invoice_date: isoDay(), exchange_rate: 1, subtotal: 0, tax_amount: 0 },
  children: [{
    title: 'Invoice lines', table: 'purchase_invoice_lines', parentKey: 'invoice_id', from: (p) => ({ company_id: p.company_id }),
    fields: [
      { key: 'po_line_id', label: 'Order line', ref: { table: 'purchase_order_lines', companyOnly: true, label: (r) => `${r.description || 'Item'} · ${qty(r.qty)} @ ${money(r.unit_price)}` } },
      text('description', 'Description'), text('qty', 'Quantity', { type: 'number', required: true }), text('unit_price', 'Unit price (as invoiced)', { type: 'number', required: true }), text('tax_percent', 'Tax %', { type: 'number' }),
    ],
  }],
  extra: InvoiceExtra,
}

export function InvoicesPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const navigate = useNavigate()
  const lookups = useLookups()
  const [po, setPo] = useState('')
  const [no, setNo] = useState('')
  const orders = useLoad(() => (can('purchase.po.read') ? list('purchase_orders', { company_id: company!.id }, '-created_at', 500) : Promise.resolve([] as Row[])), [company!.id])
  const open = (orders.data ?? []).filter((o) => ['partially_received', 'received', 'closed'].includes(o.status))
  return (
    <>
      {can('purchase.invoice.manage') ? (
        <Panel title="Enter an invoice against an order">
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Order" value={po} onChange={(e) => setPo(e.target.value)}><option value="">Order that has received goods…</option>{open.map((o) => <option key={o.id} value={o.id}>{o.code} · {lookups.name('vendor', o.vendor_id)}</option>)}</Select>
            <Input className="w-56" aria-label="Supplier invoice number" placeholder="Supplier invoice number" value={no} onChange={(e) => setNo(e.target.value)} />
            <Button loading={busy} disabled={!po || !no.trim()} onClick={() => void run(async () => { const id = await rpc<string>('pur_invoice_from_po', { p_po: po, p_invoice_no: no.trim() }); navigate(`/purchase/invoices?id=${id}`) }, 'Invoice started with the quantities received. Correct the prices to the supplier invoice.')}>Start invoice</Button>
          </div>
        </Panel>
      ) : null}
      <ResourcePage key="purchase-invoices" def={INVOICES} />
    </>
  )
}

function ReturnExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const lookups = useLookups()
  const [resolution, setResolution] = useState('replacement')
  const [note, setNote] = useState('')
  const [amount, setAmount] = useState('')
  const [grn, setGrn] = useState('')
  const grns = useLoad(() => (record.status === 'sent' ? list('grns', { company_id: record.company_id, vendor_id: record.vendor_id, status: 'posted' }, '-created_at', 100) : Promise.resolve([] as Row[])), [record.status])
  const st: string = record.status
  const actions: ActionDef[] = []
  if (can('purchase.return.manage') || can('purchase.receive')) { if (st === 'draft') actions.push({ text: record.kind === 'return' ? 'Send goods back' : 'Send claim', fn: 'pur_return_send', args: { p_id: record.id }, done: 'Sent. Stock is updated.', outline: false }) }
  if (can('purchase.return.manage')) {
    if (st === 'draft') actions.push({ text: 'Cancel', fn: 'pur_return_set_status', args: (r) => ({ p_id: record.id, p_status: 'cancelled', p_note: r }), done: 'Cancelled.', reason: true })
    if (st === 'resolved') actions.push({ text: 'Close', fn: 'pur_return_set_status', args: { p_id: record.id, p_status: 'closed', p_note: '' }, done: 'Closed.' })
  }
  const overdue = st === 'sent' && record.expected_resolution === 'replacement' && record.expected_replacement_date && record.expected_replacement_date < isoDay()
  return (
    <>
      <StatusPanel status={st} facts={<>{overdue ? <span className="font-semibold text-rose-700">Replacement overdue since {formatDay(record.expected_replacement_date)}</span> : null}{record.credit_note_no ? <span>Credit note {record.credit_note_no}: {money(record.credit_amount)}</span> : null}<span>Vendor: {lookups.name('vendor', record.vendor_id)}</span></>}>
        <ActionRow actions={actions} reload={reload} />
        {st === 'sent' && can('purchase.return.manage') ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-silver-600">Resolve by</span>
            <Select aria-label="Resolution" value={resolution} onChange={(e) => setResolution(e.target.value)}><option value="replacement">Replacement received</option><option value="credit_note">Credit note</option><option value="refund">Refund</option></Select>
            {resolution === 'replacement' ? <Select aria-label="Replacement receipt" value={grn} onChange={(e) => setGrn(e.target.value)}><option value="">Goods receipt of the replacement…</option>{(grns.data ?? []).map((g) => <option key={g.id} value={g.id}>{g.code} · {formatDay(g.received_on)}</option>)}</Select>
              : <><Input className="w-40" aria-label="Credit note number" placeholder="Credit note no." value={note} onChange={(e) => setNote(e.target.value)} /><Input className="w-32" type="number" aria-label="Amount" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} /></>}
            <Button size="sm" loading={busy} onClick={() => void run(async () => { await rpc('pur_return_resolve', { p_id: record.id, p_resolution: resolution, p_credit_note_no: note, p_credit_amount: amount ? Number(amount) : null, p_replacement_grn: grn || null }); await reload() }, 'Resolved.')}>Record resolution</Button>
          </div>
        ) : null}
      </StatusPanel>
      {record.grn_id ? <Panel title="Source"><p className="text-sm">Raised from receipt <Link className="font-semibold text-navy-900 underline" to={`/purchase/grns?id=${record.grn_id}`}>open receipt</Link></p></Panel> : null}
      <DocumentPanel companyId={record.company_id} entityType="supplier_return" entityId={record.id} />
      <PurchaseTimeline type="supplier_return" id={record.id} />
    </>
  )
}

export const RETURNS: ResourceDef = {
  key: 'purchase-returns', table: 'supplier_returns', title: 'Supplier returns and claims', singular: 'Return', icon: Undo2, group: 'Purchase & Warehouse', order: '-created_at', companyOwned: true,
  view: 'purchase.return.read', create: 'purchase.return.manage', edit: 'purchase.return.manage', locked: (r) => r.status !== 'draft',
  columns: [
    { key: 'code', label: 'Return' }, { key: 'vendor_id', label: 'Vendor', render: (r, n) => n('vendor_id', r.vendor_id) }, { key: 'kind', label: 'Kind', render: (r) => label(r.kind) }, { key: 'reason', label: 'Reason', render: (r) => r.reason || '—' },
    { key: 'expected_resolution', label: 'Expecting', render: (r) => label(r.expected_resolution) }, { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    { key: 'vendor_id', label: 'Vendor', required: true, readOnlyOnEdit: true, ref: vendorRef() },
    { key: 'kind', label: 'Kind', type: 'select', required: true, readOnlyOnEdit: true, options: [['return', 'Return goods'], ['claim', 'Claim (money only)']] },
    { key: 'warehouse_id', label: 'Returning from warehouse', required: true, ref: { table: 'warehouses', companyOnly: true, label: byName } },
    { key: 'grn_id', label: 'Goods receipt', readOnlyOnEdit: true, ref: { table: 'grns', companyOnly: true, label: (r) => r.code, where: (r) => r.status === 'posted' } },
    { key: 'reason', label: 'Reason', ref: { table: 'dropdown_items', filter: { list_key: 'returnReasons' }, label: (r) => r.label, value: (r) => r.label, where: (r) => r.active } },
    { key: 'expected_resolution', label: 'Expecting', type: 'select', required: true, options: [['replacement', 'Replacement'], ['credit_note', 'Credit note'], ['refund', 'Refund']] },
    text('expected_replacement_date', 'Replacement expected by', { type: 'date' }), text('claim_amount', 'Amount claimed', { type: 'number' }),
    { key: 'transporter_id', label: 'Transporter', ref: { table: 'transporters', label: byName } }, text('lr_no', 'LR / gate pass no.'), text('notes', 'Notes', { type: 'textarea', full: true }),
  ],
  defaults: { kind: 'return', expected_resolution: 'replacement' },
  children: [{
    title: 'Goods returned', table: 'supplier_return_lines', parentKey: 'return_id', from: (p) => ({ company_id: p.company_id }),
    fields: [
      { key: 'item_id', label: 'Item', ref: { table: 'items', label: (r) => `${r.code} · ${r.name}` } }, text('description', 'Description'), text('qty', 'Quantity', { type: 'number', required: true }),
      { key: 'from_bucket', label: 'Taken from', type: 'select', required: true, options: [['rejected', 'Rejected stock'], ['available', 'Available stock']] }, text('batch_no', 'Batch'),
    ],
  }],
  extra: ReturnExtra,
}

export function ReturnsPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const navigate = useNavigate()
  const lookups = useLookups()
  const [grn, setGrn] = useState('')
  const rejected = useLoad(async () => {
    const [lines, grns] = await Promise.all([list('grn_lines', { company_id: company!.id }, '-created_at', 2000), list('grns', { company_id: company!.id, status: 'posted' }, '-created_at', 500)])
    return grns.filter((g) => lines.some((l) => l.grn_id === g.id && Number(l.qty_rejected) > 0))
  }, [company!.id])
  return (
    <>
      {can('purchase.return.manage') || can('purchase.receive') ? (
        <Panel title="Raise a return from rejected goods">
          {rejected.data === undefined ? <Loading error={rejected.error} /> : rejected.data.length === 0 ? <p className="text-sm text-silver-600">No receipt has rejected goods.</p> : (
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="Receipt" value={grn} onChange={(e) => setGrn(e.target.value)}><option value="">Receipt with rejected goods…</option>{rejected.data.map((g) => <option key={g.id} value={g.id}>{g.code} · {lookups.name('vendor', g.vendor_id)}</option>)}</Select>
              <Button loading={busy} disabled={!grn} onClick={() => void run(async () => { const id = await rpc<string>('pur_return_from_grn', { p_grn: grn }); navigate(`/purchase/returns?id=${id}`) }, 'Return raised.')}>Raise return</Button>
            </div>
          )}
        </Panel>
      ) : null}
      <ResourcePage key="purchase-returns" def={RETURNS} />
    </>
  )
}
