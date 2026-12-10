import type { Company, Database, PartyDocument } from '@/types'
import { normalizeBranch } from '@/lib/branch'
import { hasProfitLoss, normalizeCompany, ownerRole, shareLabel } from '@/lib/company'
import { companyScope } from '@/lib/scope'
import { formatDate, nameOf } from '@/lib/utils'

/**
 * Everything on record about one company, as plain sections. The PDF and the
 * Excel file are both drawn from this, so they always hold the same details.
 */

export interface ReportSection {
  title: string
  /** Excel sheet name (31 characters at most). */
  sheet: string
  /** `fields` is a list of label/value pairs; `table` is a grid. */
  layout: 'fields' | 'table'
  columns: string[]
  rows: Array<Array<string | number>>
  /** Relative column widths for the PDF table. */
  widths?: number[]
}

export interface ReportDocument {
  /** What the file belongs to, e.g. "Director: Sunita Patel". */
  belongsTo: string
  doc: PartyDocument
}

export function companyDocuments(db: Database, company: Company): ReportDocument[] {
  const c = normalizeCompany(company)
  const { branches, departments } = companyScope(db, c.id)
  const role = ownerRole(c.companyType).one
  const out: ReportDocument[] = []
  const add = (belongsTo: string, docs: PartyDocument[] | undefined) =>
    (docs ?? []).filter((doc) => doc.fileName).forEach((doc) => out.push({ belongsTo, doc }))

  add('Company registration', c.registrations)
  add('Company', c.documents)
  c.owners?.forEach((o) => add(`${role}: ${o.name || o.code}`, o.documents))
  branches.forEach((b) => add(`Branch: ${b.name}`, b.documents))
  departments.forEach((d) => add(`Department: ${[d.code, d.name].filter(Boolean).join(' · ')}`, d.documents))
  return out
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '—')
const join = (...parts: Array<string | undefined>) => parts.map((p) => p?.trim()).filter(Boolean).join(', ') || '—'
/** An address in one line; city, taluka and district often share a name, so repeats are dropped. */
const address = (...parts: Array<string | undefined>) => join(...new Set(parts.map((p) => p?.trim())))

/** `notes` replaces a file name in the document list, e.g. to say which page it is on. */
export function companySections(db: Database, company: Company, notes?: Map<ReportDocument, string>, documents = companyDocuments(db, company)): ReportSection[] {
  const c = normalizeCompany(company)
  const { branches: rawBranches, departments, designations } = companyScope(db, c.id)
  const branches = rawBranches.map(normalizeBranch).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const role = ownerRole(c.companyType)
  const share = shareLabel(c.companyType)
  const owners = (c.owners ?? []).filter((o) => o.name.trim())
  const profitLoss = hasProfitLoss(c.companyType)

  const table = (title: string, sheet: string, columns: string[], widths: number[], rows: ReportSection['rows']): ReportSection => ({ title, sheet, layout: 'table', columns, widths, rows })
  const fields = (title: string, sheet: string, rows: Array<[string, string]>): ReportSection => ({ title, sheet, layout: 'fields', columns: ['Field', 'Details'], rows })

  const sections: ReportSection[] = [
    fields('Company details', 'Company', [
      ['Company ID', c.code],
      ['Company name', text(c.name)],
      ['Company type', text(c.companyType)],
      ['Brand name', text(c.brand)],
      ['Sector', text(c.sector)],
      ['Tag line', text(c.tagline)],
      ...(c.extraTaglines ?? []).map((line, i): [string, string] => [`Tag line ${i + 2}`, text(line)]),
      ['Currency', text(c.currency)],
      ['Financial year starts', formatDate(db.financialYearStart)],
    ]),
    fields('Registered address', 'Address', [
      ['Address line 1', text(c.address1)],
      ['Address line 2', text(c.address2)],
      ['City / village', text(c.city)],
      ['Taluka', text(c.taluka)],
      ['District', text(c.district)],
      ['State', text(c.state)],
      ['Country', text(c.country)],
      ['PIN code', text(c.pin)],
    ]),
    table(role.many, 'Owners', ['ID', 'Name', 'Designation', ...(share ? [share] : []), ...(profitLoss ? ['Profit / Loss %', 'Working %'] : []), 'Mobile', 'Email'], profitLoss ? [9, 15, 15, 13, 8, 8, 15, 27] : share ? [9, 18, 16, 13, 15, 25] : [9, 22, 19, 18, 26],
      owners.map((o) => [o.code, join([o.salutation, o.name].filter(Boolean).join(' ')), text(o.designation), ...(share ? [o.share ?? '—'] : []), ...(profitLoss ? [o.profit ?? '—', o.working ?? '—'] : []), text(o.mobile), text(o.email)])),
    table('Registrations', 'Registrations', ['Registration', 'Number', 'Certificate file', 'Uploaded'], [26, 28, 30, 16],
      (c.registrations ?? []).map((r) => [text(r.type), text(r.number), text(r.fileName), r.uploadedAt ? formatDate(r.uploadedAt) : '—'])),
    table('Contacts', 'Contacts', ['Department', 'Contact person', 'Mobile', 'WhatsApp', 'Email'], [20, 18, 17, 17, 28],
      (c.contacts ?? []).filter((x) => x.mobile || x.email || x.label).map((x) => [text(x.department), text(x.label), text(x.mobile), text(x.whatsapp), text(x.email)])),
    fields('Online presence', 'Online', [
      ['Website', text(c.website)],
      ['Facebook', text(c.facebook)],
      ['Instagram', text(c.instagram)],
      ['LinkedIn', text(c.linkedin)],
      ['YouTube', text(c.youtube)],
      ...(c.socialLinks ?? []).filter((l) => l.platform || l.url).map((l): [string, string] => [text(l.platform), text(l.url)]),
    ]),
    table('Branches', 'Branches', ['ID', 'Branch', 'Status', 'Address', 'Telephone / Fax', 'Description'], [7, 18, 9, 30, 16, 20],
      branches.map((b) => [b.code, b.name, b.status, address(b.address, b.address2, b.city, b.taluka, b.district, b.state, b.country, b.pin), join(b.telephone, b.fax ? `Fax ${b.fax}` : ''), text(b.description)])),
    table('Branch contact persons', 'Branch contacts', ['Branch', 'Name', 'Mobile', 'WhatsApp', 'Email'], [22, 18, 17, 17, 26],
      branches.flatMap((b) => (b.contacts ?? []).map((x) => [b.name, text(x.name), text(x.mobile), text(x.whatsapp), text(x.email)]))),
    table('Departments', 'Departments', ['Code', 'Department', 'Branches'], [10, 45, 45],
      departments.map((d) => [text(d.code), d.name, text(d.branchIds.map((id) => nameOf(branches, id)).join(', '))])),
    table('Designations', 'Designations', ['Branch', 'Department', 'Designation', 'Person', 'Contact'], [20, 22, 22, 19, 17],
      designations.map((d) => [nameOf(branches, d.branchId), nameOf(departments, d.departmentId), d.name, join([d.salutation, d.person].filter(Boolean).join(' ')), text(d.contact)])),
    table('Documents on record', 'Documents', ['Belongs to', 'Document', 'Number', 'File name', 'Uploaded'], [24, 18, 18, 28, 12],
      documents.map((item) => [
        item.belongsTo, text(item.doc.type), text(item.doc.number),
        notes?.get(item) ?? item.doc.fileName,
        item.doc.uploadedAt ? formatDate(item.doc.uploadedAt) : '—',
      ])),
  ]
  return sections
}
