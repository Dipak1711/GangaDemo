import { Fragment, useState } from 'react'
import { Download, Eye, History, Plus, RefreshCw, Trash2 } from 'lucide-react'
import type { DocSection, DropdownKey, PartyDocument } from '@/types'
import { useDocumentTypes } from '@/modules/company/papers'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Field, Input, Select } from '@/components/ui/Form'
import { sameLabel } from '@/lib/dropdowns'
import { formatBytes, MAX_FILE_BYTES } from '@/lib/fileStore'
import { cn, formatDateTime } from '@/lib/utils'
import { actionBtn, FilePicker, FilePreview, HistoryButton, iconBtn, Thumb, useDocumentFiles, usePendingReport, versionLabel, VersionHistory, type FileMeta, codeTaken, GenerateCodeButton } from '@/components/common/documentParts'

const OTHER = '__other__'

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

type PreviewTarget = { doc: number; version: number | 'current' }

export interface DocumentManagerWithHistoryProps {
  value: PartyDocument[] | undefined
  onChange: (next: PartyDocument[]) => void
  readOnly?: boolean
  /** Which master list feeds the Document Type drop-down. */
  typesList?: DropdownKey
  /** Which section the documents belong to; only the document types switched on for it are offered. */
  section?: DocSection
  /** Leave out document types this person already has, so only the missing ones are offered. "Other" always stays. */
  hideUsedTypes?: boolean
  /** Company whose DOC-#### series Generate uses; defaults to the company being worked in. */
  companyId?: string
  /** Next code for a company not saved yet, unique across the whole form. */
  localCode?: () => string
  /** Told whether a file has been chosen but not yet added, so the form can refuse to save and lose it. */
  onPendingChange?: (pending: boolean) => void
}

/**
 * Documents with numbers, previews and version history.
 * Updating a document never overwrites it: the previous file, number and
 * upload time move into that document's History, newest version on top.
 */
