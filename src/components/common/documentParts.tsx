import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, Eye, FileText, History, Image as ImageIcon, Paperclip, Wand2, X } from 'lucide-react'
import { rpc } from '@/erp/db'
import type { DocumentVersion, PartyDocument } from '@/types'
import { useSession } from '@/erp/session'
import { useToast } from '@/store/ToastContext'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { formatBytes, loadFile, MAX_FILE_BYTES, previewKind, saveFile } from '@/lib/fileStore'
import { cn, formatDateTime, uid } from '@/lib/utils'

/**
 * Building blocks shared by the document managers (DocumentManagerWithHistory,
 * RegistrationManager): storing, previewing, downloading and versioning files.
 */

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

export const ALLOWED = ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx']
export const ACCEPT = ALLOWED.map((e) => `.${e}`).join(',')

/** Object URL for a stored file, revoked when the id changes or the component goes away. */
export function useStoredFileUrl(fileId?: string) {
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

export type FileMeta = Pick<PartyDocument, 'id' | 'fileName' | 'mime'>

export function Thumb({ file }: { file: FileMeta }) {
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
export function revealInScroller(el: HTMLElement) {
  let parent = el.parentElement
  while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement
  if (!parent) return
  const box = parent.getBoundingClientRect()
  const rect = el.getBoundingClientRect()
  if (rect.bottom > box.bottom) parent.scrollBy({ top: Math.min(rect.bottom - box.bottom + 16, rect.top - box.top - 16), behavior: 'smooth' })
  else if (rect.top < box.top) parent.scrollBy({ top: rect.top - box.top - 16, behavior: 'smooth' })
}

export function Revealed({ children, className, deps }: { children: ReactNode; className?: string; deps: unknown[] }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (ref.current) revealInScroller(ref.current)
  }, deps)
  return <div ref={ref} className={className}>{children}</div>
}

