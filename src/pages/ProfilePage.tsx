import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Building2, FileText, Globe, KeyRound, Mail, MapPin, Pencil, Phone, Plus, Save, ShieldCheck, Trash2, UserRound, Users } from 'lucide-react'
import type { Company, CompanyContact, CompanyOwner, SocialLink } from '@/types'
import { useData } from '@/store/DataContext'
import { useAuth } from '@/store/AuthContext'
import { useToast } from '@/store/ToastContext'
import { useAccess } from '@/hooks/useAccess'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader } from '@/components/ui/Card'
import { Field, Input, Select } from '@/components/ui/Form'
import { FormSection } from '@/components/ui/FormSection'
import { EmptyState, PageHeader } from '@/components/ui/Layout'
import { CascadingAddressFields, readAddress, validateAddress, writeAddress, type AddressErrors, type AddressKeyMap, type AddressPart, type AddressValue } from '@/components/common/CascadingAddressFields'
import { DocumentManagerWithHistory } from '@/components/common/DocumentManagerWithHistory'
import { RegistrationManager } from '@/components/common/RegistrationManager'
import { dropdownOptions } from '@/lib/dropdowns'
import { blankContact, blankOwner, blankSocial, DEFAULT_REGISTRATIONS, designationsFor, isSingleOwner, normalizeCompany, OWNERSHIP_GUIDE, ownerRole, prepareCompany, shareLabel, validateCompany } from '@/lib/company'
import { cn } from '@/lib/utils'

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
/* My Profile                                                          */
/* ------------------------------------------------------------------ */

