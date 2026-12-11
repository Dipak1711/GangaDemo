/** Drop-down lists on Supabase. The look is the old page; only the data moved. */
import { useMemo, useState } from 'react'
import { ArrowDown, ArrowDownAZ, ArrowUp, ListOrdered, Lock, Plus, Save, Trash2 } from 'lucide-react'
import type { CompanyLayout, DocSection, DropdownItem, DropdownKey, DropdownLists } from '@/types'
import { useToast } from '@/store/ToastContext'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader } from '@/components/ui/Card'
import { Field, Input } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { DROPDOWN_CATEGORIES as ALL_CATEGORIES, sameLabel } from '@/lib/dropdowns'
import { cn, uid } from '@/lib/utils'
import type { Row } from '@/erp/db'
import { insert, list, remove, update } from '@/erp/db'
import { useSession } from '@/erp/session'
import { Loading, useAction, useLoad } from '@/erp/ui'

// Departments and designations are real tables now (their own pages), so only these lists remain here.
const DROPDOWN_CATEGORIES = ALL_CATEGORIES.filter((c) => ['documentTypes', 'companyTypes', 'salutations', 'customerTypes', 'leadSources', 'lostReasons', 'contactMethods', 'dealerCategories', 'tenderTypes', 'sectors', 'mainDepartments'].includes(c.key))
const EMPTY: DropdownLists = { documentTypes: [], companyTypes: [], departments: [], designations: [], salutations: [], customerTypes: [], leadSources: [], lostReasons: [], contactMethods: [], dealerCategories: [], tenderTypes: [], sectors: [], mainDepartments: [] }

const SECTIONS: Array<{ key: DocSection; label: string }> = [
  { key: 'owner', label: 'Owner / Partner Documents' }, { key: 'company', label: 'Company Documents' }, { key: 'branch', label: 'Branches' },
  { key: 'department', label: 'Department' }, { key: 'sales', label: 'Sales' }, { key: 'hr', label: 'HR (employees and candidates)' },
]
const ALL_SECTIONS = SECTIONS.map((s) => s.key)
const LAYOUTS: Array<{ key: CompanyLayout; label: string; hint: string }> = [
  { key: 'single_owner', label: 'Proprietorship layout', hint: 'One owner, no percentage split' },
  { key: 'multi_partner', label: 'Partnership / LLP / Private Limited layout', hint: 'Several partners or directors, with ownership and profit/loss %' },
]
const STANDARD_TYPES = ['Proprietorship', 'Partnership', 'LLP', 'Private Limited']
const layoutName = (k?: CompanyLayout) => LAYOUTS.find((l) => l.key === k)?.label ?? 'Not set'

function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-blue-200 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60',
        checked ? 'bg-emerald-500' : 'bg-silver-300',
      )}
    >
      <span className={cn('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-5' : 'translate-x-0.5')} />
    </button>
  )
}

