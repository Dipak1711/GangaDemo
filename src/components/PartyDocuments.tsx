import { useEffect, useRef, useState } from 'react'
import { Download, Eye, FileText, Image as ImageIcon, Paperclip, RefreshCw, Trash2, X } from 'lucide-react'
import type { PartyDocument } from '@/types'
import { useData } from '@/store/DataContext'
import { useToast } from '@/store/ToastContext'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Field, Input, Select } from '@/components/ui/Form'
import { activeLabels, dropdownItems, dropdownOptions } from '@/lib/dropdowns'
import { formatBytes, loadFile, MAX_FILE_BYTES, previewKind, saveFile } from '@/lib/fileStore'
import { cn, formatDate, uid } from '@/lib/utils'

const ACCEPT = 'image/*,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx'
/** Select value for a document type that isn't in the master list. */
const OTHER = '__other__'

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
  // Never hand back a URL that belongs to a previous file.
  return state.id === fileId ? state : { url: null, missing: false }
}

function Thumb({ doc }: { doc: PartyDocument }) {
  const kind = previewKind(doc.mime, doc.fileName)
  const { url } = useStoredFileUrl(kind === 'image' && doc.id ? doc.id : undefined)
  if (url) return <img src={url} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-silver-200" />
  return (
    <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-lg ring-1', kind === 'pdf' ? 'bg-rose-50 text-rose-600 ring-rose-200' : 'bg-silver-50 text-silver-600 ring-silver-200')}>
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

function Preview({ doc, onClose, onDownload }: { doc: PartyDocument; onClose: () => void; onDownload: () => void }) {
  const kind = previewKind(doc.mime, doc.fileName)
  const { url, missing } = useStoredFileUrl(doc.id)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (ref.current && (url || missing)) revealInScroller(ref.current)
  }, [doc.id, url, missing])
  return (
    <div ref={ref} className="mt-3 overflow-hidden rounded-xl bg-surface ring-1 ring-silver-200">
      <div className="flex items-center justify-between gap-3 border-b border-silver-200 bg-silver-50 px-3 py-2">
        <p className="min-w-0 truncate text-sm"><strong className="text-navy-900">{doc.type}</strong>{doc.number ? <span className="text-silver-600"> · {doc.number}</span> : null} <span className="text-silver-600">· {doc.fileName}</span></p>
        <div className="flex shrink-0 gap-1">
          {url ? <Button size="sm" variant="outline" icon={<Download className="h-4 w-4" />} onClick={onDownload}>Download</Button> : null}
          <button type="button" aria-label="Close preview" onClick={onClose} className="rounded-md p-1.5 text-silver-600 hover:bg-silver-200/70 hover:text-navy-900"><X className="h-4 w-4" /></button>
        </div>
      </div>
      <div className="grid min-h-48 place-items-center bg-silver-100/60 p-3">
        {missing ? (
          <p className="text-sm text-silver-600">The file for this entry isn't stored in this browser. Use Replace to upload it again.</p>
        ) : !url ? (
          <p className="text-sm text-silver-600">Loading preview…</p>
        ) : kind === 'image' ? (
          <img src={url} alt={`${doc.type} – ${doc.fileName}`} className="max-h-[60vh] max-w-full rounded-lg object-contain shadow-card" />
        ) : kind === 'pdf' || kind === 'text' ? (
          <iframe src={url} title={`Preview of ${doc.fileName}`} className="h-[60vh] w-full rounded-lg bg-white ring-1 ring-silver-200" />
        ) : (
          <div className="text-center text-sm text-silver-600">
            <FileText className="mx-auto mb-2 h-8 w-8 text-silver-400" />
            This file type can't be previewed in the browser.
            <div className="mt-3"><Button size="sm" icon={<Download className="h-4 w-4" />} onClick={onDownload}>Download to open</Button></div>
          </div>
        )}
      </div>
    </div>
  )
}

