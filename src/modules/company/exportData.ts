/** Gathers one company's records from Supabase in the shape the profile report expects. */
import type { Branch, Company, Database, Department, Designation } from '@/types'
import { list } from '@/erp/db'
import { loadPapers, type Papers } from './papers'
import { profiles } from './service'

type Actor = { userId: string; companyId: string }

export async function profileForExport(actor: Actor, companyId: string): Promise<{ db: Database; company: Company }> {
  const [profile, papers, branches, departments, links, designations] = await Promise.all([
    profiles.load(companyId), loadPapers(actor, companyId),
    list('branches', { company_id: companyId, archived_at: null }, 'code'), list('departments', { company_id: companyId, archived_at: null }, 'code'),
    list('branch_departments', { company_id: companyId }), list('designations', { company_id: companyId, archived_at: null }, 'level'),
  ])
  const p: Papers = papers
  const company = {
    id: profile.id, code: profile.code, name: profile.name, brand: [profile.brand, ...profile.extraBrands].filter(Boolean).join(', '), tagline: profile.tagline, extraTaglines: profile.extraTaglines, sector: profile.sectors.filter(Boolean).join(', ') || profile.sector,
    owner: profile.owners[0]?.name ?? '', ownerSalutation: profile.owners[0]?.salutation ?? '', companyType: profile.companyType,
    gstin: '', pan: '', msme: '', email: '', mobile: '', address1: profile.address1, address2: profile.address2, city: profile.city, taluka: profile.taluka, district: profile.district,
    state: profile.state, country: profile.country, pin: profile.pin, website: profile.website, whatsapp: '',
    facebook: profile.fixed.Facebook ?? '', instagram: profile.fixed.Instagram ?? '', linkedin: profile.fixed.LinkedIn ?? '', youtube: profile.fixed.YouTube ?? '', currency: profile.currency,
    owners: profile.owners.map((o) => ({ id: o.id, code: o.code, salutation: o.salutation, name: o.name, designation: o.designation, mobile: o.mobile, email: o.email, share: o.share, profit: o.profit, loss: o.loss, documents: p.ownerDocuments[o.id] ?? [] })),
    contacts: profile.contacts, socialLinks: profile.socialLinks, registrations: p.registrations, documents: p.documents,
  } as unknown as Company
  const db = {
    financialYearStart: `${new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1}-04-01`,
    branches: branches.map((b): Branch => ({
      id: b.id, companyId: companyId, code: b.code, name: b.name, contact: b.telephone, address: b.address1, status: b.status === 'closed' ? 'Closed' : 'Open', description: b.description,
      telephone: b.telephone, fax: b.fax, contacts: [], documents: [], country: b.country, state: b.state, district: b.district, taluka: b.taluka, city: b.city, pin: b.pin, address2: b.address2,
    })),
    departments: departments.map((d): Department => ({ id: d.id, companyId, code: d.code ?? '', branchIds: links.filter((l) => l.department_id === d.id).map((l) => l.branch_id), name: d.name })),
    // Designations are job titles of the company, not tied to a branch or a person.
    designations: designations.map((d): Designation => ({ id: d.id, branchId: '', departmentId: '', name: d.name, person: '', contact: '' })),
  } as unknown as Database
  return { db, company }
}
