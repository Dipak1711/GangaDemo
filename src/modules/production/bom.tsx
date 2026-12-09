/** C3 screens: bills of materials, their lines and operations, material requirement and approval. */
import { useState } from 'react'
import { Calculator, Layers } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Form'
import { list, rpc, type Row } from '@/erp/db'
import { ResourcePage, type ResourceDef } from '@/erp/resource'
import { useSession } from '@/erp/session'
import { label, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { ApprovalQueue, WorkflowPanel } from './kit'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const statusColumn = { label: 'Status', key: 'status', render: (r: Row) => <Status value={r.status} /> }
const itemTitle = (r: Row) => `${r.code} · ${r.name} (${label(r.item_type)})`
const unitTitle = (r: Row) => `${r.code} – ${r.name}`

const BOM_FN = { submit: 'bom_submit', decide: 'bom_decide', archive: 'bom_archive', revise: (r: Row) => rpc('bom_revise', { p_id: r.id }) }

/** What it takes to make a quantity: sub-assemblies opened up to raw materials and components. */
function Requirement({ record }: { record: Row }) {
  const { run, busy } = useAction()
  const [qty, setQty] = useState(String(record.base_qty))
  const [rows, setRows] = useState<Row[] | null>(null)
  const { data } = useLoad(async () => { const [items, units] = await Promise.all([list('items'), list('units')]); return { items, units } }, [])
  const name = (id: string) => data?.items.find((i) => i.id === id)?.name ?? '…'
  const unit = (id: string) => data?.units.find((u) => u.id === id)?.code ?? ''
  return (
    <Panel title="Material requirement">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-navy-800">To make</span>
        <Input className="w-28" type="number" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Quantity to make" />
        <Button size="sm" variant="outline" icon={<Calculator className="h-4 w-4" />} loading={busy} disabled={!(Number(qty) > 0)} onClick={() => void run(async () => setRows(await rpc<Row[]>('bom_explode', { p_bom: record.id, p_qty: Number(qty) })))}>Calculate</Button>
      </div>
      {rows ? (
        <table className="mt-3 w-full max-w-xl text-sm">
          <thead><tr><th className="py-1 text-left text-[11px] font-bold text-silver-600 uppercase">Material</th><th className="py-1 text-right text-[11px] font-bold text-silver-600 uppercase">Quantity</th></tr></thead>
          <tbody className="divide-y divide-silver-200">
            {rows.map((r) => <tr key={`${r.item_id}:${r.unit_id}`}><td className="py-1.5 text-navy-800">{name(r.item_id)}</td><td className="py-1.5 text-right text-navy-900">{Number(r.qty).toLocaleString('en-IN', { maximumFractionDigits: 3 })} {unit(r.unit_id)}</td></tr>)}
            {rows.length === 0 ? <tr><td colSpan={2} className="py-3 text-silver-600">No components.</td></tr> : null}
          </tbody>
        </table>
      ) : null}
      <p className="mt-2 text-xs text-silver-600">Stock is not connected yet, so only the quantity needed is shown, not what is available.</p>
    </Panel>
  )
}

export const BOMS: ResourceDef = {
  key: 'bom', table: 'bom_headers', title: 'BOM Management', singular: 'Bill of materials', icon: Layers, group: 'Engineering & Production',
  companyOwned: true, order: '-created_at', view: 'bom.read', create: 'bom.manage', edit: 'bom.manage',
  locked: (r) => r.status !== 'draft',
  columns: [{ key: 'code', label: 'Code' }, { key: 'item_id', label: 'Product', render: (r, n) => n('item_id', r.item_id) }, { key: 'revision_no', label: 'Rev', render: (r) => `Rev ${r.revision_no}` }, { key: 'base_qty', label: 'For quantity' }, statusColumn],
  fields: [
    { key: 'item_id', label: 'Product or sub-assembly', required: true, readOnlyOnEdit: true, ref: { table: 'items', label: itemTitle } },
    text('base_qty', 'For quantity', { type: 'number', required: true }),
    { key: 'unit_id', label: 'Unit', required: true, ref: { table: 'units', label: unitTitle } },
    { key: 'spec_id', label: 'Product specification (approved)', ref: { table: 'eng_specifications', filter: { status: 'approved' }, label: (r) => `${r.code} · ${r.title} · Rev ${r.revision_no}` } },
    { key: 'drawing_id', label: 'Drawing (its approved revision is recorded on submit)', ref: { table: 'eng_drawings', label: (r) => `${r.code} · ${r.title}` } },
    text('effective_from', 'Effective from', { type: 'date' }),
    text('notes', 'Notes', { type: 'textarea', full: true }),
  ],
  defaults: { base_qty: 1 },
  title_of: (r) => `${r.code} · Rev ${r.revision_no}`,
  children: [
    {
      title: 'Components', table: 'bom_lines', parentKey: 'bom_id', from: (p) => ({ company_id: p.company_id }), order: 'created_at',
      fields: [{ key: 'component_item_id', label: 'Material or component', required: true, ref: { table: 'items', label: itemTitle } }, text('qty', 'Quantity', { type: 'number', required: true }),
        { key: 'unit_id', label: 'Unit', required: true, ref: { table: 'units', label: unitTitle } }, text('scrap_percent', 'Scrap %', { type: 'number' }), text('note', 'Note')],
    },
    {
      title: 'Operations', table: 'bom_operations', parentKey: 'bom_id', from: (p) => ({ company_id: p.company_id }), order: 'seq',
      fields: [text('seq', 'Step', { type: 'number', required: true }), text('name', 'Operation', { required: true }), text('workstation', 'Machine or workstation'), text('standard_minutes', 'Standard minutes', { type: 'number' }), text('instructions', 'Work instruction', { type: 'textarea', full: true })],
    },
  ],
  extra: ({ record, reload }) => (
    <>
      <Requirement record={record} />
      <WorkflowPanel record={record} type="bom" fn={BOM_FN} manage="bom.manage" approve="bom.approve" reload={reload} />
    </>
  ),
}

export const BomPage = () => <ResourcePage def={BOMS} />

export function BomApprovalPage() {
  const { company, can } = useSession()
  const co = company!.id
  return (
    <ApprovalQueue
      title="BOM Revisions"
      can={can('bom.approve')}
      sources={[{
        label: 'Bill of materials',
        load: async () => { const [boms, items] = await Promise.all([list('bom_headers', { company_id: co, status: 'submitted' }, 'submitted_at'), list('items')]); return boms.map((b) => ({ ...b, _i: items.find((i) => i.id === b.item_id) })) },
        title: (r) => `${r.code} · ${r._i?.name ?? ''} · Rev ${r.revision_no}`,
        link: (r) => `/production/bom?id=${r.id}`,
        decide: (r, d, c) => rpc('bom_decide', { p_id: r.id, p_decision: d, p_comment: c }),
      }]}
    />
  )
}