export function PartyDocuments({ value, onChange, readOnly = false }: { value: PartyDocument[] | undefined; onChange: (next: PartyDocument[]) => void; readOnly?: boolean }) {
  const { db } = useData()
  const toast = useToast()
  const docs = value ?? []
  const docTypes = activeLabels(db, 'documentTypes')
  const knownTypes = new Set(dropdownItems(db, 'documentTypes').map((i) => i.label))
  const [picked, setPicked] = useState('')
  const [otherName, setOtherName] = useState('')
  const isOtherPick = picked === OTHER || docTypes.length === 0
  const type = isOtherPick ? otherName.trim().replace(/\s+/g, ' ') : docTypes.includes(picked) ? picked : (docTypes[0] ?? '')
  const [number, setNumber] = useState('')
  const [busy, setBusy] = useState(false)
  const [previewIndex, setPreviewIndex] = useState<number | null>(null)
  const addInput = useRef<HTMLInputElement>(null)
  const replaceInput = useRef<HTMLInputElement>(null)
  const replaceIndex = useRef<number | null>(null)

  const store = async (file: File): Promise<PartyDocument | null> => {
    if (file.size > MAX_FILE_BYTES) {
      toast.error(`${file.name} is ${formatBytes(file.size)}. Files must be ${formatBytes(MAX_FILE_BYTES)} or smaller.`)
      return null
    }
    const id = uid('doc')
    try {
      await saveFile(id, file)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not store the file.')
      return null
    }
    return { id, type, number: '', fileName: file.name, mime: file.type, size: file.size, uploadedAt: new Date().toISOString() }
  }

  const onAdd = async (file: File | undefined) => {
    if (!file || !type) return
    setBusy(true)
    const stored = await store(file)
    setBusy(false)
    if (!stored) return
    onChange([...docs, { ...stored, type, number: number.trim() }])
    setNumber('')
    setOtherName('')
    if (picked === OTHER) setPicked('')
  }

  const onReplace = async (file: File | undefined) => {
    const index = replaceIndex.current
    replaceIndex.current = null
    if (!file || index === null || !docs[index]) return
    setBusy(true)
    const stored = await store(file)
    setBusy(false)
    if (!stored) return
    onChange(docs.map((d, i) => (i === index ? { ...d, id: stored.id, fileName: stored.fileName, mime: stored.mime, size: stored.size, uploadedAt: stored.uploadedAt } : d)))
    toast.success(`${docs[index].type} file replaced.`)
  }

  const patch = (index: number, change: Partial<PartyDocument>) => onChange(docs.map((d, i) => (i === index ? { ...d, ...change } : d)))
  const removeAt = (index: number) => {
    onChange(docs.filter((_, i) => i !== index))
    setPreviewIndex((p) => (p === null || p === index ? null : p > index ? p - 1 : p))
  }

  const download = async (doc: PartyDocument) => {
    const blob = doc.id ? await loadFile(doc.id).catch(() => undefined) : undefined
    if (!blob) return toast.error('This file is not stored in this browser.')
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = doc.fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const previewDoc = previewIndex !== null ? docs[previewIndex] : undefined

  return (
    <div className="rounded-xl bg-silver-50 p-3 ring-1 ring-silver-200">
      {/* display:none inputs can't take focus, so the browser never scrolls the dialog to reach them. */}
      <input ref={addInput} type="file" accept={ACCEPT} className="hidden" onChange={(e) => { void onAdd(e.target.files?.[0]); e.target.value = '' }} />
      <input ref={replaceInput} type="file" accept={ACCEPT} className="hidden" onChange={(e) => { void onReplace(e.target.files?.[0]); e.target.value = '' }} />

      {!readOnly ? (
        <div className={cn('grid gap-2 sm:items-start', isOtherPick ? 'sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]' : 'sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]')}>
          <Field label="Document type">
            <Select value={isOtherPick ? OTHER : type} onChange={(e) => setPicked(e.target.value)}>
              {docTypes.map((d) => <option key={d} value={d}>{d}</option>)}
              <option value={OTHER}>Other (type a name)…</option>
            </Select>
          </Field>
          {isOtherPick ? (
            <Field label="Document name" hint={!type ? 'Required for “Other”' : undefined}>
              <Input value={otherName} onChange={(e) => setOtherName(e.target.value)} placeholder="e.g. Factory Licence" maxLength={60} autoFocus />
            </Field>
          ) : null}
          <Field label="Document no. (optional)">
            <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="e.g. certificate or card number" />
          </Field>
          <Button type="button" variant="outline" className="h-[42px] sm:mt-[26px]" icon={<Paperclip className="h-4 w-4" />} disabled={!type || busy} loading={busy} onClick={() => addInput.current?.click()}>
            Attach file
          </Button>
        </div>
      ) : null}

      {docs.length > 0 ? (
        <ul className={cn('divide-y divide-silver-200 rounded-lg bg-surface ring-1 ring-silver-200', !readOnly && 'mt-3')}>
          {docs.map((d, i) => {
            const stored = Boolean(d.id)
            const open = previewIndex === i
            const rowOther = !knownTypes.has(d.type)
            return (
              <li key={d.id ?? `legacy-${i}`} className={cn('flex flex-wrap items-center gap-3 px-3 py-2.5', open && 'bg-sapphire-50/60')}>
                <Thumb doc={d} />
                <div className="min-w-0 flex-1 basis-56">
                  {readOnly ? (
                    <p className="text-sm font-semibold text-navy-900">{d.type}{d.number ? <span className="font-normal text-silver-600"> · {d.number}</span> : null}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Select aria-label="Document type" value={rowOther ? OTHER : d.type} onChange={(e) => patch(i, { type: e.target.value === OTHER ? '' : e.target.value })} className="h-9! min-w-40 flex-1 text-sm">
                        {dropdownOptions(db, 'documentTypes', rowOther ? undefined : d.type).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        <option value={OTHER}>Other (type a name)…</option>
                      </Select>
                      {rowOther ? (
                        <Input aria-label="Other document name" value={d.type} onChange={(e) => patch(i, { type: e.target.value })} placeholder="Document name" maxLength={60} invalid={!d.type.trim()} className="h-9! min-w-32 flex-1 text-sm" />
                      ) : null}
                      <Input aria-label="Document number" value={d.number ?? ''} onChange={(e) => patch(i, { number: e.target.value })} placeholder="Document no." className="h-9! min-w-32 flex-1 text-sm" />
                    </div>
                  )}
                  <p className="mt-1 truncate text-xs text-silver-600">
                    {d.fileName}
                    {d.size !== undefined ? ` · ${formatBytes(d.size)}` : ''}
                    {d.uploadedAt ? ` · uploaded ${formatDate(d.uploadedAt)}` : ''}
                    {!stored ? <Badge tone="warning" className="ml-2">File not stored – replace to preview</Badge> : null}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button type="button" aria-label={`Preview ${d.fileName}`} title="Preview" disabled={!stored} onClick={() => setPreviewIndex(open ? null : i)} className={cn('rounded-md p-1.5 text-silver-600 hover:bg-silver-100 hover:text-navy-900 disabled:opacity-30 disabled:hover:bg-transparent', open && 'bg-sapphire-100 text-sapphire-700')}><Eye className="h-4 w-4" /></button>
                  <button type="button" aria-label={`Download ${d.fileName}`} title="Download" disabled={!stored} onClick={() => void download(d)} className="rounded-md p-1.5 text-silver-600 hover:bg-silver-100 hover:text-navy-900 disabled:opacity-30 disabled:hover:bg-transparent"><Download className="h-4 w-4" /></button>
                  {!readOnly ? (
                    <>
                      <button type="button" aria-label={`Replace ${d.fileName}`} title="Replace file" disabled={busy} onClick={() => { replaceIndex.current = i; replaceInput.current?.click() }} className="rounded-md p-1.5 text-silver-600 hover:bg-silver-100 hover:text-navy-900"><RefreshCw className="h-4 w-4" /></button>
                      <button type="button" aria-label={`Remove ${d.fileName}`} title="Remove" onClick={() => removeAt(i)} className="rounded-md p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>
                    </>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-silver-600">No documents yet. Images, PDFs and text files can be previewed here; files up to {formatBytes(MAX_FILE_BYTES)}.</p>
      )}

      {previewDoc ? <Preview doc={previewDoc} onClose={() => setPreviewIndex(null)} onDownload={() => void download(previewDoc)} /> : null}
      {docs.length > 0 && !readOnly ? <p className="mt-2 text-xs text-silver-600">Changes to documents are kept when you save this record. Files are stored in this browser only.</p> : null}
    </div>
  )
}
