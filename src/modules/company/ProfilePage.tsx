/** My Profile on Supabase. The look is the old My Profile page; only the data moved. */
import { useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowLeftRight, Building2, Download, Eye, FileText, Globe, MapPin, Pencil, Phone, Plus, Save, ShieldCheck, Store, Trash2, UserRound, Users } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { Field, Input, Select } from '@/components/ui/Form'
import { FormSection } from '@/components/ui/FormSection'
import { EmptyState, PageHeader, SearchInput } from '@/components/ui/Layout'
import { FormActions } from '@/components/common/FormActions'
import { CascadingAddressFields, GrowingTextarea, readAddress, validateAddress, writeAddress, type AddressErrors, type AddressKeyMap, type AddressPart, type AddressValue } from '@/components/common/CascadingAddressFields'
import { DEFAULT_REGISTRATIONS, designationsFor, isMultiOwner, isSingleOwner, OWNER_SHARES, ownerRole, type OwnerShareKey } from '@/lib/company'
import { cn, revealPageError } from '@/lib/utils'
import { DocumentManagerWithHistory } from '@/components/common/DocumentManagerWithHistory'
import { DownloadProfileDialog } from '@/components/common/DownloadProfileDialog'
import { RegistrationManager } from '@/components/common/RegistrationManager'
import { useSession } from '@/erp/session'
import { useToast } from '@/store/ToastContext'
import { Loading, useAction, useLoad } from '@/erp/ui'
import type { PartyDocument } from '@/types'
import { profileForExport } from './exportData'
import { loadPapers, savePapers, type Papers } from './papers'
import { blankContact, blankOwner, blankProfile, blankSocial, FIXED_SOCIAL, profiles, type Contact, type Owner, type Profile, type Social } from './service'

const ADDRESS: AddressKeyMap = { country: 'country', state: 'state', district: 'district', taluka: 'taluka', city: 'city', pincode: 'pin', line1: 'address1', line2: 'address2' }
const ADDRESS_REQUIRED: AddressPart[] = ['country', 'state', 'city']
/** An owner, partner or director's own address: country, state, city, pincode and one address line. */
const OWNER_ADDRESS: AddressKeyMap = { country: 'country', state: 'state', city: 'city', pincode: 'pin', line1: 'address1' }
const OWNER_ADDRESS_HIDE: AddressPart[] = ['district', 'taluka', 'line2']
const OTHER_SECTOR = '__other__'

const pctOf = (v: number | undefined) => (v === undefined || Number.isNaN(v) ? 0 : v)
const round2 = (n: number) => Math.round(n * 100) / 100
/** Sum of one percentage across the owners, leaving out one of them when `except` is given. */
const sharesTotal = (owners: Owner[], key: OwnerShareKey, except = -1) => round2(owners.reduce((sum, o, j) => (j === except ? sum : sum + pctOf(o[key])), 0))

/** One drop-down per sector. A sector already picked in another row is not offered again; "Other" lets a new name be typed. */
function SectorsField({ value, onChange, options, error }: { value: string[]; onChange: (next: string[]) => void; options: string[]; error?: string }) {
  const [typing, setTyping] = useState<boolean[]>(() => value.map((v) => Boolean(v) && !options.includes(v)))
  const flags = value.map((_, i) => typing[i] ?? false)
  const set = (i: number, v: string) => onChange(value.map((s, j) => (j === i ? v : s)))
  const mark = (i: number, on: boolean) => setTyping(value.map((_, j) => (j === i ? on : flags[j])))
  const taken = (i: number) => new Set(value.filter((_, j) => j !== i).map((s) => s.trim().toLowerCase()).filter(Boolean))
  return (
    <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[13px] font-semibold text-silver-700">Sector</label>
        <button type="button" onClick={() => { setTyping([...flags, false]); onChange([...value, '']) }} className="text-[11.5px] font-semibold text-sapphire-700 hover:underline">+ Add sector</button>
      </div>
      {value.map((v, i) => {
        const left = options.filter((o) => !taken(i).has(o.toLowerCase()))
        const custom = flags[i]
        return (
          <div key={i} className="flex items-start gap-1.5">
            <div className={cn('grid min-w-0 flex-1 gap-1.5', custom && 'sm:grid-cols-2')}>
              <Select aria-label={`Sector ${i + 1}`} value={custom ? OTHER_SECTOR : v} onChange={(e) => { if (e.target.value === OTHER_SECTOR) { mark(i, true); set(i, '') } else { mark(i, false); set(i, e.target.value) } }}>
                <option value="">Choose the sector…</option>
                {(!custom && v && !left.includes(v) ? [...left, v] : left).map((s) => <option key={s} value={s}>{s}</option>)}
                <option value={OTHER_SECTOR}>Other (type a name)…</option>
              </Select>
              {custom ? <Input aria-label={`Sector ${i + 1} name`} autoFocus value={v} placeholder="Type the sector name" onChange={(e) => set(i, e.target.value)} /> : null}
            </div>
            {value.length > 1 ? <Button type="button" size="icon" variant="ghost" className="text-rose-700" icon={<Trash2 className="h-4 w-4" />} aria-label={`Remove sector ${i + 1}`} onClick={() => { setTyping(flags.filter((_, j) => j !== i)); onChange(value.filter((_, j) => j !== i)) }} /> : null}
          </div>
        )
      })}
      {error ? <p className="field-error text-xs font-medium text-rose-700">{error}</p> : null}
    </div>
  )
}
const SOCIAL_FIELDS: Array<{ key: (typeof FIXED_SOCIAL)[number] | 'website'; label: string; placeholder: string }> = [
  { key: 'website', label: 'Website', placeholder: 'www.example.com' },
  { key: 'Facebook', label: 'Facebook', placeholder: 'facebook.com/yourpage' },
  { key: 'Instagram', label: 'Instagram', placeholder: 'instagram.com/yourhandle' },
  { key: 'LinkedIn', label: 'LinkedIn', placeholder: 'linkedin.com/company/…' },
  { key: 'YouTube', label: 'YouTube', placeholder: 'youtube.com/@channel' },
]
const REG_PLACEHOLDERS = Object.fromEntries(DEFAULT_REGISTRATIONS.map((d) => [d.key, d.placeholder]))
const EMAIL = /^\S+@\S+\.\S+$/
const phoneOk = (v: string) => v.replace(/\D/g, '').length >= 10
const URLISH = /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i

