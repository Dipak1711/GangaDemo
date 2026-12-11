/** My Profile data on Supabase: companies with their owners, contacts and social links. */
import { insert, list, remove, update, type Row } from '@/erp/db'
import { isMultiOwner, isSingleOwner, ownerCodePrefix, setCompanyTypeLayouts } from '@/lib/company'

export interface Owner { id: string; code: string; salutation: string; name: string; designation: string; mobile: string; email: string; country: string; state: string; city: string; pin: string; address1: string; share: number | undefined; profit: number | undefined; loss: number | undefined; working: number | undefined; row_version?: number }
export interface Contact { id: string; department: string; label: string; email: string; mobile: string; whatsapp: string }
export interface Social { id: string; platform: string; url: string }
export interface Profile {
  id: string; code: string; name: string; brand: string; extraBrands: string[]; sector: string; sectors: string[]; companyType: string; tagline: string; extraTaglines: string[]
  website: string; currency: string
  address1: string; address2: string; city: string; taluka: string; district: string; state: string; country: string; pin: string
  owners: Owner[]; contacts: Contact[]; socialLinks: Social[]; row_version?: number
  /** The four named links, by platform: the address as typed, and the stored row (if any). */
  fixed: Record<string, string>; fixedIds: Record<string, string | null>
}
export interface Summary { company: Row; owner: string; branches: number }

const num = (v: unknown) => (v === null || v === undefined ? undefined : Number(v))
const FIXED_SOCIAL = ['Facebook', 'Instagram', 'LinkedIn', 'YouTube'] as const
export { FIXED_SOCIAL }

export const blankProfile = (): Profile => ({
  id: '', code: '', name: '', brand: '', extraBrands: [], sector: '', sectors: [''], companyType: '', tagline: '', extraTaglines: [], website: '', currency: 'INR',
  address1: '', address2: '', city: '', taluka: '', district: '', state: 'Gujarat', country: 'India', pin: '',
  owners: [blankOwner([])], contacts: [blankContact()], socialLinks: [], fixed: {}, fixedIds: {},
})
let seq = 0
const tmp = (p: string) => `new-${p}-${Date.now()}-${seq++}`
export const blankOwner = (owners: Owner[], companyType = ''): Owner => ({ id: tmp('own'), code: `${ownerCodePrefix(companyType)}${String(owners.length + 1).padStart(2, '0')}`, salutation: '', name: '', designation: '', mobile: '', email: '', country: 'India', state: '', city: '', pin: '', address1: '', share: undefined, profit: undefined, loss: undefined, working: undefined })
export const blankContact = (): Contact => ({ id: tmp('ct'), department: '', label: '', email: '', mobile: '', whatsapp: '' })
export const blankSocial = (): Social => ({ id: tmp('sl'), platform: '', url: '' })
const isTemp = (id: string) => id.startsWith('new-')

