/** C1 and C2 screens: products, specifications, drawings and their approval. */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FileText, Package, PencilRuler } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Form'
import { list, rpc, update, type Row } from '@/erp/db'
import { ChildList, ResourcePage, type ChildDef, type ResourceDef } from '@/erp/resource'
import { RESOURCES } from '@/erp/resources'
import { DocumentPanel } from '@/erp/documents'
import { useSession } from '@/erp/session'
import { label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { ApprovalQueue, itemLabel, WorkflowPanel } from './kit'

const text = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, ...extra })
const opts = (...codes: string[]): Array<[string, string]> => codes.map((c) => [c, label(c)])
const statusColumn = { label: 'Status', key: 'status', render: (r: Row) => <Status value={r.status} /> }
const itemRef = { table: 'items', label: itemLabel }

/* ------------------------------------------------------------------ products */

/** The item types that are made in-house. */
export const PRODUCT_TYPES = ['product', 'semi_finished']

function ProductPanels({ record }: { record: Row }) {
  const { company, can } = useSession()
  const { data } = useLoad(async () => {
    const [specs, drawings] = await Promise.all([list('eng_specifications', { item_id: record.id }, '-created_at'), list('eng_drawings', { item_id: record.id }, 'code')])
    return { specs, drawings }
  }, [record.id])
  const configs: ChildDef = {
    title: 'Configurations', table: 'eng_product_configs', parentKey: 'item_id', from: () => ({ company_id: company!.id }), order: 'name',
    fields: [text('name', 'Configuration', { required: true }), text('attributes', 'Attributes (size, finish, options…)', { type: 'textarea', full: true }), { key: 'status', label: 'Status', type: 'select', required: true, options: opts('active', 'inactive', 'archived') }],
  }
  return (
    <>
      <ChildList def={configs} parent={record} editable={can('eng.manage')} />
      <Panel title="Specifications and drawings">
        {!data ? <Loading /> : data.specs.length + data.drawings.length === 0 ? <p className="text-sm text-silver-600">None yet.</p> : (
          <ul className="divide-y divide-silver-200 text-sm">
            {data.specs.map((s) => <li key={s.id} className="flex items-center justify-between gap-2 py-2"><Link className="font-semibold text-sapphire-700 hover:underline" to={`/production/specs?id=${s.id}`}>{s.code} · {s.title} · Rev {s.revision_no}</Link><Status value={s.status} /></li>)}
            {data.drawings.map((d) => <li key={d.id} className="flex items-center justify-between gap-2 py-2"><Link className="font-semibold text-sapphire-700 hover:underline" to={`/production/drawings?id=${d.id}`}>{d.code} · {d.title}</Link><span className="text-silver-600">{label(d.drawing_type)}</span></li>)}
          </ul>
        )}
      </Panel>
      {can('document.read') && company ? <DocumentPanel companyId={company.id} entityType="item" entityId={record.id} /> : null}
    </>
  )
}

const items = RESOURCES.find((r) => r.key === 'items')!
export const PRODUCTS: ResourceDef = {
  ...items,
  key: 'products', title: 'Product Management', singular: 'Product', icon: Package, group: 'Engineering & Production',
  shared: false, view: 'eng.read', create: 'items.manage', edit: 'items.manage',
  filter: (r) => PRODUCT_TYPES.includes(r.item_type),
  fields: items.fields.map((f) => (f.key === 'item_type' ? { ...f, options: opts(...PRODUCT_TYPES) } : f)),
  extra: ProductPanels,
}

/* ------------------------------------------------------------------ specifications */

const SPEC_FN = { submit: 'eng_spec_submit', decide: 'eng_spec_decide', archive: 'eng_spec_archive', revise: (r: Row) => rpc('eng_spec_revise', { p_id: r.id }) }

export const SPECS: ResourceDef = {
  key: 'specs', table: 'eng_specifications', title: 'Product Specifications', singular: 'Specification', icon: FileText, group: 'Engineering & Production',
  companyOwned: true, order: '-created_at', view: 'eng.read', create: 'eng.manage', edit: 'eng.manage',
  locked: (r) => r.status !== 'draft',
  columns: [{ key: 'code', label: 'Code' }, { key: 'title', label: 'Title' }, { key: 'item_id', label: 'Product', render: (r, n) => n('item_id', r.item_id) }, { key: 'revision_no', label: 'Rev', render: (r) => `Rev ${r.revision_no}` }, statusColumn],
  fields: [
    { key: 'item_id', label: 'Product', required: true, readOnlyOnEdit: true, ref: { table: 'items', label: itemLabel } },
    text('title', 'Title', { required: true }),
    text('description', 'Description, standards and manufacturing method', { type: 'textarea', full: true }),
  ],
  title_of: (r) => `${r.code} · ${r.title} · Rev ${r.revision_no}`,
  children: [{
    title: 'Parameters', table: 'eng_spec_parameters', parentKey: 'spec_id', from: (p) => ({ company_id: p.company_id }), order: 'created_at',
    fields: [text('parameter', 'Parameter', { required: true }), text('value', 'Value'), text('unit', 'Unit'), text('min_value', 'Min', { type: 'number' }), text('max_value', 'Max', { type: 'number' }),
      { key: 'inspect', label: 'Inspect', type: 'checkbox' }],
  }],
  extra: ({ record, reload }) => <WorkflowPanel record={record} type="eng_spec" fn={SPEC_FN} manage="eng.manage" approve="eng.approve" reload={reload} />,
}

/* ------------------------------------------------------------------ drawings */

const DRAWING_FN = { submit: 'eng_drawing_submit', decide: 'eng_drawing_decide' }

