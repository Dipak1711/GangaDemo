/** C7 screens: production completion (finished goods) and cost summaries. */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { list, rpc, type Row } from '@/erp/db'
import { ChildList, type ChildDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { money } from './kit'

const qtyText = (n: number) => Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 })
const th = (h: string) => <th key={h} className="px-2 py-1.5 text-left text-[11px] font-bold tracking-wide text-silver-600 uppercase">{h}</th>

function useBasics() {
  const { company } = useSession()
  return useLoad(async () => {
    const [items, units, warehouses] = await Promise.all([list('items'), list('units'), list('warehouses', { company_id: company!.id })])
    return { items, units, warehouses }
  }, [company?.id])
}

/* ------------------------------------------------------------------ production completion */

function Receive({ order, item, warehouses, remaining, reload }: { order: Row; item: Row | undefined; warehouses: Row[]; remaining: number; reload: () => Promise<unknown> }) {
  const { run, busy } = useAction()
  const [f, setF] = useState({ qty: String(remaining), batch: '', serial: '', warehouse: order.warehouse_id ?? '', note: '' })
  const tracking = item?.tracking ?? 'none'
  const save = async () => { if (await run(() => rpc('prod_receive_output', { p_order: order.id, p_qty: Number(f.qty), p_batch: f.batch, p_serial: f.serial, p_warehouse: f.warehouse || null, p_note: f.note }), 'Received.')) { setF({ ...f, qty: '', batch: '', serial: '', note: '' }); await reload() } }
  return (
    <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-silver-50 p-3 ring-1 ring-silver-200">
      <Input className="w-28" type="number" min="0" step="any" placeholder="Quantity" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} aria-label="Quantity received" />
      {tracking === 'batch' ? <Input className="w-36" placeholder="Batch number" value={f.batch} onChange={(e) => setF({ ...f, batch: e.target.value })} aria-label="Batch number" /> : null}
      {tracking === 'serial' ? <Input className="w-36" placeholder="Serial number" value={f.serial} onChange={(e) => setF({ ...f, serial: e.target.value })} aria-label="Serial number" /> : null}
      <Select className="w-48" value={f.warehouse} onChange={(e) => setF({ ...f, warehouse: e.target.value })} aria-label="Warehouse"><option value="">Warehouse…</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
      <Input className="w-48" placeholder="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Note" />
      <Button size="sm" loading={busy} disabled={!(Number(f.qty) > 0)} onClick={() => void save()}>Receive</Button>
    </div>
  )
}

export function CompletionPage() {
  const { company, can } = useSession()
  const { run, busy } = useAction()
  const basics = useBasics()
  const { data, error, reload } = useLoad(async () => {
    const [orders, outputs] = await Promise.all([list('prod_orders', { company_id: company!.id }, '-completed_at'), list('prod_outputs', { company_id: company!.id }, '-created_at')])
    const done = orders.filter((o) => ['completed', 'closed'].includes(o.status))
    const receivable: Record<string, number> = {}
    await Promise.all(done.map(async (o) => { receivable[o.id] = Number((await rpc('prod_order_receivable', { p_order: o.id })) ?? 0) }))
    return { done, outputs, receivable }
  }, [company?.id])
  if (!data || !basics.data) return <Loading error={error ?? basics.error} />
  const { items, units, warehouses } = basics.data
  return (
    <>
      <PageHeader title="Production Completion" eyebrow="Engineering & Production" />
      {data.done.length === 0 ? <Panel><p className="text-sm text-silver-600">No completed orders yet. An order completes after every job card is done and the final inspection is approved.</p></Panel> : null}
      {data.done.map((o) => {
        const item = items.find((i) => i.id === o.item_id)
        const outs = data.outputs.filter((x) => x.order_id === o.id)
        const received = outs.reduce((s, x) => s + Number(x.qty_good), 0)
        const receivable = data.receivable[o.id] ?? 0
        const remaining = receivable - received
        return (
          <Panel key={o.id} title={<span className="flex flex-wrap items-center gap-2"><Link className="hover:underline" to={`/production/orders?id=${o.id}`}>{o.code}</Link> · {item?.name} <Status value={o.status} /></span>}
            action={o.status === 'completed' && can('costing.manage') ? <Button size="sm" variant="outline" loading={busy} disabled={remaining > 0} onClick={() => void run(() => rpc('prod_order_close', { p_id: o.id }), 'Order closed with its cost.').then((ok) => { if (ok) void reload() })}>Close order</Button> : null}>
            <p className="text-sm text-navy-800">Ordered {qtyText(o.qty)} {units.find((u) => u.id === o.unit_id)?.code} · passed final inspection {qtyText(receivable)} · received {qtyText(received)} · still to receive {qtyText(Math.max(remaining, 0))}</p>
            {outs.length ? (
              <table className="mt-2 w-full max-w-2xl text-sm">
                <thead><tr>{['Date', 'Quantity', 'Batch / serial', 'Warehouse', 'Note'].map(th)}</tr></thead>
                <tbody className="divide-y divide-silver-200">{outs.map((x) => <tr key={x.id}><td className="px-2 py-1.5">{formatDay(x.received_on)}</td><td className="px-2 py-1.5">{qtyText(x.qty_good)}</td><td className="px-2 py-1.5">{x.batch_no || x.serial_no || '—'}</td><td className="px-2 py-1.5">{warehouses.find((w) => w.id === x.warehouse_id)?.name ?? '—'}</td><td className="px-2 py-1.5">{x.note || '—'}</td></tr>)}</tbody>
              </table>
            ) : null}
            {o.status === 'completed' && can('prod.shopfloor') && remaining > 0 ? <Receive order={o} item={item} warehouses={warehouses} remaining={remaining} reload={reload} /> : null}
            {o.status === 'completed' && remaining > 0 ? null : o.status === 'completed' ? <p className="mt-2 text-xs text-silver-600">All finished goods are received. Closing the order records its cost.</p> : null}
          </Panel>
        )
      })}
      <p className="text-xs text-silver-600">Stock is not connected yet: receipts are recorded here with their warehouse and do not change warehouse balances.</p>
    </>
  )
}

