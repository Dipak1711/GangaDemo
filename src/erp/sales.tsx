/** Department B, Sales & CRM: leads, enquiries, follow-ups, quotations and sales orders. */
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Download, FileSpreadsheet, MessageSquare, PhoneCall, Plus, ShoppingCart, Sprout, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { PageHeader, SearchInput } from '@/components/ui/Layout'
import { Table, TableShell, TBody, Td, Th, THead, TR } from '@/components/ui/Table'
import { insert, list, update, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import type { ResourceDef } from '@/erp/resource'
import { BackLink, Fields, formatDay, label, Loading, missing, Panel, Status, toValues, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { buildPdf } from '@/lib/export/pdf'

const opts = (...codes: string[]): Array<[string, string]> => codes.map((c) => [c, label(c)])
const byName = (r: Row) => r.name
const today = () => new Date().toISOString().slice(0, 10)
const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const customerRef: FieldDef = { key: 'customer_id', label: 'Customer', ref: { table: 'customers', label: byName } }
const salesperson: FieldDef = { key: 'assigned_to', label: 'Salesperson', ref: { table: 'company_users', label: byName } }
const statusColumn = { label: 'Status', key: 'status', render: (r: Row) => <Status value={r.status} /> }

/* ------------------------------------------------------------------ leads, enquiries, follow-ups */

function ConvertLead({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { run, busy } = useAction()
  if (record.customer_id) {
    return <Panel title="Customer"><Link className="text-sm font-semibold text-sapphire-700 hover:underline" to={`/customers?id=${record.customer_id}`}>Open the customer record</Link></Panel>
  }
  const convert = async () => {
    const ok = await run(async () => {
      const customer = await insert('customers', { name: record.name, phone: record.phone ?? '', email: record.email ?? '', city: record.city ?? '', status: 'active' })
      await update('leads', { id: record.id }, { status: 'converted', customer_id: customer.id }, record.row_version)
    }, 'Customer created.')
    if (ok) await reload()
  }
  return <Panel title="Customer" action={<Button size="sm" loading={busy} onClick={() => void convert()}>Convert to customer</Button>}><p className="text-sm text-silver-600">Not a customer yet.</p></Panel>
}

function QuoteEnquiry({ record }: { record: Row; reload: () => Promise<void> }) {
  return <Panel title="Quotation"><Link className="text-sm font-semibold text-sapphire-700 hover:underline" to={`/quotations?new=1&enquiry=${record.id}`}>Create a quotation for this enquiry</Link></Panel>
}

const base = { group: 'Sales & CRM', companyOwned: true, create: 'sales.manage', edit: 'sales.manage', order: '-created_at' }

export const SALES_RESOURCES: ResourceDef[] = [
  {
    ...base, key: 'leads', table: 'leads', title: 'Leads', singular: 'Lead', icon: Sprout,
    columns: [{ key: 'name', label: 'Name' }, { key: 'code', label: 'Code' }, { key: 'source', label: 'Source', render: (r, n) => n('source', r.source) }, { key: 'phone', label: 'Phone' }, statusColumn],
    fields: [
      { key: 'name', label: 'Name', required: true }, { key: 'contact_person', label: 'Contact person' }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email', type: 'email' }, { key: 'city', label: 'City' },
      { key: 'source', label: 'Source', type: 'select', options: opts('website', 'phone', 'referral', 'exhibition', 'indiamart', 'walk_in', 'other') },
      { key: 'status', label: 'Status', type: 'select', required: true, options: opts('new', 'contacted', 'qualified', 'converted', 'lost') },
      salesperson, { key: 'notes', label: 'Notes', type: 'textarea', full: true },
    ],
    defaults: { status: 'new' },
    extra: ConvertLead,
  },
  {
    ...base, key: 'enquiries', table: 'enquiries', title: 'Enquiries', singular: 'Enquiry', icon: MessageSquare,
    title_of: (r) => `Enquiry ${r.code}`,
    columns: [{ key: 'code', label: 'Code' }, { key: 'customer_id', label: 'Customer', render: (r, n) => n('customer_id', r.customer_id) }, { key: 'item_id', label: 'Product', render: (r, n) => n('item_id', r.item_id) }, { key: 'quantity', label: 'Quantity' }, statusColumn],
    fields: [
      { ...customerRef, required: true }, { key: 'item_id', label: 'Product', ref: { table: 'items', label: byName } }, { key: 'quantity', label: 'Quantity', type: 'number' },
      { key: 'required_date', label: 'Needed by', type: 'date' }, { key: 'status', label: 'Status', type: 'select', required: true, options: opts('open', 'quoted', 'closed') }, salesperson,
      { key: 'specifications', label: 'Requirement and specifications', type: 'textarea', full: true },
    ],
    defaults: { status: 'open' },
    extra: QuoteEnquiry,
  },
  {
    ...base, key: 'follow-ups', table: 'follow_ups', title: 'Follow-ups', singular: 'Follow-up', icon: PhoneCall, order: 'due_date',
    title_of: (r) => r.subject,
    columns: [{ key: 'subject', label: 'Subject' }, { key: 'kind', label: 'Type', render: (r, n) => n('kind', r.kind) }, { key: 'due_date', label: 'Due', render: (r) => <span className={r.status === 'planned' && r.due_date < today() ? 'font-semibold text-rose-700' : ''}>{formatDay(r.due_date)}</span> }, statusColumn],
    fields: [
      { key: 'subject', label: 'Subject', required: true }, { key: 'kind', label: 'Type', type: 'select', required: true, options: opts('call', 'meeting', 'email', 'visit') }, { key: 'due_date', label: 'Due date', type: 'date', required: true },
      customerRef, { key: 'lead_id', label: 'Lead', ref: { table: 'leads', label: byName, companyOnly: true } }, salesperson,
      { key: 'status', label: 'Status', type: 'select', required: true, options: opts('planned', 'done', 'cancelled') }, { key: 'notes', label: 'Notes / result', type: 'textarea', full: true },
    ],
    defaults: { kind: 'call', status: 'planned' },
  },
]

/* ------------------------------------------------------------------ quotations and sales orders */

interface Line {
  item_id: string
  description: string
  quantity: string | number
  rate: string | number
  discount: string | number
  tax: string | number
}
const blankLine: Line = { item_id: '', description: '', quantity: 1, rate: '', discount: 0, tax: 0 }

const round = (n: number) => Math.round(n * 100) / 100
const net = (l: Line) => round(Number(l.quantity || 0) * Number(l.rate || 0) * (1 - Number(l.discount || 0) / 100))
function totals(lines: Line[]) {
  const subtotal = round(lines.reduce((sum, l) => sum + net(l), 0))
  const tax = round(lines.reduce((sum, l) => sum + round((net(l) * Number(l.tax || 0)) / 100), 0))
  return { subtotal, tax, total: round(subtotal + tax) }
}

interface Kind {
  table: 'quotations' | 'sales_orders'
  title: string
  singular: string
  icon: typeof ShoppingCart
  until: string
  start: string
  /** Buttons offered at each status: [new status, button text]. */
  moves: Record<string, Array<[string, string]>>
}
const QUOTATION: Kind = {
  table: 'quotations', title: 'Quotations', singular: 'Quotation', icon: FileSpreadsheet, until: 'Valid until', start: 'draft',
  moves: { draft: [['sent', 'Mark as sent']], sent: [['accepted', 'Accepted'], ['rejected', 'Rejected'], ['draft', 'Revise']], rejected: [['draft', 'Revise']] },
}
const ORDER: Kind = {
  table: 'sales_orders', title: 'Sales orders', singular: 'Sales order', icon: ShoppingCart, until: 'Delivery date', start: 'confirmed',
  moves: { confirmed: [['in_progress', 'Start work'], ['cancelled', 'Cancel order']], in_progress: [['delivered', 'Mark delivered'], ['cancelled', 'Cancel order']] },
}

function downloadPdf(kind: Kind, record: Row, company: Row, customer: Row | undefined) {
  const lines = record.lines as Line[]
  const sum = totals(lines)
  const { blob } = buildPdf(
    { title: `${kind.singular} ${record.code}`, subtitle: company.name, meta: [`Date: ${formatDay(record.doc_date)}`, record.until_date ? `${kind.until}: ${formatDay(record.until_date)}` : ''].filter(Boolean) },
    [
      { title: 'Customer', sheet: 'Customer', layout: 'fields', columns: ['Field', 'Value'], rows: [['Name', record.customer_name], ['Address', [customer?.address, customer?.city].filter(Boolean).join(', ') || '—'], ['GSTIN', customer?.gstin || '—']] },
      { title: 'Items', sheet: 'Items', layout: 'table', columns: ['Description', 'Qty', 'Rate', 'Disc %', 'Tax %', 'Amount'], widths: [4, 1, 1.5, 1, 1, 1.6], rows: lines.map((l) => [l.description, Number(l.quantity), money(Number(l.rate)), Number(l.discount || 0), Number(l.tax || 0), money(net(l))]) },
      { title: 'Total', sheet: 'Total', layout: 'fields', columns: ['Field', 'Value'], rows: [['Amount before tax', money(sum.subtotal)], ['Tax', money(sum.tax)], [`Total (${company.currency || 'INR'})`, money(sum.total)]] },
      ...(record.terms ? [{ title: 'Terms', sheet: 'Terms', layout: 'fields' as const, columns: ['Field', 'Value'], rows: [['Terms', record.terms]] }] : []),
    ],
  )
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: url, download: `${record.code}.pdf` }).click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

interface Lookups {
  customers: Row[]
  items: Row[]
  taxes: Row[]
}

function lineFor(itemId: string, lookups: Lookups, quantity?: number): Line {
  const item = lookups.items.find((i) => i.id === itemId)
  const tax = lookups.taxes.find((t) => t.id === item?.tax_code_id)
  return { ...blankLine, item_id: itemId, description: item?.name ?? '', quantity: quantity || 1, tax: tax?.rate ?? 0 }
}

function SalesForm({ kind, record, initial, lookups, onSaved }: { kind: Kind; record: Row | null; initial: Row; lookups: Lookups; onSaved: (row: Row) => Promise<void> }) {
  const { company } = useSession()
  const navigate = useNavigate()
  const [, setParams] = useSearchParams()
  const { run, busy } = useAction()
  const [draft, setDraft] = useState<Row>(record ?? initial)
  const [lines, setLines] = useState<Line[]>((record ?? initial).lines ?? [blankLine])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const editable = !record || record.status === kind.start
  const customers: Array<[string, string]> = lookups.customers.filter((c) => c.status !== 'archived' || c.id === draft.customer_id).map((c) => [c.id, c.name])
  const fields: FieldDef[] = [
    { key: 'customer_id', label: 'Customer', type: 'select', required: true, options: customers },
    { key: 'doc_date', label: 'Date', type: 'date', required: true },
    { key: 'until_date', label: kind.until, type: 'date' },
    { key: 'terms', label: 'Terms and conditions', type: 'textarea', full: true },
  ]
  const sum = totals(lines)
  const setLine = (index: number, next: Partial<Line>) => setLines(lines.map((l, i) => (i === index ? { ...l, ...next } : l)))

  const values = (): Row => {
    const found = missing(fields, draft)
    setErrors(found)
    if (Object.keys(found).length) throw new Error('Fill in the required fields.')
    if (!lines.length || lines.some((l) => !l.description.trim() || !(Number(l.quantity) > 0) || !(Number(l.rate) >= 0) || l.rate === '')) throw new Error('Each line needs a description, a quantity and a rate.')
    if (lines.some((l) => Number(l.discount) < 0 || Number(l.discount) > 100 || Number(l.tax) < 0)) throw new Error('Discount must be 0 to 100 and tax cannot be negative.')
    return { ...toValues(fields, draft), customer_name: customers.find(([id]) => id === draft.customer_id)?.[1] ?? '', lines, total: sum.total }
  }

  /** Saves, and moves to another status when one is given. A closed record only changes status. */
  const save = async (status?: string) => {
    let saved: Row | undefined
    const ok = await run(async () => {
      const content = editable ? values() : {}
      saved = record
        ? await update(kind.table, { id: record.id }, { ...content, ...(status ? { status } : {}) }, record.row_version)
        : await insert(kind.table, { ...content, company_id: company!.id, status: kind.start, enquiry_id: initial.enquiry_id ?? null })
      if (!record && initial.enquiry_id) await update('enquiries', { id: initial.enquiry_id }, { status: 'quoted' })
    }, `${kind.singular} saved.`)
    if (ok && saved) await onSaved(saved)
  }

  const makeOrder = async () => {
    let order: Row | undefined
    const ok = await run(async () => {
      order = await insert('sales_orders', { company_id: company!.id, customer_id: record!.customer_id, customer_name: record!.customer_name, doc_date: today(), until_date: null, terms: record!.terms, lines: record!.lines, total: record!.total, status: 'confirmed', quotation_id: record!.id })
      await update('quotations', { id: record!.id }, { order_id: order.id }, record!.row_version)
    }, 'Sales order created.')
    if (ok && order) navigate(`/sales-orders?id=${order.id}`)
  }

  return (
    <>
      <BackLink onClick={() => setParams({})}>All {kind.title.toLowerCase()}</BackLink>
      <PageHeader
        title={record ? record.code : `New ${kind.singular.toLowerCase()}`}
        eyebrow={`Sales & CRM · ${kind.title}`}
        icon={<kind.icon className="h-5 w-5" />}
        actions={record ? (
          <span className="flex items-center gap-2">
            <Status value={record.status} />
            <Button variant="outline" icon={<Download className="h-4 w-4" />} onClick={() => downloadPdf(kind, record, company!, lookups.customers.find((c) => c.id === record.customer_id))}>PDF</Button>
          </span>
        ) : null}
      />
      <Panel><Fields fields={fields} draft={draft} onChange={setDraft} errors={errors} disabled={!editable} /></Panel>
      <Panel title="Items" action={editable ? <Button size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setLines([...lines, blankLine])}>Add line</Button> : null}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr>{['Product', 'Description', 'Qty', 'Rate', 'Disc %', 'Tax %', 'Amount', ''].map((h, i) => <th key={i} className="px-1 py-1.5 text-left text-[11px] font-bold tracking-wide text-silver-600 uppercase">{h}</th>)}</tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td className="w-48 px-1 py-1">
                    <Select aria-label="Product" disabled={!editable} value={l.item_id} onChange={(e) => setLine(i, { ...lineFor(e.target.value, lookups, Number(l.quantity)), rate: l.rate, discount: l.discount })}>
                      <option value="">—</option>
                      {lookups.items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </Select>
                  </td>
                  <td className="px-1 py-1"><Input aria-label="Description" disabled={!editable} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></td>
                  {(['quantity', 'rate', 'discount', 'tax'] as const).map((key) => (
                    <td key={key} className="w-24 px-1 py-1"><Input aria-label={label(key)} type="number" min="0" step="any" disabled={!editable} value={l[key]} onChange={(e) => setLine(i, { [key]: e.target.value })} /></td>
                  ))}
                  <td className="px-1 py-1 text-right font-semibold whitespace-nowrap text-navy-900">{money(net(l))}</td>
                  <td className="w-10 px-1 py-1">{editable && lines.length > 1 ? <Button size="icon" variant="ghost" aria-label="Remove line" onClick={() => setLines(lines.filter((_, x) => x !== i))}><Trash2 className="h-4 w-4 text-rose-600" /></Button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="mt-3 ml-auto grid w-fit grid-cols-2 gap-x-6 text-sm text-navy-800">
          <dt>Before tax</dt><dd className="text-right">{money(sum.subtotal)}</dd>
          <dt>Tax</dt><dd className="text-right">{money(sum.tax)}</dd>
          <dt className="font-bold text-navy-900">Total</dt><dd className="text-right font-bold text-navy-900">{money(sum.total)}</dd>
        </dl>
      </Panel>
      <Panel>
        <div className="flex flex-wrap justify-end gap-2">
          {record ? (kind.moves[record.status] ?? []).map(([status, text]) => (
            <Button key={status} variant="outline" disabled={busy} onClick={() => void save(status)}>{text}</Button>
          )) : null}
          {kind.table === 'quotations' && record?.status === 'accepted' ? (
            record.order_id ? <Link className="text-sm font-semibold text-sapphire-700 hover:underline" to={`/sales-orders?id=${record.order_id}`}>Open the sales order</Link> : <Button loading={busy} onClick={() => void makeOrder()}>Create sales order</Button>
          ) : null}
          {editable ? <Button loading={busy} onClick={() => void save()}>{record ? 'Save changes' : `Create ${kind.singular.toLowerCase()}`}</Button> : null}
        </div>
      </Panel>
    </>
  )
}

function SalesPage({ kind }: { kind: Kind }) {
  const { company } = useSession()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const { data, error, reload } = useLoad(async () => {
    const [records, customers, items, taxes, enquiries] = await Promise.all([
      list(kind.table, { company_id: company!.id }, '-created_at'),
      list('customers', {}, 'name'),
      list('items', {}, 'name'),
      list('tax_codes'),
      list('enquiries', { company_id: company!.id }),
    ])
    return { records, customers, items: items.filter((i) => i.status !== 'archived'), taxes, enquiries }
  }, [kind.table, company?.id])
  if (!data) return <Loading error={error} />

  const record = data.records.find((r) => r.id === params.get('id'))
  if (record || params.has('new')) {
    const enquiry = data.enquiries.find((e) => e.id === params.get('enquiry'))
    const initial: Row = {
      doc_date: today(),
      ...(enquiry ? { enquiry_id: enquiry.id, customer_id: enquiry.customer_id, lines: [lineFor(enquiry.item_id ?? '', data, enquiry.quantity)] } : {}),
    }
    return <SalesForm key={record ? `${record.id}:${record.row_version}` : 'new'} kind={kind} record={record ?? null} initial={initial} lookups={data} onSaved={async (row) => { await reload(); setParams({ id: row.id }, { replace: true }) }} />
  }

  const term = search.trim().toLowerCase()
  const shown = data.records.filter((r) => !term || `${r.code} ${r.customer_name} ${r.status}`.toLowerCase().includes(term))
  return (
    <>
      <PageHeader title={kind.title} eyebrow="Sales & CRM" icon={<kind.icon className="h-5 w-5" />} actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setParams({ new: '1' })}>New {kind.singular.toLowerCase()}</Button>} />
      <SearchInput value={search} onChange={setSearch} placeholder={`Search ${kind.title.toLowerCase()}…`} className="w-full sm:w-80" />
      <TableShell>
        <Table>
          <THead><tr>{['Number', 'Customer', 'Date', 'Total', 'Status'].map((h) => <Th key={h}>{h}</Th>)}</tr></THead>
          <TBody>
            {shown.map((r) => (
              <TR key={r.id} onClick={() => setParams({ id: r.id })}>
                <Td><button type="button" className="font-semibold text-navy-900 hover:underline">{r.code}</button></Td>
                <Td>{r.customer_name}</Td>
                <Td>{formatDay(r.doc_date)}</Td>
                <Td>{money(r.total ?? 0)}</Td>
                <Td><Status value={r.status} /></Td>
              </TR>
            ))}
            {shown.length === 0 ? <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-silver-600">No records.</td></tr> : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}

export const QuotationsPage = () => <SalesPage kind={QUOTATION} />
export const SalesOrdersPage = () => <SalesPage kind={ORDER} />
