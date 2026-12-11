/** C5 screens: job cards, material consumption and work-in-progress. */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Play } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Checkbox, Input, Select } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { list, rpc, update, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad } from '@/erp/ui'

const qtyText = (n: number) => Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 })
const OPEN = ['released', 'in_progress']

function useNames() {
  const { data } = useLoad(async () => { const [items, units, employees] = await Promise.all([list('items'), list('units'), list('employees')]); return { items, units, employees } }, [])
  return {
    item: (id: string) => data?.items.find((i) => i.id === id)?.name ?? '…',
    unit: (id: string) => data?.units.find((u) => u.id === id)?.code ?? '',
    person: (id: string | null) => { const e = data?.employees.find((x) => x.id === id); return e ? [e.first_name, e.last_name].filter(Boolean).join(' ') : '—' },
    people: (data?.employees ?? []).filter((e) => e.status !== 'exited'),
  }
}

/* ------------------------------------------------------------------ job cards */

function CardActions({ card, reload }: { card: Row; reload: () => Promise<unknown> }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const [open, setOpen] = useState(false)
  const [good, setGood] = useState('')
  const [rejected, setRejected] = useState('0')
  const [note, setNote] = useState('')
  if (!can('prod.shopfloor')) return null
  if (card.status === 'pending') return <Button size="sm" icon={<Play className="h-4 w-4" />} loading={busy} onClick={() => void run(() => rpc('prod_job_card_start', { p_id: card.id }), 'Started.').then((ok) => { if (ok) void reload() })}>Start</Button>
  if (card.status !== 'in_progress') return null
  if (!open) return <Button size="sm" variant="outline" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => { setGood(String(card.qty_in)); setOpen(true) }}>Complete</Button>
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input className="w-24" type="number" min="0" step="any" value={good} onChange={(e) => setGood(e.target.value)} aria-label="Good quantity" placeholder="Good" />
      <Input className="w-24" type="number" min="0" step="any" value={rejected} onChange={(e) => setRejected(e.target.value)} aria-label="Rejected quantity" placeholder="Rejected" />
      <Input className="w-48" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" placeholder="Note" />
      <Button size="sm" loading={busy} onClick={() => void run(() => rpc('prod_job_card_complete', { p_id: card.id, p_good: Number(good || 0), p_rejected: Number(rejected || 0), p_note: note }), 'Completed.').then((ok) => { if (ok) { setOpen(false); void reload() } })}>Save</Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Back</Button>
    </div>
  )
}

