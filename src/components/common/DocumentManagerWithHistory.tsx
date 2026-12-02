import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, Eye, FileText, History, Image as ImageIcon, Paperclip, Plus, RefreshCw, Trash2, Wand2, X } from 'lucide-react'
import type { DocumentVersion, DropdownKey, PartyDocument } from '@/types'
import { useData } from '@/store/DataContext'
import { useAuth } from '@/store/AuthContext'
import { useToast } from '@/store/ToastContext'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Field, Input, Select } from '@/components/ui/Form'
import { activeLabels, dropdownItems, sameLabel } from '@/lib/dropdowns'
import { formatBytes, loadFile, MAX_FILE_BYTES, previewKind, saveFile } from '@/lib/fileStore'
import { nextCode } from '@/lib/codeGenerator'
import { cn, formatDateTime, uid } from '@/lib/utils'

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

const ALLOWED = ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx']
const ACCEPT = ALLOWED.map((e) => `.${e}`).join(',')
const OTHER = '__other__'
const DOC_CODE = { prefix: 'DOC', pad: 3, separator: '-' }

/** Object URL for a stored file, revoked when the id changes or the component goes away. */
function useStoredFileUrl(fileId?: string) {
  const [state, setState] = useState<{ id?: string; url: string | null; missing: boolean }>({ url: null, missing: false })
  useEffect(() => {
    if (!fileId) return
    let url: string | null = null
    let cancelled = false
    loadFile(fileId)
      .then((blob) => {
        if (cancelled) return
        if (!blob) return setState({ id: fileId, url: null, missing: true })
        url = URL.createObjectURL(blob)
        setState({ id: fileId, url, missing: false })
      })
      .catch(() => !cancelled && setState({ id: fileId, url: null, missing: true }))
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [fileId])
  return state.id === fileId ? state : { url: null, missing: !fileId }
}

type FileMeta = Pick<PartyDocument, 'id' | 'fileName' | 'mime'>

function Thumb({ file }: { file: FileMeta }) {
  const kind = previewKind(file.mime, file.fileName)
  const { url } = useStoredFileUrl(kind === 'image' && file.id ? file.id : undefined)
  if (url) return <img src={url} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-silver-200" />
  return (
    <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg ring-1', kind === 'pdf' ? 'bg-rose-50 text-rose-600 ring-rose-200' : 'bg-silver-50 text-silver-600 ring-silver-200')}>
      {kind === 'image' ? <ImageIcon className="h-4 w-4" /> : kind === 'pdf' ? <span className="text-[10px] font-bold">PDF</span> : <FileText className="h-4 w-4" />}
    </span>
  )
}

/** Scroll the nearest scrolling ancestor (the dialog body) so `el` is in view, without touching other ancestors. */
function revealInScroller(el: HTMLElement) {
  let parent = el.parentElement
  while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement
  if (!parent) return
  const box = parent.getBoundingClientRect()
  const rect = el.getBoundingClientRect()
  if (rect.bottom > box.bottom) parent.scrollBy({ top: Math.min(rect.bottom - box.bottom + 16, rect.top - box.top - 16), behavior: 'smooth' })
  else if (rect.top < box.top) parent.scrollBy({ top: rect.top - box.top - 16, behavior: 'smooth' })
}

function Revealed({ children, className, deps }: { children: ReactNode; className?: string; deps: unknown[] }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (ref.current) revealInScroller(ref.current)
  }, deps)
  return <div ref={ref} className={className}>{children}</div>
}

