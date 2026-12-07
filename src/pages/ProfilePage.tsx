import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowLeftRight, Building2, Eye, FileText, Globe, MapPin, Pencil, Phone, Plus, Save, ShieldCheck, Store, Trash2, UserRound, Users } from 'lucide-react'
import type { Company, CompanyContact, CompanyOwner, SocialLink } from '@/types'
import { useData } from '@/store/DataContext'
import { useToast } from '@/store/ToastContext'
import { useAccess } from '@/hooks/useAccess'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { Field, Input, Select } from '@/components/ui/Form'
import { FormSection } from '@/components/ui/FormSection'
import { EmptyState, PageHeader, SearchInput } from '@/components/ui/Layout'
import { ConfirmDialog, Modal } from '@/components/ui/Modal'
import { CascadingAddressFields, readAddress, validateAddress, writeAddress, type AddressErrors, type AddressKeyMap, type AddressPart, type AddressValue } from '@/components/common/CascadingAddressFields'
import { DocumentManagerWithHistory } from '@/components/common/DocumentManagerWithHistory'
import { RegistrationManager } from '@/components/common/RegistrationManager'
import { dropdownOptions } from '@/lib/dropdowns'
import { blankCompany, blankContact, blankOwner, blankSocial, DEFAULT_REGISTRATIONS, designationsFor, isSingleOwner, normalizeCompany, ownerRole, prepareCompany, shareLabel, validateCompany } from '@/lib/company'
import { cn, uid } from '@/lib/utils'
import { sameLabel } from '@/lib/dropdowns'
import { CODE_FORMATS, nextCode } from '@/lib/codeGenerator'
import { inUse } from '@/lib/refs'
import { useCompany, useSwitchCompany } from '@/hooks/useCompany'

/** Where each address part lives on the company record. */
const COMPANY_ADDRESS: AddressKeyMap = { country: 'country', state: 'state', district: 'district', taluka: 'taluka', city: 'city', pincode: 'pin', line1: 'address1', line2: 'address2' }
const COMPANY_ADDRESS_REQUIRED: AddressPart[] = ['country', 'state', 'city']
const REG_PLACEHOLDERS = Object.fromEntries(DEFAULT_REGISTRATIONS.map((d) => [d.key, d.placeholder]))
const SOCIAL_FIELDS: Array<{ key: 'website' | 'facebook' | 'instagram' | 'linkedin' | 'youtube'; label: string; placeholder: string }> = [
  { key: 'website', label: 'Website', placeholder: 'www.example.com' },
  { key: 'facebook', label: 'Facebook', placeholder: 'facebook.com/yourpage' },
  { key: 'instagram', label: 'Instagram', placeholder: 'instagram.com/yourhandle' },
  { key: 'linkedin', label: 'LinkedIn', placeholder: 'linkedin.com/company/…' },
  { key: 'youtube', label: 'YouTube', placeholder: 'youtube.com/@channel' },
]

/** Which card an error key belongs to, for the "Please fix" message. */
function sectionOf(key: string): string {
  if (key === 'name' || key === 'companyType') return key === 'name' ? 'Company name' : 'Company type'
  if (key.startsWith('owners')) return 'Owners'
  if (key.startsWith('reg') || key === 'registrations') return 'Registration'
  if (key === 'documents') return 'Company documents'
  if (key.startsWith('contacts')) return 'Contact'
  if (key === 'website' || key.startsWith('social')) return 'Social'
  return 'Address'
}

/** Scroll to the first highlighted field on the page and put the cursor in it. */
function revealFirstError() {
  const target = document.querySelector<HTMLElement>('main [aria-invalid="true"], main .field-error')
  if (!target) return
  target.scrollIntoView({ block: 'center', behavior: 'smooth' })
  const control = target.matches('input, select, textarea') ? target : target.closest('label, div, td')?.querySelector<HTMLElement>('input, select, textarea')
  control?.focus({ preventScroll: true })
}