function CardTable({ cards, reload, orderCode }: { cards: Row[]; reload: () => Promise<unknown>; orderCode?: (c: Row) => React.ReactNode }) {
  const names = useNames()
  const { can } = useSession()
  const { run } = useAction()
  const assign = (card: Row, id: string) => void run(() => update('prod_job_cards', { id: card.id }, { assigned_to: id || null }, card.row_version), 'Assigned.').then((ok) => { if (ok) void reload() })
  if (!cards.length) return <p className="text-sm text-silver-600">No job cards.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead><tr>{[orderCode ? 'Order' : '', 'Step', 'Operation', 'Workstation', 'Assigned to', 'Received', 'Good', 'Rejected', 'Status', ''].filter((h, i) => h || i > 0 || orderCode).map((h, i) => <th key={i} className="px-2 py-1.5 text-left text-[11px] font-bold tracking-wide text-silver-600 uppercase">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-silver-200">
          {cards.map((c) => (
            <tr key={c.id} className="align-top">
              {orderCode ? <td className="px-2 py-2">{orderCode(c)}</td> : null}
              <td className="px-2 py-2">{c.seq}{c.kind === 'rework' ? ' · rework' : ''}</td>
              <td className="px-2 py-2 font-semibold text-navy-900">{c.operation}{c.instructions ? <span className="block max-w-xs text-xs font-normal whitespace-pre-wrap text-silver-600">{c.instructions}</span> : null}</td>
              <td className="px-2 py-2">{c.workstation || '—'}</td>
              <td className="px-2 py-2">
                {can('prod.manage') && ['pending', 'in_progress'].includes(c.status) ? (
                  <Select value={c.assigned_to ?? ''} onChange={(e) => assign(c, e.target.value)} aria-label="Assigned to"><option value="">—</option>{names.people.map((p) => <option key={p.id} value={p.id}>{[p.first_name, p.last_name].filter(Boolean).join(' ')}</option>)}</Select>
                ) : names.person(c.assigned_to)}
              </td>
              <td className="px-2 py-2">{c.qty_in ? qtyText(c.qty_in) : '—'}</td>
              <td className="px-2 py-2">{c.status === 'completed' ? qtyText(c.qty_good) : '—'}</td>
              <td className="px-2 py-2">{c.status === 'completed' ? qtyText(c.qty_rejected) : '—'}</td>
              <td className="px-2 py-2"><Status value={c.status} /></td>
              <td className="px-2 py-2"><CardActions card={c} reload={reload} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function JobCardsPage() {
  const { company } = useSession()
  const [mine, setMine] = useState(false)
  const { data, error, reload } = useLoad(async () => {
    const [orders, cards, me] = await Promise.all([list('prod_orders', { company_id: company!.id }), list('prod_job_cards', { company_id: company!.id }, 'seq'), list('employees', { company_id: company!.id })])
    return { orders: orders.filter((o) => OPEN.includes(o.status)), cards, me }
  }, [company?.id])
  const { userId } = useSession()
  if (!data) return <Loading error={error} />
  const myEmployee = data.me.find((e) => e.user_id === userId)?.id
  const byOrder = new Map(data.orders.map((o) => [o.id, o]))
  const cards = data.cards.filter((c) => byOrder.has(c.order_id) && c.status !== 'cancelled' && (!mine || c.assigned_to === myEmployee) && c.status !== 'completed')
  return (
    <>
      <PageHeader title="Job Cards" eyebrow="Engineering & Production" />
      <Checkbox label="Only cards assigned to me" checked={mine} onChange={(e) => setMine(e.target.checked)} />
      <Panel title="Open job cards"><CardTable cards={cards} reload={reload} orderCode={(c) => <Link className="font-semibold text-sapphire-700 hover:underline" to={`/production/orders?id=${c.order_id}`}>{byOrder.get(c.order_id)?.code}</Link>} /></Panel>
    </>
  )
}

/* ------------------------------------------------------------------ material */

function MaterialPanel({ order, reload, bare }: { order: Row; reload?: () => Promise<unknown>; bare?: boolean }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const names = useNames()
  const [form, setForm] = useState({ item: '', kind: 'issue', qty: '', note: '', override: '' })
  const { data, error, reload: refresh } = useLoad(async () => {
    const [materials, moves] = await Promise.all([rpc<Row[]>('prod_order_materials', { p_order: order.id }), list('prod_material_movements', { order_id: order.id }, '-created_at')])
    return { materials, moves }
  }, [order.id, order.row_version])
  const canMove = can('prod.shopfloor') && OPEN.includes(order.status)
  if (!data) return <Loading error={error} />
  const save = async () => {
    const ok = await run(() => rpc('prod_material_move', { p_order: order.id, p_item: form.item, p_qty: Number(form.qty), p_kind: form.kind, p_note: form.note, p_override: form.override }), 'Recorded.')
    if (ok) { setForm({ ...form, qty: '', note: '', override: '' }); await refresh(); await reload?.() }
  }
  const body = (
    <>
      {data.materials.length === 0 ? <p className="text-sm text-silver-600">No materials.</p> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
          <thead><tr>{['Material', 'Required', 'Issued', 'Returned', 'Scrapped', 'With order'].map((h) => <th key={h} className="px-2 py-1.5 text-left text-[11px] font-bold tracking-wide text-silver-600 uppercase">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-silver-200">{data.materials.map((m) => <tr key={m.item_id}><td className="px-2 py-1.5 text-navy-900">{names.item(m.item_id)}</td>{['required', 'issued', 'returned', 'scrapped', 'with_order'].map((k) => <td key={k} className="px-2 py-1.5">{qtyText(m[k])} {names.unit(m.unit_id)}</td>)}</tr>)}</tbody>
        </table></div>
      )}
      {canMove ? (
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-silver-50 p-3 ring-1 ring-silver-200">
          <Select className="w-52" value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} aria-label="Material"><option value="">Material…</option>{data.materials.map((m) => <option key={m.item_id} value={m.item_id}>{names.item(m.item_id)}</option>)}</Select>
          <Select className="w-32" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} aria-label="Kind"><option value="issue">Issue</option><option value="return">Return</option><option value="scrap">Scrap</option></Select>
          <Input className="w-28" type="number" min="0" step="any" placeholder="Quantity" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} aria-label="Quantity" />
          <Input className="w-48" placeholder="Note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} aria-label="Note" />
          {can('prod.manage') ? <Input className="w-56" placeholder="Reason to allow more than 5% over" value={form.override} onChange={(e) => setForm({ ...form, override: e.target.value })} aria-label="Over-issue reason" /> : null}
          <Button size="sm" loading={busy} disabled={!form.item || !(Number(form.qty) > 0)} onClick={() => void save()}>Record</Button>
        </div>
      ) : null}
      <p className="mt-2 text-xs text-silver-600">Stock is not connected yet: these records stay with the order and do not change warehouse balances.</p>
      {data.moves.length ? (
        <ul className="mt-3 divide-y divide-silver-200 text-sm">
          {data.moves.slice(0, 20).map((m) => <li key={m.id} className="flex flex-wrap justify-between gap-2 py-1.5"><span><strong className="text-navy-900">{label(m.kind)}</strong> {qtyText(m.qty)} {names.unit(m.unit_id)} · {names.item(m.item_id)}{m.note ? ` · ${m.note}` : ''}</span><span className="text-silver-600">{formatWhen(m.created_at)}</span></li>)}
        </ul>
      ) : null}
    </>
  )
  return bare ? body : <Panel title="Material issue and consumption">{body}</Panel>
}

/** Job cards, material and completion of one order, shown on the order's page once it is released. */
export function OrderOperations({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const { data, error, reload: refresh } = useLoad(() => list('prod_job_cards', { order_id: record.id }, 'seq'), [record.id, record.row_version])
  if (record.status === 'draft' || record.status === 'cancelled') return null
  const again = async () => { await refresh(); await reload() }
  const ready = record.status === 'in_progress' && data && data.length > 0 && !data.some((c) => ['pending', 'in_progress'].includes(c.status))
  return (
    <>
      <Panel title="Job cards" action={ready && can('prod.shopfloor') ? <Button size="sm" loading={busy} onClick={() => void run(() => rpc('prod_order_complete', { p_id: record.id }), 'Order completed.').then((ok) => { if (ok) void reload() })}>Complete order</Button> : null}>
        {!data ? <Loading error={error} /> : <CardTable cards={data} reload={again} />}
      </Panel>
      <MaterialPanel order={record} reload={reload} />
    </>
  )
}

export function ConsumptionPage() {
  const { company } = useSession()
  const [orderId, setOrderId] = useState('')
  const names = useNames()
  const { data, error } = useLoad(async () => (await list('prod_orders', { company_id: company!.id }, '-created_at')).filter((o) => OPEN.includes(o.status)), [company?.id])
  if (!data) return <Loading error={error} />
  const order = data.find((o) => o.id === orderId)
  return (
    <>
      <PageHeader title="Material Consumption" eyebrow="Engineering & Production" />
      <Select className="w-full sm:w-96" value={orderId} onChange={(e) => setOrderId(e.target.value)} aria-label="Production order"><option value="">Choose a production order…</option>{data.map((o) => <option key={o.id} value={o.id}>{o.code} · {names.item(o.item_id)} · {qtyText(o.qty)} {names.unit(o.unit_id)}</option>)}</Select>
      {order ? <Panel title={`Materials of ${order.code}`}><MaterialPanel order={order} bare /></Panel> : <Panel><p className="text-sm text-silver-600">{data.length ? 'Choose an order to issue or return material.' : 'No released orders.'}</p></Panel>}
    </>
  )
}

/* ------------------------------------------------------------------ work in progress */

export function WipPage() {
  const { company } = useSession()
  const names = useNames()
  const { data, error } = useLoad(async () => {
    const [orders, cards, moves, comps] = await Promise.all([list('prod_orders', { company_id: company!.id }, 'planned_start'), list('prod_job_cards', { company_id: company!.id }, 'seq'), list('prod_material_movements', { company_id: company!.id }), list('prod_order_components', { company_id: company!.id })])
    return { orders: orders.filter((o) => [...OPEN, 'completed'].includes(o.status)), cards, moves, comps }
  }, [company?.id])
  if (!data) return <Loading error={error} />
  return (
    <>
      <PageHeader title="Work-in-Progress" eyebrow="Engineering & Production" />
      <Panel>
        {data.orders.length === 0 ? <p className="text-sm text-silver-600">Nothing in progress.</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm">
            <thead><tr>{['Order', 'Product', 'Quantity', 'Operations done', 'Now at', 'Materials issued', 'Planned end', 'Status'].map((h) => <th key={h} className="px-2 py-1.5 text-left text-[11px] font-bold tracking-wide text-silver-600 uppercase">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-silver-200">
              {data.orders.map((o) => {
                const cs = data.cards.filter((c) => c.order_id === o.id && c.status !== 'cancelled')
                const now = cs.find((c) => c.status === 'in_progress') ?? cs.find((c) => c.status === 'pending')
                const comps = data.comps.filter((c) => c.order_id === o.id)
                const issued = comps.filter((c) => data.moves.some((m) => m.order_id === o.id && m.item_id === c.item_id && m.kind === 'issue')).length
                return (
                  <tr key={o.id}>
                    <td className="px-2 py-2"><Link className="font-semibold text-sapphire-700 hover:underline" to={`/production/orders?id=${o.id}`}>{o.code}</Link></td>
                    <td className="px-2 py-2">{names.item(o.item_id)}</td>
                    <td className="px-2 py-2">{qtyText(o.qty)} {names.unit(o.unit_id)}</td>
                    <td className="px-2 py-2">{cs.filter((c) => c.status === 'completed').length} of {cs.length}</td>
                    <td className="px-2 py-2">{now ? now.operation : '—'}</td>
                    <td className="px-2 py-2">{issued} of {comps.length} materials</td>
                    <td className="px-2 py-2">{formatDay(o.planned_end)}</td>
                    <td className="px-2 py-2"><Status value={o.status} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table></div>
        )}
      </Panel>
    </>
  )
}
