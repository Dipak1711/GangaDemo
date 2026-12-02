import type { Company, CompanyContact, CompanyOwner, RegistrationEntry, SocialLink } from '@/types'
import { CODE_FORMATS, nextCode } from '@/lib/codeGenerator'
import { uid } from '@/lib/utils'

/** The three registrations every company profile shows, and the single-value field each one mirrors. */
export const DEFAULT_REGISTRATIONS: Array<{ key: string; title: string; field: 'gstin' | 'pan' | 'msme'; placeholder: string }> = [
  { key: 'gst', title: 'GST Number', field: 'gstin', placeholder: '24AABCG1234F1Z5' },
  { key: 'pan', title: 'PAN Number', field: 'pan', placeholder: 'AABCG1234F' },
  { key: 'msme', title: 'MSME / Udyam Certificate', field: 'msme', placeholder: 'UDYAM-GJ-24-0012345' },
]

export const isSingleOwner = (companyType: string) => companyType === 'Proprietorship'

/** What owners are called for a company type. */
export function ownerRole(companyType: string): { one: string; many: string } {
  switch (companyType) {
    case 'Proprietorship': return { one: 'Proprietor', many: 'Proprietor' }
    case 'Partnership': return { one: 'Partner', many: 'Partners' }
    case 'LLP': return { one: 'Designated partner', many: 'Designated partners' }
    case 'Private Limited': return { one: 'Director', many: 'Directors' }
    default: return { one: 'Owner', many: 'Owners / partners' }
  }
}

export const blankOwner = (owners: CompanyOwner[]): CompanyOwner => ({
  id: uid('own'), code: nextCode(owners.map((o) => o.code), CODE_FORMATS.owner), salutation: '', name: '', mobile: '', email: '',
})
export const blankContact = (): CompanyContact => ({ id: uid('ct'), department: '', label: '', email: '', mobile: '', whatsapp: '' })
export const blankSocial = (): SocialLink => ({ id: uid('sl'), platform: '', url: '' })
export const blankRegistration = (): RegistrationEntry => ({ key: uid('reg'), custom: true, type: '', number: '', fileName: '', history: [] })

/**
 * The profile with every list filled in. Profiles saved before these lists
 * existed get them built from their single-value fields. Ids made here are
 * fixed so calling this twice on the same data gives the same result.
 */
export function normalizeCompany(c: Company): Company {
  const owners = c.owners?.length
    ? c.owners
    : [{ id: 'own1', code: 'OWN-01', salutation: c.ownerSalutation ?? '', name: c.owner ?? '', mobile: '', email: '' }]
  const contacts = c.contacts?.length
    ? c.contacts
    : [{ id: 'ct1', department: 'Management', label: 'Main office', email: c.email ?? '', mobile: c.mobile ?? '', whatsapp: c.whatsapp ?? '' }]
  const saved = c.registrations ?? []
  const registrations: RegistrationEntry[] = [
    ...DEFAULT_REGISTRATIONS.map((d) => saved.find((r) => r.key === d.key) ?? { key: d.key, type: d.title, number: String(c[d.field] ?? ''), fileName: '', history: [] }),
    ...saved.filter((r) => !DEFAULT_REGISTRATIONS.some((d) => d.key === r.key)),
  ]
  return { ...c, owners, contacts, registrations, documents: c.documents ?? [], socialLinks: c.socialLinks ?? [] }
}

const trimAll = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])) as T

