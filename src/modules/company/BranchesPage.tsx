/** Branches on Supabase. The look is the old Branches page; only the data moved. */
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, Building, CheckCircle2, FileText, MapPin, Phone, Plus, Save, Store, Trash2, UserRound, Users, XCircle } from 'lucide-react'
import type { Branch, BranchContact } from '@/types'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { Field, Input, Select, Textarea } from '@/components/ui/Form'
import { FormSection } from '@/components/ui/FormSection'
import { EmptyState, PageHeader, SearchInput } from '@/components/ui/Layout'
import { FormActions } from '@/components/common/FormActions'
import { StatCard } from '@/components/ui/StatCard'
import { CascadingAddressFields, readAddress, validateAddress, writeAddress, type AddressErrors, type AddressPart, type AddressValue } from '@/components/common/CascadingAddressFields'
import { DocumentManagerWithHistory } from '@/components/common/DocumentManagerWithHistory'
import { blankBranch, blankBranchContact, BRANCH_ADDRESS, BRANCH_ADDRESS_REQUIRED, normalizeBranch, prepareBranch, validateBranch } from '@/lib/branch'
import { cn, revealPageError } from '@/lib/utils'
import { useSession } from '@/erp/session'
import { Loading, useAction, useLoad } from '@/erp/ui'
import { useToast } from '@/store/ToastContext'
import { branchData, branchService } from './branches'

const STATUS_FILTERS = ['All', 'Open', 'Closed'] as const

/** Which form section an error key belongs to, for the "Please fix" message. */
const sectionOf = (key: string) => (key === 'name' ? 'Branch name' : key.startsWith('contacts') || key === 'telephone' || key === 'fax' ? 'Contact information' : key === 'documents' ? 'Branch documents' : 'Address')

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

function BranchCard({ branch, departments, onOpen }: { branch: Branch; departments: number; onOpen: () => void }) {
  const b = normalizeBranch(branch)
  const person = b.contacts?.[0]
  const place = [b.city, b.state].filter(Boolean).join(', ')
  const open = b.status === 'Open'
  return (
    <Card variant="interactive" padded={false} className={cn('relative flex min-h-[220px] flex-col p-4', !open && 'opacity-80')}>
      <div className="flex items-start justify-between gap-2">
        <span className="rounded-lg bg-sapphire-50 px-2 py-1 font-mono text-xs font-bold text-sapphire-700 ring-1 ring-sapphire-200">{b.code}</span>
        <Badge tone={open ? 'success' : 'neutral'} dot>{b.status}</Badge>
      </div>
      <h3 className="mt-3 line-clamp-2 text-[17px] leading-snug font-bold text-navy-900">{b.name}</h3>
      {b.description ? <p className="mt-1 line-clamp-2 text-xs text-silver-600">{b.description}</p> : null}

      <div className="mt-4 flex flex-col gap-1.5 text-sm">
        {person ? (
          <>
            <span className="flex min-w-0 items-center gap-2 text-navy-800"><UserRound className="h-4 w-4 shrink-0 text-silver-500" /><span className="truncate">{person.name}</span>{(b.contacts?.length ?? 0) > 1 ? <span className="shrink-0 text-xs text-silver-500">+{(b.contacts?.length ?? 0) - 1} more</span> : null}</span>
            {person.mobile ? (
              // Sits above the card-wide link so it stays a working phone link.
              <a href={`tel:${person.mobile.replace(/\s/g, '')}`} className="relative z-10 flex w-fit items-center gap-2 text-sapphire-700 hover:underline"><Phone className="h-4 w-4 shrink-0" />{person.mobile}</a>
            ) : null}
          </>
        ) : (
          <span className="flex items-center gap-2 text-silver-500"><UserRound className="h-4 w-4" /> No contact person</span>
        )}
        <span className={cn('flex min-w-0 items-center gap-2', place ? 'text-navy-800' : 'text-silver-500')}><MapPin className="h-4 w-4 shrink-0 text-silver-500" /><span className="truncate">{place || 'Address not set'}</span></span>
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-silver-200 pt-3">
        <span className="text-xs text-silver-600">{departments} dept{departments === 1 ? '' : 's'}{(b.documents?.length ?? 0) ? ` · ${b.documents?.length} doc${b.documents?.length === 1 ? '' : 's'}` : ''}</span>
        {/* The whole card is clickable through this button's stretched hit area. */}
        <button type="button" onClick={onOpen} aria-label={`View / Edit ${b.name}`} className="text-xs font-semibold text-sapphire-700 after:absolute after:inset-0 after:rounded-xl after:content-[''] hover:underline">
          View / Edit →
        </button>
      </div>
    </Card>
  )
}

