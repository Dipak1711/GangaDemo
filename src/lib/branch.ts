import type { Branch, BranchContact } from '@/types'
import type { AddressKeyMap, AddressPart } from '@/components/common/CascadingAddressFields'
import { CODE_FORMATS, nextCode } from '@/lib/codeGenerator'
import { uid } from '@/lib/utils'

/** Where each address part lives on a branch record. */
export const BRANCH_ADDRESS: AddressKeyMap = { country: 'country', state: 'state', district: 'district', taluka: 'taluka', city: 'city', pincode: 'pin', line1: 'address', line2: 'address2' }
export const BRANCH_ADDRESS_REQUIRED: AddressPart[] = ['country', 'state', 'city']

export const blankBranchContact = (): BranchContact => ({ id: uid('bc'), name: '', mobile: '', whatsapp: '', email: '' })

/** A new branch of a company, with that company's next free Branch ID. */
export function blankBranch(companyId: string, siblings: Branch[]): Branch {
  return {
    id: uid('br'), companyId, code: nextCode(siblings.map((b) => b.code), CODE_FORMATS.branch), name: '', status: 'Open', description: '',
    contact: '', telephone: '', fax: '', contacts: [blankBranchContact()], documents: [],
    country: 'India', state: 'Gujarat', district: '', taluka: '', city: '', pin: '', address: '', address2: '',
  }
}

/** Every optional field filled, so forms and cards never meet `undefined`. Older branches keep their phone as the telephone. */
export function normalizeBranch(b: Branch): Branch {
  return {
    ...b,
    description: b.description ?? '',
    telephone: b.telephone ?? b.contact ?? '',
    fax: b.fax ?? '',
    contacts: b.contacts ?? [],
    documents: b.documents ?? [],
    country: b.country || 'India',
    state: b.state ?? '', district: b.district ?? '', taluka: b.taluka ?? '', city: b.city ?? '', pin: b.pin ?? '',
    address: b.address ?? '', address2: b.address2 ?? '',
  }
}

const t = (v?: string) => (v ?? '').trim()

/** Ready to store: trimmed, blank contact rows dropped, and `contact` kept in step for older screens. */
export function prepareBranch(b: Branch): Branch {
  const contacts = (b.contacts ?? [])
    .map((c) => ({ ...c, name: t(c.name), mobile: t(c.mobile), whatsapp: t(c.whatsapp), email: t(c.email) }))
    .filter((c) => c.name || c.mobile || c.whatsapp || c.email)
  const telephone = t(b.telephone)
  return {
    ...b,
    name: t(b.name), description: t(b.description), telephone, fax: t(b.fax), contacts,
    contact: telephone || contacts[0]?.mobile || '',
    country: t(b.country), state: t(b.state), district: t(b.district), taluka: t(b.taluka), city: t(b.city), pin: t(b.pin),
    address: t(b.address), address2: t(b.address2),
  }
}

const EMAIL = /^\S+@\S+\.\S+$/
const digits = (v: string) => v.replace(/\D/g, '').length

/** Messages keyed by field, or `contacts.<i>.<field>` for contact rows. */
export function validateBranch(b: Branch, all: Branch[]): Record<string, string> {
  const e: Record<string, string> = {}
  if (!t(b.name)) e.name = 'Branch name is required.'
  else if (all.some((x) => x.id !== b.id && x.name.trim().toLowerCase() === t(b.name).toLowerCase())) e.name = 'Another branch already has this name.'
  if (t(b.telephone) && digits(t(b.telephone)) < 6) e.telephone = 'Enter a valid telephone number.'
  if (t(b.fax) && digits(t(b.fax)) < 6) e.fax = 'Enter a valid fax number.'
  ;(b.contacts ?? []).forEach((c, i) => {
    const used = t(c.name) || t(c.mobile) || t(c.whatsapp) || t(c.email)
    if (!used) return
    if (!t(c.name)) e[`contacts.${i}.name`] = 'Name is required.'
    if (t(c.mobile) && digits(c.mobile) < 10) e[`contacts.${i}.mobile`] = 'Enter a 10-digit mobile number.'
    if (t(c.whatsapp) && digits(c.whatsapp) < 10) e[`contacts.${i}.whatsapp`] = 'Enter a 10-digit WhatsApp number.'
    if (t(c.email) && !EMAIL.test(t(c.email))) e[`contacts.${i}.email`] = 'Enter a valid email address.'
  })
  return e
}