export const profiles = {
  async summaries(): Promise<Summary[]> {
    const [companies, owners, branches] = await Promise.all([list('companies', { archived_at: null }, 'code'), list('company_owners', { archived_at: null }, 'code'), list('branches', {})])
    return companies.map((c) => ({
      company: c,
      owner: (owners.find((o) => o.company_id === c.id)?.name as string | undefined) ?? '',
      branches: branches.filter((b) => b.company_id === c.id && !b.archived_at).length,
    }))
  },

  async choices(companyId: string) {
    const [items, departments] = await Promise.all([list('dropdown_items', { active: true }, 'sort_order'), companyId ? list('departments', { company_id: companyId, archived_at: null }, 'code') : Promise.resolve([] as Row[])])
    const by = (k: string) => items.filter((i) => i.list_key === k).map((i) => i.label as string)
    setCompanyTypeLayouts(items.filter((i) => i.list_key === 'companyTypes').map((i) => ({ label: i.label as string, layout: i.layout as string | null })))
    return { companyTypes: by('companyTypes'), salutations: by('salutations'), sectors: by('sectors'), departments: departments.map((d) => d.name as string) }
  },

  async load(id: string): Promise<Profile> {
    const [co, owners, contacts, social] = await Promise.all([
      list('companies', { id }), list('company_owners', { company_id: id, archived_at: null }, 'code'),
      list('company_contacts', { company_id: id }, 'sort_order'), list('company_social_links', { company_id: id }),
    ])
    const c = co[0]
    if (!c) throw new Error('This company was not found, or you are not allowed to see it.')
    const lines: string[] = c.taglines ?? []
    const named = (p: string) => social.find((s) => s.platform === p)
    return {
      id: c.id, code: c.code, name: c.name, brand: c.brand, extraBrands: c.extra_brands ?? [], sector: c.sector, sectors: (c.sectors as string[] | undefined)?.length ? c.sectors : [c.sector ?? ''], companyType: c.company_type, tagline: lines[0] ?? '', extraTaglines: lines.slice(1),
      website: c.website, currency: c.currency, address1: c.address1, address2: c.address2, city: c.city, taluka: c.taluka, district: c.district, state: c.state, country: c.country, pin: c.pin,
      owners: owners.map((o) => ({ id: o.id, code: o.code, salutation: o.salutation, name: o.name, designation: o.designation, mobile: o.mobile, email: o.email, country: o.country || 'India', state: o.state ?? '', city: o.city ?? '', pin: o.pin ?? '', address1: o.address1 ?? '', share: num(o.share_pct), profit: num(o.profit_pct), loss: num(o.loss_pct), working: num(o.working_pct), row_version: o.row_version })),
      contacts: contacts.map((x) => ({ id: x.id, department: x.department, label: x.label, email: x.email, mobile: x.mobile, whatsapp: x.whatsapp })),
      socialLinks: social.filter((s) => !FIXED_SOCIAL.some((p) => p === s.platform)).map((s) => ({ id: s.id, platform: s.platform, url: s.url })),
      row_version: c.row_version,
      fixed: Object.fromEntries(FIXED_SOCIAL.map((p) => [p, named(p)?.url ?? ''])),
      fixedIds: Object.fromEntries(FIXED_SOCIAL.map((p) => [p, named(p)?.id ?? null])),
    }
  },

  /** Saves the profile and brings its owners, contacts and links in line. Returns the company id. */
  async save(p: Profile, previous: Profile | null): Promise<{ id: string; owners: Record<string, string> }> {
    const sectorList = p.sectors.map((s) => s.trim()).filter(Boolean)
    const taglines = [p.tagline.trim(), ...p.extraTaglines.map((t) => t.trim())].filter(Boolean)
    const values = {
      name: p.name.trim(), brand: p.brand.trim(), extra_brands: p.extraBrands.map((b) => b.trim()).filter(Boolean), sector: sectorList.join(', '), sectors: sectorList, company_type: p.companyType, taglines, website: p.website.trim(), currency: p.currency || 'INR',
      address1: p.address1.trim(), address2: p.address2.trim(), city: p.city.trim(), taluka: p.taluka.trim(), district: p.district.trim(), state: p.state.trim(), country: p.country.trim(), pin: p.pin.trim(),
    }
    let companyId = p.id
    if (previous) await update('companies', { id: p.id }, values, p.row_version)
    else companyId = (await insert('companies', values)).id

    const single = isSingleOwner(p.companyType)
    const multi = isMultiOwner(p.companyType)
    const pct = (v: number | undefined) => (v === undefined || Number.isNaN(v) ? (multi ? 0 : null) : v)
    const owners = (single ? p.owners.slice(0, 1) : p.owners).map((o) => ({
      salutation: o.salutation, name: o.name.trim(), designation: (o.designation ?? '').trim(), mobile: o.mobile.trim(), email: o.email.trim(),
      country: o.country.trim(), state: o.state.trim(), city: o.city.trim(), pin: o.pin.trim(), address1: o.address1.trim(),
      share_pct: single ? 100 : pct(o.share), profit_pct: single ? null : pct(o.profit), loss_pct: single ? null : pct(o.profit), working_pct: single ? null : pct(o.working), _id: o.id, _v: o.row_version,
    }))
    const keepOwners = new Set(owners.map((o) => o._id))
    for (const o of previous?.owners ?? []) if (!keepOwners.has(o.id)) await update('company_owners', { id: o.id }, { archived_at: new Date().toISOString() }, o.row_version)
    const ownerIds: Record<string, string> = {}
    for (const { _id, _v, ...o } of owners) {
      if (isTemp(_id)) ownerIds[_id] = (await insert('company_owners', { ...o, company_id: companyId })).id
      else { await update('company_owners', { id: _id }, o, _v); ownerIds[_id] = _id }
    }

    const contacts = p.contacts.map((c, i) => ({ department: c.department, label: c.label.trim(), email: c.email.trim(), mobile: c.mobile.trim(), whatsapp: c.whatsapp.trim(), sort_order: i, _id: c.id }))
    const keepContacts = new Set(contacts.map((c) => c._id))
    for (const c of previous?.contacts ?? []) if (!keepContacts.has(c.id)) await remove('company_contacts', { id: c.id })
    for (const { _id, ...c } of contacts) {
      if (isTemp(_id)) await insert('company_contacts', { ...c, company_id: companyId })
      else await update('company_contacts', { id: _id }, c)
    }

    const links = [
      ...p.socialLinks.filter((l) => l.platform.trim() && l.url.trim()).map((l) => ({ platform: l.platform.trim(), url: l.url.trim(), _id: l.id })),
      ...FIXED_SOCIAL.filter((k) => (p.fixed[k] ?? '').trim()).map((k) => ({ platform: k, url: p.fixed[k].trim(), _id: p.fixedIds[k] ?? tmp('sl') })),
    ]
    const keepLinks = new Set(links.map((l) => l._id))
    const oldLinks = [...(previous?.socialLinks ?? []), ...Object.values(previous?.fixedIds ?? {}).filter((x): x is string => !!x).map((id) => ({ id }))]
    for (const l of oldLinks) if (!keepLinks.has(l.id)) await remove('company_social_links', { id: l.id })
    for (const { _id, ...l } of links) {
      if (isTemp(_id)) await insert('company_social_links', { ...l, company_id: companyId })
      else await update('company_social_links', { id: _id }, l)
    }
    return { id: companyId, owners: ownerIds }
  },
}
