/** C4 screens: production schedule (plans, open orders, material requirement, capacity) and production orders. */
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarRange, Factory, Rocket } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Textarea } from '@/components/ui/Form'
import { list, rpc, type Row } from '@/erp/db'
import { ChildList, ResourcePage, type ChildDef, type ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { itemLabel } from './kit'
import { OrderOperations } from './shopfloor'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const opts = (...codes: string[]): Array<[string, string]> => codes.map((c) => [c, label(c)])
const statusColumn = { label: 'Status', key: 'status', render: (r: Row) => <Status value={r.status} /> }
const unitTitle = (r: Row) => `${r.code} – ${r.name}`
const qtyText = (n: number) => Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 })

/** Names of items and units, loaded once for a panel. */
export function useNames() {
  const { data } = useLoad(async () => { const [items, units] = await Promise.all([list('items'), list('units')]); return { items, units } }, [])
  return { item: (id: string) => data?.items.find((i) => i.id === id)?.name ?? '…', unit: (id: string) => data?.units.find((u) => u.id === id)?.code ?? '' }
}

/* ------------------------------------------------------------------ orders */

function OrderActions({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const [reason, setReason] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const done = (work: () => Promise<unknown>, msg: string) => async () => { if (await run(work, msg)) { setCancelling(false); await reload() } }
  const s = record.status as string
  return (
    <Panel title={<span className="flex items-center gap-2">Order status <Status value={s} /></span>}>
      {s === 'cancelled' && record.cancel_reason ? <p className="mb-2 text-sm text-silver-600">Cancelled: {record.cancel_reason}</p> : null}
      <div className="flex flex-wrap items-start gap-2">
        {s === 'draft' && can('prod.manage') ? <Button icon={<Rocket className="h-4 w-4" />} loading={busy} onClick={() => void done(() => rpc('prod_order_release', { p_id: record.id }), 'Order released.')()}>Release to shop floor</Button> : null}
        {['draft', 'released'].includes(s) && can('prod.manage') ? (
          cancelling ? (
            <div className="flex w-full flex-col gap-2 sm:w-96">
              <Textarea rows={2} placeholder="Reason for cancelling" value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setCancelling(false)}>Back</Button><Button variant="outline" loading={busy} onClick={() => void done(() => rpc('prod_order_cancel', { p_id: record.id, p_reason: reason }), 'Order cancelled.')()}>Cancel order</Button></div>
            </div>
          ) : <Button variant="ghost" onClick={() => setCancelling(true)}>Cancel order</Button>
        ) : null}
        {s === 'draft' ? <p className="basis-full text-xs text-silver-600">Releasing copies the approved bill of materials into this order, so later revisions do not change it.</p> : null}
      </div>
    </Panel>
  )
}

function OrderComponents({ record }: { record: Row }) {
  const names = useNames()
  const { data, error } = useLoad(() => list('prod_order_components', { order_id: record.id }), [record.id, record.row_version])
  if (record.status === 'draft') return null
  return (
    <Panel title="Materials required">
      {!data ? <Loading error={error} /> : data.length === 0 ? <p className="text-sm text-silver-600">No components.</p> : (
        <table className="w-full max-w-xl text-sm">
          <tbody className="divide-y divide-silver-200">
            {data.map((c) => <tr key={c.id}><td className="py-1.5 text-navy-800">{names.item(c.item_id)}</td><td className="py-1.5 text-right text-navy-900">{qtyText(c.required_qty)} {names.unit(c.unit_id)}</td></tr>)}
          </tbody>
        </table>
      )}
    </Panel>
  )
}