const sectionOf = (key: string) => (key === 'name' ? 'Company name' : key === 'companyType' ? 'Company type' : key.startsWith('reg') ? 'Registration' : key === 'documents' ? 'Company documents' : key.startsWith('owners') ? 'Owners' : key.startsWith('contacts') ? 'Contact' : key === 'website' || key.startsWith('social') || key.startsWith('fixed') ? 'Social' : 'Address')

function validate(c: Profile, papers: Papers): Record<string, string> {
  const e: Record<string, string> = {}
  for (const r of papers.registrations) {
    const n = (r.number ?? '').trim()
    if (r.custom && !r.type.trim()) e[`reg.${r.key}.type`] = 'Give this registration a title.'
    if (r.key === 'gst' && n && !/^[0-9A-Z]{15}$/i.test(n)) e[`reg.${r.key}.number`] = 'GSTIN must be 15 letters/digits.'
    if (r.key === 'pan' && n && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(n)) e[`reg.${r.key}.number`] = 'PAN looks like ABCDE1234F.'
  }
  if (!c.name.trim()) e.name = 'Company name is required.'
  if (!c.companyType) e.companyType = 'Choose the company type.'
  const named = c.sectors.map((s) => s.trim().toLowerCase()).filter(Boolean)
  if (new Set(named).size !== named.length) e.sectors = 'A sector is listed twice. Each sector can be added once.'
  const brands = [c.brand, ...c.extraBrands].map((b) => b.trim().toLowerCase()).filter(Boolean)
  if (new Set(brands).size !== brands.length) e.brand = 'A brand name is listed twice.'
  const owners = isSingleOwner(c.companyType) ? c.owners.slice(0, 1) : c.owners
  if (!owners.length) e.owners = 'Add at least one owner.'
  owners.forEach((o, i) => {
    if (!o.name.trim()) e[`owners.${i}.name`] = 'Name is required.'
    if (o.mobile.trim() && !phoneOk(o.mobile)) e[`owners.${i}.mobile`] = 'Enter a 10-digit mobile number.'
    if (o.email.trim() && !EMAIL.test(o.email.trim())) e[`owners.${i}.email`] = 'Enter a valid email address.'
    for (const [part, msg] of Object.entries(validateAddress(readAddress(o as unknown as Record<string, unknown>, OWNER_ADDRESS)))) e[`owners.${i}.addr.${part}`] = msg as string
  })
  if (isMultiOwner(c.companyType)) {
    owners.forEach((o, i) => {
      for (const { key } of OWNER_SHARES) {
        const v = o[key]
        if (v !== undefined && (Number.isNaN(v) || v < 0 || v > 100)) e[`owners.${i}.${key}`] = 'Between 0 and 100.'
      }
    })
    const wrong = OWNER_SHARES.map((s) => ({ ...s, sum: sharesTotal(owners, s.key) })).filter((s) => s.sum !== 100)
    if (wrong.length) e.owners = `${wrong.map((s) => `${s.total} is ${s.sum}%`).join(', ')}. Each of Shareholding / Ownership, Profit / Loss and Working must add up to exactly 100%.`
  }
  if (!c.contacts.length) e.contacts = 'Add at least one contact.'
  c.contacts.forEach((ct, i) => {
    if (!ct.department) e[`contacts.${i}.department`] = 'Choose a department.'
    if (!ct.mobile.trim() && !ct.email.trim()) e[`contacts.${i}.mobile`] = 'Give a mobile number or an email.'
    if (ct.mobile.trim() && !phoneOk(ct.mobile)) e[`contacts.${i}.mobile`] = 'Enter a 10-digit mobile number.'
    if (ct.whatsapp.trim() && !phoneOk(ct.whatsapp)) e[`contacts.${i}.whatsapp`] = 'Enter a 10-digit WhatsApp number.'
    if (ct.email.trim() && !EMAIL.test(ct.email.trim())) e[`contacts.${i}.email`] = 'Enter a valid email address.'
  })
  if (c.contacts.length && !c.contacts.some((ct) => ct.mobile.trim())) e['contacts.0.mobile'] ??= 'At least one contact needs a mobile number.'
  if (c.website.trim() && !URLISH.test(c.website.trim())) e.website = 'Enter a web address like www.example.com.'
  for (const k of FIXED_SOCIAL) if ((c.fixed[k] ?? '').trim() && !URLISH.test(c.fixed[k].trim())) e[`fixed.${k}`] = 'Enter a link like https://…'
  c.socialLinks.forEach((l, i) => {
    if (!l.platform.trim() && !l.url.trim()) return
    if (!l.platform.trim()) e[`social.${i}.platform`] = 'Name the platform.'
    if (!l.url.trim()) e[`social.${i}.url`] = 'Enter the link.'
    else if (!URLISH.test(l.url.trim())) e[`social.${i}.url`] = 'Enter a link like https://…'
  })
  return e
}

const RemoveRow = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} className="mt-[23px] grid h-9 w-9 shrink-0 place-items-center rounded-lg text-rose-600 ring-1 ring-silver-200 hover:bg-rose-50">
    <Trash2 className="h-4 w-4" />
  </button>
)