/* ------------------------------------------------------------------ */
/* Form                                                                */
/* ------------------------------------------------------------------ */

function BranchForm({ initial, isNew, onClose, branches, canEdit, usage, busy, onSave, onArchive }: {
  initial: Branch; isNew: boolean; onClose: () => void; branches: Branch[]; canEdit: boolean; usage: string | null; busy: boolean
  onSave: (record: Branch) => void; onArchive: (record: Branch) => void
}) {
  const toast = useToast()
  const [draft, setDraft] = useState<Branch>(() => normalizeBranch(initial))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [addressErrors, setAddressErrors] = useState<AddressErrors>({})
  const [pendingDocs, setPendingDocs] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const contacts = draft.contacts ?? []
  const clear = (...prefixes: string[]) => setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !prefixes.some((p) => k === p || k.startsWith(`${p}.`)))))
  const set = <K extends keyof Branch>(key: K, value: Branch[K]) => { setDraft((d) => ({ ...d, [key]: value })); clear(String(key)) }
  const setContact = (i: number, patch: Partial<BranchContact>) => { set('contacts', contacts.map((c, j) => (j === i ? { ...c, ...patch } : c))); clear(`contacts.${i}`) }

  const address = readAddress(draft as unknown as Record<string, unknown>, BRANCH_ADDRESS)
  const setAddress = (next: AddressValue) => {
    setDraft((d) => ({ ...d, ...writeAddress(next, BRANCH_ADDRESS) }))
    setAddressErrors((e) => Object.fromEntries(Object.entries(e).filter(([part]) => next[part as AddressPart] === address[part as AddressPart])))
  }


  const save = () => {
    const found = validateBranch(draft, branches)
    if (pendingDocs) found.documents = 'A file is chosen but not added yet. Click “+ Add Document”, or clear the file.'
    const addrFound = validateAddress(address, BRANCH_ADDRESS_REQUIRED)
    if (Object.keys(found).length || Object.keys(addrFound).length) {
      setErrors(found)
      setAddressErrors(addrFound)
      const sections = [...new Set([...Object.keys(found).map(sectionOf), ...(Object.keys(addrFound).length ? ['Address'] : [])])]
      toast.error(`Please fix: ${sections.join(', ')}.`)
      window.setTimeout(revealPageError, 60)
      return
    }
    onSave(prepareBranch(draft))
  }

  const doDelete = () => onArchive(draft)

  return (
    <>
      <div>
        <Button variant="ghost" size="sm" icon={<ArrowLeft className="h-4 w-4" />} onClick={onClose}>All branches</Button>
      </div>
      <PageHeader title={isNew ? 'Add branch' : draft.name || 'Branch'} eyebrow={`Branches · ${draft.code}`} icon={<Store className="h-5 w-5" />} />
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save() }} noValidate>
        <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-4 border-0 p-0">
          {/* 1. Branch information */}
          <FormSection title="Branch information" cols={3}>
            <Field label="Branch ID" hint={isNew ? 'Auto-generated' : 'Assigned when the branch was created'}>
              <Input value={draft.code} readOnly aria-readonly="true" className="bg-silver-50 font-mono font-semibold" />
            </Field>
            <Field label="Branch name" required error={errors.name}>
              <Input value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Main Unit, Unit 1" invalid={Boolean(errors.name)} autoFocus={isNew} />
            </Field>
            <Field label="Status" required>
              <Select value={draft.status} onChange={(e) => set('status', e.target.value as Branch['status'])}>
                <option value="Open">Open</option>
                <option value="Closed">Closed</option>
              </Select>
            </Field>
            <div className="col-span-full">
              <Field label="Description">
                <Textarea value={draft.description ?? ''} onChange={(e) => set('description', e.target.value)} placeholder="e.g. Owned premises, or rented: lease till March 2028, monthly rent ₹45,000" className="min-h-[72px]!" />
              </Field>
            </div>
          </FormSection>

          {/* 2. Branch documents */}
          <FormSection title="Branch documents" cols={2}>
            <div className="col-span-full">
              <DocumentManagerWithHistory section="branch" value={draft.documents} onChange={(next) => set('documents', next)} readOnly={!canEdit} onPendingChange={(p) => { setPendingDocs(p); if (!p) clear('documents') }} />
              {errors.documents ? <p className="field-error mt-2 text-xs font-medium text-rose-700">{errors.documents}</p> : null}
            </div>
          </FormSection>

          {/* 3. Contact information */}
          <FormSection title="Contact information" cols={3}>
            <Field label="Telephone no." error={errors.telephone}>
              <Input type="tel" value={draft.telephone ?? ''} onChange={(e) => set('telephone', e.target.value)} placeholder="+91 281 2345678" invalid={Boolean(errors.telephone)} />
            </Field>
            <Field label="Fax no." error={errors.fax}>
              <Input type="tel" value={draft.fax ?? ''} onChange={(e) => set('fax', e.target.value)} invalid={Boolean(errors.fax)} />
            </Field>
            <div className="col-span-full flex flex-col gap-3">
              <p className="text-[13px] font-semibold text-silver-700">Contact persons</p>
              {contacts.length === 0 ? <p className="text-xs text-silver-600">No contact person yet.</p> : null}
              {contacts.map((c, i) => (
                <div key={c.id} className="flex items-start gap-2 rounded-xl bg-silver-50 p-3 ring-1 ring-silver-200">
                  <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Field label="Contact person name" required error={errors[`contacts.${i}.name`]}>
                      <Input value={c.name} onChange={(e) => setContact(i, { name: e.target.value })} invalid={Boolean(errors[`contacts.${i}.name`])} />
                    </Field>
                    <Field label="Mobile number" error={errors[`contacts.${i}.mobile`]}>
                      <Input type="tel" value={c.mobile} onChange={(e) => setContact(i, { mobile: e.target.value })} invalid={Boolean(errors[`contacts.${i}.mobile`])} placeholder="+91 98250 12345" />
                    </Field>
                    <Field
                      label={<span className="flex items-center justify-between gap-2">WhatsApp number{canEdit && c.mobile && c.whatsapp !== c.mobile ? <button type="button" onClick={() => setContact(i, { whatsapp: c.mobile })} className="text-[11.5px] font-semibold text-sapphire-700 hover:underline">Same as mobile</button> : null}</span>}
                      error={errors[`contacts.${i}.whatsapp`]}
                    >
                      <Input type="tel" value={c.whatsapp} onChange={(e) => setContact(i, { whatsapp: e.target.value })} invalid={Boolean(errors[`contacts.${i}.whatsapp`])} />
                    </Field>
                    <Field label="Email" error={errors[`contacts.${i}.email`]}>
                      <Input type="email" value={c.email} onChange={(e) => setContact(i, { email: e.target.value })} invalid={Boolean(errors[`contacts.${i}.email`])} />
                    </Field>
                  </div>
                  {canEdit ? (
                    <button type="button" aria-label={`Remove ${c.name || 'contact person'}`} title="Remove" onClick={() => set('contacts', contacts.filter((_, j) => j !== i))} className="mt-[23px] grid h-9 w-9 shrink-0 place-items-center rounded-lg text-rose-600 ring-1 ring-silver-200 hover:bg-rose-50">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              ))}
              {canEdit ? <div><Button type="button" size="sm" variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => set('contacts', [...contacts, blankBranchContact()])}>Add More</Button></div> : null}
            </div>
          </FormSection>

          {/* 4. Address information */}
          <FormSection title="Address information" cols={2}>
            <CascadingAddressFields className="col-span-full" value={address} onChange={setAddress} errors={addressErrors} required={BRANCH_ADDRESS_REQUIRED} disabled={!canEdit} />
          </FormSection>
        </fieldset>
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
        <FormActions
          left={canEdit && !isNew ? (
            confirmDelete ? (
              <span className="flex flex-wrap items-center gap-2 text-sm text-rose-900">
                <span>Archive {draft.code}? It is hidden from the list but kept on record.{usage ? ` ${usage}` : ''}</span>
                <Button size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>Keep</Button>
                <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" />} loading={busy} onClick={doDelete}>Archive</Button>
              </span>
            ) : (
              <Button variant="ghost" size="sm" className="text-rose-700" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)}>Archive branch</Button>
            )
          ) : null}
        >
          <Button variant="outline" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</Button>
          {canEdit ? <Button icon={<Save className="h-4 w-4" />} loading={busy} onClick={save}>{isNew ? 'Add branch' : 'Save changes'}</Button> : null}
        </FormActions>
      </form>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