/* ------------------------------------------------------------------ cost summaries */

const rateFields: FieldDef[] = [
  { key: 'kind', label: 'Rate for', type: 'select', required: true, options: [['material', 'Material (per unit of the item)'], ['labour', 'Labour (per minute)'], ['overhead', 'Overhead (% of material + labour)']] },
  { key: 'item_id', label: 'Item (material rates only)', ref: { table: 'items', label: (r) => `${r.code} · ${r.name}` } },
  { key: 'rate', label: 'Rate', type: 'number', required: true },
  { key: 'effective_from', label: 'Effective from', type: 'date', required: true },
  { key: 'note', label: 'Note' },
]

function Preview({ order, onClose }: { order: Row; onClose: () => void }) {
  const { data, error } = useLoad(async () => (await rpc<Row[]>('prod_order_cost_preview', { p_id: order.id }))[0], [order.id])
  if (!data) return <Loading error={error} />
  const cell = (v: number | null) => (v === null || v === undefined ? 'Not entered' : money(v))
  return (
    <div className="mt-2 rounded-lg bg-silver-50 p-3 text-sm ring-1 ring-silver-200">
      <p className="text-navy-900">Material {cell(data.material)} · Labour {cell(data.labour)} · Overhead {cell(data.overhead)} · <strong>Total {money(data.total)}</strong>{data.unit_cost !== null ? ` · ${money(data.unit_cost)} per unit` : ''}</p>
      {data.missing ? <p className="mt-1 text-rose-700">No material rate for: {data.missing}. The order cannot be closed until it is entered.</p> : null}
      <Button className="mt-2" size="sm" variant="ghost" onClick={onClose}>Hide</Button>
    </div>
  )
}

export function CostsPage() {
  const { company, can } = useSession()
  const basics = useBasics()
  const [preview, setPreview] = useState<string | null>(null)
  const { data, error } = useLoad(async () => {
    const [orders, costs] = await Promise.all([list('prod_orders', { company_id: company!.id }, '-created_at'), list('prod_order_costs', { company_id: company!.id }, '-calculated_at')])
    return { orders, costs }
  }, [company?.id])
  if (!data || !basics.data) return <Loading error={error ?? basics.error} />
  const { items } = basics.data
  const rates: ChildDef = { title: 'Rates (entered manually)', table: 'prod_cost_rates', parentKey: 'company_id', order: '-effective_from', fields: rateFields }
  const waiting = data.orders.filter((o) => o.status === 'completed')
  const cell = (v: number | null) => (v === null ? 'Not entered' : money(v))
  return (
    <>
      <PageHeader title="Cost Summaries" eyebrow="Engineering & Production" />
      <Panel title="Closed orders">
        {data.costs.length === 0 ? <p className="text-sm text-silver-600">No closed orders yet.</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm">
            <thead><tr>{['Order', 'Product', 'Quantity', 'Material', 'Labour', 'Overhead', 'Total', 'Per unit'].map(th)}</tr></thead>
            <tbody className="divide-y divide-silver-200">
              {data.costs.map((c) => { const o = data.orders.find((x) => x.id === c.order_id); return (
                <tr key={c.id}><td className="px-2 py-1.5"><Link className="font-semibold text-sapphire-700 hover:underline" to={`/production/orders?id=${c.order_id}`}>{o?.code}</Link></td><td className="px-2 py-1.5">{items.find((i) => i.id === o?.item_id)?.name}</td><td className="px-2 py-1.5">{qtyText(c.qty_good)}</td><td className="px-2 py-1.5">{money(c.material_cost)}</td><td className="px-2 py-1.5">{cell(c.labour_cost)}</td><td className="px-2 py-1.5">{cell(c.overhead_cost)}</td><td className="px-2 py-1.5 font-semibold text-navy-900">{money(c.total_cost)}</td><td className="px-2 py-1.5">{money(c.unit_cost)}</td></tr>
              ) })}
            </tbody>
          </table></div>
        )}
      </Panel>
      <Panel title="Completed orders waiting to be closed">
        {waiting.length === 0 ? <p className="text-sm text-silver-600">None.</p> : (
          <ul className="divide-y divide-silver-200 text-sm">
            {waiting.map((o) => (
              <li key={o.id} className="py-2">
                <div className="flex flex-wrap items-center justify-between gap-2"><span><Link className="font-semibold text-sapphire-700 hover:underline" to={`/production/orders?id=${o.id}`}>{o.code}</Link> · {items.find((i) => i.id === o.item_id)?.name} · {label(o.status)}</span><Button size="sm" variant="outline" onClick={() => setPreview(preview === o.id ? null : o.id)}>Cost now</Button></div>
                {preview === o.id ? <Preview order={o} onClose={() => setPreview(null)} /> : null}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-silver-600">Close an order from Production Completion once all finished goods are received.</p>
      </Panel>
      <ChildList def={rates} parent={company!} editable={can('costing.manage')} />
    </>
  )
}
