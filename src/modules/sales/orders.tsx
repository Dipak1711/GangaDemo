/** Sales orders: from an approved quotation or direct; lines, totals, approval, amendments, progress and cancellation. */
import { useState } from 'react'
import { ShoppingCart } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Form'
import { list, rpc, type Row } from '@/erp/db'
import type { ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { buildPdf } from '@/lib/export/pdf'
import { Timeline } from './parts'
import { money } from './quotations'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const byName = (r: Row) => r.name
const isVertical = (r: Row) => /^B\d$/.test(r.code ?? '')
const net = (l: Row) => Number(l.quantity) * Number(l.unit_price) * (1 - Number(l.discount_percent) / 100)

function OrderExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const [ask, setAsk] = useState<{ kind: 'amend' | 'cancelled'; text: string } | null>(null)
  const detail = useLoad(async () => {
    const [lines, items, customers, currencies, quotes] = await Promise.all([
      list('sales_order_lines', { order_id: record.id }, 'sort_order'), list('items'), list('customers', { id: record.customer_id }), list('currencies', { id: record.currency_id }),
      record.quotation_id ? list('sales_quotations', { id: record.quotation_id }) : Promise.resolve([] as Row[]),
    ])
    return { lines, items, customer: customers[0], currency: currencies[0], quote: quotes[0] }
  }, [record.id, record.row_version, record.status])
  const d = detail.data
  const manage = can('crm.order.manage')
  const status: string = record.status
  const lines = d?.lines ?? []
  const subtotal = lines.reduce((s, l) => s + Number(l.quantity) * Number(l.unit_price), 0)
  const discount = lines.reduce((s, l) => s + Number(l.quantity) * Number(l.unit_price) * Number(l.discount_percent) / 100, 0)
  const tax = lines.reduce((s, l) => s + net(l) * Number(l.tax_percent) / 100, 0)
  const total = subtotal - discount + tax
  const cur = d?.currency?.code ?? ''
  const call = (fn: string, args: Row, done: string) => void run(async () => { await rpc(fn, args); setAsk(null); await reload() }, done)
  const set = (s: string, n = '') => call('crm_order_set_status', { p_id: record.id, p_status: s, p_note: n }, `Order ${label(s).toLowerCase()}.`)
  const next: Array<[string, string]> = status === 'confirmed' ? [['in_progress', 'Start work']] : status === 'in_progress' ? [['delivered', 'Mark delivered']] : status === 'delivered' ? [['closed', 'Close order']] : []
  const canCancel = ['draft', 'pending_approval', 'amending', 'confirmed', 'in_progress'].includes(status)

  const pdf = () => {
    if (!d || !company) return
    const { blob } = buildPdf(
      { title: `Sales order ${record.code}`, subtitle: company.name, meta: [`Date: ${formatDay(record.order_date)}`, record.customer_po_no ? `Customer PO: ${record.customer_po_no}` : '', record.delivery_date ? `Delivery: ${formatDay(record.delivery_date)}` : ''].filter(Boolean) },
      [
        { title: 'Customer', sheet: 'Customer', layout: 'fields', columns: ['Field', 'Value'], rows: [['Name', d.customer?.name ?? '—'], ['Address', [d.customer?.address, d.customer?.city].filter(Boolean).join(', ') || '—'], ['GSTIN', d.customer?.gstin || '—']] },
        { title: 'Items', sheet: 'Items', layout: 'table', columns: ['Description', 'Qty', 'Rate', 'Disc %', 'Tax %', 'Amount'], widths: [4, 1, 1.5, 1, 1, 1.6], rows: lines.map((l) => [l.description || d.items.find((i) => i.id === l.item_id)?.name || '', Number(l.quantity), money(Number(l.unit_price)), Number(l.discount_percent), Number(l.tax_percent), money(net(l))]) },
        { title: 'Total', sheet: 'Total', layout: 'fields', columns: ['Field', 'Value'], rows: [['Amount before discount', money(subtotal)], ['Discount', money(discount)], ['Tax', money(tax)], [`Total (${cur})`, money(total)]] },
      ],
    )
    const url = URL.createObjectURL(blob)
    Object.assign(document.createElement('a'), { href: url, download: `${record.code}.pdf` }).click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <>
      <Panel title="Status" action={<Status value={status} />}>
        {d?.quote ? <p className="mb-2 text-sm text-navy-800">From quotation {d.quote.code}{d.quote.revision_no > 1 ? ` · rev ${d.quote.revision_no}` : ''}.</p> : <p className="mb-2 text-sm text-navy-800">Direct order, no quotation.</p>}
        {record.amendment_no > 0 ? <p className="mb-2 text-sm text-navy-800">Amendments so far: {record.amendment_no}.</p> : null}
        {record.decision_comment ? <p className="mb-2 text-sm text-navy-800">Decision: {record.decision_comment}</p> : null}
        {record.cancel_reason ? <p className="mb-2 text-sm text-navy-800">Cancelled: {record.cancel_reason}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          {manage && ['draft', 'amending'].includes(status) ? <Button size="sm" loading={busy} disabled={!lines.length} onClick={() => call('crm_order_confirm', { p_id: record.id }, status === 'draft' && !record.quotation_id ? 'Submitted for approval.' : 'Confirmed.')}>{status === 'amending' ? 'Confirm amendment' : record.quotation_id ? 'Confirm order' : 'Submit for approval'}</Button> : null}
          {manage && next.map(([s, t]) => <Button key={s} size="sm" variant="outline" disabled={busy} onClick={() => set(s)}>{t}</Button>)}
          {manage && ['confirmed', 'in_progress'].includes(status) ? <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsk({ kind: 'amend', text: '' })}>Amend</Button> : null}
          {manage && canCancel ? <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsk({ kind: 'cancelled', text: '' })}>Cancel order</Button> : null}
          <Button size="sm" variant="outline" disabled={!d || !lines.length} onClick={pdf}>PDF</Button>
        </div>
        {status === 'pending_approval' ? <p className="mt-2 text-sm text-silver-600">Waiting for approval under Pricing and approvals.</p> : null}
        {ask ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Input className="w-72" aria-label="Reason" placeholder="Reason" value={ask.text} onChange={(e) => setAsk({ ...ask, text: e.target.value })} />
            <Button size="sm" loading={busy} disabled={!ask.text.trim()} onClick={() => (ask.kind === 'amend' ? call('crm_order_amend', { p_id: record.id, p_reason: ask.text.trim() }, 'Amendment started. Make the changes, then confirm.') : set('cancelled', ask.text.trim()))}>{ask.kind === 'amend' ? 'Start amendment' : 'Confirm cancel'}</Button>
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
      <Timeline filter={{ order_id: record.id }} />
    </>
  )
}