export function ProfilePage() {
  const { db, mutate } = useData()
  const { user } = useAuth()
  const toast = useToast()
  const { canEdit } = useAccess()
  const location = useLocation()
  const base = useMemo(() => normalizeCompany(db.company), [db.company])
  const [form, setForm] = useState<Company>(base)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [addressErrors, setAddressErrors] = useState<AddressErrors>({})
  const [pendingDocs, setPendingDocs] = useState(false)
  const [pendingRegs, setPendingRegs] = useState(false)
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const [pwError, setPwError] = useState('')
  const dirty = JSON.stringify(form) !== JSON.stringify(base)

  useEffect(() => {
    if (location.hash === '#owners') window.setTimeout(() => document.getElementById('owners')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 150)
  }, [location.hash])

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
    mutate((d) => { d.company = clean }, { action: 'Updated', entity: 'company', detail: 'Company profile saved' })
    setForm(normalizeCompany(clean))
    toast.success('Company profile saved.')
  }
  const discard = () => { setForm(base); setErrors({}); setAddressErrors({}) }

  const changePassword = () => {
    if (!user) return
    if (pw.current !== user.password) return setPwError('Current password is incorrect.')
    if (pw.next.length < 6) return setPwError('New password must be at least 6 characters.')
    if (pw.next !== pw.confirm) return setPwError('The new passwords do not match.')
    mutate((d) => { const u = d.users.find((x) => x.id === user.id); if (u) u.password = pw.next }, { action: 'Updated', entity: 'users', detail: `${user.username} changed password` })
    setPw({ current: '', next: '', confirm: '' })
    setPwError('')
    toast.success('Password changed.')
  }

  const text = (key: 'name' | 'brand' | 'tagline', label: string, required = false, wide = false) => (
    <div className={wide ? 'sm:col-span-2 lg:col-span-1' : ''}>
      <Field label={label} required={required} error={errors[key]}>
        <Input value={form[key] ?? ''} onChange={(e) => setField(key, e.target.value)} invalid={Boolean(errors[key])} />
      </Field>
    </div>
  )

  return (
    <>
      <PageHeader title="My Profile" eyebrow="Company Profile" icon={<Building2 className="h-5 w-5" />} description="Your company's identity. These details print on every invoice, quotation and report."
        actions={canEdit ? <><Button variant="outline" disabled={!dirty} onClick={discard}>Discard</Button><Button icon={<Save className="h-4 w-4" />} disabled={!dirty} onClick={save}>Save changes</Button></> : undefined} />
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
                <Link to="/company/owners" className="text-xs font-semibold text-sapphire-700 hover:underline">View in Owner Profile →</Link>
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
        <FormSection title="Contact" description="Department-wise contacts; the first one prints on invoices" icon={<Phone className="h-3.5 w-3.5" />} cols={2} className="shadow-card">
          <div className="col-span-full flex flex-col gap-3">
            {errors.contacts ? <p className="field-error text-xs font-medium text-rose-700">{errors.contacts}</p> : null}
            {contacts.map((ct, i) => (
              <div key={ct.id} className={cn('rounded-xl p-3 ring-1', i === 0 ? 'bg-sapphire-50/40 ring-sapphire-200' : 'bg-silver-50 ring-silver-200')}>
                {i === 0 ? <p className="mb-2 flex items-center gap-2 text-xs text-silver-600"><Badge tone="info">Primary</Badge> Prints on invoices and quotations</p> : null}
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

      <Card>
        <CardHeader title="Change password" subtitle={`Signed in as ${user?.username}`} icon={<KeyRound className="h-4 w-4" />} accent="gold" />
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <Field label="Current password"><Input type="password" value={pw.current} onChange={(e) => { setPw({ ...pw, current: e.target.value }); setPwError('') }} autoComplete="current-password" /></Field>
          <Field label="New password" hint="At least 6 characters"><Input type="password" value={pw.next} onChange={(e) => { setPw({ ...pw, next: e.target.value }); setPwError('') }} autoComplete="new-password" /></Field>
          <Field label="Confirm new password" error={pwError}><Input type="password" value={pw.confirm} onChange={(e) => { setPw({ ...pw, confirm: e.target.value }); setPwError('') }} autoComplete="new-password" invalid={Boolean(pwError)} /></Field>
        </div>
        <div className="mt-4 flex justify-end"><Button variant="outline" onClick={changePassword} disabled={!pw.current || !pw.next}>Update password</Button></div>
      </Card>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Owner Profile                                                       */
/* ------------------------------------------------------------------ */

/** Read view of the owners kept on My Profile, so the two can never disagree. */
export function OwnerProfilePage() {
  const { db } = useData()
  const { canEdit } = useAccess()
  const navigate = useNavigate()
  const company = normalizeCompany(db.company)
  const type = company.companyType
  const role = ownerRole(type)
  const shareText = shareLabel(type)
  const owners = (isSingleOwner(type) ? company.owners?.slice(0, 1) : company.owners)?.filter((o) => o.name.trim()) ?? []
  const totalShare = Math.round(owners.reduce((sum, o) => sum + (o.share ?? 0), 0) * 100) / 100
  const complete = owners.filter((o) => o.mobile && o.email).length
  const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')
  const editOwners = () => navigate('/company/profile#owners')

  const tiles: Array<{ label: string; value: ReactNode; note: string }> = [
    { label: 'Company type', value: type || '—', note: type ? 'Set on My Profile → Identity' : 'Not chosen yet' },
    { label: role.many, value: owners.length, note: owners.length === 1 ? `1 ${role.one.toLowerCase()} recorded` : `${owners.length} recorded` },
    { label: shareText ? `Total ${shareText.replace(' %', '').toLowerCase()}` : 'Ownership', value: shareText ? `${totalShare}%` : '100%', note: shareText ? (totalShare === 100 ? 'Fully allocated' : `${Math.max(0, 100 - totalShare)}% not allocated`) : 'Proprietor owns everything' },
    { label: 'Contact details', value: `${complete} of ${owners.length}`, note: complete === owners.length ? 'Mobile and email on file for all' : 'Some are missing mobile or email' },
  ]

  return (
    <>
      <PageHeader title="Owner Profile" eyebrow="Company Profile" icon={<UserRound className="h-5 w-5" />}
        description={`The people who own and run ${company.name.replace(/\.+$/, '')}.${type ? ` A ${type} is run by its ${role.many.toLowerCase()}.` : ''}`}
        actions={canEdit ? <Button icon={<Pencil className="h-4 w-4" />} onClick={editOwners}>Edit owners</Button> : undefined} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label} className="py-4">
            <p className="text-[11px] font-bold tracking-[0.08em] text-silver-600 uppercase">{t.label}</p>
            <p className="tnum mt-1 text-xl font-bold text-navy-900">{t.value}</p>
            <p className="mt-0.5 text-xs text-silver-600">{t.note}</p>
          </Card>
        ))}
      </div>

      {owners.length === 0 ? (
        <EmptyState icon={<UserRound className="h-5 w-5" />} title="No owners recorded yet" description="Choose the company type and add the proprietor, partners or directors under My Profile → Identity." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {owners.map((o) => (
            <Card key={o.id}>
              <div className="flex items-start gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-[#f58a4e] to-[#d9622a] text-base font-bold text-white">{initials(o.name) || '?'}</span>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[15px] font-bold text-navy-900">{[o.salutation, o.name].filter(Boolean).join(' ')}</h3>
                  <p className="mt-0.5 truncate text-sm text-silver-700">{o.designation || role.one}</p>
                </div>
                <Badge tone="info" className="shrink-0 font-mono">{o.code}</Badge>
              </div>
              {shareText ? (
                <div className="mt-4">
                  <div className="flex justify-between text-xs text-silver-600"><span>{shareText.replace(' %', '')}</span><span className="tnum font-semibold text-navy-900">{o.share !== undefined ? `${o.share}%` : '—'}</span></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-silver-100"><div className="h-full rounded-full bg-linear-to-r from-[#f58a4e] to-[#d9622a]" style={{ width: `${Math.min(100, Math.max(0, o.share ?? 0))}%` }} /></div>
                </div>
              ) : null}
              <div className="mt-4 flex flex-col gap-1.5 border-t border-silver-200 pt-3 text-sm">
                {o.mobile ? <a href={`tel:${o.mobile.replace(/\s/g, '')}`} className="flex items-center gap-2 text-sapphire-700 hover:underline"><Phone className="h-4 w-4" /> {o.mobile}</a> : <span className="flex items-center gap-2 text-amber-700"><Phone className="h-4 w-4" /> Mobile not added</span>}
                {o.email ? <a href={`mailto:${o.email}`} className="flex items-center gap-2 text-sapphire-700 hover:underline"><Mail className="h-4 w-4" /> {o.email}</a> : <span className="flex items-center gap-2 text-amber-700"><Mail className="h-4 w-4" /> Email not added</span>}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader title="How this page works" subtitle="Owners are entered once, on My Profile, and shown here" accent="sapphire" />
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <ol className="flex flex-col gap-3 text-sm text-navy-800">
            {[
              <>On <strong>My Profile → Identity</strong>, choose the <strong>Company type</strong>.</>,
              <>Add each owner there: name, designation, {shareText ? 'share %, ' : ''}mobile and email. Each gets a code (OWN-01, OWN-02 …).</>,
              <>Click <strong>Save changes</strong>. This page updates by itself, so there is nothing to enter twice.</>,
            ].map((step, i) => (
              <li key={i} className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-sapphire-100 text-xs font-bold text-sapphire-700">{i + 1}</span><span>{step}</span></li>
            ))}
            {canEdit ? <li><Button variant="outline" size="sm" icon={<Pencil className="h-4 w-4" />} onClick={editOwners}>Go to My Profile → Owners</Button></li> : null}
          </ol>
          <div className="overflow-hidden rounded-xl ring-1 ring-silver-200">
            <table className="w-full text-sm">
              <thead className="bg-silver-50 text-left text-[11px] font-bold tracking-[0.06em] text-silver-600 uppercase"><tr><th className="px-3 py-2">Company type</th><th className="px-3 py-2">Who is recorded</th></tr></thead>
              <tbody className="divide-y divide-silver-200">
                {OWNERSHIP_GUIDE.map((g) => (
                  <tr key={g.type} className={cn(g.type === type && 'bg-sapphire-50')}>
                    <td className="px-3 py-2 font-semibold text-navy-900">{g.type}{g.type === type ? <Badge tone="info" className="ml-2">Yours</Badge> : null}</td>
                    <td className="px-3 py-2"><span className="font-medium text-navy-800">{g.who}</span><span className="block text-xs text-silver-600">{g.note}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Card>
    </>
  )
}
