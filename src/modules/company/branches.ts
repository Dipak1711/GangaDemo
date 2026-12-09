/** Branches on Supabase, in the shape the old Branches page uses. */
import type { Branch, PartyDocument } from '@/types'
import { insert, list, remove, update } from '@/erp/db'
import { loadBranchPapers, saveBranchPapers } from './papers'

type Actor = { userId: string; companyId: string }
const isTemp = (id: string) => id.startsWith('bc') || id.startsWith('new-')

export async function branchData(actor: Actor, companyId: string) {
  const [rows, contacts, links, papers] = await Promise.all([
    list('branches', { company_id: companyId, archived_at: null }, 'code'), list('branch_contacts', { company_id: companyId }),
    list('branch_departments', { company_id: companyId }), loadBranchPapers(actor, companyId),
  ])
  const branches = rows.map((b): Branch => ({
    id: b.id, companyId, code: b.code, name: b.name, contact: b.telephone, address: b.address1, address2: b.address2, status: b.status === 'closed' ? 'Closed' : 'Open',
    description: b.description, telephone: b.telephone, fax: b.fax, country: b.country, state: b.state, district: b.district, taluka: b.taluka, city: b.city, pin: b.pin,
    contacts: contacts.filter((c) => c.branch_id === b.id).map((c) => ({ id: c.id, name: c.name, mobile: c.mobile, whatsapp: c.whatsapp, email: c.email })),
    documents: papers[b.id] ?? [],
    ...({ row_version: b.row_version } as object),
  }))
  const departmentCounts: Record<string, number> = {}
  for (const l of links) departmentCounts[l.branch_id] = (departmentCounts[l.branch_id] ?? 0) + 1
  return { branches, departmentCounts }
}

const version = (b: Branch | null) => (b as unknown as { row_version?: number } | null)?.row_version

export const branchService = {
  async save(companyId: string, userId: string, record: Branch, previous: Branch | null) {
    const values = {
      name: record.name, status: record.status === 'Closed' ? 'closed' : 'open', description: record.description ?? '', telephone: record.telephone ?? '', fax: record.fax ?? '',
      address1: record.address ?? '', address2: record.address2 ?? '', city: record.city ?? '', taluka: record.taluka ?? '', district: record.district ?? '', state: record.state ?? '', country: record.country ?? '', pin: record.pin ?? '',
    }
    let id = record.id
    if (previous) await update('branches', { id }, values, version(previous) ?? version(record))
    else id = (await insert('branches', { ...values, company_id: companyId })).id

    const contacts = record.contacts ?? []
    const keep = new Set(contacts.map((c) => c.id))
    for (const c of previous?.contacts ?? []) if (!keep.has(c.id)) await remove('branch_contacts', { id: c.id })
    for (const c of contacts) {
      const v = { name: c.name, mobile: c.mobile, whatsapp: c.whatsapp, email: c.email }
      if (isTemp(c.id) || !previous?.contacts?.some((x) => x.id === c.id)) await insert('branch_contacts', { ...v, company_id: companyId, branch_id: id })
      else await update('branch_contacts', { id: c.id }, v)
    }
    await saveBranchPapers(companyId, id, (previous?.documents ?? []) as PartyDocument[], (record.documents ?? []) as PartyDocument[])
    void userId
  },
  async archive(record: Branch) {
    await update('branches', { id: record.id }, { archived_at: new Date().toISOString() }, version(record))
  },
}