const RemoveRow = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} className="mt-[26px] grid h-[42px] w-10 shrink-0 place-items-center rounded-lg text-rose-600 ring-1 ring-silver-200 hover:bg-rose-50">
    <Trash2 className="h-4 w-4" />
  </button>
)

/* ------------------------------------------------------------------ */
/* My Profile: every company, or the one named by ?id=                 */
/* ------------------------------------------------------------------ */

export function ProfilePage() {
  const { db } = useData()
  const [params, setParams] = useSearchParams()
  const selected = db.companies.find((c) => c.id === params.get('id'))
  return selected
    ? <CompanyForm key={selected.id} company={selected} onBack={() => setParams({})} />
    : <CompanyList onOpen={(id) => setParams({ id })} />
}

const nameTaken = (companies: Company[], name: string, id: string) => companies.some((c) => c.id !== id && sameLabel(c.name, name))

/* ------------------------------------------------------------------ */
/* Cards                                                               */
/* ------------------------------------------------------------------ */

function CompanyList({ onOpen }: { onOpen: (id: string) => void }) {
  const { db } = useData()
  const { canEdit } = useAccess()
  const { company: current } = useCompany()
  const switchCompany = useSwitchCompany()
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const term = query.trim().toLowerCase()
  const shown = db.companies
    .filter((c) => !term || [c.code, c.name, c.brand, c.city, c.state, c.gstin].join(' ').toLowerCase().includes(term))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))

  return (
    <>
      <PageHeader title="My Profile" eyebrow="Company Profile" icon={<Building2 className="h-5 w-5" />} description="Your companies. Switch to one to work with its branches, departments and designations."
        actions={canEdit ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add Company</Button> : undefined} />

      <div className="flex flex-wrap items-center gap-2.5">
        <SearchInput value={query} onChange={setQuery} placeholder="Search companies, cities, GSTIN…" className="w-full sm:w-80" />
        <span className="tnum ml-auto text-xs font-medium text-silver-600">{shown.length} of {db.companies.length} companies</span>
      </div>

      {shown.length === 0 ? (
        <EmptyState icon={<Building2 className="h-5 w-5" />} title="No companies match" description="Try another search." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {shown.map((c) => {
            const isCurrent = c.id === current.id
            const branches = db.branches.filter((b) => b.companyId === c.id).length
            const owner = c.owners?.[0]?.name || c.owner
            const place = [c.city, c.state].filter(Boolean).join(', ')
            return (
              <Card key={c.id} padded={false} className={cn('flex min-h-[260px] flex-col p-5', isCurrent && 'ring-2 ring-sapphire-500')}>
                <div className="flex items-start justify-between gap-2">
                  <span className="rounded-lg bg-sapphire-50 px-2 py-1 font-mono text-xs font-bold text-sapphire-700 ring-1 ring-sapphire-200">{c.code}</span>
                  {isCurrent ? <Badge tone="success" dot>Active</Badge> : null}
                </div>
                <h3 className="mt-3 line-clamp-2 text-[17px] leading-snug font-bold text-navy-900">{c.name}</h3>
                <p className="mt-1 text-xs text-silver-600">{c.companyType || 'Company type not set'}</p>
                <div className="mt-4 flex flex-col gap-1.5 text-sm text-navy-800">
                  <span className="flex min-w-0 items-center gap-2"><UserRound className="h-4 w-4 shrink-0 text-silver-500" /><span className="truncate">{owner || 'No owner added'}</span></span>
                  <span className="flex min-w-0 items-center gap-2"><MapPin className="h-4 w-4 shrink-0 text-silver-500" /><span className="truncate">{place || 'Address not set'}</span></span>
                  <span className="flex items-center gap-2"><Store className="h-4 w-4 shrink-0 text-silver-500" />{branches} branch{branches === 1 ? '' : 'es'}</span>
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-silver-200 pt-3">
                  {isCurrent
                    ? <span className="text-xs font-semibold text-silver-600">Currently working here</span>
                    : <Button size="sm" icon={<ArrowLeftRight className="h-4 w-4" />} onClick={() => switchCompany(c)} aria-label={`Switch to ${c.name}`}>Switch</Button>}
                  <Button size="sm" variant="outline" icon={canEdit ? <Pencil className="h-4 w-4" /> : <Eye className="h-4 w-4" />} onClick={() => onOpen(c.id)} aria-label={`${canEdit ? 'View / Edit' : 'View'} ${c.name}`}>{canEdit ? 'View / Edit' : 'View'}</Button>
                </div>
              </Card>
            )
          })}
          {canEdit && !term ? (
            <button type="button" onClick={() => setAdding(true)} className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-silver-300 text-silver-600 transition-colors hover:border-[#ed7333] hover:bg-[#ed7333]/5 hover:text-[#c4531c]">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-silver-100"><Plus className="h-5 w-5" /></span>
              <span className="text-sm font-semibold">Add Company</span>
              <span className="text-xs">Next ID: {nextCode(db.companies.map((c) => c.code), CODE_FORMATS.company)}</span>
            </button>
          ) : null}
        </div>
      )}

      {adding ? <AddCompany onClose={() => setAdding(false)} onAdded={onOpen} /> : null}
    </>
  )
}