function FilePreview({ file, title, onClose, onDownload }: { file: FileMeta; title: ReactNode; onClose: () => void; onDownload: () => void }) {
  const kind = previewKind(file.mime, file.fileName)
  const { url, missing } = useStoredFileUrl(file.id)
  return (
    <Revealed deps={[file.id, url, missing]} className="mt-3 overflow-hidden rounded-xl bg-surface ring-1 ring-silver-200">
      <div className="flex items-center justify-between gap-3 border-b border-silver-200 bg-silver-50 px-3 py-2">
        <p className="min-w-0 truncate text-sm">{title}</p>
        <div className="flex shrink-0 gap-1">
          {url ? <Button size="sm" variant="outline" icon={<Download className="h-4 w-4" />} onClick={onDownload}>Download</Button> : null}
          <button type="button" aria-label="Close preview" onClick={onClose} className="rounded-md p-1.5 text-silver-600 hover:bg-silver-200/70 hover:text-navy-900"><X className="h-4 w-4" /></button>
        </div>
      </div>
      <div className="grid min-h-48 place-items-center bg-silver-100/60 p-3">
        {missing ? (
          <p className="text-sm text-silver-600">This file isn't stored in this browser.</p>
        ) : !url ? (
          <p className="text-sm text-silver-600">Loading preview…</p>
        ) : kind === 'image' ? (
          <img src={url} alt={file.fileName} className="max-h-[60vh] max-w-full rounded-lg object-contain shadow-card" />
        ) : kind === 'pdf' || kind === 'text' ? (
          <iframe src={url} title={`Preview of ${file.fileName}`} className="h-[60vh] w-full rounded-lg bg-white ring-1 ring-silver-200" />
        ) : (
          <div className="text-center text-sm text-silver-600">
            <FileText className="mx-auto mb-2 h-8 w-8 text-silver-400" />
            Word files can't be previewed in the browser.
            <div className="mt-3"><Button size="sm" icon={<Download className="h-4 w-4" />} onClick={onDownload}>Download to open</Button></div>
          </div>
        )}
      </div>
    </Revealed>
  )
}

/** "Choose file" button (same look as other upload buttons) that shows the picked file. */
function FilePicker({ file, onPick, disabled, label = 'Choose file' }: { file: File | null; onPick: (f: File | null) => void; disabled?: boolean; label?: string }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="flex min-w-0 items-center gap-2">
      {/* display:none: a hidden-but-focusable input would make the dialog scroll away when focus returns to it. */}
      <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={(e) => { onPick(e.target.files?.[0] ?? null); e.target.value = '' }} />
      {file ? (
        <span className="flex h-[42px] min-w-0 flex-1 items-center gap-2 rounded-[11px] bg-surface px-3 text-sm ring-1 ring-silver-300">
          <Paperclip className="h-4 w-4 shrink-0 text-silver-500" />
          <span className="min-w-0 flex-1 truncate text-navy-900" title={file.name}>{file.name}</span>
          <span className="shrink-0 text-xs text-silver-600">{formatBytes(file.size)}</span>
          <button type="button" aria-label="Clear chosen file" onClick={() => onPick(null)} className="shrink-0 rounded p-0.5 text-silver-600 hover:bg-silver-100 hover:text-navy-900"><X className="h-3.5 w-3.5" /></button>
        </span>
      ) : (
        <Button type="button" variant="outline" className="h-[42px] w-full" icon={<Paperclip className="h-4 w-4" />} disabled={disabled} onClick={() => input.current?.click()}>{label}</Button>
      )}
    </div>
  )
}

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
  /** Told whether a file has been chosen but not yet added, so the form can refuse to save and lose it. */
  onPendingChange?: (pending: boolean) => void
}

/**
 * Documents with numbers, previews and version history.
 * Updating a document never overwrites it: the previous file, number and
 * upload time move into that document's History, newest version on top.
 */
