import { useMemo, useState } from 'react'
import { Building, CheckCircle2, FileText, MapPin, Phone, Plus, Save, Store, Trash2, UserRound, Users, XCircle } from 'lucide-react'
import type { Branch, BranchContact } from '@/types'
import { useData } from '@/store/DataContext'
import { useToast } from '@/store/ToastContext'
import { useAccess } from '@/hooks/useAccess'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { Field, Input, Select, Textarea } from '@/components/ui/Form'
import { FormSection } from '@/components/ui/FormSection'
import { EmptyState, PageHeader, SearchInput } from '@/components/ui/Layout'
import { Modal } from '@/components/ui/Modal'
import { StatCard } from '@/components/ui/StatCard'
import { CascadingAddressFields, readAddress, validateAddress, writeAddress, type AddressErrors, type AddressPart, type AddressValue } from '@/components/common/CascadingAddressFields'
import { DocumentManagerWithHistory } from '@/components/common/DocumentManagerWithHistory'
import { revealFirstError } from '@/components/Crud'
import { blankBranch, blankBranchContact, BRANCH_ADDRESS, BRANCH_ADDRESS_REQUIRED, normalizeBranch, prepareBranch, validateBranch } from '@/lib/branch'
import { CODE_FORMATS, nextCode } from '@/lib/codeGenerator'
import { inUse } from '@/lib/refs'
import { cn } from '@/lib/utils'

const STATUS_FILTERS = ['All', 'Open', 'Closed'] as const

/** Which form section an error key belongs to, for the "Please fix" message. */
const sectionOf = (key: string) => (key === 'name' ? 'Branch name' : key.startsWith('contacts') || key === 'telephone' || key === 'fax' ? 'Contact information' : key === 'documents' ? 'Branch documents' : 'Address')

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

function BranchCard({ branch, departments, employees, onOpen }: { branch: Branch; departments: number; employees: number; onOpen: () => void }) {
  const b = normalizeBranch(branch)
  const person = b.contacts?.[0]
  const place = [b.city, b.state].filter(Boolean).join(', ')
  const open = b.status === 'Open'
  return (
    <Card variant="interactive" padded={false} className={cn('relative flex min-h-[248px] flex-col p-5', !open && 'opacity-80')}>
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
        <span className="text-xs text-silver-600">{departments} dept{departments === 1 ? '' : 's'} · {employees} staff{(b.documents?.length ?? 0) ? ` · ${b.documents?.length} doc${b.documents?.length === 1 ? '' : 's'}` : ''}</span>
        {/* The whole card is clickable through this button's stretched hit area. */}
        <button type="button" onClick={onOpen} aria-label={`View / Edit ${b.name}`} className="text-xs font-semibold text-sapphire-700 after:absolute after:inset-0 after:rounded-2xl after:content-[''] hover:underline">
          View / Edit →
        </button>
      </div>
    </Card>
  )
}

/* ------------------------------------------------------------------ */
/* Form                                                                */
/* ------------------------------------------------------------------ */