export function DocumentManagerWithHistory({ value, onChange, readOnly = false, typesList = 'documentTypes', section, hideUsedTypes = false, companyId, localCode, onPendingChange }: DocumentManagerWithHistoryProps) {
  const { actor, toast, pickFile, store, withNewVersion, download } = useDocumentFiles()
  const docs = value ?? []
  const { active: offered, known: knownTypes } = useDocumentTypes(typesList, section)
  const docTypes = hideUsedTypes ? offered.filter((t) => !docs.some((d) => sameLabel(d.type, t))) : offered

  // upload bar
  const [picked, setPicked] = useState('')
  const [otherName, setOtherName] = useState('')
  const [number, setNumber] = useState('')
  const [code, setCode] = useState('')
  const codeClash = codeTaken(docs, code)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [sameType, setSameType] = useState<number | null>(null)
  const isOther = picked === OTHER || docTypes.length === 0
  const type = isOther ? otherName.trim().replace(/\s+/g, ' ') : docTypes.includes(picked) ? picked : (docTypes[0] ?? '')

  // row panels
  const [preview, setPreview] = useState<PreviewTarget | null>(null)
  const [historyFor, setHistoryFor] = useState<number | null>(null)
  const [updating, setUpdating] = useState<number | null>(null)
  const [updNumber, setUpdNumber] = useState('')
  const [updFile, setUpdFile] = useState<File | null>(null)
  const [removing, setRemoving] = useState<number | null>(null)

  const pending = Boolean(file) || Boolean(updFile)
  usePendingReport(pending, onPendingChange)

  const resetBar = () => {
    setNumber('')
    setCode('')
    setFile(null)
    setOtherName('')
    setSameType(null)
    if (picked === OTHER) setPicked('')
  }

  const add = async (mode: 'check' | 'version' | 'separate') => {
    if (!type || !file || codeClash) return
    const existing = docs.findIndex((d) => sameLabel(d.type, type))
    if (mode === 'check' && existing >= 0) return setSameType(existing)
    setBusy(true)
    const stored = await store(file)
    setBusy(false)
    if (!stored) return
    if (mode === 'version' && existing >= 0) {
      onChange(docs.map((d, i) => (i === existing ? withNewVersion(d, { ...stored, number: number.trim() }) : d)))
      toast.success(`${docs[existing].type} updated. The previous file is in History.`)
    } else {
      onChange([...docs, { ...stored, type, number: number.trim(), code: code.trim() || undefined, history: [] }])
    }
    resetBar()
  }

  const openUpdate = (i: number) => {
    setUpdating(i)
    setUpdNumber(docs[i].number ?? '')
    setUpdFile(null)
    setRemoving(null)
  }
  const saveUpdate = async () => {
    if (updating === null) return
    const doc = docs[updating]
    const numberChanged = updNumber.trim() !== (doc.number ?? '')
    if (!updFile && !numberChanged) return
    let incoming: Partial<PartyDocument> = { number: updNumber.trim() }
    if (updFile) {
      setBusy(true)
      const stored = await store(updFile)
      setBusy(false)
      if (!stored) return
      incoming = { ...stored, number: updNumber.trim() }
    } else {
      // Number corrected on the same file: still recorded as a new version so the old number is kept.
      incoming = { number: updNumber.trim(), uploadedAt: new Date().toISOString(), uploadedBy: actor }
    }
    onChange(docs.map((d, i) => (i === updating ? withNewVersion(d, incoming) : d)))
    toast.success(`${doc.type} updated. The previous version is in History.`)
    if (preview?.doc === updating) setPreview({ doc: updating, version: 'current' })
    setUpdating(null)
    setUpdFile(null)
  }

  const remove = (index: number) => {
    onChange(docs.filter((_, i) => i !== index))
    const shift = (v: number | null) => (v === null || v === index ? null : v > index ? v - 1 : v)
    setPreview((p) => (p && p.doc !== index ? { ...p, doc: p.doc > index ? p.doc - 1 : p.doc } : null))
    setHistoryFor(shift)
    setUpdating(null)
    setRemoving(null)
  }


  const previewDoc = preview ? docs[preview.doc] : undefined
  const previewFile: (FileMeta & { number?: string; uploadedAt?: string }) | undefined =
    previewDoc && preview ? (preview.version === 'current' ? previewDoc : previewDoc.history?.[preview.version]) : undefined

  return (
    <div className="rounded-xl bg-silver-50 p-3 ring-1 ring-silver-200">
      {/* ---------------- upload bar ---------------- */}
      {!readOnly ? (
        <>
          <div className={cn('grid gap-3 sm:grid-cols-2 sm:items-end', isOther ? 'lg:grid-cols-[1fr_1fr_0.9fr_1fr_1.2fr_auto]' : 'lg:grid-cols-[1fr_0.9fr_1fr_1.2fr_auto]')}>
            <Field label="Document type">
              <Select value={isOther ? OTHER : type} onChange={(e) => { setPicked(e.target.value); setSameType(null) }}>
                {docTypes.map((d) => <option key={d} value={d}>{d}</option>)}
                <option value={OTHER}>Other (type a name)…</option>
              </Select>
            </Field>
            {isOther ? (
              <Field label="Document name">
                <Input value={otherName} onChange={(e) => { setOtherName(e.target.value); setSameType(null) }} placeholder="e.g. Factory Licence" maxLength={60} autoFocus invalid={Boolean(file) && !type} />
              </Field>
            ) : null}
            <Field label={<span className="flex items-center justify-between gap-2">Document code <GenerateCodeButton companyId={companyId} onCode={setCode} localCode={localCode} /></span>} error={codeClash ? 'Already used above' : undefined}>
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Blank = automatic" maxLength={30} invalid={codeClash} className="font-mono" />
            </Field>
            <Field label={<>Document number <span className="font-normal text-silver-500">(optional)</span></>}>
              <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder={type ? `${type} number` : 'e.g. Aadhar or PAN number'} maxLength={60} />
            </Field>
            <Field label="File (PDF, JPG, PNG, DOC)">
              <FilePicker file={file} onPick={(f) => pickFile(f, (x) => { setFile(x); setSameType(null) })} disabled={busy} />
            </Field>
            <Button type="button" className="h-9" icon={<Plus className="h-4 w-4" />} disabled={!type || !file || busy || codeClash} loading={busy} onClick={() => void add('check')}>
              Add Document
            </Button>
          </div>
          {file && type && sameType === null ? <p className="mt-1.5 text-xs font-medium text-amber-800">Click “+ Add Document” to add {file.name}; it isn't saved until it's added.</p> : null}
          {isOther && !type ? <p className="mt-1.5 text-xs text-silver-600">Type a name for this one-time document. To offer it to everyone, add it under Admin / Security → Drop-down Lists.</p> : null}

          {sameType !== null && docs[sameType] ? (
            <div role="alert" className="mt-3 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-950 ring-1 ring-amber-200">
              <p>
                <strong>{docs[sameType].type}</strong> is already on file{docs[sameType].number ? <> (no. {docs[sameType].number})</> : null}, uploaded {formatDateTime(docs[sameType].uploadedAt)}.
                Save the new file as its next version? The current file will be kept in History.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" icon={<History className="h-4 w-4" />} loading={busy} onClick={() => void add('version')}>Save as new version</Button>
                <Button size="sm" variant="outline" onClick={() => void add('separate')}>Add as a separate document</Button>
                <Button size="sm" variant="ghost" onClick={() => setSameType(null)}>Cancel</Button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {/* ---------------- documents table ---------------- */}
      {docs.length > 0 ? (
        <div className={cn('overflow-x-auto rounded-lg bg-surface ring-1 ring-silver-200', !readOnly && 'mt-3')}>
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-silver-50 text-left text-[11px] font-bold tracking-[0.06em] text-silver-600 uppercase">
              <tr>
                <th className="px-3 py-2.5">Document type</th>
                <th className="px-3 py-2.5">Code</th>
                <th className="px-3 py-2.5">Document number</th>
                <th className="px-3 py-2.5">File</th>
                <th className="px-3 py-2.5">Uploaded</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-silver-200">
              {docs.map((d, i) => {
                const versions = d.history?.length ?? 0
                const viewing = preview?.doc === i && preview.version === 'current'
                const panel = updating === i ? 'update' : removing === i ? 'remove' : historyFor === i ? 'history' : null
                return (
                  <Fragment key={d.id ?? `legacy-${i}`}>
                    <tr className={cn('align-middle', (viewing || panel) && 'bg-sapphire-50/50')}>
                      <td className="px-3 py-2.5">
                        <span className="font-semibold text-navy-900">{d.type}</span>
                        {!knownTypes.has(d.type) ? <Badge tone="neutral" className="ml-1.5">Other</Badge> : null}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap text-silver-700">{d.code || <span className="font-sans text-silver-500" title="The code is given when you save">On save</span>}</td>
                      <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap text-navy-800">{d.number || <span className="font-sans text-silver-500">—</span>}</td>
                      <td className="max-w-64 px-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Thumb file={d} />
                          <span className="min-w-0">
                            <span className="block truncate text-navy-900" title={d.fileName}>{d.fileName}</span>
                            <span className="block text-xs text-silver-600">{d.id ? formatBytes(d.size) : 'File not stored – use Update'}</span>
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-xs text-silver-700">
                        {formatDateTime(d.uploadedAt)}
                        {d.uploadedBy ? <span className="block text-silver-500">by {d.uploadedBy}</span> : null}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button type="button" className={cn(actionBtn, viewing && 'bg-sapphire-100 ring-sapphire-200')} disabled={!d.id} aria-label={`View ${d.type}`} onClick={() => setPreview(viewing ? null : { doc: i, version: 'current' })}>
                            <Eye className="h-3.5 w-3.5" /> View
                          </button>
                          {!readOnly ? (
                            <button type="button" className={cn(actionBtn, panel === 'update' && 'bg-sapphire-100 ring-sapphire-200')} aria-label={`Update ${d.type}`} onClick={() => (panel === 'update' ? setUpdating(null) : openUpdate(i))}>
                              <RefreshCw className="h-3.5 w-3.5" /> Update
                            </button>
                          ) : null}
                          <HistoryButton doc={d} open={panel === 'history'} onClick={() => { setHistoryFor(panel === 'history' ? null : i); setUpdating(null); setRemoving(null) }} />
                          <button type="button" className={iconBtn} disabled={!d.id} aria-label={`Download ${d.fileName}`} title="Download" onClick={() => void download(d)}><Download className="h-4 w-4" /></button>
                          {!readOnly ? (
                            <button type="button" className="rounded-md p-1.5 text-rose-600 hover:bg-rose-50" aria-label={`Remove ${d.type}`} title="Remove document" onClick={() => { setRemoving(i); setUpdating(null) }}><Trash2 className="h-4 w-4" /></button>
                          ) : null}
                        </div>
                      </td>
                    </tr>

                    {panel === 'update' ? (
                      <tr className="bg-sapphire-50/50">
                        <td colSpan={6} className="px-3 pb-3">
                          <div className="rounded-xl bg-surface p-3 ring-1 ring-sapphire-200">
                            <p className="mb-2 text-sm font-semibold text-navy-900">Update {d.type} <span className="font-normal text-silver-600">— the current file and number move to History; nothing is overwritten.</span></p>
                            <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
                              <Field label="Document number"><Input value={updNumber} onChange={(e) => setUpdNumber(e.target.value)} placeholder="Same or new number" /></Field>
                              <Field label="New file (optional if only the number changed)">
                                <FilePicker file={updFile} onPick={(f) => pickFile(f, setUpdFile)} disabled={busy} label="Choose new file" />
                              </Field>
                              <div className="flex gap-2">
                                <Button variant="outline" className="h-9" onClick={() => setUpdating(null)}>Cancel</Button>
                                <Button className="h-9" icon={<RefreshCw className="h-4 w-4" />} loading={busy} disabled={busy || (!updFile && updNumber.trim() === (d.number ?? ''))} onClick={() => void saveUpdate()}>Save new version</Button>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}

                    {panel === 'remove' ? (
                      <tr className="bg-rose-50/60">
                        <td colSpan={6} className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-rose-900">
                            <span>Remove <strong>{d.type}</strong>{versions ? <> and its {versions} earlier version{versions === 1 ? '' : 's'}</> : null} from this record? To replace a file, use Update instead.</span>
                            <span className="flex gap-2">
                              <Button size="sm" variant="outline" onClick={() => setRemoving(null)}>Keep</Button>
                              <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => remove(i)}>Remove</Button>
                            </span>
                          </div>
                        </td>
                      </tr>
                    ) : null}

                    {panel === 'history' ? (
                      <tr className="bg-sapphire-50/50">
                        <td colSpan={6} className="px-3 pb-3">
                          <VersionHistory
                            doc={d}
                            revealKey={i}
                            viewing={preview?.doc === i ? preview.version : null}
                            onView={(v) => setPreview(v === null ? null : { doc: i, version: v })}
                            onDownload={(f) => void download(f)}
                            onClose={() => setHistoryFor(null)}
                          />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-3 text-xs text-silver-600">No documents yet. PDF, JPG, PNG and Word files up to {formatBytes(MAX_FILE_BYTES)}; PDFs and images can be previewed.</p>
      )}

      {previewDoc && previewFile && preview ? (
        <FilePreview
          file={previewFile}
          title={<><strong className="text-navy-900">{previewDoc.type}</strong> <span className="text-silver-600">· {versionLabel(previewDoc, preview.version)}{previewFile.number ? ` · ${previewFile.number}` : ''} · {previewFile.fileName} · uploaded {formatDateTime(previewFile.uploadedAt)}</span></>}
          onClose={() => setPreview(null)}
          onDownload={() => void download(previewFile)}
        />
      ) : null}
      {docs.length > 0 && !readOnly ? <p className="mt-2 text-xs text-silver-600">Changes are kept when you save this record. Files are stored in this browser only.</p> : null}
    </div>
  )
}
