/** Quotations: lines, totals, approval, sending, revisions and the PDF. Cost and margin show only to those allowed. */
import { useState } from 'react'
import { FileText } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Form'
import { insert, list, rpc, update, type Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { buildPdf } from '@/lib/export/pdf'
import { Timeline } from './parts'
import { useNavigate } from 'react-router-dom'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const byName = (r: Row) => r.name
const isVertical = (r: Row) => /^B\d$/.test(r.code ?? '')
export const money = (n: number) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const net = (l: Row) => Number(l.quantity) * Number(l.unit_price) * (1 - Number(l.discount_percent) / 100)

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function QuoteExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const navigate = useNavigate()
  const [po, setPo] = useState<string | null>(null)
  const [note, setNote] = useState<{ status: string; text: string } | null>(null)
  const [costs, setCosts] = useState<Record<string, string>>({})
  const detail = useLoad(async () => {
    const [lines, items, units, customers, currencies, lineCosts] = await Promise.all([
      list('sales_quotation_lines', { quotation_id: record.id }, 'sort_order'),
      list('items'), list('units'), list('customers', { id: record.customer_id }), list('currencies', { id: record.currency_id }),
      can('crm.margin.read') ? list('sales_quotation_line_costs', { company_id: record.company_id }) : Promise.resolve([] as Row[]),
    ])
    return { lines, items, units, customer: customers[0], currency: currencies[0], lineCosts }
  }, [record.id, record.row_version, record.status])
  const d = detail.data
  const manage = can('crm.quotation.manage')
  const status: string = record.status
  const lines = d?.lines ?? []
  const subtotal = lines.reduce((s, l) => s + Number(l.quantity) * Number(l.unit_price), 0)
  const discount = lines.reduce((s, l) => s + Number(l.quantity) * Number(l.unit_price) * Number(l.discount_percent) / 100, 0)
  const tax = lines.reduce((s, l) => s + net(l) * Number(l.tax_percent) / 100, 0)
  const total = subtotal - discount + tax
  const cur = d?.currency?.code ?? ''
  const costOf = (id: string) => d?.lineCosts.find((c) => c.line_id === id)?.unit_cost
  const revenue = lines.reduce((s, l) => s + net(l), 0)
  const allCosted = lines.length > 0 && lines.every((l) => costOf(l.id) !== undefined)
  const cost = lines.reduce((s, l) => s + Number(l.quantity) * Number(costOf(l.id) ?? 0), 0)

  const call = (fn: string, args: Row, done: string) => void run(async () => { await rpc(fn, args); setNote(null); await reload() }, done)
  const set = (s: string, n = '') => call('crm_quote_set_status', { p_id: record.id, p_status: s, p_note: n }, `Quotation ${label(s).toLowerCase()}.`)
  const needsNote = (s: string) => ['declined', 'cancelled'].includes(s)
  const moves: Array<[string, string]> = status === 'approved' ? [['sent', 'Mark as sent'], ['cancelled', 'Cancel']]
    : status === 'sent' ? [['accepted', 'Customer accepted'], ['declined', 'Customer declined'], ['expired', 'Expired'], ['cancelled', 'Cancel']]
    : ['draft', 'rejected'].includes(status) ? [['cancelled', 'Cancel']] : []
  const canRevise = ['approved', 'sent', 'declined', 'expired', 'rejected'].includes(status)

  const pdf = () => {
    if (!d || !company) return
    const { blob } = buildPdf(
      { title: `Quotation ${record.code}${record.revision_no > 1 ? ` (revision ${record.revision_no})` : ''}`, subtitle: company.name, meta: [`Date: ${formatDay(record.quote_date)}`, record.valid_until ? `Valid until: ${formatDay(record.valid_until)}` : ''].filter(Boolean) },
      [
        { title: 'Customer', sheet: 'Customer', layout: 'fields', columns: ['Field', 'Value'], rows: [['Name', d.customer?.name ?? '—'], ['Address', [d.customer?.address, d.customer?.city].filter(Boolean).join(', ') || '—'], ['GSTIN', d.customer?.gstin || '—']] },
        { title: 'Items', sheet: 'Items', layout: 'table', columns: ['Description', 'Qty', 'Rate', 'Disc %', 'Tax %', 'Amount'], widths: [4, 1, 1.5, 1, 1, 1.6], rows: lines.map((l) => [l.description || d.items.find((i) => i.id === l.item_id)?.name || '', Number(l.quantity), money(Number(l.unit_price)), Number(l.discount_percent), Number(l.tax_percent), money(net(l))]) },
        { title: 'Total', sheet: 'Total', layout: 'fields', columns: ['Field', 'Value'], rows: [['Amount before discount', money(subtotal)], ['Discount', money(discount)], ['Tax', money(tax)], [`Total (${cur})`, money(total)]] },
        ...(record.delivery_terms || record.payment_terms || record.terms ? [{ title: 'Terms', sheet: 'Terms', layout: 'fields' as const, columns: ['Field', 'Value'], rows: [['Delivery', record.delivery_terms || '—'], ['Payment', record.payment_terms || '—'], ['Other terms', record.terms || '—']] }] : []),
      ],
    )
    download(blob, `${record.code}-r${record.revision_no}.pdf`)
  }

  const saveCosts = () => void run(async () => {
    for (const [lineId, value] of Object.entries(costs)) {
      if (value === '') continue
      if (costOf(lineId) !== undefined) await update('sales_quotation_line_costs', { line_id: lineId }, { unit_cost: Number(value) })
      else await insert('sales_quotation_line_costs', { line_id: lineId, company_id: record.company_id, unit_cost: Number(value) })
    }
    setCosts({})
    await detail.reload()
  }, 'Costs saved.')

  return (
    <>
      <Panel title="Status" action={<Status value={status} />}>
        {record.decision_comment ? <p className="mb-2 text-sm text-navy-800">Decision: {record.decision_comment}</p> : null}
        {record.response_note ? <p className="mb-2 text-sm text-navy-800">Note: {record.response_note}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          {manage && status === 'draft' ? <Button size="sm" loading={busy} disabled={!lines.length} onClick={() => call('crm_quote_submit', { p_id: record.id }, 'Submitted.')}>Submit</Button> : null}
          {manage && moves.map(([s, t]) => <Button key={s} size="sm" variant="outline" disabled={busy} onClick={() => (needsNote(s) ? setNote({ status: s, text: '' }) : set(s))}>{t}</Button>)}
          {manage && canRevise ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => { await rpc('crm_quote_revise', { p_id: record.id }); await reload() }, 'Revision created. Find it in the list.')}>Revise</Button> : null}
          <Button size="sm" variant="outline" disabled={!d || !lines.length} onClick={pdf}><FileText className="size-4" />PDF</Button>
        </div>
        {can('crm.order.manage') && ['approved', 'sent', 'accepted'].includes(status) ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {po === null ? <Button size="sm" variant="outline" onClick={() => setPo('')}>Create sales order</Button> : (
              <>
                <Input className="w-64" aria-label="Customer PO number" placeholder="Customer PO number (optional)" value={po} onChange={(e) => setPo(e.target.value)} />
                <Button size="sm" loading={busy} onClick={() => void run(async () => { const id = await rpc<string>('crm_order_from_quote', { p_quote: record.id, p_po_no: po.trim() }); navigate(`/sales/orders?id=${id}`) }, 'Sales order created.')}>Create order</Button>
              </>
            )}
          </div>
        ) : null}
        {status === 'pending_approval' ? <p className="mt-2 text-sm text-silver-600">Waiting for approval under Pricing and approvals.</p> : null}
        {note ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Input className="w-72" aria-label="Reason" placeholder="Reason" value={note.text} onChange={(e) => setNote({ ...note, text: e.target.value })} />
            <Button size="sm" loading={busy} disabled={!note.text.trim()} onClick={() => set(note.status, note.text.trim())}>Confirm {label(note.status).toLowerCase()}</Button>
          </div>
        ) : null}
      </Panel>
      <Panel title="Totals">
        {d === undefined ? <Loading error={detail.error} /> : (
          <dl className="grid max-w-sm grid-cols-2 gap-y-1 text-sm">
            <dt>Before discount</dt><dd className="text-right">{money(subtotal)}</dd>
            <dt>Discount</dt><dd className="text-right">{money(discount)}</dd>
            <dt>Tax</dt><dd className="text-right">{money(tax)}</dd>
            <dt className="font-bold text-navy-900">Total {cur}</dt><dd className="text-right font-bold text-navy-900">{money(total)}</dd>
          </dl>
        )}
      </Panel>
      {can('crm.margin.read') && d ? (
        <Panel title="Cost and margin" action={manage && status === 'draft' && Object.keys(costs).length ? <Button size="sm" loading={busy} onClick={saveCosts}>Save costs</Button> : null}>
          {lines.length === 0 ? <p className="text-sm text-silver-600">Add products first.</p> : (
            <>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Line</th><th className="text-right">Unit cost</th><th className="text-right">Selling (net)</th><th className="text-right">Margin</th></tr></thead>
                <tbody>
                  {lines.map((l) => {
                    const c = costs[l.id] ?? (costOf(l.id) !== undefined ? String(costOf(l.id)) : '')
                    const unitNet = Number(l.unit_price) * (1 - Number(l.discount_percent) / 100)
                    return (
                      <tr key={l.id} className="border-t border-silver-200">
                        <td className="py-1">{l.description || d.items.find((i) => i.id === l.item_id)?.name}</td>
                        <td className="text-right">{manage && status === 'draft' ? <Input className="ml-auto w-28 text-right" type="number" min="0" aria-label="Unit cost" value={c} onChange={(e) => setCosts({ ...costs, [l.id]: e.target.value })} /> : c === '' ? '—' : money(Number(c))}</td>
                        <td className="text-right">{money(unitNet)}</td>
                        <td className="text-right">{c === '' ? '—' : `${money(unitNet - Number(c))} (${unitNet ? (((unitNet - Number(c)) / unitNet) * 100).toFixed(1) : '0.0'}%)`}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <p className="mt-2 text-sm font-semibold text-navy-900">{allCosted ? `Total margin ${money(revenue - cost)} (${revenue ? (((revenue - cost) / revenue) * 100).toFixed(1) : '0.0'}%)` : 'Enter a cost for every line to see the total margin.'}</p>
            </>
          )}
        </Panel>
      ) : null}
      <Timeline filter={{ quotation_id: record.id }} />
    </>
  )
}

export const SALES_QUOTATIONS: ResourceDef = {
  key: 'sales-quotations', table: 'sales_quotations', title: 'Quotations', singular: 'Quotation', icon: FileText, group: 'Sales & Marketing', order: '-created_at', companyOwned: true,
  view: 'crm.quotation.read', create: 'crm.quotation.manage', edit: 'crm.quotation.manage',
  columns: [
    { key: 'code', label: 'Quotation', render: (r) => `${r.code}${r.revision_no > 1 ? ` · rev ${r.revision_no}` : ''}` },
    { key: 'customer_id', label: 'Customer', render: (r, n) => n('customer_id', r.customer_id) },
    { key: 'vertical_id', label: 'Vertical', render: (r, n) => n('vertical_id', r.vertical_id) },
    { key: 'quote_date', label: 'Date', render: (r) => formatDay(r.quote_date) },
    { key: 'valid_until', label: 'Valid until', render: (r) => formatDay(r.valid_until) },
    { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    { key: 'customer_id', label: 'Customer', required: true, readOnlyOnEdit: true, ref: { table: 'customers', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
    { key: 'enquiry_id', label: 'Enquiry', ref: { table: 'enquiries', companyOnly: true, label: (r) => r.code, where: (r) => !['lost', 'closed'].includes(r.status) } },
    { key: 'vertical_id', label: 'Vertical', required: true, ref: { table: 'departments', companyOnly: true, label: byName, where: isVertical } },
    { key: 'owner_user_id', label: 'Owner', ref: { table: 'company_users', label: byName } },
    { key: 'currency_id', label: 'Currency', required: true, ref: { table: 'currencies', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
    text('exchange_rate', 'Exchange rate to company currency', { type: 'number' }),
    text('quote_date', 'Quotation date', { type: 'date', required: true }), text('valid_until', 'Valid until', { type: 'date' }),
    text('delivery_terms', 'Delivery terms'), text('payment_terms', 'Payment terms'),
    text('terms', 'Other terms and conditions', { type: 'textarea', full: true }),
  ],
  defaults: { exchange_rate: 1, quote_date: new Date().toISOString().slice(0, 10) },
  children: [
    {
      title: 'Products', table: 'sales_quotation_lines', parentKey: 'quotation_id', order: 'sort_order', from: (p) => ({ company_id: p.company_id }),
      fields: [
        { key: 'item_id', label: 'Product', ref: { table: 'items', label: byName, where: (r) => r.status === 'active' } },
        text('description', 'Description'), text('quantity', 'Quantity', { type: 'number', required: true }),
        { key: 'unit_id', label: 'Unit', ref: { table: 'units', label: (r) => r.code ?? r.name } },
        text('unit_price', 'Unit price', { type: 'number', required: true }), text('discount_percent', 'Discount %', { type: 'number' }), text('tax_percent', 'Tax %', { type: 'number' }),
      ],
    },
  ],
  extra: QuoteExtra,
}