function BranchesView({ branches, departmentCounts, canEdit, companyId, userId, reload }: { branches: Branch[]; departmentCounts: Record<string, number>; canEdit: boolean; companyId: string; userId: string; reload: () => Promise<void> }) {
  const { run, busy } = useAction()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number]>('All')
  // The open form is part of the address, so the browser's Back button returns to the list.
  const [params, setParams] = useSearchParams()
  const selected = branches.find((b) => b.id === params.get('id'))
  const isAdding = canEdit && params.has('new')
  const fresh = useMemo(() => (isAdding ? blankBranch(companyId, branches) : null), [isAdding]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = [...branches]
    .filter((b) => status === 'All' || b.status === status)
    .filter((b) => {
      if (!query.trim()) return true
      const n = normalizeBranch(b)
      return [n.code, n.name, n.city, n.state, n.description, ...(n.contacts ?? []).map((c) => c.name)].join(' ').toLowerCase().includes(query.trim().toLowerCase())
    })
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))

  const openCount = branches.filter((b) => b.status === 'Open').length
  const people = branches.reduce((sum, b) => sum + (b.contacts?.length ?? 0), 0)
  const addBranch = () => setParams({ new: '1' })
  const closeForm = () => setParams({}, { replace: true })

  const editing = fresh ?? selected
  if (editing) {
    const isNew = Boolean(fresh)
    const used = departmentCounts[editing.id]
    return (
      <BranchForm key={editing.id} initial={editing} isNew={isNew} onClose={closeForm} branches={branches} canEdit={canEdit} busy={busy}
        usage={used ? `${used} department${used === 1 ? '' : 's'} work here.` : null}
        onSave={(record) => void run(async () => { await branchService.save(companyId, userId, record, isNew ? null : branches.find((b) => b.id === record.id) ?? null); await reload(); closeForm() }, isNew ? 'Branch added.' : `${record.name} saved.`)}
        onArchive={(record) => void run(async () => { await branchService.archive(record); await reload(); closeForm() }, `${record.name} archived.`)} />
    )
  }

  return (
    <>
      <PageHeader title="Branches" eyebrow="Company Profile" icon={<Store className="h-5 w-5" />}
        actions={canEdit ? <Button icon={<Plus className="h-4 w-4" />} onClick={addBranch}>Add Branch</Button> : undefined} />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Total branches" value={branches.length} numericValue={branches.length} icon={<Building className="h-5 w-5" />} tone="sapphire" />
        <StatCard label="Open" value={openCount} numericValue={openCount} icon={<CheckCircle2 className="h-5 w-5" />} tone="emerald" />
        <StatCard label="Closed" value={branches.length - openCount} numericValue={branches.length - openCount} icon={<XCircle className="h-5 w-5" />} tone="violet" />
        <StatCard label="Contact persons" value={people} numericValue={people} icon={<Users className="h-5 w-5" />} tone="cyan" />
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <SearchInput value={query} onChange={setQuery} placeholder="Search branches, cities, people…" className="w-full sm:w-80" />
        <div className="flex rounded-xl bg-silver-100 p-1" role="group" aria-label="Filter by status">
          {STATUS_FILTERS.map((s) => (
            <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)} className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors', status === s ? 'bg-surface text-navy-900 shadow-flat' : 'text-silver-600 hover:text-navy-900')}>{s}</button>
          ))}
        </div>
        <span className="tnum ml-auto text-xs font-medium text-silver-600">{shown.length} of {branches.length} branches</span>
      </div>

      {shown.length === 0 && branches.length > 0 ? (
        <EmptyState icon={<Store className="h-5 w-5" />} title="No branches match" description="Try another search or status filter." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {shown.map((b) => (
            <BranchCard key={b.id} branch={b} departments={departmentCounts[b.id] ?? 0} onOpen={() => setParams({ id: b.id })} />
          ))}
          {canEdit && status !== 'Closed' && !query ? (
            <button type="button" onClick={addBranch} className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-silver-300 text-silver-600 transition-colors hover:border-[#ed7333] hover:bg-[#ed7333]/5 hover:text-[#c4531c]">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-silver-100"><Plus className="h-5 w-5" /></span>
              <span className="text-sm font-semibold">Add Branch</span>
              <span className="text-xs">ID is given when saved</span>
            </button>
          ) : null}
        </div>
      )}

      <p className="flex items-center gap-1.5 text-xs text-silver-600"><FileText className="h-3.5 w-3.5" /> Departments and designations are linked to these branches; a branch in use can't be deleted.</p>
    </>
  )
}

export function BranchesPage() {
  const { company, can, userId } = useSession()
  const companyId = company!.id
  const { data, error, reload } = useLoad(() => branchData({ userId, companyId }, companyId), [companyId])
  if (!data) return <Loading error={error} />
  return <BranchesView branches={data.branches} departmentCounts={data.departmentCounts} canEdit={can('branch.update') && can('branch.create')} companyId={companyId} userId={userId} reload={async () => { await reload() }} />
}