export const ORDERS: ResourceDef = {
  key: 'orders', table: 'prod_orders', title: 'Production Orders', singular: 'Production order', icon: Factory, group: 'Engineering & Production',
  companyOwned: true, order: '-created_at', view: 'prod.read', create: 'prod.manage', edit: 'prod.manage',
  locked: (r) => r.status !== 'draft',
  columns: [{ key: 'code', label: 'Order' }, { key: 'item_id', label: 'Product', render: (r, n) => n('item_id', r.item_id) }, { key: 'qty', label: 'Quantity', render: (r, n) => `${qtyText(r.qty)} ${n('unit_id', r.unit_id)}` },
    { key: 'planned_start', label: 'Planned', render: (r) => `${formatDay(r.planned_start)} – ${formatDay(r.planned_end)}` }, { key: 'priority', label: 'Priority', render: (r) => <Status value={r.priority} /> }, statusColumn],
  fields: [
    { key: 'item_id', label: 'Product', required: true, readOnlyOnEdit: true, ref: { table: 'items', label: itemLabel } },
    { key: 'bom_id', label: 'Bill of materials (approved)', ref: { table: 'bom_headers', filter: { status: 'approved' }, label: (r) => `${r.code} · Rev ${r.revision_no}` } },
    text('qty', 'Quantity', { type: 'number', required: true }),
    { key: 'unit_id', label: 'Unit', required: true, ref: { table: 'units', label: unitTitle } },
    { key: 'plan_id', label: 'Production plan', ref: { table: 'prod_plans', companyOnly: true, label: (r) => `${r.code} · ${r.title}` } },
    { key: 'branch_id', label: 'Branch', ref: { table: 'branches', companyOnly: true, label: (r) => r.name } },
    { key: 'warehouse_id', label: 'Finished goods warehouse', ref: { table: 'warehouses', companyOnly: true, label: (r) => r.name } },
    text('planned_start', 'Planned start', { type: 'date' }), text('planned_end', 'Planned end', { type: 'date' }),
    { key: 'priority', label: 'Priority', type: 'select', required: true, options: opts('low', 'normal', 'high', 'urgent') },
    { key: 'customer_id', label: 'Customer (if made to order)', ref: { table: 'customers', label: (r) => r.name } },
    text('sales_ref', 'Sales order reference'),
    text('notes', 'Notes', { type: 'textarea', full: true }),
  ],
  defaults: { priority: 'normal' },
  title_of: (r) => `${r.code}`,
  extra: ({ record, reload }) => (
    <>
      <OrderActions record={record} reload={reload} />
      <OrderComponents record={record} />
      <OrderOperations record={record} reload={reload} />
    </>
  ),
}

/* ------------------------------------------------------------------ schedule */

export const PLANS: ResourceDef = {
  key: 'plans', table: 'prod_plans', title: 'Production plans', singular: 'Plan', icon: CalendarRange, group: 'Engineering & Production',
  companyOwned: true, order: '-period_start', view: 'prod.read', create: 'prod.manage', edit: 'prod.manage',
  locked: (r) => r.status !== 'draft',
  columns: [{ key: 'code', label: 'Plan' }, { key: 'title', label: 'Title' }, { key: 'period_start', label: 'Period', render: (r) => `${formatDay(r.period_start)} – ${formatDay(r.period_end)}` }, statusColumn],
  fields: [text('title', 'Title', { required: true }), text('period_start', 'From', { type: 'date', required: true }), text('period_end', 'To', { type: 'date', required: true }), text('notes', 'Notes', { type: 'textarea', full: true })],
  title_of: (r) => `${r.code} · ${r.title}`,
  extra: ({ record, reload }) => <PlanPanels record={record} reload={reload} />,
}

