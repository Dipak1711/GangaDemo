import { useMemo, useState, type ReactNode } from 'react'
import { Download, FileSpreadsheet, FileText, Files, Paperclip } from 'lucide-react'
import type { Company } from '@/types'
import { useData } from '@/store/DataContext'
import { useToast } from '@/store/ToastContext'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { formatBytes } from '@/lib/fileStore'
import { companyDocuments, companySections } from '@/lib/export/report'
import { canPrint } from '@/lib/export/pdf'
import { exportProfile, type ExportFormat } from '@/lib/export/profileExport'
import { cn } from '@/lib/utils'

function Choice({ name, checked, onChange, icon, title, note }: { name: string; checked: boolean; onChange: () => void; icon: ReactNode; title: string; note: string }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1 transition-colors focus-within:ring-2 focus-within:ring-blue-300', checked ? 'bg-sapphire-50 ring-sapphire-500' : 'ring-silver-200 hover:bg-silver-50')}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" />
      <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg', checked ? 'bg-sapphire-100 text-sapphire-700' : 'bg-silver-100 text-silver-600')}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-navy-900">{title}</span>
        <span className="block text-xs text-silver-600">{note}</span>
      </span>
    </label>
  )
}

function Warning({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 ring-1 ring-amber-200">{children}</p>
}

export function DownloadProfileDialog({ company, onClose }: { company: Company; onClose: () => void }) {
  const { db, mutate } = useData()
  const toast = useToast()
  const [format, setFormat] = useState<ExportFormat>('pdf')
  const [documentsChosen, setDocumentsChosen] = useState(false)
  const [busy, setBusy] = useState(false)
  const withDocuments = format === 'pdf' && documentsChosen

  const documents = useMemo(() => companyDocuments(db, company), [db, company])
  const size = documents.reduce((sum, d) => sum + (d.doc.size ?? 0), 0)
  const wordFiles = documents.filter((d) => /\.docx?$/i.test(d.doc.fileName)).length
  const printable = useMemo(() => canPrint([company.name, company.tagline, JSON.stringify(companySections(db, company))].join(' ')), [db, company])

  const download = async () => {
    setBusy(true)
    try {
      const { file, leftOut } = await exportProfile(db, company, format, withDocuments)
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      mutate(() => {}, { action: 'System', entity: 'companies', detail: `${company.code} profile downloaded (${format === 'pdf' ? 'PDF' : 'Excel'}${withDocuments ? ', with documents' : ''})`, companyId: company.id })
      if (leftOut.length) toast.error(`Downloaded, but not included in the PDF: ${leftOut.join(', ')}.`)
      else toast.success(`${file.name} downloaded.`)
      onClose()
    } catch (error) {
      console.error(error)
      toast.error(`Could not create the file. ${error instanceof Error ? error.message : ''}`.trim())
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Download company profile"
      subtitle={company.name}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button icon={<Download className="h-4 w-4" />} loading={busy} disabled={busy} onClick={() => void download()}>Download</Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <fieldset className="border-0 p-0">
          <legend className="mb-2 text-[13px] font-semibold text-silver-700">Format</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Choice name="format" checked={format === 'pdf'} onChange={() => setFormat('pdf')} icon={<FileText className="h-4 w-4" />} title="PDF" note="A clean report to read or print" />
            <Choice name="format" checked={format === 'xlsx'} onChange={() => setFormat('xlsx')} icon={<FileSpreadsheet className="h-4 w-4" />} title="Excel" note="One sheet per section" />
          </div>
        </fieldset>
        {format === 'pdf' ? (
          <fieldset className="border-0 p-0">
            <legend className="mb-2 text-[13px] font-semibold text-silver-700">Documents</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Choice name="documents" checked={!documentsChosen} onChange={() => setDocumentsChosen(false)} icon={<Files className="h-4 w-4" />} title="Without documents" note="Details and the list of documents" />
              <Choice name="documents" checked={documentsChosen} onChange={() => setDocumentsChosen(true)} icon={<Paperclip className="h-4 w-4" />} title="With documents" note={`${documents.length} file${documents.length === 1 ? '' : 's'}${size ? ` · ${formatBytes(size)}` : ''}, added after the profile`} />
            </div>
          </fieldset>
        ) : null}
        {format === 'pdf' && !printable ? <Warning>Some text here, such as Gujarati or Hindi, cannot be printed in the PDF and will show as “?”. Choose Excel to keep it.</Warning> : null}
        {withDocuments && wordFiles > 0 ? <Warning>{wordFiles} Word file{wordFiles === 1 ? '' : 's'} cannot be added to a PDF. Upload as PDF to include {wordFiles === 1 ? 'it' : 'them'}.</Warning> : null}
        {withDocuments && documents.length > 0 ? <Warning>This includes identity and registration papers, such as Aadhar or PAN if uploaded. Give it only to people who should have them.</Warning> : null}
        <p className="text-xs text-silver-600">
          Includes company details, address, owners, registrations, contacts, online links, branches, departments and designations.
        </p>
      </div>
    </Modal>
  )
}