/* ================================================================== entry */

export function ProfilePage() {
  const { can, isAdmin } = useSession()
  const [params, setParams] = useSearchParams()
  const id = params.get('id')
  const adding = isAdmin && params.has('new')
  if (adding) return <CompanyForm key="new" id={null} canEdit onBack={() => setParams({})} onSaved={(next) => setParams({ id: next }, { replace: true })} />
  if (id) return <CompanyForm key={id} id={id} canEdit={can('company.update')} onBack={() => setParams({})} onSaved={() => undefined} />
  return <CompanyList onOpen={(next) => setParams({ id: next })} onAdd={() => setParams({ new: '1' })} />
}

/** Fetches what the report needs, then shows the old download dialog. */
function DownloadFor({ companyId, onClose }: { companyId: string; onClose: () => void }) {
  const { userId } = useSession()
  const { data, error } = useLoad(() => profileForExport({ userId, companyId }, companyId), [companyId])
  const toast = useToast()
  if (error) { toast.error(error); onClose(); return null }
  return data ? <DownloadProfileDialog company={data.company} db={data.db} onClose={onClose} /> : null
}

/* ================================================================== cards */

function CompanyList({ onOpen, onAdd }: { onOpen: (id: string) => void; onAdd: () => void }) {
  const { company: current, isAdmin, can, switchCompany } = useSession()
  const { run } = useAction()
  const [query, setQuery] = useState('')
  const [downloading, setDownloading] = useState<string | null>(null)
  const { data, error } = useLoad(() => profiles.summaries(), [])
  if (!data) return <Loading error={error} />
  const canEdit = can('company.update')
  const term = query.trim().toLowerCase()
  const shown = data.filter(({ company: c }) => !term || [c.code, c.name, c.brand, c.city, c.state].join(' ').toLowerCase().includes(term))
  const nextId = `CO${String(Math.max(0, ...data.map((s) => Number(String(s.company.code).replace(/\D/g, '')) || 0)) + 1).padStart(2, '0')}`

  return (
    <>
      <PageHeader title="My Profile" eyebrow="Company Profile" icon={<Building2 className="h-5 w-5" />}
        actions={isAdmin ? <Button icon={<Plus className="h-4 w-4" />} onClick={onAdd}>Add Company</Button> : undefined} />
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchInput value={query} onChange={setQuery} placeholder="Search companies, cities, GSTIN…" className="w-full sm:w-80" />
        <span className="tnum ml-auto text-xs font-medium text-silver-600">{shown.length} of {data.length} companies</span>
      </div>
      {shown.length === 0 ? (
        <EmptyState icon={<Building2 className="h-5 w-5" />} title="No companies match" description="Try another search." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {shown.map(({ company: c, owner, branches }) => {
            const isCurrent = c.id === current?.id
            const place = [c.city, c.state].filter(Boolean).join(', ')
            return (
              <Card key={c.id} padded={false} className={cn('flex min-h-[220px] flex-col p-4', isCurrent && 'ring-2 ring-sapphire-500')}>
                <div className="flex items-start justify-between gap-2">
                  <span className="rounded-lg bg-sapphire-50 px-2 py-1 font-mono text-xs font-bold text-sapphire-700 ring-1 ring-sapphire-200">{c.code}</span>
                  <span className="flex items-center gap-1">
                    {isCurrent ? <Badge tone="success" dot>Active</Badge> : null}
                    <Button size="icon" variant="ghost" icon={<Download className="h-4 w-4" />} onClick={() => setDownloading(c.id)} aria-label={`Download ${c.name} profile`} title="Download profile" />
                  </span>
                </div>
                <h3 className="mt-3 line-clamp-2 text-[17px] leading-snug font-bold text-navy-900">{c.name}</h3>
                <p className="mt-1 text-xs text-silver-600">{c.company_type || 'Company type not set'}</p>
                <div className="mt-4 flex flex-col gap-1.5 text-sm text-navy-800">
                  <span className="flex min-w-0 items-center gap-2"><UserRound className="h-4 w-4 shrink-0 text-silver-500" /><span className="truncate">{owner || 'No owner added'}</span></span>
                  <span className="flex min-w-0 items-center gap-2"><MapPin className="h-4 w-4 shrink-0 text-silver-500" /><span className="truncate">{place || 'Address not set'}</span></span>
                  <span className="flex items-center gap-2"><Store className="h-4 w-4 shrink-0 text-silver-500" />{branches} branch{branches === 1 ? '' : 'es'}</span>
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-silver-200 pt-3">
                  {isCurrent
                    ? <span className="text-xs font-semibold text-silver-600">Currently working here</span>
                    : <Button size="sm" icon={<ArrowLeftRight className="h-4 w-4" />} onClick={() => void run(() => switchCompany(c.id))} aria-label={`Switch to ${c.name}`}>Switch</Button>}
                  <Button className="ml-auto" size="sm" variant="outline" icon={canEdit ? <Pencil className="h-4 w-4" /> : <Eye className="h-4 w-4" />} onClick={() => onOpen(c.id)} aria-label={`${canEdit ? 'View / Edit' : 'View'} ${c.name}`}>{canEdit ? 'View / Edit' : 'View'}</Button>
                </div>
              </Card>
            )
          })}
          {isAdmin && !term ? (
            <button type="button" onClick={onAdd} className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-silver-300 text-silver-600 transition-colors hover:border-[#ed7333] hover:bg-[#ed7333]/5 hover:text-[#c4531c]">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-silver-100"><Plus className="h-5 w-5" /></span>
              <span className="text-sm font-semibold">Add Company</span>
              <span className="text-xs">Next ID: {nextId}</span>
            </button>
          ) : null}
        </div>
      )}
      {downloading ? <DownloadFor companyId={downloading} onClose={() => setDownloading(null)} /> : null}
    </>
  )
}

/* ================================================================== one company */

function CompanyForm({ id, canEdit, onBack, onSaved }: { id: string | null; canEdit: boolean; onBack: () => void; onSaved: (id: string) => void }) {
  const { company: current, switchCompany, reload } = useSession()
  const { run, busy } = useAction()
  const { userId } = useSession()
  const { data, error, reload: refetch } = useLoad(async () => {
    const [profile, choices, papers] = await Promise.all([
      id ? profiles.load(id) : Promise.resolve(blankProfile()), profiles.choices(id ?? ''),
      id ? loadPapers({ userId, companyId: id }, id) : Promise.resolve(emptyPapers()),
    ])
    return { profile, choices, papers }
  }, [id])
  if (!data) return <Loading error={error} />
  return <Editor key={`${data.profile.row_version ?? 0}:${data.papers.documents.length}`} base={data.profile} basePapers={data.papers} choices={data.choices} isNew={!id} canEdit={canEdit} activeId={current?.id}
    busy={busy} onBack={onBack}
    onSave={async (form, papers) => {
      let savedId = ''
      const ok = await run(async () => {
        const saved = await profiles.save(form, id ? data.profile : null)
        savedId = saved.id
        await savePapers(saved.id, saved.owners, id ? data.papers : null, papers)
      }, id ? 'Company profile saved.' : `${form.name.trim()} added.`)
      if (!ok) return
      await reload()
      if (id) await refetch(); else onSaved(savedId)
    }}
    onSwitch={() => void run(() => switchCompany(id!))} />
}

const emptyPapers = (): Papers => ({
  registrations: DEFAULT_REGISTRATIONS.map((d) => ({ key: d.key, type: d.title, number: '', fileName: '', history: [] })), documents: [], ownerDocuments: {},
})

function Editor({ base, basePapers, choices, isNew, canEdit, activeId, busy, onBack, onSave, onSwitch }: {
  base: Profile; basePapers: Papers; choices: { companyTypes: string[]; salutations: string[]; sectors: string[]; departments: string[] }; isNew: boolean; canEdit: boolean
  activeId: string | undefined; busy: boolean; onBack: () => void; onSave: (form: Profile, papers: Papers) => Promise<void>; onSwitch: () => void
}) {
  const [form, setForm] = useState<Profile>(base)
  // Codes handed out on this form for a company not saved yet; with the codes already on the form, none repeats.
  const issuedCodes = useRef<Set<string>>(new Set())
  const [papers, setPapers] = useState<Papers>(basePapers)
  const [pendingDocs, setPendingDocs] = useState(false)
  const [pendingRegs, setPendingRegs] = useState(false)
  const [pendingOwners, setPendingOwners] = useState<string[]>([])
  const [downloading, setDownloading] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [addressErrors, setAddressErrors] = useState<AddressErrors>({})
  const { toastError } = useToastError()
  const dirty = JSON.stringify([form, papers]) !== JSON.stringify([base, basePapers])

  const clear = (...prefixes: string[]) => setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !prefixes.some((p) => k === p || k.startsWith(`${p}.`)))))
  const setField = <K extends keyof Profile>(key: K, value: Profile[K]) => { setForm((f) => ({ ...f, [key]: value })); clear(String(key)) }
  const owners = form.owners
  const contacts = form.contacts
  const socialLinks = form.socialLinks
  const single = isSingleOwner(form.companyType)
  const role = ownerRole(form.companyType)
  const shownOwners = single ? owners.slice(0, 1) : owners
  const multi = isMultiOwner(form.companyType)
  const totals = OWNER_SHARES.map((s) => ({ ...s, sum: sharesTotal(shownOwners, s.key) }))
  /** Every percentage already adds up to 100%, so nobody more can be added. */
  const allFull = multi && totals.every((t) => t.sum === 100)
  /** A percentage is locked at 0% on a card when the other cards already make up 100% of it. */
  const lockedShare = (i: number, key: OwnerShareKey) => sharesTotal(shownOwners, key, i) >= 100 && !(pctOf(shownOwners[i]?.[key]) > 0)
  /** Choosing a multi-owner type starts with two cards; a proprietorship keeps one. */
  const changeType = (next: string) => {
    setForm((f) => {
      const want = isMultiOwner(next) ? 2 : 1
      const list = [...f.owners]
      while (list.length < want) list.push(blankOwner(list, next))
      return { ...f, companyType: next, owners: list.map((o) => (o.id.startsWith('new-') ? { ...o, code: o.code.replace(/^[A-Z]+-/, next === 'Private Limited' ? 'DIR-' : isMultiOwner(next) ? 'PRT-' : 'OWN-') } : o)) }
    })
    clear('companyType', 'owners')
  }
  const taglines = form.extraTaglines
  const setOwner = (i: number, patch: Partial<Owner>) => { setField('owners', owners.map((o, j) => (j === i ? { ...o, ...patch } : o))); clear(`owners.${i}`, 'owners') }
  const setContact = (i: number, patch: Partial<Contact>) => { setField('contacts', contacts.map((c, j) => (j === i ? { ...c, ...patch } : c))); clear(`contacts.${i}`, 'contacts') }
  const setSocial = (i: number, patch: Partial<Social>) => { setField('socialLinks', socialLinks.map((s, j) => (j === i ? { ...s, ...patch } : s))); clear(`social.${i}`) }
  const types = choices.companyTypes.includes(form.companyType) || !form.companyType ? choices.companyTypes : [...choices.companyTypes, form.companyType]
  const departments = (current: string) => (choices.departments.includes(current) || !current ? choices.departments : [...choices.departments, current])

  const address = readAddress(form as unknown as Record<string, unknown>, ADDRESS)
  const setAddress = (next: AddressValue) => {
    setForm((f) => ({ ...f, ...writeAddress(next, ADDRESS) }))
    setAddressErrors((e) => Object.fromEntries(Object.entries(e).filter(([part]) => next[part as AddressPart] === address[part as AddressPart])))
  }

  const save = () => {
    const found = validate(form, papers)
    if (pendingRegs) found.registrations = 'A renewed certificate is chosen but not saved. Click “Save new version” or Cancel.'
    if (pendingDocs) found.documents = 'A file is chosen but not added yet. Click “+ Add Document”, or clear the file.'
    shownOwners.forEach((o, i) => { if (pendingOwners.includes(o.id)) found[`owners.${i}.documents`] = 'A file is chosen but not added yet. Click “+ Add Document”, or clear the file.' })
    const addrFound = validateAddress(address, ADDRESS_REQUIRED)
    if (Object.keys(found).length || Object.keys(addrFound).length) {
      setErrors(found)
      setAddressErrors(addrFound)
      const sections = [...new Set([...Object.keys(found).map(sectionOf), ...(Object.keys(addrFound).length ? ['Address'] : [])])]
      toastError(`Please fix: ${sections.join(', ')}.`)
      window.setTimeout(revealPageError, 60)
      return
    }
    void onSave(form, papers)
  }
  const discard = () => { setForm(base); setPapers(basePapers); setErrors({}); setAddressErrors({}) }
  const regErrors = Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith('reg.')).map(([k, v]) => [k.slice(4), v]))
  const localCode = () => {
    const onForm = [...papers.registrations, ...papers.documents, ...Object.values(papers.ownerDocuments).flat()].map((d) => (d.code ?? '').trim().toUpperCase())
    const used = new Set([...onForm, ...issuedCodes.current])
    let n = 1
    while (used.has(`DOC-${String(n).padStart(4, '0')}`)) n += 1
    const code = `DOC-${String(n).padStart(4, '0')}`
    issuedCodes.current.add(code)
    return code
  }
  const setOwnerDocuments = (ownerId: string, documents: PartyDocument[]) => { setPapers((p) => ({ ...p, ownerDocuments: { ...p.ownerDocuments, [ownerId]: documents } })); clear('owners') }

  const longText = (value: string, onChange: (next: string) => void, props: { id?: string; placeholder?: string; invalid?: boolean; inputMode?: 'url'; 'aria-label'?: string } = {}) => (
    <GrowingTextarea {...props} maxRows={3} value={value} onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, ' '))} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
  )
  const text = (key: 'name' | 'brand' | 'sector', label: string, required = false, wide = false, placeholder?: string) => (
    <div className={wide ? 'sm:col-span-2 lg:col-span-1' : ''}>
      <Field label={label} required={required} error={errors[key]}>
        {longText(form[key] ?? '', (v) => setField(key, v), { invalid: Boolean(errors[key]), placeholder })}
      </Field>
    </div>
  )
  const socialValue = (k: (typeof SOCIAL_FIELDS)[number]['key']) => (k === 'website' ? form.website : (form.fixed[k] ?? ''))
  const setSocialValue = (k: (typeof SOCIAL_FIELDS)[number]['key'], v: string) => {
    if (k === 'website') setField('website', v)
    else { setForm((f) => ({ ...f, fixed: { ...f.fixed, [k]: v } })); clear(`fixed.${k}`) }
  }

  return (
    <>
      <div><Button variant="ghost" size="sm" icon={<ArrowLeft className="h-4 w-4" />} onClick={onBack}>All companies</Button></div>
      <PageHeader title={isNew ? 'Add company' : base.name} eyebrow={`My Profile${isNew ? '' : ` · ${base.code}${base.id === activeId ? ' · Active' : ''}`}`} icon={<Building2 className="h-5 w-5" />}
        actions={isNew ? undefined : (
          <>
            {base.id !== activeId ? <Button variant="outline" disabled={dirty} title={dirty ? 'Save or discard your changes first' : undefined} icon={<ArrowLeftRight className="h-4 w-4" />} onClick={onSwitch}>Switch to this</Button> : null}
            <Button variant="outline" disabled={dirty} title={dirty ? 'Save or discard your changes first' : undefined} icon={<Download className="h-4 w-4" />} onClick={() => setDownloading(true)}>Download</Button>
            {canEdit ? <><Button variant="outline" disabled={!dirty} onClick={discard}>Discard</Button><Button icon={<Save className="h-4 w-4" />} disabled={!dirty} loading={busy} onClick={save}>Save changes</Button></> : null}
          </>
        )} />
      <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-4 border-0 p-0">

        <FormSection title="Identity" icon={<Building2 className="h-3.5 w-3.5" />} cols={4} className="shadow-card">
          {text('name', 'Company name', true, true)}
          <Field label="Company type" required error={errors.companyType}>
            <Select value={form.companyType ?? ''} onChange={(e) => changeType(e.target.value)} invalid={Boolean(errors.companyType)}>
              <option value="">Select…</option>
              {types.map((o) => <option key={o} value={o}>{o}</option>)}
            </Select>
          </Field>
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="brand" className="text-[13px] font-semibold text-silver-700">Brand name</label>
              {canEdit ? <button type="button" onClick={() => setField('extraBrands', [...form.extraBrands, ''])} className="text-[11.5px] font-semibold text-sapphire-700 hover:underline">+ Add brand name</button> : null}
            </div>
            {longText(form.brand ?? '', (v) => setField('brand', v), { id: 'brand', invalid: Boolean(errors.brand) })}
            {form.extraBrands.map((line, i) => (
              <div key={i} className="flex items-start gap-1.5">
                <div className="min-w-0 flex-1">{longText(line, (v) => setField('extraBrands', form.extraBrands.map((t, j) => (j === i ? v : t))), { 'aria-label': `Brand name ${i + 2}`, placeholder: `Brand name ${i + 2}` })}</div>
                {canEdit ? <Button type="button" size="icon" variant="ghost" className="text-rose-700" icon={<Trash2 className="h-4 w-4" />} onClick={() => setField('extraBrands', form.extraBrands.filter((_, j) => j !== i))} aria-label={`Remove brand name ${i + 2}`} /> : null}
              </div>
            ))}
            {errors.brand ? <p className="field-error text-xs font-medium text-rose-700">{errors.brand}</p> : null}
          </div>
          <SectorsField value={form.sectors} onChange={(next) => setField('sectors', next)} options={choices.sectors} error={errors.sectors} />
          <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="tagline" className="text-[13px] font-semibold text-silver-700">Tag line</label>
              {canEdit ? <button type="button" onClick={() => setField('extraTaglines', [...taglines, ''])} className="text-[11.5px] font-semibold text-sapphire-700 hover:underline">+ Add tag line</button> : null}
            </div>
            {longText(form.tagline ?? '', (v) => setField('tagline', v), { id: 'tagline' })}
            {taglines.map((line, i) => (
              <div key={i} className="flex items-start gap-1.5">
                <div className="min-w-0 flex-1">{longText(line, (v) => setField('extraTaglines', taglines.map((t, j) => (j === i ? v : t))), { 'aria-label': `Tag line ${i + 2}`, placeholder: `Tag line ${i + 2}` })}</div>
                {canEdit ? <Button type="button" size="icon" variant="ghost" className="text-rose-700" icon={<Trash2 className="h-4 w-4" />} onClick={() => setField('extraTaglines', taglines.filter((_, j) => j !== i))} aria-label={`Remove tag line ${i + 2}`} /> : null}
              </div>
            ))}
          </div>

          <div id="owners" className="col-span-full scroll-mt-24 border-t border-silver-200 pt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-semibold text-navy-900"><Users className="h-4 w-4 text-silver-600" />{single ? role.one : `${role.many} (${shownOwners.length})`}</p>
              {!single && canEdit ? <Button type="button" size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} disabled={allFull} title={allFull ? 'All three percentages already add up to 100%.' : undefined} onClick={() => setField('owners', [...owners, blankOwner(owners, form.companyType)])}>Add {role.one.toLowerCase()}</Button> : null}
            </div>
            {!form.companyType ? <p className="mb-2 text-xs text-silver-600">Choose the company type to set up a single proprietor or several partners/directors.</p> : null}
            {single && owners.length > 1 ? (
              <p role="alert" className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
                A proprietorship has one owner. Saving will keep only {owners[0].name || 'the first owner'} and remove {owners.slice(1).map((o) => o.name || 'an unnamed owner').join(', ')}. Switch back to keep them.
              </p>
            ) : null}
            {errors.owners ? <p className="field-error mb-2 text-xs font-medium text-rose-700">{errors.owners}</p> : null}
            <div className="flex flex-col gap-3">
              {shownOwners.map((o, i) => (
                <div key={o.id} className="overflow-hidden rounded-xl border border-silver-300 bg-surface">
                  <div className="flex min-h-11 items-center gap-2.5 border-b border-silver-300 bg-silver-100 px-3 py-1.5">
                    <Badge tone="info" className="shrink-0 font-mono">{o.code}</Badge>
                    <p className="min-w-0 flex-1 truncate text-sm font-semibold text-navy-900">{o.name.trim() || `New ${role.one.toLowerCase()}`}</p>
                    {!single && canEdit && shownOwners.length > 1 ? <Button type="button" size="icon" variant="ghost" className="shrink-0 text-rose-700" icon={<Trash2 className="h-4 w-4" />} onClick={() => setField('owners', owners.filter((_, j) => j !== i))} aria-label={`Remove ${o.name || role.one.toLowerCase()}`} /> : null}
                  </div>
                  <div className="flex flex-col gap-3 p-3">
                    <div className="grid items-start gap-3 sm:grid-cols-[130px_1fr] lg:grid-cols-[130px_1fr_1fr]">
                      <Field label="Salutation">
                        <Select value={o.salutation} onChange={(e) => setOwner(i, { salutation: e.target.value })}>
                          <option value="">—</option>
                          {(choices.salutations.includes(o.salutation) || !o.salutation ? choices.salutations : [...choices.salutations, o.salutation]).map((s) => <option key={s} value={s}>{s}</option>)}
                        </Select>
                      </Field>
                      <Field label={`${role.one} name`} required error={errors[`owners.${i}.name`]}>
                        <Input value={o.name} onChange={(e) => setOwner(i, { name: e.target.value })} invalid={Boolean(errors[`owners.${i}.name`])} />
                      </Field>
                      <div className="min-w-0 sm:col-span-2 lg:col-span-1">
                        <Field label="Designation">
                          <Input value={o.designation ?? ''} onChange={(e) => setOwner(i, { designation: e.target.value })} list="owner-designations" placeholder={designationsFor(form.companyType)[0]} />
                        </Field>
                      </div>
                    </div>
                    {multi ? (
                      <div className="grid items-start gap-3 sm:grid-cols-3">
                        {OWNER_SHARES.map(({ key, label }) => {
                          const locked = lockedShare(i, key)
                          const left = round2(Math.max(0, 100 - sharesTotal(shownOwners, key, i)))
                          const v = o[key]
                          return (
                            <Field key={key} label={label} error={errors[`owners.${i}.${key}`]} hint={locked ? 'Already 100% across the others' : `Up to ${left}%`}>
                              <Input type="number" inputMode="decimal" min={0} max={left} step="any" readOnly={locked} disabled={locked}
                                value={locked ? '0' : v === undefined || Number.isNaN(v) ? '' : String(v)}
                                onChange={(e) => setOwner(i, { [key]: e.target.value === '' ? undefined : Number(e.target.value) } as Partial<Owner>)}
                                invalid={Boolean(errors[`owners.${i}.${key}`])} placeholder="%" aria-label={`${label} for ${o.name || o.code}`} />
                            </Field>
                          )
                        })}
                      </div>
                    ) : null}
                    <div className="grid items-start gap-3 sm:grid-cols-2">
                      <Field label="Mobile" error={errors[`owners.${i}.mobile`]}>
                        <Input type="tel" value={o.mobile} onChange={(e) => setOwner(i, { mobile: e.target.value })} invalid={Boolean(errors[`owners.${i}.mobile`])} placeholder="+91 98250 12345" />
                      </Field>
                      <Field label="Email" error={errors[`owners.${i}.email`]}>
                        <Input type="email" value={o.email} onChange={(e) => setOwner(i, { email: e.target.value })} invalid={Boolean(errors[`owners.${i}.email`])} />
                      </Field>
                    </div>
                    <div className="min-w-0 border-t border-silver-200 pt-3">
                      <p className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-silver-700"><MapPin className="h-4 w-4" /> {role.one} address</p>
                      <CascadingAddressFields
                        value={readAddress(o as unknown as Record<string, unknown>, OWNER_ADDRESS)}
                        onChange={(next) => setOwner(i, writeAddress(next, OWNER_ADDRESS) as Partial<Owner>)}
                        errors={Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith(`owners.${i}.addr.`)).map(([k, v]) => [k.slice(`owners.${i}.addr.`.length), v])) as AddressErrors}
                        hide={OWNER_ADDRESS_HIDE}
                        disabled={!canEdit}
                      />
                    </div>
                  </div>
                  <div className="min-w-0 border-t border-silver-300 p-3">
                    <p className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-silver-700">
                      <FileText className="h-4 w-4" /> {role.one} documents{papers.ownerDocuments[o.id]?.length ? ` (${papers.ownerDocuments[o.id].length})` : ''}
                    </p>
                    <DocumentManagerWithHistory
                      section="owner"
                      hideUsedTypes
                      companyId={base.id}
                      localCode={localCode}
                      value={papers.ownerDocuments[o.id]}
                      onChange={(next) => setOwnerDocuments(o.id, next)}
                      readOnly={!canEdit}
                      onPendingChange={(p) => { setPendingOwners((ids) => (p ? [...ids.filter((x) => x !== o.id), o.id] : ids.filter((x) => x !== o.id))); if (!p) clear(`owners.${i}.documents`) }}
                    />
                    {errors[`owners.${i}.documents`] ? <p className="field-error mt-2 text-xs font-medium text-rose-700">{errors[`owners.${i}.documents`]}</p> : null}
                  </div>
                </div>
              ))}
            </div>
            <datalist id="owner-designations">{designationsFor(form.companyType).map((d) => <option key={d} value={d} />)}</datalist>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-silver-600">
              <span>{!single && form.companyType && shownOwners.length < 2 ? `A ${form.companyType.toLowerCase()} usually has at least two ${role.many.toLowerCase()}.` : single ? 'A proprietor owns 100% of the business.' : ''}</span>
            </div>
            {multi ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-3" aria-live="polite">
                {totals.map((t) => (
                  <div key={t.key} className={cn('flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold ring-1 ring-inset', t.sum === 100 ? 'bg-emerald-50 text-emerald-800 ring-emerald-300' : t.sum > 100 ? 'bg-rose-50 text-rose-800 ring-rose-300' : 'bg-amber-50 text-amber-900 ring-amber-300')}>
                    <span>{t.total}</span>
                    <span className="tnum">{t.sum}%{t.sum === 100 ? ' ✓' : t.sum > 100 ? ' — over 100%' : ' — needs 100%'}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {allFull && canEdit ? <p className="mt-2 text-xs text-silver-600">All three percentages add up to 100%, so no more {role.many.toLowerCase()} can be added.</p> : null}
          </div>
        </FormSection>

        <FormSection title="Registration" icon={<ShieldCheck className="h-3.5 w-3.5" />} cols={2} className="shadow-card">
          <div className="col-span-full">
            <RegistrationManager
              companyId={base.id}
              localCode={localCode}
              value={papers.registrations}
              onChange={(next) => { setPapers((p) => ({ ...p, registrations: next })); clear('reg', 'registrations') }}
              errors={regErrors}
              placeholders={REG_PLACEHOLDERS}
              readOnly={!canEdit}
              onPendingChange={(p) => { setPendingRegs(p); if (!p) clear('registrations') }}
            />
            {errors.registrations ? <p className="field-error mt-2 text-xs font-medium text-rose-700">{errors.registrations}</p> : null}
          </div>
        </FormSection>

        <FormSection title="Company Documents" icon={<FileText className="h-3.5 w-3.5" />} cols={2} className="shadow-card">
          <div className="col-span-full">
            <DocumentManagerWithHistory
              section="company"
              companyId={base.id}
              localCode={localCode}
              value={papers.documents}
              onChange={(next) => setPapers((p) => ({ ...p, documents: next }))}
              readOnly={!canEdit}
              onPendingChange={(p) => { setPendingDocs(p); if (!p) clear('documents') }}
            />
            {errors.documents ? <p className="field-error mt-2 text-xs font-medium text-rose-700">{errors.documents}</p> : null}
          </div>
        </FormSection>

        <FormSection title="Contact" icon={<Phone className="h-3.5 w-3.5" />} cols={2} className="shadow-card">
          <div className="col-span-full flex flex-col gap-3">
            {errors.contacts ? <p className="field-error text-xs font-medium text-rose-700">{errors.contacts}</p> : null}
            {contacts.map((ct, i) => (
              <div key={ct.id} className={cn('rounded-xl p-3 ring-1', i === 0 ? 'bg-sapphire-50/40 ring-sapphire-200' : 'bg-silver-50 ring-silver-200')}>
                {i === 0 ? <p className="mb-2 flex items-center gap-2 text-xs text-silver-600"><Badge tone="info">Primary</Badge> Main point of contact</p> : null}
                <div className="flex items-start gap-2">
                  <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1.1fr_1fr_1.4fr_1fr_1fr]">
                    <Field label="Department" required error={errors[`contacts.${i}.department`]}>
                      <Select value={ct.department} onChange={(e) => setContact(i, { department: e.target.value })} invalid={Boolean(errors[`contacts.${i}.department`])}>
                        <option value="">Select…</option>
                        {departments(ct.department).map((d) => <option key={d} value={d}>{d}</option>)}
                      </Select>
                    </Field>
                    <Field label="Contact person / label"><Input value={ct.label} onChange={(e) => setContact(i, { label: e.target.value })} placeholder="e.g. Accounts desk" /></Field>
                    <Field label="Email" error={errors[`contacts.${i}.email`]}><Input type="email" value={ct.email} onChange={(e) => setContact(i, { email: e.target.value })} invalid={Boolean(errors[`contacts.${i}.email`])} /></Field>
                    <Field label="Mobile number" error={errors[`contacts.${i}.mobile`]}><Input type="tel" value={ct.mobile} onChange={(e) => setContact(i, { mobile: e.target.value })} invalid={Boolean(errors[`contacts.${i}.mobile`])} placeholder="+91 98250 12345" /></Field>
                    <Field
                      label={<span className="flex items-center justify-between gap-2">WhatsApp{canEdit && ct.mobile && ct.whatsapp !== ct.mobile ? <button type="button" onClick={() => setContact(i, { whatsapp: ct.mobile })} className="text-[11.5px] font-semibold text-sapphire-700 hover:underline">Same as mobile</button> : null}</span>}
                      error={errors[`contacts.${i}.whatsapp`]}
                    >
                      <Input type="tel" value={ct.whatsapp} onChange={(e) => setContact(i, { whatsapp: e.target.value })} invalid={Boolean(errors[`contacts.${i}.whatsapp`])} />
                    </Field>
                  </div>
                  {canEdit && contacts.length > 1 ? <RemoveRow label={`Remove ${ct.department || 'contact'} contact`} onClick={() => setField('contacts', contacts.filter((_, j) => j !== i))} /> : null}
                </div>
              </div>
            ))}
            {canEdit ? <div><Button type="button" size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setField('contacts', [...contacts, blankContact()])}>Add More</Button></div> : null}
          </div>
        </FormSection>

        <FormSection title="Address" icon={<MapPin className="h-3.5 w-3.5" />} cols={2} className="shadow-card">
          <CascadingAddressFields className="col-span-full" value={address} onChange={setAddress} errors={addressErrors} required={ADDRESS_REQUIRED} disabled={!canEdit} />
        </FormSection>

        <FormSection title="Social" icon={<Globe className="h-3.5 w-3.5" />} cols={3} className="shadow-card">
          {SOCIAL_FIELDS.map((f) => (
            <Field key={f.key} label={f.label} error={errors[f.key === 'website' ? 'website' : `fixed.${f.key}`]}>
              {longText(socialValue(f.key), (v) => setSocialValue(f.key, v), { placeholder: f.placeholder, invalid: Boolean(errors[f.key === 'website' ? 'website' : `fixed.${f.key}`]), inputMode: 'url' })}
            </Field>
          ))}
          {socialLinks.length ? (
            <div className="col-span-full flex flex-col gap-3">
              <p className="text-[13px] font-semibold text-silver-700">Other links</p>
              {socialLinks.map((l, i) => (
                <div key={l.id} className="flex items-start gap-2">
                  <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[1fr_2fr]">
                    <Field label="Platform name" error={errors[`social.${i}.platform`]}><Input value={l.platform} onChange={(e) => setSocial(i, { platform: e.target.value })} placeholder="e.g. X / Twitter, IndiaMART" invalid={Boolean(errors[`social.${i}.platform`])} /></Field>
                    <Field label="URL" error={errors[`social.${i}.url`]}>{longText(l.url, (v) => setSocial(i, { url: v }), { placeholder: 'https://…', invalid: Boolean(errors[`social.${i}.url`]), inputMode: 'url' })}</Field>
                  </div>
                  {canEdit ? <RemoveRow label={`Remove ${l.platform || 'link'}`} onClick={() => setField('socialLinks', socialLinks.filter((_, j) => j !== i))} /> : null}
                </div>
              ))}
            </div>
          ) : null}
          {canEdit ? <div className="col-span-full"><Button type="button" size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setField('socialLinks', [...socialLinks, blankSocial()])}>Add More</Button></div> : null}
        </FormSection>
      </fieldset>

      {downloading ? <DownloadFor companyId={base.id} onClose={() => setDownloading(false)} /> : null}
      {isNew ? (
        <FormActions>
          <Button variant="outline" onClick={onBack}>Cancel</Button>
          <Button icon={<Save className="h-4 w-4" />} loading={busy} onClick={save}>Add company</Button>
        </FormActions>
      ) : null}
    </>
  )
}

/** The toast, taken from the same place the action helper uses. */
function useToastError() {
  const toast = useToast()
  return { toastError: (message: string) => toast.error(message) }
}