export function DocumentManagerWithHistory({ value, onChange, readOnly = false, typesList = 'documentTypes', onPendingChange }: DocumentManagerWithHistoryProps) {
  const { db } = useData()
  const { user } = useAuth()
  const toast = useToast()
  const docs = value ?? []
  const docTypes = activeLabels(db, typesList)
  const knownTypes = new Set(dropdownItems(db, typesList).map((i) => i.label))
  const actor = user?.name ?? 'Unknown'

  // upload bar
  const [picked, setPicked] = useState('')
  const [otherName, setOtherName] = useState('')
  const [number, setNumber] = useState('')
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
  const reported = useRef(false)
  useEffect(() => {
    if (pending === reported.current) return
    reported.current = pending
    onPendingChange?.(pending)
  }, [pending, onPendingChange])

  const pickFile = (f: File | null, apply: (f: File | null) => void) => {
    if (!f) return apply(null)
    const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
    if (!ALLOWED.includes(ext)) return toast.error('Choose a PDF, JPG, PNG or Word (DOC/DOCX) file.')
    if (f.size > MAX_FILE_BYTES) return toast.error(`${f.name} is ${formatBytes(f.size)}. Files must be ${formatBytes(MAX_FILE_BYTES)} or smaller.`)
    apply(f)
  }

  const store = async (f: File) => {
    const id = uid('doc')
    try {
      await saveFile(id, f)
      return { id, fileName: f.name, mime: f.type, size: f.size, uploadedAt: new Date().toISOString(), uploadedBy: actor }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not store the file.')
      return null
    }
  }

  /** The document with `incoming` as its current version and its previous state pushed onto History. */
  const withNewVersion = (doc: PartyDocument, incoming: Partial<PartyDocument>): PartyDocument => {
    const previous: DocumentVersion = {
      id: doc.id, number: doc.number, fileName: doc.fileName, mime: doc.mime, size: doc.size,
      uploadedAt: doc.uploadedAt, uploadedBy: doc.uploadedBy, replacedAt: new Date().toISOString(), replacedBy: actor,
    }
    return { ...doc, ...incoming, history: [...(doc.history ?? []), previous] }
  }

  const resetBar = () => {
    setNumber('')
    setFile(null)
    setOtherName('')
    setSameType(null)
    if (picked === OTHER) setPicked('')
  }

  const add = async (mode: 'check' | 'version' | 'separate') => {
    if (!type || !file) return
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
      onChange([...docs, { ...stored, type, number: number.trim(), history: [] }])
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

  const download = async (f: FileMeta) => {
    const blob = f.id ? await loadFile(f.id).catch(() => undefined) : undefined
    if (!blob) return toast.error('This file is not stored in this browser.')
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = f.fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const generateCode = () => setNumber(nextCode(docs.flatMap((d) => [d.number, ...(d.history ?? []).map((h) => h.number)]), DOC_CODE))

  const previewDoc = preview ? docs[preview.doc] : undefined
  const previewFile: (FileMeta & { number?: string; uploadedAt?: string }) | undefined =
    previewDoc && preview ? (preview.version === 'current' ? previewDoc : previewDoc.history?.[preview.version]) : undefined
  const versionLabel = (doc: PartyDocument, v: number | 'current') => (v === 'current' ? `v${(doc.history?.length ?? 0) + 1} · current` : `v${v + 1}`)

  const iconBtn = 'rounded-md p-1.5 text-silver-600 hover:bg-silver-100 hover:text-navy-900 disabled:opacity-30 disabled:hover:bg-transparent'
  const actionBtn = 'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-navy-800 ring-1 ring-silver-200 hover:bg-silver-50 disabled:cursor-not-allowed disabled:opacity-40'

  return (
    <div className="rounded-xl bg-silver-50 p-3 ring-1 ring-silver-200">
      {/* ---------------- upload bar ---------------- */}
      {!readOnly ? (
        <>
          <div className={cn('grid gap-3 sm:grid-cols-2 sm:items-end', isOther ? 'lg:grid-cols-[1fr_1fr_1fr_1.2fr_auto]' : 'lg:grid-cols-[1fr_1fr_1.2fr_auto]')}>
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
            <Field
              label={
                <span className="flex items-center justify-between gap-2">
                  Document no. / code
                  <button type="button" onClick={generateCode} className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-sapphire-700 hover:underline" title="Fill in the next DOC-### code">
                    <Wand2 className="h-3 w-3" /> Generate
                  </button>
                </span>
              }
            >
              <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="GSTIN, PAN, agreement no…" />
            </Field>
            <Field label="File (PDF, JPG, PNG, DOC)">
              <FilePicker file={file} onPick={(f) => pickFile(f, (x) => { setFile(x); setSameType(null) })} disabled={busy} />
            </Field>
            <Button type="button" className="h-[42px]" icon={<Plus className="h-4 w-4" />} disabled={!type || !file || busy} loading={busy} onClick={() => void add('check')}>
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
                <th className="px-3 py-2.5">No. / Code</th>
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
                          <button type="button" className={cn(actionBtn, panel === 'history' && 'bg-sapphire-100 ring-sapphire-200')} aria-label={`History of ${d.type}`} onClick={() => { setHistoryFor(panel === 'history' ? null : i); setUpdating(null); setRemoving(null) }}>
                            <History className="h-3.5 w-3.5" /> History
                            <span className={cn('tnum rounded-full px-1.5 text-[10.5px]', versions ? 'bg-[#ed7333] text-white' : 'bg-silver-200 text-silver-700')}>{versions}</span>
                          </button>
                          <button type="button" className={iconBtn} disabled={!d.id} aria-label={`Download ${d.fileName}`} title="Download" onClick={() => void download(d)}><Download className="h-4 w-4" /></button>
                          {!readOnly ? (
                            <button type="button" className="rounded-md p-1.5 text-rose-600 hover:bg-rose-50" aria-label={`Remove ${d.type}`} title="Remove document" onClick={() => { setRemoving(i); setUpdating(null) }}><Trash2 className="h-4 w-4" /></button>
                          ) : null}
                        </div>
                      </td>
                    </tr>

                    {panel === 'update' ? (
                      <tr className="bg-sapphire-50/50">
                        <td colSpan={5} className="px-3 pb-3">
                          <div className="rounded-xl bg-surface p-3 ring-1 ring-sapphire-200">
                            <p className="mb-2 text-sm font-semibold text-navy-900">Update {d.type} <span className="font-normal text-silver-600">— the current file and number move to History; nothing is overwritten.</span></p>
                            <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
                              <Field label="Document no. / code"><Input value={updNumber} onChange={(e) => setUpdNumber(e.target.value)} placeholder="Same or new number" /></Field>
                              <Field label="New file (optional if only the number changed)">
                                <FilePicker file={updFile} onPick={(f) => pickFile(f, setUpdFile)} disabled={busy} label="Choose new file" />
                              </Field>
                              <div className="flex gap-2">
                                <Button variant="outline" className="h-[42px]" onClick={() => setUpdating(null)}>Cancel</Button>
                                <Button className="h-[42px]" icon={<RefreshCw className="h-4 w-4" />} loading={busy} disabled={busy || (!updFile && updNumber.trim() === (d.number ?? ''))} onClick={() => void saveUpdate()}>Save new version</Button>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}

                    {panel === 'remove' ? (
                      <tr className="bg-rose-50/60">
                        <td colSpan={5} className="px-3 py-2.5">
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
                        <td colSpan={5} className="px-3 pb-3">
                          <Revealed deps={[i]} className="overflow-hidden rounded-xl bg-surface ring-1 ring-silver-200">
                            <div className="flex items-center justify-between border-b border-silver-200 bg-silver-50 px-3 py-2">
                              <p className="text-sm font-semibold text-navy-900">Version history · {d.type} <span className="font-normal text-silver-600">(newest first)</span></p>
                              <button type="button" aria-label="Close history" onClick={() => setHistoryFor(null)} className="rounded-md p-1 text-silver-600 hover:bg-silver-200/70"><X className="h-4 w-4" /></button>
                            </div>
                            <ol className="divide-y divide-silver-200">
                              {[{ v: 'current' as const, f: { ...d, replacedAt: '' } as FileMeta & DocumentVersion }, ...[...(d.history ?? [])].map((h, k) => ({ v: k, f: h })).reverse()].map(({ v, f }) => {
                                const on = preview?.doc === i && preview.version === v
                                return (
                                  <li key={String(v)} className={cn('flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm', v === 'current' && 'bg-emerald-50/50')}>
                                    <Badge tone={v === 'current' ? 'success' : 'neutral'}>{versionLabel(d, v)}</Badge>
                                    <Thumb file={f} />
                                    <div className="min-w-0 flex-1 basis-60">
                                      <p className="truncate text-navy-900"><span className="font-mono text-xs">{f.number || '—'}</span> · {f.fileName}</p>
                                      <p className="text-xs text-silver-600">
                                        Uploaded {formatDateTime(f.uploadedAt)}{f.uploadedBy ? ` by ${f.uploadedBy}` : ''}
                                        {v !== 'current' ? ` · replaced ${formatDateTime(f.replacedAt)}${f.replacedBy ? ` by ${f.replacedBy}` : ''}` : ''}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <button type="button" className={cn(actionBtn, on && 'bg-sapphire-100 ring-sapphire-200')} disabled={!f.id} aria-label={`View ${versionLabel(d, v)} of ${d.type}`} onClick={() => setPreview(on ? null : { doc: i, version: v })}><Eye className="h-3.5 w-3.5" /> View</button>
                                      <button type="button" className={iconBtn} disabled={!f.id} aria-label={`Download ${versionLabel(d, v)} of ${d.type}`} title="Download" onClick={() => void download(f)}><Download className="h-4 w-4" /></button>
                                    </div>
                                  </li>
                                )
                              })}
                            </ol>
                            {versions === 0 ? <p className="border-t border-silver-200 px-3 py-2.5 text-xs text-silver-600">No earlier versions yet. When this document is updated, the replaced file will appear here.</p> : null}
                          </Revealed>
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
