/** Stock operations: material issue, returns, transfers, adjustments and physical audits. All of them post to the stock ledger. */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeftRight, ClipboardCheck, PackageMinus, PackagePlus, Scale } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Form'
import { list, rpc, update, type Row } from '@/erp/db'
import { ResourcePage, type ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { formatDay, Loading, Panel, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { ActionRow, byName, isoDay, PurchaseTimeline, qty, StatusPanel, useLookups, type ActionDef } from './shared'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
type Kind = 'issue' | 'return' | 'transfer' | 'adjustment' | 'audit'
const BIN = (key: string, label: string): FieldDef => ({ key, label, ref: { table: 'storage_locations', companyOnly: true, label: (r) => `${r.code}${r.rack ? ` · ${r.rack}` : ''}`, where: (r) => r.status === 'active' } })
const ITEM: FieldDef = { key: 'item_id', label: 'Item', required: true, ref: { table: 'items', label: (r) => `${r.code} · ${r.name}`, where: (r) => r.status === 'active' } }

function CountSheet({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const lookups = useLookups()
  const { run, busy } = useAction()
  const [counts, setCounts] = useState<Record<string, string>>({})
  const { data, error, reload: again } = useLoad(() => list('stock_document_lines', { document_id: record.id }, 'sort_order'), [record.id, record.row_version, record.status])
  if (!data) return <Loading error={error} />
  const draft = record.status === 'draft'
  return (
    <Panel title="Count sheet" action={draft ? <Button size="sm" loading={busy} disabled={!Object.keys(counts).length} onClick={() => void run(async () => { for (const [id, v] of Object.entries(counts)) await update('stock_document_lines', { id }, { counted_qty: v === '' ? null : Number(v) }); setCounts({}); await again(); await reload() }, 'Counts saved.')}>Save counts</Button> : null}>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Item</th><th className="text-right">System quantity</th><th className="text-right">Counted</th><th className="text-right">Difference</th></tr></thead>
        <tbody>
          {data.map((l) => {
            const c = counts[l.id] ?? (l.counted_qty === null ? '' : String(l.counted_qty)); const diff = c === '' ? null : Number(c) - Number(l.system_qty ?? 0)
            return (
              <tr key={l.id} className="border-t border-silver-200">
                <td className="py-1">{lookups.name('itemCode', l.item_id)}</td><td className="text-right">{qty(l.system_qty)}</td>
                <td className="text-right">{draft ? <Input className="ml-auto w-24 text-right" type="number" min="0" aria-label="Counted" value={c} onChange={(e) => setCounts({ ...counts, [l.id]: e.target.value })} /> : c === '' ? '—' : qty(c)}</td>
                <td className={`text-right ${diff ? 'font-semibold text-rose-700' : ''}`}>{diff === null ? '—' : `${diff > 0 ? '+' : ''}${qty(diff)}`}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Panel>
  )
}

function StockCheck({ record }: { record: Row }) {
  const { company } = useSession()
  const lookups = useLookups()
  const { data } = useLoad(async () => {
    const [lines, summary] = await Promise.all([list('stock_document_lines', { document_id: record.id }, 'sort_order'), rpc<Row[]>('inv_stock_summary', { p_company: company!.id })])
    return { lines, summary }
  }, [record.id, record.row_version])
  if (!data || !data.lines.length) return null
  return (
    <Panel title="Stock check before posting">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-silver-600"><th className="py-1">Item</th><th className="text-right">Requested</th><th className="text-right">Available in {lookups.name('warehouse', record.warehouse_id)}</th><th /></tr></thead>
        <tbody>{data.lines.map((l) => { const a = Number(data.summary.find((s) => s.item_id === l.item_id && s.warehouse_id === record.warehouse_id)?.available ?? 0); return <tr key={l.id} className="border-t border-silver-200"><td className="py-1">{lookups.name('itemCode', l.item_id)}</td><td className="text-right">{qty(l.qty)}</td><td className="text-right">{qty(a)}</td><td className={`text-right ${Number(l.qty) > a ? 'font-semibold text-rose-700' : 'text-emerald-700'}`}>{Number(l.qty) > a ? 'Not enough' : 'Enough'}</td></tr> })}</tbody>
      </table>
    </Panel>
  )
}

function DocExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  const lookups = useLookups()
  const [comment, setComment] = useState('')
  const st: string = record.status
  const t: Kind = record.doc_type
  const manage = can('inventory.manage')
  const actions: ActionDef[] = []
  if (manage && st === 'draft') {
    if (t === 'adjustment' || t === 'audit') actions.push({ text: 'Submit for approval', fn: 'inv_doc_submit', args: { p_id: record.id }, done: 'Submitted.', outline: false })
    else actions.push({ text: 'Post to stock', fn: 'inv_doc_post', args: { p_id: record.id }, done: 'Posted. Stock is updated.', outline: false })
  }
  if (manage && ['draft', 'pending_approval'].includes(st)) actions.push({ text: 'Cancel', fn: 'inv_doc_cancel', args: (r) => ({ p_id: record.id, p_reason: r }), done: 'Cancelled.', reason: true })
  const decide = (d: string): ActionDef => ({ text: d === 'approved' ? 'Approve and post' : 'Reject', fn: 'inv_doc_decide', args: (r) => ({ p_id: record.id, p_decision: d, p_comment: d === 'approved' ? comment : r }), done: d === 'approved' ? 'Approved and posted.' : 'Rejected.', reason: d === 'rejected', outline: d === 'approved' ? false : true })
  return (
    <>
      <StatusPanel status={st} facts={<><span>{lookups.name('warehouse', record.warehouse_id)}{record.to_warehouse_id ? ` → ${lookups.name('warehouse', record.to_warehouse_id)}` : ''} · {formatDay(record.doc_date)}</span>{record.reason ? <span>Reason: {record.reason}</span> : null}{record.decision_comment ? <span>Decision: {record.decision_comment}</span> : null}</>}>
        <ActionRow actions={actions} reload={reload} />
      </StatusPanel>
      {st === 'pending_approval' && can('inventory.approve') ? (
        <Panel title="Approval">
          <div className="flex flex-col gap-2"><Input className="w-80" aria-label="Comment" placeholder="Comment (optional for approval)" value={comment} onChange={(e) => setComment(e.target.value)} /><ActionRow actions={[decide('approved'), decide('rejected')]} reload={reload} /></div>
        </Panel>
      ) : null}
      {t === 'audit' ? <CountSheet record={record} reload={reload} /> : null}
      {st === 'draft' && ['issue', 'transfer'].includes(t) ? <StockCheck record={record} /> : null}
      <PurchaseTimeline type="stock_document" id={record.id} />
    </>
  )
}

const TITLES: Record<Kind, [string, string, typeof PackageMinus]> = {
  issue: ['Material issue', 'Issue', PackageMinus], return: ['Material return', 'Return', PackagePlus], transfer: ['Stock transfers', 'Transfer', ArrowLeftRight], adjustment: ['Stock adjustments', 'Adjustment', Scale], audit: ['Physical audits', 'Audit', ClipboardCheck],
}

function docDef(type: Kind): ResourceDef {
  const [title, singular, icon] = TITLES[type]
  const lineFields: FieldDef[] = type === 'audit'
    ? [ITEM, text('counted_qty', 'Counted quantity', { type: 'number' }), BIN('location_id', 'Bin'), text('batch_no', 'Batch'), text('note', 'Note')]
    : [ITEM, text('qty', type === 'adjustment' ? 'Quantity to add (+) or remove (−)' : 'Quantity', { type: 'number', required: true }), BIN('location_id', type === 'transfer' ? 'From bin' : 'Bin'), ...(type === 'transfer' ? [BIN('to_location_id', 'To bin')] : []), text('batch_no', 'Batch'), text('note', 'Note')]
  return {
    key: `inventory-${type}`, table: 'stock_documents', title, singular, icon, group: 'Purchase & Warehouse', order: '-created_at', companyOwned: true,
    view: 'inventory.read', create: 'inventory.manage', edit: 'inventory.manage', filter: (r) => r.doc_type === type, locked: (r) => r.status !== 'draft',
    columns: [
      { key: 'code', label: singular }, { key: 'warehouse_id', label: type === 'transfer' ? 'From' : 'Warehouse', render: (r, n) => n('warehouse_id', r.warehouse_id) },
      ...(type === 'transfer' ? [{ key: 'to_warehouse_id', label: 'To', render: (r: Row, n: (f: string, id: string) => string) => n('to_warehouse_id', r.to_warehouse_id) }] : []),
      { key: 'doc_date', label: 'Date', render: (r) => formatDay(r.doc_date) }, { key: 'reason', label: type === 'issue' || type === 'return' ? 'Used for' : 'Reason', render: (r) => r.reason || '—' },
      { key: 'status', label: 'Status', render: (r) => <span className="capitalize">{r.status.replace(/_/g, ' ')}</span> },
    ],
    fields: [
      { key: 'doc_type', label: 'Type', type: 'select', required: true, readOnlyOnEdit: true, options: [[type, singular]] },
      { key: 'warehouse_id', label: type === 'transfer' ? 'From warehouse' : 'Warehouse', required: true, ref: { table: 'warehouses', companyOnly: true, label: byName, where: (r) => r.status === 'active' } },
      ...(type === 'transfer' ? [{ key: 'to_warehouse_id', label: 'To warehouse', required: true, ref: { table: 'warehouses', companyOnly: true, label: byName, where: (r: Row) => r.status === 'active' } } as FieldDef] : []),
      text('doc_date', 'Date', { type: 'date', required: true }),
      ...(type === 'issue' || type === 'return' ? [{ key: 'prod_order_id', label: 'Production order (leave blank for other use)', readOnlyOnEdit: true, ref: { table: 'prod_orders', companyOnly: true, label: (r: Row) => r.code ?? r.id, where: (r: Row) => ['released', 'in_progress'].includes(r.status) } } as FieldDef] : []),
      text('reason', type === 'adjustment' || type === 'audit' ? 'Reason (required)' : 'Used for', { required: type === 'adjustment' || type === 'audit', full: true }), text('notes', 'Notes', { type: 'textarea', full: true }),
    ],
    defaults: { doc_type: type, doc_date: isoDay(), ...(type === 'audit' ? { reason: 'Physical stock count' } : {}) },
    children: [{ title: type === 'audit' ? 'Items counted that were not on the sheet' : 'Items', table: 'stock_document_lines', parentKey: 'document_id', order: 'sort_order', from: (p) => ({ company_id: p.company_id }), fields: lineFields }],
    extra: DocExtra,
  }
}

export const STOCK_DOCS: Record<Kind, ResourceDef> = { issue: docDef('issue'), return: docDef('return'), transfer: docDef('transfer'), adjustment: docDef('adjustment'), audit: docDef('audit') }

export function StockDocPage({ type }: { type: Kind }) {
  const { can } = useSession()
  const { run, busy } = useAction()
  const navigate = useNavigate()
  const lookups = useLookups()
  const [wh, setWh] = useState('')
  const [why, setWhy] = useState('Physical stock count')
  return (
    <>
      {type === 'audit' && can('inventory.manage') ? (
        <Panel title="Start a physical audit">
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Warehouse" value={wh} onChange={(e) => setWh(e.target.value)}><option value="">Warehouse to count…</option>{(lookups.data?.warehouses ?? []).filter((w) => w.status === 'active').map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
            <Input className="w-64" aria-label="Reason" value={why} onChange={(e) => setWhy(e.target.value)} />
            <Button loading={busy} disabled={!wh} onClick={() => void run(async () => { const id = await rpc<string>('inv_audit_start', { p_warehouse: wh, p_reason: why }); navigate(`/inventory/audits?id=${id}`) }, 'Audit started with the system quantities. Enter the counts.')}>Start audit</Button>
          </div>
        </Panel>
      ) : null}
      <ResourcePage key={`inventory-${type}`} def={STOCK_DOCS[type]} />
    </>
  )
}