function DrawingRevisions({ record }: { record: Row }) {
  const { can, company } = useSession()
  const { run, busy } = useAction()
  const [reason, setReason] = useState('')
  const { data, error, reload } = useLoad(() => list('eng_drawing_revisions', { drawing_id: record.id }, '-revision_no'), [record.id])
  if (!data) return <Loading error={error} />
  const open = data.some((r) => ['draft', 'submitted'].includes(r.status))
  const approved = data.some((r) => r.status === 'approved')
  return (
    <>
      {approved && !open && can('eng.manage') && record.status === 'active' ? (
        <Panel title="New revision">
          <div className="flex flex-wrap gap-2">
            <Input className="min-w-64 flex-1" placeholder="What will change?" value={reason} onChange={(e) => setReason(e.target.value)} />
            <Button loading={busy} disabled={!reason.trim()} onClick={() => void run(() => rpc('eng_drawing_revise', { p_drawing: record.id, p_reason: reason }), 'New revision created.').then((ok) => { if (ok) { setReason(''); void reload() } })}>Create revision</Button>
          </div>
        </Panel>
      ) : null}
      {data.length === 0 ? <Panel><p className="text-sm text-silver-600">No approved revision yet.</p></Panel> : null}
      {data.map((rev) => (
        <div key={rev.id} className="flex flex-col gap-4">
          <Panel title={`Revision ${rev.revision_no}${rev.change_reason ? ` · ${rev.change_reason}` : ''}`}>
            {rev.status === 'draft' && can('eng.manage') && rev.revision_no > 1 ? <RevisionReason rev={rev} onSaved={reload} /> : null}
            <p className="text-sm text-silver-600">{rev.status === 'draft' ? 'Attach the file below, then submit this revision for approval.' : null}</p>
          </Panel>
          {company ? <DocumentPanel companyId={company.id} entityType="drawing_revision" entityId={rev.id} /> : null}
          <WorkflowPanel key={`${rev.id}:${rev.row_version}`} record={rev} type="drawing_revision" fn={DRAWING_FN} manage="eng.manage" approve="eng.approve" reload={async () => { await reload() }} title={`Revision ${rev.revision_no} approval`} />
        </div>
      ))}
    </>
  )
}

function RevisionReason({ rev, onSaved }: { rev: Row; onSaved: () => Promise<unknown> }) {
  const { run, busy } = useAction()
  const [reason, setReason] = useState<string>(rev.change_reason ?? '')
  return (
    <div className="mb-2 flex flex-wrap gap-2">
      <Input className="min-w-64 flex-1" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="What changed" />
      <Button size="sm" variant="outline" loading={busy} onClick={() => void run(() => update('eng_drawing_revisions', { id: rev.id }, { change_reason: reason }, rev.row_version), 'Saved.').then((ok) => { if (ok) void onSaved() })}>Save reason</Button>
    </div>
  )
}

export const DRAWINGS: ResourceDef = {
  key: 'drawings', table: 'eng_drawings', title: 'Drawings', singular: 'Drawing', icon: PencilRuler, group: 'Engineering & Production',
  companyOwned: true, order: 'code', view: 'eng.read', create: 'eng.manage', edit: 'eng.manage', archive: 'status',
  columns: [{ key: 'code', label: 'Code' }, { key: 'title', label: 'Title' }, { key: 'drawing_type', label: 'Type', render: (r) => label(r.drawing_type) }, { key: 'item_id', label: 'Product', render: (r, n) => (r.item_id ? n('item_id', r.item_id) : '—') }, statusColumn],
  fields: [
    text('title', 'Title', { required: true }),
    { key: 'drawing_type', label: 'Type', type: 'select', required: true, options: opts('assembly', 'part', 'layout', 'schematic', 'other') },
    { key: 'item_id', label: 'Product', ref: { table: 'items', label: itemLabel } },
    text('description', 'Notes', { type: 'textarea', full: true }),
  ],
  defaults: { drawing_type: 'part' },
  title_of: (r) => `${r.code} · ${r.title}`,
  extra: ({ record }) => <DrawingRevisions record={record} />,
}

/* ------------------------------------------------------------------ pages */

export const ProductsPage = () => <ResourcePage def={PRODUCTS} />
export const SpecsPage = () => <ResourcePage def={SPECS} />
export const DrawingsPage = () => <ResourcePage def={DRAWINGS} />

export function DrawingApprovalPage() {
  const { company, can } = useSession()
  const co = company!.id
  return (
    <ApprovalQueue
      title="Revisions & Approvals"
      can={can('eng.approve')}
      sources={[
        { label: 'Specification', load: () => list('eng_specifications', { company_id: co, status: 'submitted' }, 'submitted_at'), title: (r) => `${r.code} · ${r.title} · Rev ${r.revision_no}`, link: (r) => `/production/specs?id=${r.id}`, decide: (r, d, c) => rpc('eng_spec_decide', { p_id: r.id, p_decision: d, p_comment: c }) },
        { label: 'Drawing revision', load: async () => { const [revs, drawings] = await Promise.all([list('eng_drawing_revisions', { company_id: co, status: 'submitted' }, 'submitted_at'), list('eng_drawings', { company_id: co })]); return revs.map((r) => ({ ...r, _d: drawings.find((d) => d.id === r.drawing_id) })) }, title: (r) => `${r._d?.code ?? ''} · ${r._d?.title ?? ''} · Rev ${r.revision_no}`, link: (r) => `/production/drawings?id=${r.drawing_id}`, decide: (r, d, c) => rpc('eng_drawing_decide', { p_id: r.id, p_decision: d, p_comment: c }) },
      ]}
    />
  )
}