function AddCompany({ onClose, onAdded }: { onClose: () => void; onAdded: (id: string) => void }) {
  const { db, upsert } = useData()
  const toast = useToast()
  const [draft, setDraft] = useState({ name: '', companyType: '', city: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (key: keyof typeof draft, value: string) => {
    setDraft((d) => ({ ...d, [key]: value }))
    setErrors((e) => ({ ...e, [key]: '' }))
  }
  const save = () => {
    const name = draft.name.trim()
    const found: Record<string, string> = {}
    if (!name) found.name = 'Company name is required.'
    else if (nameTaken(db.companies, name, '')) found.name = 'Another company already has this name.'
    if (!draft.companyType) found.companyType = 'Choose the company type.'
    if (!draft.city.trim()) found.city = 'City is required.'
    if (Object.keys(found).length) return setErrors(found)
    const record = blankCompany({ id: uid('co'), code: nextCode(db.companies.map((c) => c.code), CODE_FORMATS.company), name, companyType: draft.companyType, city: draft.city.trim() })
    upsert('companies', record, `${record.code} ${record.name}`)
    toast.success(`${record.name} added. Complete its profile here.`)
    onAdded(record.id)
  }
  return (
    <Modal open onClose={onClose} size="md" title="Add company" subtitle="The rest of the profile can be filled in next"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Add company</Button></>}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save() }} noValidate>
        <Field label="Company name" required error={errors.name}><Input value={draft.name} onChange={(e) => set('name', e.target.value)} invalid={Boolean(errors.name)} /></Field>
        <Field label="Company type" required error={errors.companyType}>
          <Select value={draft.companyType} onChange={(e) => set('companyType', e.target.value)} invalid={Boolean(errors.companyType)}>
            <option value="">Select…</option>
            {dropdownOptions(db, 'companyTypes').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </Field>
        <Field label="City" required error={errors.city}><Input value={draft.city} onChange={(e) => set('city', e.target.value)} invalid={Boolean(errors.city)} /></Field>
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  )
}