/** Ready to store: trimmed, empty extra rows dropped, a proprietorship kept to one owner, and the single-value fields set from the lists. */
export function prepareCompany(c: Company): Company {
  const owners = (isSingleOwner(c.companyType) ? (c.owners ?? []).slice(0, 1) : c.owners ?? []).map(trimAll)
  const contacts = (c.contacts ?? []).map(trimAll)
  const registrations = (c.registrations ?? []).map((r) => ({ ...r, type: r.type.trim(), number: (r.number ?? '').trim() }))
  const socialLinks = (c.socialLinks ?? []).map(trimAll).filter((l) => l.platform || l.url)
  const reg = (key: string) => registrations.find((r) => r.key === key)?.number ?? ''
  const primary = contacts[0]
  return {
    ...c,
    owners, contacts, registrations, socialLinks,
    website: c.website.trim(),
    owner: owners[0]?.name ?? '',
    ownerSalutation: owners[0]?.salutation ?? '',
    gstin: reg('gst'), pan: reg('pan'), msme: reg('msme'),
    email: primary?.email ?? '', mobile: primary?.mobile ?? '', whatsapp: primary?.whatsapp ?? '',
  }
}

const EMAIL = /^\S+@\S+\.\S+$/
const phoneOk = (v: string) => v.replace(/\D/g, '').length >= 10
const URLISH = /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i

/** Messages keyed by a path such as `owners.0.name` or `contacts.1.mobile`. */
export function validateCompany(c: Company): Record<string, string> {
  const e: Record<string, string> = {}
  if (!c.name.trim()) e.name = 'Company name is required.'
  if (!c.companyType) e.companyType = 'Choose the company type.'

  const owners = isSingleOwner(c.companyType) ? (c.owners ?? []).slice(0, 1) : c.owners ?? []
  if (!owners.length) e.owners = 'Add at least one owner.'
  owners.forEach((o, i) => {
    if (!o.name.trim()) e[`owners.${i}.name`] = 'Name is required.'
    if (o.mobile.trim() && !phoneOk(o.mobile)) e[`owners.${i}.mobile`] = 'Enter a 10-digit mobile number.'
    if (o.email.trim() && !EMAIL.test(o.email.trim())) e[`owners.${i}.email`] = 'Enter a valid email address.'
  })

  for (const r of c.registrations ?? []) {
    const n = (r.number ?? '').trim()
    if (r.custom && !r.type.trim()) e[`reg.${r.key}.type`] = 'Give this registration a title.'
    if (r.key === 'gst' && n && !/^[0-9A-Z]{15}$/i.test(n)) e[`reg.${r.key}.number`] = 'GSTIN must be 15 letters/digits.'
    if (r.key === 'pan' && n && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(n)) e[`reg.${r.key}.number`] = 'PAN looks like ABCDE1234F.'
  }

  const contacts = c.contacts ?? []
  if (!contacts.length) e.contacts = 'Add at least one contact.'
  contacts.forEach((ct, i) => {
    if (!ct.department) e[`contacts.${i}.department`] = 'Choose a department.'
    if (!ct.mobile.trim() && !ct.email.trim()) e[`contacts.${i}.mobile`] = 'Give a mobile number or an email.'
    if (ct.mobile.trim() && !phoneOk(ct.mobile)) e[`contacts.${i}.mobile`] = 'Enter a 10-digit mobile number.'
    if (ct.whatsapp.trim() && !phoneOk(ct.whatsapp)) e[`contacts.${i}.whatsapp`] = 'Enter a 10-digit WhatsApp number.'
    if (ct.email.trim() && !EMAIL.test(ct.email.trim())) e[`contacts.${i}.email`] = 'Enter a valid email address.'
  })
  if (contacts.length && !contacts.some((ct) => ct.mobile.trim())) e['contacts.0.mobile'] ??= 'At least one contact needs a mobile number.'

  if (c.website.trim() && !URLISH.test(c.website.trim())) e.website = 'Enter a web address like www.example.com.'
  ;(c.socialLinks ?? []).forEach((l, i) => {
    if (!l.platform.trim() && !l.url.trim()) return
    if (!l.platform.trim()) e[`social.${i}.platform`] = 'Name the platform.'
    if (!l.url.trim()) e[`social.${i}.url`] = 'Enter the link.'
    else if (!URLISH.test(l.url.trim())) e[`social.${i}.url`] = 'Enter a link like https://…'
  })
  return e
}