function DropdownView({ rows, reload, canEdit }: { rows: Row[]; reload: () => Promise<void>; canEdit: boolean }) {
  const toast = useToast()
  const { run, busy } = useAction()

  const saved = useMemo(() => {
    const out: DropdownLists = { ...EMPTY }
    for (const k of Object.keys(out) as DropdownKey[]) out[k] = rows.filter((x) => x.list_key === k).sort((a, b) => a.sort_order - b.sort_order).map((x) => ({ id: x.id, label: x.label, active: x.active, ...(k === 'documentTypes' ? { sections: ((x.sections ?? ALL_SECTIONS) as DocSection[]) } : {}), ...(k === 'companyTypes' ? { layout: (x.layout ?? undefined) as CompanyLayout | undefined } : {}) }))
    return out
  }, [rows])
  const [draft, setDraft] = useState<DropdownLists | null>(null)
  const [selected, setSelected] = useState<DropdownKey>(DROPDOWN_CATEGORIES[0].key)
  const [newLabel, setNewLabel] = useState('')
  const [addError, setAddError] = useState('')
  const [section, setSection] = useState<'all' | DocSection>('all')
  const [newLayout, setNewLayout] = useState<CompanyLayout | ''>('')
  const perSection = selected === 'documentTypes' && section !== 'all'

  const working = draft ?? saved
  const items = working[selected]
  const category = DROPDOWN_CATEGORIES.find((c) => c.key === selected) ?? DROPDOWN_CATEGORIES[0]
  const savedIds = useMemo(() => new Set(saved[selected].map((i) => i.id)), [saved, selected])
  const changed = (key: DropdownKey) => Boolean(draft) && JSON.stringify(working[key]) !== JSON.stringify(saved[key])
  const dirty = DROPDOWN_CATEGORIES.some((c) => changed(c.key))

  const setItems = (next: DropdownItem[]) => {
    if (!canEdit) return
    setDraft({ ...working, [selected]: next })
  }

  const add = () => {
    const label = newLabel.trim().replace(/\s+/g, ' ')
    if (!label) return setAddError('Type a name to add.')
    if (label.length > 60) return setAddError('Keep it under 60 characters.')
    if (items.some((i) => sameLabel(i.label, label))) return setAddError(`“${label}” is already in this list.`)
    if (selected === 'companyTypes' && !newLayout) return setAddError('Choose the layout this company type should follow.')
    const extra = selected === 'documentTypes' ? { sections: section === 'all' ? [...ALL_SECTIONS] : [section] } : selected === 'companyTypes' ? { layout: newLayout as CompanyLayout } : {}
    setItems([...items, { id: uid(selected), label, active: true, ...extra }])
    setNewLabel('')
    setNewLayout('')
    setAddError('')
  }
  const move = (index: number, by: -1 | 1) => {
    const target = index + by
    if (target < 0 || target >= items.length) return
    const next = [...items]
    ;[next[index], next[target]] = [next[target], next[index]]
    setItems(next)
  }
  const sortAZ = () => setItems([...items].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })))
  const toggle = (id: string, on: boolean) => setItems(items.map((i) => {
    if (i.id !== id) return i
    if (!perSection) return { ...i, active: on }
    const have = i.sections ?? ALL_SECTIONS
    return { ...i, sections: ALL_SECTIONS.filter((s) => (s === section ? on : have.includes(s))) }
  }))
  const setLayout = (id: string, layout: CompanyLayout) => setItems(items.map((i) => (i.id === id ? { ...i, layout } : i)))
  const removeUnsaved = (id: string) => setItems(items.filter((i) => i.id !== id))
  /** The four standard company types carry built-in layout rules, so they stay. Anything else can be removed. */
  const removable = (i: DropdownItem) => !(selected === 'companyTypes' && STANDARD_TYPES.includes(i.label))
  const removeItem = (i: DropdownItem) => {
    if (savedIds.has(i.id) && !window.confirm(`Remove “${i.label}” from ${category.label}?\n\nNothing is deleted until you press Save. Records that already use it keep their value. To hide it from just one section, use that section's switch instead.`)) return
    setItems(items.filter((x) => x.id !== i.id))
  }

  const save = () => {
    if (!canEdit || !draft) return
    const touched = DROPDOWN_CATEGORIES.filter((c) => changed(c.key))
    if (touched.length === 0) return setDraft(null)
    for (const c of touched) {
      if (!draft[c.key].some((i) => i.active)) return toast.error(`${c.label} needs at least one active item.`)
    }
    void run(async () => {
      for (const c of touched) {
        const before = new Map(saved[c.key].map((i) => [i.id, i]))
        const kept = new Set(draft[c.key].map((i) => i.id))
        for (const gone of saved[c.key].filter((i) => !kept.has(i.id))) await remove('dropdown_items', { id: gone.id })
        for (const [index, item] of draft[c.key].entries()) {
          const old = before.get(item.id)
          const extra = { ...(c.key === 'documentTypes' ? { sections: item.sections ?? ALL_SECTIONS } : {}), ...(c.key === 'companyTypes' ? { layout: item.layout } : {}) }
          if (!old) await insert('dropdown_items', { list_key: c.key, label: item.label, active: item.active, sort_order: index + 1, ...extra })
          else await update('dropdown_items', { id: item.id }, { active: item.active, sort_order: index + 1, ...extra })
        }
      }
      await reload()
      setDraft(null)
    }, 'Drop-down lists saved. Active items now appear in every matching drop-down.')
  }
  const discard = () => {
    setDraft(null)
    setNewLayout('')
    setNewLabel('')
    setNewLayout('')
    setAddError('')
  }

  const onIn = (i: DropdownItem) => (perSection ? (i.sections ?? ALL_SECTIONS).includes(section as DocSection) : i.active)
  const activeCount = items.filter(onIn).length

  return (
    <>
      <PageHeader
        title="Drop-down Lists"
        eyebrow="Admin / Security"
        icon={<ListOrdered className="h-5 w-5" />}
        actions={canEdit ? (
          <>
            <Button variant="outline" disabled={!dirty} onClick={discard}>Discard</Button>
            <Button icon={<Save className="h-4 w-4" />} loading={busy} disabled={!dirty} onClick={save}>Save</Button>
          </>
        ) : undefined}
      />
      {!canEdit ? (
        <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
          <Lock className="h-3.5 w-3.5" /> View only. Only an Administrator can change these lists.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-4 *:min-w-0 lg:grid-cols-[260px_minmax(0,1fr)]">
        <Card padded={false} className="self-start">
          <ul className="divide-y divide-silver-200">
            {DROPDOWN_CATEGORIES.map((c) => {
              const list = working[c.key]
              const on = list.filter((i) => i.active).length
              const current = c.key === selected
              return (
                <li key={c.key}>
                  <button
                    type="button"
                    onClick={() => { setSelected(c.key); setNewLabel(''); setNewLayout(''); setAddError('') }}
                    aria-current={current}
                    className={cn('flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-silver-50', current && 'bg-sapphire-50 shadow-[inset_3px_0_0_0_#ed7333]')}
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-silver-100 text-navy-700 ring-1 ring-inset ring-silver-200"><ListOrdered className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-semibold text-navy-900">{c.label}</span>
                      <span className="tnum block truncate text-xs text-silver-600">{list.length} item{list.length === 1 ? '' : 's'} · {on} active</span>
                    </span>
                    {changed(c.key) ? <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" title="Unsaved changes" aria-label="Unsaved changes" /> : null}
                  </button>
                </li>
              )
            })}
          </ul>
        </Card>

        <Card>
          <CardHeader
            title={category.label}
            accent="sapphire"
            action={canEdit ? <Button variant="outline" size="sm" icon={<ArrowDownAZ className="h-4 w-4" />} onClick={sortAZ} disabled={items.length < 2}>Sort A–Z</Button> : undefined}
          />

          {selected === 'documentTypes' ? (
            <div className="mt-4" role="tablist" aria-label="Show document types for">
              <p className="mb-1.5 text-xs font-semibold text-silver-600">Show document types for</p>
              <div className="flex flex-wrap gap-1.5">
                {[{ key: 'all' as const, label: 'All sections' }, ...SECTIONS].map((s) => (
                  <button key={s.key} type="button" role="tab" aria-selected={section === s.key} onClick={() => setSection(s.key)}
                    className={cn('rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset transition-colors', section === s.key ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white text-navy-800 ring-silver-300 hover:bg-silver-50')}>{s.label}</button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-silver-600">{perSection ? `The switch turns a document type on or off for ${SECTIONS.find((s) => s.key === section)?.label}.` : 'Choose a section to switch document types on or off for just that section. Here the switch turns a type off everywhere.'}</p>
            </div>
          ) : null}

          {canEdit ? (
            <form
              className="mt-4 flex flex-wrap items-start gap-2"
              onSubmit={(e) => { e.preventDefault(); add() }}
              noValidate
            >
              <Field error={addError} className="min-w-56 flex-1">
                <Input
                  aria-label={`New ${category.label.toLowerCase()} item`}
                  placeholder={`New ${category.label.replace(/s$/, '').toLowerCase()}…`}
                  value={newLabel}
                  invalid={Boolean(addError)}
                  onChange={(e) => { setNewLabel(e.target.value); setAddError('') }}
                />
              </Field>
              {selected === 'companyTypes' ? (
                <fieldset className="order-last w-full rounded-xl bg-silver-50 p-3 ring-1 ring-silver-200">
                  <legend className="px-1 text-xs font-semibold text-navy-900">Which layout should this company type follow?</legend>
                  <div className="mt-1 grid gap-2 sm:grid-cols-2">
                    {LAYOUTS.map((l) => (
                      <label key={l.key} className={cn('flex cursor-pointer items-start gap-2 rounded-lg bg-white p-2.5 ring-1 ring-inset', newLayout === l.key ? 'ring-2 ring-sapphire-500' : 'ring-silver-300')}>
                        <input type="radio" name="company-layout" className="mt-1" checked={newLayout === l.key} onChange={() => { setNewLayout(l.key); setAddError('') }} />
                        <span><span className="block text-sm font-semibold text-navy-900">{l.label}</span><span className="block text-xs text-silver-600">{l.hint}</span></span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : null}
              <Button type="submit" icon={<Plus className="h-4 w-4" />} className="h-9">Add Item</Button>
            </form>
          ) : null}

          <div className="mt-4 flex items-center justify-between text-xs text-silver-600">
            <span className="tnum">{items.length} items · {activeCount} active</span>
            {canEdit ? <span>Order here is the order shown in drop-downs.</span> : null}
          </div>

          <ul className="mt-2 divide-y divide-silver-200 rounded-xl ring-1 ring-silver-200">
            {items.length === 0 ? <li className="px-4 py-6 text-center text-sm text-silver-600">No items yet.</li> : null}
            {items.map((item, index) => {
              const isNew = !savedIds.has(item.id)
              return (
                <li key={item.id} className={cn('flex items-center gap-3 px-3 py-2.5', !item.active && 'bg-silver-50/70')}>
                  <span className="tnum w-6 shrink-0 text-right text-xs font-semibold text-silver-500">{index + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate text-sm font-medium', item.active ? 'text-navy-900' : 'text-silver-600')}>{item.label}</span>
                    {selected === 'documentTypes' && !perSection ? (
                      <span className="block truncate text-xs text-silver-600">{(item.sections ?? ALL_SECTIONS).length === ALL_SECTIONS.length ? 'All sections' : (item.sections ?? []).map((s) => SECTIONS.find((x) => x.key === s)?.label).join(' · ') || 'No section'}</span>
                    ) : null}
                  </span>
                  {selected === 'companyTypes' ? (
                    canEdit && !STANDARD_TYPES.includes(item.label) ? (
                      <select aria-label={`Layout for ${item.label}`} value={item.layout ?? ''} onChange={(e) => setLayout(item.id, e.target.value as CompanyLayout)} className="max-w-60 shrink-0 rounded-md border border-silver-300 bg-white px-2 py-1 text-xs">
                        {!item.layout ? <option value="">Choose layout…</option> : null}
                        {LAYOUTS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
                      </select>
                    ) : <Badge tone="silver">{layoutName(item.layout)}</Badge>
                  ) : null}
                  {isNew ? <Badge tone="info">New</Badge> : null}
                  {canEdit && !item.active ? <Badge tone="neutral">Inactive</Badge> : null}
                  {canEdit ? (
                    <>
                      <div className="flex shrink-0 gap-0.5">
                        <button type="button" aria-label={`Move ${item.label} up`} disabled={index === 0} onClick={() => move(index, -1)} className="rounded-md p-1.5 text-silver-600 hover:bg-silver-100 hover:text-navy-900 disabled:opacity-30 disabled:hover:bg-transparent"><ArrowUp className="h-4 w-4" /></button>
                        <button type="button" aria-label={`Move ${item.label} down`} disabled={index === items.length - 1} onClick={() => move(index, 1)} className="rounded-md p-1.5 text-silver-600 hover:bg-silver-100 hover:text-navy-900 disabled:opacity-30 disabled:hover:bg-transparent"><ArrowDown className="h-4 w-4" /></button>
                      </div>
                      <Switch checked={onIn(item)} onChange={(v) => toggle(item.id, v)} label={perSection ? `${item.label} on for ${SECTIONS.find((s) => s.key === section)?.label}` : `${item.label} active`} />
                      {removable(item) ? (
                        <button type="button" aria-label={`Remove ${item.label}`} title={`Remove ${item.label}`} onClick={() => (isNew ? removeUnsaved(item.id) : removeItem(item))} className="rounded-md p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>
                      ) : <span className="w-7 shrink-0" aria-hidden="true" />}
                    </>
                  ) : (
                    <Badge tone={onIn(item) ? 'success' : 'neutral'} dot>{onIn(item) ? 'Active' : 'Inactive'}</Badge>
                  )}
                </li>
              )
            })}
          </ul>
          {canEdit ? <p className="mt-3 text-xs text-silver-600">Use the trash icon to remove an entry; it is deleted when you press Save. Records that already use it keep their value. To hide a document type from one section only, pick the section above and switch it off.</p> : null}
        </Card>
      </div>
    </>
  )
}

export function DropdownListsPage() {
  const { isAdmin } = useSession()
  const { data, error, reload } = useLoad(() => list('dropdown_items', {}, 'sort_order'), [])
  if (!data) return <Loading error={error} />
  return <DropdownView rows={data} canEdit={isAdmin} reload={async () => { await reload() }} />
}