function DeleteCompany({ company, onDeleted }: { company: Company; onDeleted: () => void }) {
  const { db, remove } = useData()
  const toast = useToast()
  const [asking, setAsking] = useState(false)
  const reason = inUse(db, 'companies', company.id)
  const confirm = () => {
    remove('companies', company.id, `${company.code} ${company.name}`, 'Company')
    toast.success(`${company.name} moved to the recycle bin.`)
    onDeleted()
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="ghost" size="sm" className="text-rose-700" icon={<Trash2 className="h-4 w-4" />} disabled={Boolean(reason)} onClick={() => setAsking(true)}>Delete company</Button>
      {reason ? <span className="text-xs text-silver-600">Cannot be deleted. {reason}</span> : null}
      <ConfirmDialog open={asking} title="Delete company?" message={`${company.name} will be moved to the recycle bin. You can restore it from Settings → Recycling.`} confirmLabel="Delete" onConfirm={confirm} onCancel={() => setAsking(false)} />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* One company's profile                                               */
/* ------------------------------------------------------------------ */

function CompanyForm({ company, onBack }: { company: Company; onBack: () => void }) {
  const { db, mutate } = useData()
  const { company: current } = useCompany()
  const switchCompany = useSwitchCompany()
  const toast = useToast()
  const { canEdit } = useAccess()
  const base = useMemo(() => normalizeCompany(company), [company])
  const [form, setForm] = useState<Company>(base)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [addressErrors, setAddressErrors] = useState<AddressErrors>({})
  const [pendingDocs, setPendingDocs] = useState(false)
  const [pendingRegs, setPendingRegs] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(base)

  /** Drop messages for a field (and anything under it) once it is edited. */
  const clear = (...prefixes: string[]) =>
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !prefixes.some((p) => k === p || k.startsWith(`${p}.`)))))
  const setField = <K extends keyof Company>(key: K, value: Company[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    clear(String(key))
  }

  const owners = form.owners ?? []
  const contacts = form.contacts ?? []
  const socialLinks = form.socialLinks ?? []
  const single = isSingleOwner(form.companyType)
  const role = ownerRole(form.companyType)
  const shownOwners = single ? owners.slice(0, 1) : owners
  const shareText = shareLabel(form.companyType)
  const totalShare = Math.round(shownOwners.reduce((sum, o) => sum + (o.share && !Number.isNaN(o.share) ? o.share : 0), 0) * 100) / 100
  const setOwner = (i: number, patch: Partial<CompanyOwner>) => { setField('owners', owners.map((o, j) => (j === i ? { ...o, ...patch } : o))); clear(`owners.${i}`, 'owners') }
  const setContact = (i: number, patch: Partial<CompanyContact>) => { setField('contacts', contacts.map((c, j) => (j === i ? { ...c, ...patch } : c))); clear(`contacts.${i}`, 'contacts') }
  const setSocial = (i: number, patch: Partial<SocialLink>) => { setField('socialLinks', socialLinks.map((s, j) => (j === i ? { ...s, ...patch } : s))); clear(`social.${i}`) }

  const address = readAddress(form as unknown as Record<string, unknown>, COMPANY_ADDRESS)
  const setAddress = (next: AddressValue) => {
    setForm((f) => ({ ...f, ...writeAddress(next, COMPANY_ADDRESS) }))
    setAddressErrors((e) => Object.fromEntries(Object.entries(e).filter(([part]) => next[part as AddressPart] === address[part as AddressPart])))
  }

  const regErrors = Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith('reg.')).map(([k, v]) => [k.slice(4), v]))

  const save = () => {
    const found = validateCompany(form)
    if (!found.name && nameTaken(db.companies, form.name, form.id)) found.name = 'Another company already has this name.'
    if (pendingRegs) found.registrations = 'A renewed certificate is chosen but not saved. Click “Save new version” or Cancel.'
    if (pendingDocs) found.documents = 'A file is chosen but not added yet. Click “+ Add Document”, or clear the file.'
    const addrFound = validateAddress(address, COMPANY_ADDRESS_REQUIRED)
    if (Object.keys(found).length || Object.keys(addrFound).length) {
      setErrors(found)
      setAddressErrors(addrFound)
      const sections = [...new Set([...Object.keys(found).map(sectionOf), ...(Object.keys(addrFound).length ? ['Address'] : [])])]
      toast.error(`Please fix: ${sections.join(', ')}.`)
      window.setTimeout(revealFirstError, 60)
      return
    }
    const trimmedAddress = writeAddress(Object.fromEntries(Object.entries(address).map(([k, v]) => [k, v.trim()])) as unknown as AddressValue, COMPANY_ADDRESS)
    const clean = prepareCompany({ ...form, ...trimmedAddress })
    mutate((d) => { d.companies = d.companies.map((c) => (c.id === clean.id ? clean : c)) }, { action: 'Updated', entity: 'companies', detail: `${clean.code} ${clean.name} profile saved`, companyId: clean.id })
    setForm(normalizeCompany(clean))
    toast.success('Company profile saved.')
  }
  const discard = () => { setForm(base); setErrors({}); setAddressErrors({}) }

  const text = (key: 'name' | 'brand' | 'tagline', label: string, required = false, wide = false) => (
    <div className={wide ? 'sm:col-span-2 lg:col-span-1' : ''}>
      <Field label={label} required={required} error={errors[key]}>
        <Input value={form[key] ?? ''} onChange={(e) => setField(key, e.target.value)} invalid={Boolean(errors[key])} />
      </Field>
    </div>
  )

  return (
    <>
      <div>
        <Button variant="ghost" size="sm" icon={<ArrowLeft className="h-4 w-4" />} onClick={onBack}>All companies</Button>
      </div>
      <PageHeader title={company.name} eyebrow={`My Profile · ${company.code}${company.id === current.id ? ' · Active' : ''}`} icon={<Building2 className="h-5 w-5" />} description="Registration, ownership, documents, contacts and address."
        actions={
          <>
            {company.id !== current.id ? <Button variant="outline" disabled={dirty} title={dirty ? 'Save or discard your changes first' : undefined} icon={<ArrowLeftRight className="h-4 w-4" />} onClick={() => switchCompany(company)}>Switch to this</Button> : null}
            {canEdit ? <><Button variant="outline" disabled={!dirty} onClick={discard}>Discard</Button><Button icon={<Save className="h-4 w-4" />} disabled={!dirty} onClick={save}>Save changes</Button></> : null}
          </>
        } />
      <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-5 border-0 p-0">

        {/* ---------------- Identity ---------------- */}
        <FormSection title="Identity" description="Name, legal form and ownership of the business" icon={<Building2 className="h-3.5 w-3.5" />} cols={4} className="shadow-card">
          {text('name', 'Company name', true, true)}
          <Field label="Company type" required error={errors.companyType}>
            <Select value={form.companyType ?? ''} onChange={(e) => setField('companyType', e.target.value)} invalid={Boolean(errors.companyType)}>
              <option value="">Select…</option>
              {dropdownOptions(db, 'companyTypes', form.companyType).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          </Field>
          {text('brand', 'Brand name')}
          {text('tagline', 'Tag line')}

          <div id="owners" className="col-span-full scroll-mt-24 rounded-xl bg-silver-50 p-3 ring-1 ring-silver-200">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                <Users className="h-4 w-4 text-silver-600" />
                {single ? role.one : `${role.many} (${shownOwners.length})`}
              </p>
              {!single && canEdit ? <Button type="button" size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setField('owners', [...owners, blankOwner(owners)])}>Add {role.one.toLowerCase()}</Button> : null}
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
                <div key={o.id} className="flex items-start gap-2 rounded-lg bg-surface p-3 ring-1 ring-silver-200">
                  <Badge tone="info" className="mt-[34px] shrink-0 font-mono">{o.code}</Badge>
                  <div className={cn('grid min-w-0 flex-1 gap-3 sm:grid-cols-2', shareText ? 'lg:grid-cols-[110px_1fr_1fr_130px]' : 'lg:grid-cols-[110px_1fr_1fr]')}>
                    <Field label="Salutation">
                      <Select value={o.salutation} onChange={(e) => setOwner(i, { salutation: e.target.value })}>
                        <option value="">—</option>
                        {dropdownOptions(db, 'salutations', o.salutation).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                      </Select>
                    </Field>
                    <Field label={`${role.one} name`} required error={errors[`owners.${i}.name`]}>
                      <Input value={o.name} onChange={(e) => setOwner(i, { name: e.target.value })} invalid={Boolean(errors[`owners.${i}.name`])} />
                    </Field>
                    <Field label="Designation" hint={i === 0 ? 'Pick a suggestion or type' : undefined}>
                      <Input value={o.designation ?? ''} onChange={(e) => setOwner(i, { designation: e.target.value })} list="owner-designations" placeholder={designationsFor(form.companyType)[0]} />
                    </Field>
                    {shareText ? (
                      <Field label={shareText} error={errors[`owners.${i}.share`]}>
                        <Input type="number" inputMode="decimal" min={0} max={100} step="any" value={o.share === undefined || Number.isNaN(o.share) ? '' : String(o.share)} onChange={(e) => setOwner(i, { share: e.target.value === '' ? undefined : Number(e.target.value) })} invalid={Boolean(errors[`owners.${i}.share`])} placeholder="%" />
                      </Field>
                    ) : null}
                    <div className={cn('grid gap-3 sm:col-span-2 sm:grid-cols-2', shareText ? 'lg:col-span-4' : 'lg:col-span-3')}>
                    <Field label="Mobile" error={errors[`owners.${i}.mobile`]}>
                      <Input type="tel" value={o.mobile} onChange={(e) => setOwner(i, { mobile: e.target.value })} invalid={Boolean(errors[`owners.${i}.mobile`])} placeholder="+91 98250 12345" />
                    </Field>
                    <Field label="Email" error={errors[`owners.${i}.email`]}>
                      <Input type="email" value={o.email} onChange={(e) => setOwner(i, { email: e.target.value })} invalid={Boolean(errors[`owners.${i}.email`])} />
                    </Field>
                    </div>
                  </div>
                  {!single && canEdit && shownOwners.length > 1 ? <RemoveRow label={`Remove ${o.name || role.one.toLowerCase()}`} onClick={() => setField('owners', owners.filter((_, j) => j !== i))} /> : null}
                </div>
              ))}
            </div>
            <datalist id="owner-designations">{designationsFor(form.companyType).map((d) => <option key={d} value={d} />)}</datalist>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-silver-600">
              <span>{!single && form.companyType && shownOwners.length < 2 ? `A ${form.companyType.toLowerCase()} usually has at least two ${role.many.toLowerCase()}.` : single ? 'A proprietor owns 100% of the business.' : ''}</span>
              {shareText && shownOwners.length > 1 ? (
                <span className={cn('tnum font-semibold', totalShare === 100 ? 'text-emerald-700' : totalShare > 100 ? 'text-rose-700' : 'text-amber-700')}>
                  Total {shareText.replace(' %', '').toLowerCase()}: {totalShare}%{totalShare === 100 ? ' ✓' : totalShare > 100 ? ' — over 100%' : ' — not yet 100%'}
                </span>
              ) : null}
            </div>
          </div>
        </FormSection>

        {/* ---------------- Registration ---------------- */}
        <FormSection title="Registration" description="Tax and statutory numbers with their certificates; renewals keep earlier certificates in History" icon={<ShieldCheck className="h-3.5 w-3.5" />} cols={2} className="shadow-card">
          <div className="col-span-full">
            <RegistrationManager
              value={form.registrations ?? []}
              onChange={(next) => { setField('registrations', next); clear('reg', 'registrations') }}
              errors={regErrors}
              placeholders={REG_PLACEHOLDERS}
              readOnly={!canEdit}
              onPendingChange={(p) => { setPendingRegs(p); if (!p) clear('registrations') }}
            />
            {errors.registrations ? <p className="field-error mt-2 text-xs font-medium text-rose-700">{errors.registrations}</p> : null}
          </div>
        </FormSection>

        {/* ---------------- Company documents ---------------- */}
        <FormSection title="Company Documents" description="Rent agreements, name and tagline registrations, licences, photos — every update keeps the earlier file" icon={<FileText className="h-3.5 w-3.5" />} cols={2} className="shadow-card">
          <div className="col-span-full">
            <DocumentManagerWithHistory
              value={form.documents}
              onChange={(next) => { setField('documents', next) }}
              readOnly={!canEdit}
              onPendingChange={(p) => { setPendingDocs(p); if (!p) clear('documents') }}
            />
            {errors.documents ? <p className="field-error mt-2 text-xs font-medium text-rose-700">{errors.documents}</p> : null}
          </div>
        </FormSection>

        {/* ---------------- Contact ---------------- */}
        <FormSection title="Contact" description="Department-wise contacts; the first one is the primary contact" icon={<Phone className="h-3.5 w-3.5" />} cols={2} className="shadow-card">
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
                      {dropdownOptions(db, 'departments', ct.department).map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                    </Select>
                  </Field>
                  <Field label="Contact person / label">
                    <Input value={ct.label} onChange={(e) => setContact(i, { label: e.target.value })} placeholder="e.g. Accounts desk" />
                  </Field>
                  <Field label="Email" error={errors[`contacts.${i}.email`]}>
                    <Input type="email" value={ct.email} onChange={(e) => setContact(i, { email: e.target.value })} invalid={Boolean(errors[`contacts.${i}.email`])} />
                  </Field>
                  <Field label="Mobile number" error={errors[`contacts.${i}.mobile`]}>
                    <Input type="tel" value={ct.mobile} onChange={(e) => setContact(i, { mobile: e.target.value })} invalid={Boolean(errors[`contacts.${i}.mobile`])} placeholder="+91 98250 12345" />
                  </Field>
                  <Field
                    label={
                      <span className="flex items-center justify-between gap-2">
                        WhatsApp
                        {canEdit && ct.mobile && ct.whatsapp !== ct.mobile ? <button type="button" onClick={() => setContact(i, { whatsapp: ct.mobile })} className="text-[11.5px] font-semibold text-sapphire-700 hover:underline">Same as mobile</button> : null}
                      </span>
                    }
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

        {/* ---------------- Address ---------------- */}
        <FormSection title="Address" description="Registered office address" icon={<MapPin className="h-3.5 w-3.5" />} cols={2} className="shadow-card">
          <CascadingAddressFields className="col-span-full" value={address} onChange={setAddress} errors={addressErrors} required={COMPANY_ADDRESS_REQUIRED} disabled={!canEdit} />
        </FormSection>

        {/* ---------------- Social ---------------- */}
        <FormSection title="Social" description="Website and online presence" icon={<Globe className="h-3.5 w-3.5" />} cols={3} className="shadow-card">
          {SOCIAL_FIELDS.map((f) => (
            <Field key={f.key} label={f.label} error={errors[f.key]}>
              <Input value={form[f.key] ?? ''} onChange={(e) => setField(f.key, e.target.value)} placeholder={f.placeholder} invalid={Boolean(errors[f.key])} inputMode="url" />
            </Field>
          ))}
          {socialLinks.length ? (
            <div className="col-span-full flex flex-col gap-3">
              <p className="text-[13px] font-semibold text-silver-700">Other links</p>
              {socialLinks.map((l, i) => (
                <div key={l.id} className="flex items-start gap-2">
                  <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[1fr_2fr]">
                    <Field label="Platform name" error={errors[`social.${i}.platform`]}>
                      <Input value={l.platform} onChange={(e) => setSocial(i, { platform: e.target.value })} placeholder="e.g. X / Twitter, IndiaMART" invalid={Boolean(errors[`social.${i}.platform`])} />
                    </Field>
                    <Field label="URL" error={errors[`social.${i}.url`]}>
                      <Input value={l.url} onChange={(e) => setSocial(i, { url: e.target.value })} placeholder="https://…" invalid={Boolean(errors[`social.${i}.url`])} inputMode="url" />
                    </Field>
                  </div>
                  {canEdit ? <RemoveRow label={`Remove ${l.platform || 'link'}`} onClick={() => setField('socialLinks', socialLinks.filter((_, j) => j !== i))} /> : null}
                </div>
              ))}
            </div>
          ) : null}
          {canEdit ? <div className="col-span-full"><Button type="button" size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setField('socialLinks', [...socialLinks, blankSocial()])}>Add More</Button></div> : null}
        </FormSection>
      </fieldset>

      {canEdit ? <DeleteCompany company={company} onDeleted={onBack} /> : null}
    </>
  )
}