function PlanPanels({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const names = useNames()
  const { data } = useLoad(() => list('prod_orders', { plan_id: record.id }, 'planned_start'), [record.id])
  const move = (to: string) => async () => { if (await run(() => rpc('prod_plan_status', { p_id: record.id, p_status: to }), `Plan ${to}.`)) await reload() }
  return (
    <>
      <Panel title={<span className="flex items-center gap-2">Plan status <Status value={record.status} /></span>}
        action={can('prod.manage') && record.status !== 'closed' ? <Button size="sm" loading={busy} onClick={() => void move(record.status === 'draft' ? 'approved' : 'closed')()}>{record.status === 'draft' ? 'Approve plan' : 'Close plan'}</Button> : null}>
        <p className="text-sm text-silver-600">Orders are attached to a plan from the order's own page.</p>
      </Panel>
      <Panel title="Orders in this plan">
        {!data ? <Loading /> : data.length === 0 ? <p className="text-sm text-silver-600">None yet.</p> : (
          <ul className="divide-y divide-silver-200 text-sm">
            {data.map((o) => <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><Link className="font-semibold text-sapphire-700 hover:underline" to={`/production/orders?id=${o.id}`}>{o.code} · {names.item(o.item_id)} · {qtyText(o.qty)} {names.unit(o.unit_id)}</Link><span className="flex items-center gap-2 text-silver-600">{formatDay(o.planned_start)} – {formatDay(o.planned_end)} <Status value={o.status} /></span></li>)}
          </ul>
        )}
      </Panel>
    </>
  )
}

function Board() {
  const { company, can } = useSession()
  const names = useNames()
  const co = company!
  const { data, error } = useLoad(async () => {
    const from = new Date().toISOString().slice(0, 10)
    const to = new Date(Date.now() + 13 * 864e5).toISOString().slice(0, 10)
    const [orders, need, load] = await Promise.all([list('prod_orders', { company_id: co.id }, 'planned_start'), rpc<Row[]>('prod_material_requirement', { p_company: co.id }), rpc<Row[]>('prod_capacity_load', { p_company: co.id, p_from: from, p_to: to })])
    return { orders: orders.filter((o) => ['draft', 'released', 'in_progress'].includes(o.status)), need, load }
  }, [co.id])
  const capacity: ChildDef = { title: 'Workstation capacity (entered manually)', table: 'prod_capacity', parentKey: 'company_id', order: 'workstation',
    fields: [text('workstation', 'Machine or workstation', { required: true }), text('minutes_per_day', 'Minutes available per day', { type: 'number', required: true }), text('effective_from', 'From', { type: 'date', required: true })] }
  if (!data) return <Loading error={error} />
  return (
    <>
      <Panel title="Open orders">
        {data.orders.length === 0 ? <p className="text-sm text-silver-600">No open orders.</p> : (
          <ul className="divide-y divide-silver-200 text-sm">
            {data.orders.map((o) => <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><Link className="font-semibold text-sapphire-700 hover:underline" to={`/production/orders?id=${o.id}`}>{o.code} · {names.item(o.item_id)} · {qtyText(o.qty)} {names.unit(o.unit_id)}</Link><span className="flex items-center gap-2 text-silver-600">{formatDay(o.planned_start)} – {formatDay(o.planned_end)} <Status value={o.priority} /> <Status value={o.status} /></span></li>)}
          </ul>
        )}
      </Panel>
      <Panel title="Material requirement of released orders">
        {data.need.length === 0 ? <p className="text-sm text-silver-600">Nothing required.</p> : (
          <table className="w-full max-w-xl text-sm"><tbody className="divide-y divide-silver-200">
            {data.need.map((r) => <tr key={`${r.item_id}:${r.unit_id}`}><td className="py-1.5 text-navy-800">{names.item(r.item_id)}</td><td className="py-1.5 text-right text-navy-900">{qtyText(r.required)} {names.unit(r.unit_id)} <span className="text-silver-600">· {r.orders} order{Number(r.orders) === 1 ? '' : 's'}</span></td></tr>)}
          </tbody></table>
        )}
        <p className="mt-2 text-xs text-silver-600">Stock is not connected yet, so availability is not shown.</p>
      </Panel>
      <Panel title="Capacity over the next 14 days">
        {data.load.length === 0 ? <p className="text-sm text-silver-600">No open job cards and no capacity entered.</p> : (
          <table className="w-full max-w-2xl text-sm">
            <thead><tr>{['Workstation', 'Planned minutes', 'Available minutes', 'Load'].map((h) => <th key={h} className="py-1 text-left text-[11px] font-bold tracking-wide text-silver-600 uppercase">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-silver-200">
              {data.load.map((r) => { const pct = Number(r.available_minutes) > 0 ? Math.round((Number(r.planned_minutes) / Number(r.available_minutes)) * 100) : null; return <tr key={r.workstation}><td className="py-1.5 text-navy-900">{r.workstation}</td><td className="py-1.5">{qtyText(r.planned_minutes)}</td><td className="py-1.5">{Number(r.available_minutes) ? qtyText(r.available_minutes) : 'Not entered'}</td><td className={pct !== null && pct > 100 ? 'py-1.5 font-semibold text-rose-700' : 'py-1.5'}>{pct === null ? '—' : `${pct}%`}</td></tr> })}
            </tbody>
          </table>
        )}
      </Panel>
      <ChildList def={capacity} parent={co} editable={can('prod.manage')} />
    </>
  )
}

export const SchedulePage = () => {
  const [params] = useSearchParams()
  const detail = params.has('id') || params.has('new')
  return detail ? <ResourcePage def={PLANS} /> : <><ResourcePage def={PLANS} /><Board /></>
}
export const OrdersPage = () => <ResourcePage def={ORDERS} />