function BranchForm({ initial, isNew, onClose }: { initial: Branch; isNew: boolean; onClose: () => void }) {
  const { db, upsert, remove } = useData()
  const toast = useToast()
  const { canEdit } = useAccess()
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

  const usage = inUse(db, 'branches', draft.id)

  const save = () => {
    const found = validateBranch(draft, db.branches)
    if (pendingDocs) found.documents = 'A file is chosen but not added yet. Click “+ Add Document”, or clear the file.'
    const addrFound = validateAddress(address, BRANCH_ADDRESS_REQUIRED)
    if (Object.keys(found).length || Object.keys(addrFound).length) {
      setErrors(found)
      setAddressErrors(addrFound)
      const sections = [...new Set([...Object.keys(found).map(sectionOf), ...(Object.keys(addrFound).length ? ['Address'] : [])])]
      toast.error(`Please fix: ${sections.join(', ')}.`)
      window.setTimeout(revealFirstError, 60)
      return
    }
    let record = prepareBranch(draft)
    // Another branch may have taken this ID meanwhile; a new branch simply takes the next free one.
    if (isNew && db.branches.some((b) => b.code === record.code)) record = { ...record, code: nextCode(db.branches.map((b) => b.code), CODE_FORMATS.branch) }
    upsert('branches', record, `${record.code} ${record.name}`)
    toast.success(isNew ? `Branch ${record.code} added.` : `${record.name} saved.`)
    onClose()
  }

  const doDelete = () => {
    if (usage) return toast.error(`Cannot delete this branch. ${usage}`)
    remove('branches', draft.id, `${draft.code} ${draft.name}`, 'Branch')
    toast.success(`${draft.name} moved to the recycle bin.`)
    onClose()
  }

  const footer = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <div>
        {canEdit && !isNew ? (
          confirmDelete ? (
            <span className="flex flex-wrap items-center gap-2 text-sm text-rose-900">
              {usage ? <span>{usage} Move those first.</span> : <span>Delete {draft.code}? It goes to the recycle bin.</span>}
              <Button size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>Keep</Button>
              {!usage ? <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={doDelete}>Delete</Button> : null}
            </span>
          ) : (
            <Button variant="ghost" size="sm" className="text-rose-700" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)}>Delete branch</Button>
          )
        ) : null}
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</Button>
        {canEdit ? <Button icon={<Save className="h-4 w-4" />} onClick={save}>{isNew ? 'Add branch' : 'Save changes'}</Button> : null}
      </div>
    </div>
  )

  return (
    <Modal open onClose={onClose} size="full" title={isNew ? 'Add branch' : `${draft.code} · ${draft.name || 'Branch'}`} subtitle={isNew ? 'Branch ID is assigned automatically' : 'Branch details, documents, contacts and address'} footer={footer}>
      <form onSubmit={(e) => { e.preventDefault(); save() }} noValidate>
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
              <p className="mb-2 text-xs text-silver-600">Rent agreements, property papers and branch licences. Updating a document keeps the earlier file in History.</p>
              <DocumentManagerWithHistory value={draft.documents} onChange={(next) => set('documents', next)} readOnly={!canEdit} onPendingChange={(p) => { setPendingDocs(p); if (!p) clear('documents') }} />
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
                    <button type="button" aria-label={`Remove ${c.name || 'contact person'}`} title="Remove" onClick={() => set('contacts', contacts.filter((_, j) => j !== i))} className="mt-[26px] grid h-[42px] w-10 shrink-0 place-items-center rounded-lg text-rose-600 ring-1 ring-silver-200 hover:bg-rose-50">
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
      </form>
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export function BranchesPage() {
  const { db } = useData()
  const { canEdit } = useAccess()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number]>('All')
  const [editing, setEditing] = useState<{ branch: Branch; isNew: boolean } | null>(null)

  const counts = useMemo(() => {
    const dept: Record<string, number> = {}
    const staff: Record<string, number> = {}
    db.departments.forEach((d) => { dept[d.branchId] = (dept[d.branchId] ?? 0) + 1 })
    db.employees.forEach((e) => { staff[e.branchId] = (staff[e.branchId] ?? 0) + 1 })
    return { dept, staff }
  }, [db.departments, db.employees])

  const shown = db.branches
    .filter((b) => status === 'All' || b.status === status)
    .filter((b) => {
      if (!query.trim()) return true
      const n = normalizeBranch(b)
      return [n.code, n.name, n.city, n.state, n.description, ...(n.contacts ?? []).map((c) => c.name)].join(' ').toLowerCase().includes(query.trim().toLowerCase())
    })
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))

  const openCount = db.branches.filter((b) => b.status === 'Open').length
  const people = db.branches.reduce((sum, b) => sum + (b.contacts?.length ?? 0), 0)
  const addBranch = () => setEditing({ branch: blankBranch(db), isNew: true })

  return (
    <>
      <PageHeader title="Branches" eyebrow="Company Profile" icon={<Store className="h-5 w-5" />} description="Offices, works and depots of the company. Click a branch to see or change its details."
        actions={canEdit ? <Button icon={<Plus className="h-4 w-4" />} onClick={addBranch}>Add Branch</Button> : undefined} />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Total branches" value={db.branches.length} numericValue={db.branches.length} icon={<Building className="h-5 w-5" />} tone="sapphire" />
        <StatCard label="Open" value={openCount} numericValue={openCount} icon={<CheckCircle2 className="h-5 w-5" />} tone="emerald" />
        <StatCard label="Closed" value={db.branches.length - openCount} numericValue={db.branches.length - openCount} icon={<XCircle className="h-5 w-5" />} tone="violet" />
        <StatCard label="Contact persons" value={people} numericValue={people} icon={<Users className="h-5 w-5" />} tone="cyan" />
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <SearchInput value={query} onChange={setQuery} placeholder="Search branches, cities, people…" className="w-full sm:w-80" />
        <div className="flex rounded-xl bg-silver-100 p-1" role="group" aria-label="Filter by status">
          {STATUS_FILTERS.map((s) => (
            <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)} className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors', status === s ? 'bg-surface text-navy-900 shadow-flat' : 'text-silver-600 hover:text-navy-900')}>{s}</button>
          ))}
        </div>
        <span className="tnum ml-auto text-xs font-medium text-silver-600">{shown.length} of {db.branches.length} branches</span>
      </div>

      {shown.length === 0 && db.branches.length > 0 ? (
        <EmptyState icon={<Store className="h-5 w-5" />} title="No branches match" description="Try another search or status filter." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {shown.map((b) => (
            <BranchCard key={b.id} branch={b} departments={counts.dept[b.id] ?? 0} employees={counts.staff[b.id] ?? 0} onOpen={() => setEditing({ branch: b, isNew: false })} />
          ))}
          {canEdit && status !== 'Closed' && !query ? (
            <button type="button" onClick={addBranch} className="flex min-h-[248px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-silver-300 text-silver-600 transition-colors hover:border-[#ed7333] hover:bg-[#ed7333]/5 hover:text-[#c4531c]">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-silver-100"><Plus className="h-5 w-5" /></span>
              <span className="text-sm font-semibold">Add Branch</span>
              <span className="text-xs">Next ID: {nextCode(db.branches.map((b) => b.code), CODE_FORMATS.branch)}</span>
            </button>
          ) : null}
        </div>
      )}

      {editing ? <BranchForm key={editing.branch.id} initial={editing.branch} isNew={editing.isNew} onClose={() => setEditing(null)} /> : null}
      <p className="flex items-center gap-1.5 text-xs text-silver-600"><FileText className="h-3.5 w-3.5" /> Departments and designations are linked to these branches; a branch in use can't be deleted.</p>
    </>
  )
}
