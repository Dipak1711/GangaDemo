import { Fragment, useState } from 'react'
import { Eye, Plus, RefreshCw, Trash2, Upload, Download } from 'lucide-react'
import type { RegistrationEntry } from '@/types'
import { Button } from '@/components/ui/Button'
import { Field, Input } from '@/components/ui/Form'
import { formatBytes } from '@/lib/fileStore'
import { cn, formatDateTime } from '@/lib/utils'
import { actionBtn, FilePicker, FilePreview, HistoryButton, iconBtn, Thumb, useDocumentFiles, usePendingReport, versionLabel, VersionHistory, type FileMeta, codeTaken, GenerateCodeButton } from '@/components/common/documentParts'
import { blankRegistration } from '@/lib/company'

const FieldError = ({ message }: { message?: string }) => (message ? <p className="field-error mt-1 text-xs font-medium text-rose-700">{message}</p> : null)

export interface RegistrationManagerProps {
  value: RegistrationEntry[]
  onChange: (next: RegistrationEntry[]) => void
  /** Messages keyed `${key}.number` / `${key}.type`. */
  errors?: Record<string, string>
  /** Example numbers shown in empty number boxes, by registration key. */
  placeholders?: Record<string, string>
  readOnly?: boolean
  onPendingChange?: (pending: boolean) => void
  /** Company whose DOC-#### series Generate uses; defaults to the company being worked in. */
  companyId?: string
  /** Next code for a company not saved yet, unique across the whole form. */
  localCode?: () => string
}

/**
 * Registrations (GST, PAN, MSME and any custom licence): each row holds a
 * number and a certificate file. Replacing a certificate keeps the old one in
 * History, exactly like the document manager.
 */