export function FilePreview({ file, title, onClose, onDownload }: { file: FileMeta; title: ReactNode; onClose: () => void; onDownload: () => void }) {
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
export function FilePicker({ file, onPick, disabled, label = 'Choose file' }: { file: File | null; onPick: (f: File | null) => void; disabled?: boolean; label?: string }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="flex min-w-0 items-center gap-2">
      {/* display:none: a hidden-but-focusable input would make the dialog scroll away when focus returns to it. */}
      <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={(e) => { onPick(e.target.files?.[0] ?? null); e.target.value = '' }} />
      {file ? (
        <span className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg bg-surface px-3 text-sm ring-1 ring-silver-300">
          <Paperclip className="h-4 w-4 shrink-0 text-silver-500" />
          <span className="min-w-0 flex-1 truncate text-navy-900" title={file.name}>{file.name}</span>
          <span className="shrink-0 text-xs text-silver-600">{formatBytes(file.size)}</span>
          <button type="button" aria-label="Clear chosen file" onClick={() => onPick(null)} className="shrink-0 rounded p-0.5 text-silver-600 hover:bg-silver-100 hover:text-navy-900"><X className="h-3.5 w-3.5" /></button>
        </span>
      ) : (
        <Button type="button" variant="outline" className="h-9 w-full" icon={<Paperclip className="h-4 w-4" />} disabled={disabled} onClick={() => input.current?.click()}>{label}</Button>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

export const actionBtn = 'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-navy-800 ring-1 ring-silver-200 hover:bg-silver-50 disabled:cursor-not-allowed disabled:opacity-40'
export const iconBtn = 'rounded-md p-1.5 text-silver-600 hover:bg-silver-100 hover:text-navy-900 disabled:opacity-30 disabled:hover:bg-transparent'

export const versionLabel = (doc: PartyDocument, v: number | 'current') => (v === 'current' ? `v${(doc.history?.length ?? 0) + 1} · current` : `v${v + 1}`)

/** Validate, store, download and version files, attributing changes to the signed-in user. */
export function useDocumentFiles() {
  const { name } = useSession()
  const toast = useToast()
  const actor = name || 'Unknown'

  /** Accepts PDF, JPG, PNG and Word files up to the size limit; tells the user otherwise. */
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
  const withNewVersion = <T extends PartyDocument>(doc: T, incoming: Partial<PartyDocument>): T => {
    const previous: DocumentVersion = {
      id: doc.id, number: doc.number, fileName: doc.fileName, mime: doc.mime, size: doc.size,
      uploadedAt: doc.uploadedAt, uploadedBy: doc.uploadedBy, replacedAt: new Date().toISOString(), replacedBy: actor,
    }
    return { ...doc, ...incoming, history: [...(doc.history ?? []), previous] }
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

  return { actor, toast, pickFile, store, withNewVersion, download }
}

/** "History" button with a count badge. */
export function HistoryButton({ doc, open, onClick }: { doc: PartyDocument; open: boolean; onClick: () => void }) {
  const versions = doc.history?.length ?? 0
  return (
    <button type="button" className={cn(actionBtn, open && 'bg-sapphire-100 ring-sapphire-200')} aria-label={`History of ${doc.type}`} onClick={onClick}>
      <History className="h-3.5 w-3.5" /> History
      <span className={cn('tnum rounded-full px-1.5 text-[10.5px]', versions ? 'bg-[#ed7333] text-white' : 'bg-silver-200 text-silver-700')}>{versions}</span>
    </button>
  )
}

/** Every version of a document, newest first, each viewable and downloadable. */
export function VersionHistory({ doc, viewing, onView, onDownload, onClose, revealKey }: {
  doc: PartyDocument
  /** The version currently previewed, if any. */
  viewing: number | 'current' | null
  onView: (version: number | 'current' | null) => void
  onDownload: (file: FileMeta) => void
  onClose: () => void
  revealKey: unknown
}) {
  const versions = doc.history?.length ?? 0
  const rows = [{ v: 'current' as const, f: { ...doc, replacedAt: '' } as FileMeta & DocumentVersion }, ...[...(doc.history ?? [])].map((h, k) => ({ v: k, f: h })).reverse()]
  return (
    <Revealed deps={[revealKey]} className="overflow-hidden rounded-xl bg-surface ring-1 ring-silver-200">
      <div className="flex items-center justify-between border-b border-silver-200 bg-silver-50 px-3 py-2">
        <p className="text-sm font-semibold text-navy-900">Version history · {doc.type} <span className="font-normal text-silver-600">(newest first)</span></p>
        <button type="button" aria-label="Close history" onClick={onClose} className="rounded-md p-1 text-silver-600 hover:bg-silver-200/70"><X className="h-4 w-4" /></button>
      </div>
      <ol className="divide-y divide-silver-200">
        {rows.map(({ v, f }) => {
          const on = viewing === v
          return (
            <li key={String(v)} className={cn('flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm', v === 'current' && 'bg-emerald-50/50')}>
              <Badge tone={v === 'current' ? 'success' : 'neutral'}>{versionLabel(doc, v)}</Badge>
              <Thumb file={f} />
              <div className="min-w-0 flex-1 basis-60">
                <p className="truncate text-navy-900"><span className="font-mono text-xs">{f.number || '—'}</span> · {f.fileName || 'No file'}</p>
                <p className="text-xs text-silver-600">
                  Uploaded {formatDateTime(f.uploadedAt)}{f.uploadedBy ? ` by ${f.uploadedBy}` : ''}
                  {v !== 'current' ? ` · replaced ${formatDateTime(f.replacedAt)}${f.replacedBy ? ` by ${f.replacedBy}` : ''}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" className={cn(actionBtn, on && 'bg-sapphire-100 ring-sapphire-200')} disabled={!f.id} aria-label={`View ${versionLabel(doc, v)} of ${doc.type}`} onClick={() => onView(on ? null : v)}><Eye className="h-3.5 w-3.5" /> View</button>
                <button type="button" className={iconBtn} disabled={!f.id} aria-label={`Download ${versionLabel(doc, v)} of ${doc.type}`} title="Download" onClick={() => onDownload(f)}><Download className="h-4 w-4" /></button>
              </div>
            </li>
          )
        })}
      </ol>
      {versions === 0 ? <p className="border-t border-silver-200 px-3 py-2.5 text-xs text-silver-600">No earlier versions yet. When this document is updated, the replaced file will appear here.</p> : null}
    </Revealed>
  )
}

/** Reports to the parent when a chosen-but-not-added file appears or goes away. */
export function usePendingReport(pending: boolean, onPendingChange?: (pending: boolean) => void) {
  const reported = useRef(false)
  useEffect(() => {
    if (pending === reported.current) return
    reported.current = pending
    onPendingChange?.(pending)
  }, [pending, onPendingChange])
}

/**
 * "Generate" for a document code: asks the database for the next free DOC-#### of the company.
 * Every press reserves a new number, so the same code is never handed out twice.
 */
export function GenerateCodeButton({ companyId, onCode, disabled, localCode }: {
  companyId?: string; onCode: (code: string) => void; disabled?: boolean
  /** For a company not saved yet: gives the next code not used anywhere on the form. */
  localCode?: () => string
}) {
  const { company } = useSession()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  // An empty companyId means a company that is not saved yet: it has no code series, so the code is given on save.
  const target = companyId !== undefined ? companyId || undefined : company?.id
  const go = async () => {
    if (!target) { if (localCode) onCode(localCode()); return }
    setBusy(true)
    try { onCode(await rpc<string>('document_next_code', { p_company: target })) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not get a new code.') }
    finally { setBusy(false) }
  }
  return (
    <button type="button" onClick={() => void go()} disabled={disabled || busy || (!target && !localCode)} title={target || localCode ? 'Fill in the next free DOC-#### code' : 'Save the company first; a code is given on save'}
      className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-sapphire-700 hover:underline disabled:cursor-not-allowed disabled:text-silver-500 disabled:no-underline">
      <Wand2 className="h-3 w-3" /> {busy ? 'Getting…' : 'Generate'}
    </button>
  )
}

/** A code typed or generated for a new document must not repeat one already in the list. */
export const codeTaken = (docs: Array<{ code?: string }>, code: string) => Boolean(code.trim()) && docs.some((d) => (d.code ?? '').trim().toUpperCase() === code.trim().toUpperCase())