export const SALES_ORDERS: ResourceDef = {
  key: 'sales-orders', table: 'sales_orders', title: 'Sales orders', singular: 'Sales order', icon: ShoppingCart, group: 'Sales & Marketing', order: '-created_at', companyOwned: true,
  view: 'crm.order.read', create: 'crm.order.manage', edit: 'crm.order.manage',
  columns: [
    { key: 'code', label: 'Order' }, { key: 'customer_id', label: 'Customer', render: (r, n) => n('customer_id', r.customer_id) },
    { key: 'vertical_id', label: 'Vertical', render: (r, n) => n('vertical_id', r.vertical_id) },
    { key: 'customer_po_no', label: 'Customer PO', render: (r) => r.customer_po_no || '—' },
    { key: 'order_date', label: 'Date', render: (r) => formatDay(r.order_date) },
    { key: 'delivery_date', label: 'Delivery', render: (r) => formatDay(r.delivery_date) },
    { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  ],
  fields: [
    { key: 'customer_id', label: 'Customer', required: true, readOnlyOnEdit: true, ref: { table: 'customers', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
    { key: 'vertical_id', label: 'Vertical', required: true, ref: { table: 'departments', companyOnly: true, label: byName, where: isVertical } },
    { key: 'owner_user_id', label: 'Owner', ref: { table: 'company_users', label: byName } },
    { key: 'enquiry_id', label: 'Enquiry', ref: { table: 'enquiries', companyOnly: true, label: (r) => r.code } },
    { key: 'currency_id', label: 'Currency', required: true, ref: { table: 'currencies', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } },
    text('exchange_rate', 'Exchange rate to company currency', { type: 'number' }),
    text('customer_po_no', 'Customer PO number'), text('customer_po_date', 'Customer PO date', { type: 'date' }),
    text('order_date', 'Order date', { type: 'date', required: true }), text('delivery_date', 'Delivery date', { type: 'date' }),
    text('delivery_terms', 'Delivery terms'), text('payment_terms', 'Payment terms'),
    text('terms', 'Other terms and conditions', { type: 'textarea', full: true }),
  ],
  defaults: { exchange_rate: 1, order_date: new Date().toISOString().slice(0, 10) },
  children: [
    {
      title: 'Products', table: 'sales_order_lines', parentKey: 'order_id', order: 'sort_order', from: (p) => ({ company_id: p.company_id }),
      fields: [
        { key: 'item_id', label: 'Product', ref: { table: 'items', label: byName, where: (r) => r.status === 'active' } },
        text('description', 'Description'), text('quantity', 'Quantity', { type: 'number', required: true }),
        { key: 'unit_id', label: 'Unit', ref: { table: 'units', label: (r) => r.code ?? r.name } },
        text('unit_price', 'Unit price', { type: 'number', required: true }), text('discount_percent', 'Discount %', { type: 'number' }), text('tax_percent', 'Tax %', { type: 'number' }),
        text('delivery_date', 'Delivery date', { type: 'date' }),
      ],
    },
  ],
  extra: OrderExtra,
}
