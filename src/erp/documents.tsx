/** Documents: private files with versions. The database decides who may see or add them. */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download, Eye, FileText, Plus, Upload } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Form'
import { PageHeader, SearchInput } from '@/components/ui/Layout'
import { fileUrl, insert, list, rpc, update, uploadFile, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { BackLink, Fields, formatDay, formatWhen, Loading, missing, Panel, Status, toValues, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { formatBytes, MAX_FILE_BYTES } from '@/lib/fileStore'
import { GenerateCodeButton } from '@/components/common/documentParts'

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.doc,.docx'

function checkFile(file: File | null): file is File {
  if (!file) throw new Error('Choose a file.')
  if (file.size > MAX_FILE_BYTES) throw new Error(`Files can be up to ${formatBytes(MAX_FILE_BYTES)}.`)
  if (!/\.(pdf|jpe?g|png|docx?)$/i.test(file.name)) throw new Error('Only PDF, JPG, PNG and Word files are allowed.')
  return true
}

/** Stores the file under a generated name, then records it as the next version. */
async function addVersion(doc: Row, file: File, note: string) {
  const extension = file.name.split('.').pop()!.toLowerCase()
  const path = `${doc.company_id}/${doc.id}/${crypto.randomUUID()}.${extension}`
  await uploadFile(path, file)
  await rpc('add_document_version', { p_document: doc.id, p_path: path, p_file_name: file.name, p_mime: file.type, p_size: file.size, p_note: note })
}

async function openVersion(version: Row, action: 'view' | 'download') {
  // Opened before any waiting, so the browser does not block it as a pop-up.
  const tab = action === 'view' ? window.open('', '_blank') : null
  try {
    await rpc('log_document_access', { p_document: version.document_id, p_action: action })
    const url = await fileUrl(version.storage_path, action === 'download' ? version.file_name : undefined)
    if (tab) tab.location.href = url
    else Object.assign(document.createElement('a'), { href: url, download: version.file_name }).click()
  } catch (error) {
    tab?.close()
    throw error
  }
}

/** The Drop-down Lists section a document belongs to, by what it is attached to. Other kinds see every document type. */
const SECTION_OF: Record<string, string> = { company: 'company', branch: 'branch', customer: 'sales', dealer: 'sales', tender: 'sales', order: 'sales', quotation: 'sales', employee: 'hr', hr_candidate: 'hr' }

function useDocumentFields(companyId: string, entityType?: string): FieldDef[] {
  const section = entityType ? SECTION_OF[entityType] : undefined
  const { data } = useLoad(async () => {
    const [types, departments] = await Promise.all([list('dropdown_items', { list_key: 'documentTypes', active: true }, 'sort_order'), list('departments', { company_id: companyId }, 'code')])
    return { types, departments }
  }, [companyId])
  return [
    { key: 'title', label: 'Title', required: true },
    { key: 'category', label: 'Document type', type: 'select', options: (data?.types ?? []).filter((t) => !section || (t.sections ?? []).includes(section)).map((t) => [t.label, t.label]) },
    { key: 'number', label: 'Document number' },
    { key: 'department_id', label: 'Department', type: 'select', options: (data?.departments ?? []).filter((d) => !d.archived_at).map((d) => [d.id, d.name]) },
    { key: 'confidentiality', label: 'Confidentiality', type: 'select', required: true, options: [['internal', 'Internal'], ['confidential', 'Confidential']] },
    { key: 'expiry_date', label: 'Expiry date', type: 'date' },
  ]
}
const asRecord = (fields: FieldDef[], draft: Row) => ({ ...toValues(fields, draft), department_id: draft.department_id || null, category: draft.category ?? '' })

function NewDocument({ companyId, entityType, entityId, onDone }: { companyId: string; entityType: string; entityId: string | null; onDone: (created: boolean) => void }) {
  const fields = useDocumentFields(companyId, entityType)
  const { run, busy } = useAction()
  // Papers about a person start as confidential.
  const [draft, setDraft] = useState<Row>({ confidentiality: entityType === 'employee' || entityType === 'drawing_revision' ? 'confidential' : 'internal' })
  const [file, setFile] = useState<File | null>(null)
  const [code, setCode] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const save = async () => {
    const found = missing(fields, draft)
    setErrors(found)
    if (Object.keys(found).length) return
    let created = false
    const ok = await run(async () => {
      checkFile(file)
      const doc = await insert('documents', { ...asRecord(fields, draft), ...(code.trim() ? { code: code.trim() } : {}), company_id: companyId, entity_type: entityType, entity_id: entityId })
      created = true
      await addVersion(doc, file!, '')
    }, 'Document added.')
    if (ok || created) onDone(true)
  }
  return (
    <div className="rounded-lg bg-silver-50 p-3 ring-1 ring-silver-200">
      <div className="mb-3 max-w-xs">
        <label className="mb-1 flex items-center justify-between gap-2 text-[13px] font-semibold text-silver-700">Document code <GenerateCodeButton companyId={companyId} onCode={setCode} /></label>
        <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Blank = automatic" maxLength={30} className="font-mono" aria-label="Document code" />
      </div>
      <Fields fields={fields} draft={draft} onChange={setDraft} errors={errors} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <label className="text-sm text-navy-800">
          <span className="mr-2 font-semibold">File</span>
          <input type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => onDone(false)}>Cancel</Button>
          <Button size="sm" loading={busy} icon={<Upload className="h-4 w-4" />} onClick={() => void save()}>Add document</Button>
        </div>
      </div>
    </div>
  )
}

function DocumentDetail({ doc, onChanged }: { doc: Row; onChanged: () => Promise<void> }) {
  const { can } = useSession()
  const fields = useDocumentFields(doc.company_id)
  const { run, busy } = useAction()
  const { data: versions, error, reload } = useLoad(() => list('document_versions', { document_id: doc.id }, '-version_no'), [doc.id])
  const [draft, setDraft] = useState<Row>(doc)
  const [file, setFile] = useState<File | null>(null)
  const [note, setNote] = useState('')
  const editable = can('document.upload') && !doc.archived_at

  const save = async () => {
    if (await run(() => update('documents', { id: doc.id }, asRecord(fields, draft), doc.row_version), 'Saved.')) await onChanged()
  }
  const upload = async () => {
    const ok = await run(async () => { checkFile(file); await addVersion(doc, file!, note) }, 'New version added.')
    if (ok) { setFile(null); setNote(''); await reload() }
  }
  const archive = async () => {
    if (!window.confirm(doc.archived_at ? 'Restore this document?' : 'Archive this document? Its files are kept.')) return
    if (await run(() => update('documents', { id: doc.id }, { archived_at: doc.archived_at ? null : new Date().toISOString() }, doc.row_version))) await onChanged()
  }

  return (
    <>
      <Panel
        title={`${doc.code} · details`}
        action={can('document.upload') ? (
          <span className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => void archive()}>{doc.archived_at ? 'Restore' : 'Archive'}</Button>
            {editable ? <Button size="sm" loading={busy} onClick={() => void save()}>Save changes</Button> : null}
          </span>
        ) : null}
      >
        <Fields fields={fields} draft={draft} onChange={setDraft} disabled={!editable} />
      </Panel>
      <Panel title="Versions">
        {versions === undefined ? <Loading error={error} /> : versions.length === 0 ? <p className="text-sm text-silver-600">No file yet.</p> : (
          <ul className="divide-y divide-silver-200">
            {versions.map((v, i) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <strong className="text-navy-900">Version {v.version_no}{i === 0 ? ' (current)' : ''}</strong> · {v.file_name} · {formatBytes(v.size)}
                  <span className="block text-xs text-silver-600">{formatWhen(v.uploaded_at)}{v.note ? ` · ${v.note}` : ''}</span>
                </span>
                <span className="flex gap-2">
                  <Button size="sm" variant="outline" icon={<Eye className="h-4 w-4" />} onClick={() => void run(() => openVersion(v, 'view'))}>View</Button>
                  <Button size="sm" variant="outline" icon={<Download className="h-4 w-4" />} onClick={() => void run(() => openVersion(v, 'download'))}>Download</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {editable ? (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-silver-50 p-3 ring-1 ring-silver-200">
            <input type="file" accept={ACCEPT} aria-label="New version file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <Input className="max-w-xs" placeholder="What changed?" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button size="sm" loading={busy} disabled={!file} onClick={() => void upload()}>Add new version</Button>
          </div>
        ) : null}
      </Panel>
    </>
  )
}

const expired = (d: Row) => d.expiry_date && d.expiry_date < new Date().toISOString().slice(0, 10)

function DocumentRows({ docs, onOpen }: { docs: Row[]; onOpen: (id: string) => void }) {
  if (!docs.length) return <p className="text-sm text-silver-600">No documents.</p>
  return (
    <ul className="divide-y divide-silver-200">
      {docs.map((d) => (
        <li key={d.id}>
          <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 py-2 text-left text-sm hover:bg-silver-50" onClick={() => onOpen(d.id)}>
            <span><strong className="text-navy-900">{d.title}</strong> <span className="text-silver-600">· {d.code}{d.category ? ` · ${d.category}` : ''}{d.number ? ` · ${d.number}` : ''}</span></span>
            <span className="flex items-center gap-2 text-xs text-silver-600">
              {d.expiry_date ? <span className={expired(d) ? 'font-semibold text-rose-700' : ''}>{expired(d) ? 'Expired' : 'Expires'} {formatDay(d.expiry_date)}</span> : null}
              <Status value={d.archived_at ? 'archived' : d.confidentiality === 'confidential' ? 'confidential' : 'active'} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Documents of one record, shown on its page. */
export function DocumentPanel({ companyId, entityType, entityId }: { companyId: string; entityType: string; entityId: string }) {
  const { can, company } = useSession()
  const { data, error, reload } = useLoad(() => list('documents', { entity_type: entityType, entity_id: entityId }, '-created_at'), [entityType, entityId])
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const open = data?.find((d) => d.id === openId)
  // Roles are held per company, so adding is offered only while working in the record's company.
  const mayAdd = company?.id === companyId && can('document.upload')
  return (
    <Panel title="Documents" action={mayAdd && !adding ? <Button size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add document</Button> : null}>
      {data === undefined ? <Loading error={error} /> : <DocumentRows docs={data.filter((d) => !d.archived_at)} onOpen={(id) => setOpenId(id === openId ? null : id)} />}
      {adding ? <div className="mt-3"><NewDocument companyId={companyId} entityType={entityType} entityId={entityId} onDone={(created) => { setAdding(false); if (created) void reload() }} /></div> : null}
      {open ? <div className="mt-3 flex flex-col gap-3"><DocumentDetail key={`${open.id}:${open.row_version}`} doc={open} onChanged={reload} /></div> : null}
    </Panel>
  )
}

export function DocumentsPage() {
  const { company, can } = useSession()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const { data, error, reload } = useLoad(() => list('documents', { company_id: company!.id }, '-created_at'), [company?.id])
  if (data === undefined) return <Loading error={error} />
  const open = data.find((d) => d.id === params.get('id'))
  if (open) {
    return (
      <>
        <BackLink onClick={() => setParams({})}>All documents</BackLink>
        <PageHeader title={open.title} eyebrow={`Documents · ${open.code}`} icon={<FileText className="h-5 w-5" />} />
        <DocumentDetail key={`${open.id}:${open.row_version}`} doc={open} onChanged={reload} />
      </>
    )
  }
  const term = search.trim().toLowerCase()
  const shown = data.filter((d) => !d.archived_at && (!term || `${d.title} ${d.code} ${d.category} ${d.number}`.toLowerCase().includes(term)))
  return (
    <>
      <PageHeader title="Documents" eyebrow="Main" icon={<FileText className="h-5 w-5" />} actions={can('document.upload') && !params.has('new') ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setParams({ new: '1' })}>Add document</Button> : null} />
      {params.has('new') ? <Panel title="New company document"><NewDocument companyId={company!.id} entityType="company" entityId={company!.id} onDone={(created) => { setParams({}); if (created) void reload() }} /></Panel> : null}
      <SearchInput value={search} onChange={setSearch} placeholder="Search documents…" className="w-full sm:w-80" />
      <Panel><DocumentRows docs={shown} onOpen={(id) => setParams({ id })} /></Panel>
    </>
  )
}
