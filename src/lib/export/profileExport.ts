import type { Company, Database } from '@/types'
import { companyDocuments, companySections, type ReportDocument } from '@/lib/export/report'
import { buildPdf } from '@/lib/export/pdf'
import { buildXlsx, XLSX_TYPE } from '@/lib/export/xlsx'
import { appendDocuments, prepareDocuments, type Prepared } from '@/lib/export/merge'
import { formatDate, todayISO } from '@/lib/utils'

export type ExportFormat = 'pdf' | 'xlsx'

export interface ProfileExport {
  file: File
  /** Documents that could not be put into the PDF, each with the reason. */
  leftOut: string[]
}

/** Safe as a file name on Windows, macOS and phones. */
const safe = (name: string) => name.replace(/[\u0000-\u001f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90).replace(/[. ]+$/, '') || 'file'

/**
 * The company profile as one file: a PDF or an Excel workbook. A PDF can also
 * carry the current document files on the pages after the profile.
 */
export async function exportProfile(db: Database, company: Company, format: ExportFormat, withDocuments: boolean): Promise<ProfileExport> {
  const documents = companyDocuments(db, company)
  const base = safe(`${company.code} ${company.name} - Profile`)

  if (format === 'xlsx') {
    return { file: new File([buildXlsx(companySections(db, company, undefined, documents))], `${base}.xlsx`, { type: XLSX_TYPE }), leftOut: [] }
  }

  const prepared = withDocuments ? await prepareDocuments(documents) : []
  const added = prepared.reduce((sum, p) => sum + p.pages, 0)

  const report = (notes: Map<ReportDocument, string> | undefined, totalPages?: number) =>
    buildPdf(
      {
        title: company.name,
        subtitle: [company.companyType, company.tagline].filter(Boolean).join('  ·  '),
        meta: ['COMPANY PROFILE', company.code, formatDate(todayISO())],
      },
      companySections(db, company, notes, documents),
      totalPages,
    )

  /** What the document list says about each file, given where the first one starts. */
  const notes = (firstPage: number) => {
    let page = firstPage
    return new Map(prepared.map((p: Prepared): [ReportDocument, string] => {
      const where = p.problem ? `not included: ${p.problem}` : `page ${page}`
      page += p.pages
      return [p.item, `${p.item.doc.fileName} (${where})`]
    }))
  }

  let content: Blob = report(undefined).blob
  if (withDocuments && prepared.length) {
    // The page numbers in the list depend on how long the profile is, so measure it first.
    const { pages } = report(notes(999))
    const { blob } = report(notes(pages + 1), pages + added)
    const merged = await appendDocuments(new Uint8Array(await blob.arrayBuffer()), prepared)
    content = new Blob([merged as BlobPart], { type: 'application/pdf' })
  }

  const name = withDocuments ? `${base} with documents.pdf` : `${base}.pdf`
  return {
    file: new File([content], name, { type: 'application/pdf' }),
    leftOut: prepared.filter((p) => p.problem).map((p) => `${p.item.doc.fileName} (${p.problem})`),
  }
}