export function RegistrationManager({ value, onChange, errors = {}, placeholders = {}, readOnly = false, onPendingChange, companyId, localCode }: RegistrationManagerProps) {
  const { pickFile, store, withNewVersion, download, toast } = useDocumentFiles()
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ key: string; version: number | 'current' } | null>(null)
  const [historyFor, setHistoryFor] = useState<string | null>(null)
  const [updating, setUpdating] = useState<string | null>(null)
  const [updNumber, setUpdNumber] = useState('')
  const [updFile, setUpdFile] = useState<File | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  usePendingReport(Boolean(updFile), onPendingChange)

  const patch = (key: string, change: Partial<RegistrationEntry>) => onChange(value.map((r) => (r.key === key ? { ...r, ...change } : r)))

  /** First certificate for a row: stored straight away, nothing to version yet. */
  const uploadFirst = (row: RegistrationEntry, f: File | null) =>
    pickFile(f, async (file) => {
      if (!file) return
      setBusyKey(row.key)
      const stored = await store(file)
      setBusyKey(null)
      if (stored) patch(row.key, { ...stored, history: row.history ?? [] })
    })

  const saveUpdate = async (row: RegistrationEntry) => {
    if (!updFile) return
    setBusyKey(row.key)
    const stored = await store(updFile)
    setBusyKey(null)
    if (!stored) return
    onChange(value.map((r) => (r.key === row.key ? withNewVersion(r, { ...stored, number: updNumber.trim() }) : r)))
    toast.success(`${row.type || 'Registration'} updated. The previous certificate is in History.`)
    setUpdating(null)
    setUpdFile(null)
    if (preview?.key === row.key) setPreview({ key: row.key, version: 'current' })
  }

  const addCustom = () => {
    const row = blankRegistration()
    onChange([...value, row])
    // Put the cursor in the new title box.
    window.setTimeout(() => document.querySelector<HTMLInputElement>(`[data-reg-title="${row.key}"]`)?.focus(), 30)
  }

  const previewRow = preview ? value.find((r) => r.key === preview.key) : undefined
  const previewFile: (FileMeta & { number?: string; uploadedAt?: string }) | undefined =
    previewRow && preview ? (preview.version === 'current' ? previewRow : previewRow.history?.[preview.version]) : undefined

  return (
    <div>
      <div className="overflow-x-auto rounded-xl bg-surface ring-1 ring-silver-200">
        <table className="w-full min-w-[880px] text-sm">
          <thead className="bg-silver-50 text-left text-[11px] font-bold tracking-[0.06em] text-silver-600 uppercase">
            <tr>
              <th className="w-[22%] px-3 py-2.5">Registration</th>
              <th className="w-[24%] px-3 py-2.5">Number / Code</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Doc. code</th>
              <th className="px-3 py-2.5">Certificate</th>
              <th className="px-3 py-2.5">Uploaded</th>
              <th className="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-silver-200">
            {value.map((r) => {
              const hasFile = Boolean(r.id)
              const viewing = preview?.key === r.key && preview.version === 'current'
              const panel = updating === r.key ? 'update' : removing === r.key ? 'remove' : historyFor === r.key ? 'history' : null
              const versions = r.history?.length ?? 0
              return (
                <Fragment key={r.key}>
                  <tr className={cn('align-top', (viewing || panel) && 'bg-sapphire-50/50')}>
                    <td className="px-3 py-2.5">
                      {r.custom && !readOnly ? (
                        <>
                          <Input data-reg-title={r.key} aria-label="Registration title" value={r.type} onChange={(e) => patch(r.key, { type: e.target.value })} placeholder="e.g. Sector Relations" invalid={Boolean(errors[`${r.key}.type`])} className="h-9!" />
                          <FieldError message={errors[`${r.key}.type`]} />
                        </>
                      ) : (
                        <span className="flex h-9 items-center font-semibold text-navy-900">{r.type}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <Input aria-label={`${r.type || 'Registration'} number`} value={r.number ?? ''} onChange={(e) => patch(r.key, { number: e.target.value })} placeholder={placeholders[r.key] ?? 'Number or code'} invalid={Boolean(errors[`${r.key}.number`])} disabled={readOnly} className="h-9! font-mono text-[13px]!" />
                      <FieldError message={errors[`${r.key}.number`]} />
                    </td>
                    <td className="px-3 py-2.5">
                      {r.docId || readOnly ? (
                        <span className="flex h-9 items-center font-mono text-xs whitespace-nowrap text-silver-700">{r.code || <span className="font-sans text-silver-500" title="The code is given when you save">On save</span>}</span>
                      ) : (
                        <div className="flex min-w-36 flex-col gap-1">
                          <Input aria-label={`${r.type || 'Registration'} document code`} value={r.code ?? ''} onChange={(e) => patch(r.key, { code: e.target.value })} placeholder="Blank = automatic" maxLength={30} className="h-9! font-mono" invalid={codeTaken(value.filter((x) => x.key !== r.key), r.code ?? '')} />
                          <GenerateCodeButton companyId={companyId} onCode={(c) => patch(r.key, { code: c })} localCode={localCode} />
                          {codeTaken(value.filter((x) => x.key !== r.key), r.code ?? '') ? <FieldError message="Already used in another row" /> : null}
                        </div>
                      )}
                    </td>
                    <td className="max-w-60 px-3 py-2.5">
                      {hasFile ? (
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Thumb file={r} />
                          <span className="min-w-0">
                            <span className="block truncate text-navy-900" title={r.fileName}>{r.fileName}</span>
                            <span className="block text-xs text-silver-600">{formatBytes(r.size)}</span>
                          </span>
                        </div>
                      ) : readOnly ? (
                        <span className="flex h-9 items-center text-xs text-silver-500">No certificate</span>
                      ) : (
                        <FilePicker file={null} onPick={(f) => uploadFirst(r, f)} disabled={busyKey === r.key} label={busyKey === r.key ? 'Uploading…' : 'Upload'} />
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap text-silver-700">
                      {hasFile ? <>{formatDateTime(r.uploadedAt)}{r.uploadedBy ? <span className="block text-silver-500">by {r.uploadedBy}</span> : null}</> : <span className="flex h-9 items-center text-silver-500">—</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex min-h-9 items-center justify-end gap-1.5">
                        <button type="button" className={cn(actionBtn, viewing && 'bg-sapphire-100 ring-sapphire-200')} disabled={!hasFile} aria-label={`View ${r.type}`} onClick={() => setPreview(viewing ? null : { key: r.key, version: 'current' })}><Eye className="h-3.5 w-3.5" /> View</button>
                        {!readOnly ? (
                          <button type="button" className={cn(actionBtn, panel === 'update' && 'bg-sapphire-100 ring-sapphire-200')} disabled={!hasFile} aria-label={`Update ${r.type}`} title={hasFile ? 'Upload a renewed certificate' : 'Upload a certificate first'} onClick={() => { if (panel === 'update') return setUpdating(null); setUpdating(r.key); setUpdNumber(r.number ?? ''); setUpdFile(null); setRemoving(null) }}>
                            <RefreshCw className="h-3.5 w-3.5" /> Update
                          </button>
                        ) : null}
                        <HistoryButton doc={r} open={panel === 'history'} onClick={() => { setHistoryFor(panel === 'history' ? null : r.key); setUpdating(null); setRemoving(null) }} />
                        <button type="button" className={iconBtn} disabled={!hasFile} aria-label={`Download ${r.type}`} title="Download" onClick={() => void download(r)}><Download className="h-4 w-4" /></button>
                        {r.custom && !readOnly ? (
                          <button type="button" className="rounded-md p-1.5 text-rose-600 hover:bg-rose-50" aria-label={`Remove ${r.type || 'registration'}`} title="Remove" onClick={() => { setRemoving(r.key); setUpdating(null) }}><Trash2 className="h-4 w-4" /></button>
                        ) : <span className="w-7" aria-hidden="true" />}
                      </div>
                    </td>
                  </tr>

                  {panel === 'update' ? (
                    <tr className="bg-sapphire-50/50">
                      <td colSpan={6} className="px-3 pb-3">
                        <div className="rounded-xl bg-surface p-3 ring-1 ring-sapphire-200">
                          <p className="mb-2 text-sm font-semibold text-navy-900">Renew {r.type} <span className="font-normal text-silver-600">— the current certificate and number move to History; nothing is overwritten.</span></p>
                          <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
                            <Field label="Number / code"><Input value={updNumber} onChange={(e) => setUpdNumber(e.target.value)} placeholder="Same or new number" /></Field>
                            <Field label="New certificate">
                              <FilePicker file={updFile} onPick={(f) => pickFile(f, setUpdFile)} disabled={busyKey === r.key} label="Choose new file" />
                            </Field>
                            <div className="flex gap-2">
                              <Button variant="outline" className="h-9" onClick={() => { setUpdating(null); setUpdFile(null) }}>Cancel</Button>
                              <Button className="h-9" icon={<Upload className="h-4 w-4" />} loading={busyKey === r.key} disabled={!updFile || busyKey === r.key} onClick={() => void saveUpdate(r)}>Save new version</Button>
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
                          <span>Remove <strong>{r.type || 'this registration'}</strong>{versions ? <> and its {versions} earlier certificate{versions === 1 ? '' : 's'}</> : null}?</span>
                          <span className="flex gap-2">
                            <Button size="sm" variant="outline" onClick={() => setRemoving(null)}>Keep</Button>
                            <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => { onChange(value.filter((x) => x.key !== r.key)); setRemoving(null); if (preview?.key === r.key) setPreview(null) }}>Remove</Button>
                          </span>
                        </div>
                      </td>
                    </tr>
                  ) : null}

                  {panel === 'history' ? (
                    <tr className="bg-sapphire-50/50">
                      <td colSpan={6} className="px-3 pb-3">
                        <VersionHistory
                          doc={r}
                          revealKey={r.key}
                          viewing={preview?.key === r.key ? preview.version : null}
                          onView={(v) => setPreview(v === null ? null : { key: r.key, version: v })}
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

      {!readOnly ? (
        <Button type="button" variant="outline" size="sm" className="mt-3" icon={<Plus className="h-4 w-4" />} onClick={addCustom}>
          Add Registration / Other
        </Button>
      ) : null}

      {previewRow && previewFile && preview ? (
        <FilePreview
          file={previewFile}
          title={<><strong className="text-navy-900">{previewRow.type}</strong> <span className="text-silver-600">· {versionLabel(previewRow, preview.version)}{previewFile.number ? ` · ${previewFile.number}` : ''} · {previewFile.fileName} · uploaded {formatDateTime(previewFile.uploadedAt)}</span></>}
          onClose={() => setPreview(null)}
          onDownload={() => void download(previewFile)}
        />
      ) : null}
    </div>
  )
}
