import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Archive, Database as DatabaseIcon, Download, RefreshCw, Recycle, RotateCcw, Save, Search, Settings2, ShieldAlert, Trash2, Upload } from 'lucide-react'
import { useData } from '@/store/DataContext'
import { useAuth } from '@/store/AuthContext'
import { useToast } from '@/store/ToastContext'
import { useAccess } from '@/hooks/useAccess'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader } from '@/components/ui/Card'
import { ConfirmDialog } from '@/components/ui/Modal'
import { Field, Input } from '@/components/ui/Form'
import { PageHeader, SearchInput } from '@/components/ui/Layout'
import { Table, TableEmptyRow, TableShell, TBody, Td, Th, THead, TR } from '@/components/ui/Table'
import { NAV_ITEMS, SECTIONS } from '@/config/nav'
import { formatDateTime, formatNumber } from '@/lib/utils'
import { strong } from '@/pages/common'
import { visibleIn } from '@/lib/scope'
import { useCompany } from '@/hooks/useCompany'

/* ------------------------------------------------------------------ */
/* ERP configuration                                                   */
/* ------------------------------------------------------------------ */

export function ConfigPage() {
  const { db, mutate } = useData()
  const toast = useToast()
  const { canEdit } = useAccess()
  const [fy, setFy] = useState(db.financialYearStart)
  const saveFy = () => {
    if (!fy) return toast.error('Choose the financial year start date.')
    mutate((d) => { d.financialYearStart = fy }, { action: 'Updated', entity: 'config', detail: `Financial year starts ${fy}` })
    toast.success('Financial year updated.')
  }
  return (
    <>
      <PageHeader title="ERP Configuration" eyebrow="Settings" icon={<Settings2 className="h-5 w-5" />} description="Financial year and currency." />
      <Card>
        <CardHeader title="Financial year" subtitle="The date your accounting year begins. Common to all companies." accent="sapphire" />
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Field label="Financial year starts"><Input type="date" value={fy} onChange={(e) => setFy(e.target.value)} disabled={!canEdit} className="w-52" /></Field>
          <Field label="Currency"><Input value="INR — Indian Rupee (₹)" readOnly className="w-56" /></Field>
          {canEdit ? <Button icon={<Save className="h-4 w-4" />} onClick={saveFy} disabled={fy === db.financialYearStart}>Save</Button> : null}
        </div>
      </Card>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Data & backup                                                       */
/* ------------------------------------------------------------------ */

export function DataPage() {
  const { db, exportJSON, importJSON, reset } = useData()
  const toast = useToast()
  const { canEdit } = useAccess()
  const fileRef = useRef<HTMLInputElement>(null)
  const [confirm, setConfirm] = useState(false)

  const counts = useMemo(() => [
    ['Companies', db.companies.length], ['Branches', db.branches.length], ['Departments', db.departments.length], ['Designations', db.designations.length],
    ['Users', db.users.length], ['Roles', db.roles.length], ['Recycle bin', db.trash.length], ['Activity entries', db.activity.length],
  ] as Array<[string, number]>, [db])
  const size = useMemo(() => `${(new Blob([JSON.stringify(db)]).size / 1024).toFixed(0)} KB`, [db])

  const onImport = async (file?: File) => {
    if (!file) return
    const result = await importJSON(file)
    if (result.ok) toast.success('Backup restored.')
    else toast.error(result.error ?? 'Import failed.')
    if (fileRef.current) fileRef.current.value = ''
  }
  const doReset = () => {
    reset()
    toast.success('Demo data restored to the original sample set.')
    setConfirm(false)
  }

  return (
    <>
      <PageHeader title="Backup & Data" eyebrow="Settings" icon={<DatabaseIcon className="h-5 w-5" />} description="Everything lives in this browser's localStorage. Export a backup, restore one, or start again." />
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader title="What is stored" subtitle={`About ${size} in localStorage`} accent="sapphire" />
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            {counts.map(([label, n]) => <div key={label} className="flex items-center justify-between rounded-xl bg-silver-50 px-3.5 py-3 ring-1 ring-silver-200"><dt className="text-sm text-silver-700">{label}</dt><dd className="tnum text-lg font-extrabold text-navy-900">{formatNumber(n)}</dd></div>)}
          </dl>
        </Card>
        <Card>
          <CardHeader title="Backup" accent="emerald" />
          <div className="mt-4 flex flex-col gap-3">
            <Button variant="outline" icon={<Download className="h-4 w-4" />} onClick={exportJSON}>Export backup (.json)</Button>
            {canEdit ? (
              <>
                <input ref={fileRef} type="file" accept="application/json" className="sr-only" id="restore-file" onChange={(e) => void onImport(e.target.files?.[0])} />
                <Button variant="outline" icon={<Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>Restore from backup</Button>
              </>
            ) : null}
          </div>
        </Card>
      </div>
      {canEdit ? (
        <Card className="ring-1 ring-rose-200">
          <CardHeader title="Danger zone" subtitle="This replaces what is stored in this browser." icon={<ShieldAlert className="h-4 w-4" />} accent="rose" />
          <div className="mt-4 rounded-xl bg-silver-50 p-4 ring-1 ring-silver-200">
            <h3 className="text-sm font-bold text-navy-900">Reset demo data</h3>
            <p className="mt-1 text-xs leading-relaxed text-silver-700">Throws away every change and reloads the original sample company.</p>
            <Button className="mt-3" variant="outline" icon={<RefreshCw className="h-4 w-4" />} onClick={() => setConfirm(true)}>Reset to sample data</Button>
          </div>
        </Card>
      ) : null}
      <ConfirmDialog
        open={confirm}
        title="Reset to sample data?"
        message="Every change you made will be lost and the original demo data restored."
        confirmLabel="Reset"
        onConfirm={doReset}
        onCancel={() => setConfirm(false)}
      />
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Recycle bin                                                         */
/* ------------------------------------------------------------------ */

export function RecyclePage() {
  const { db, restore, purge } = useData()
  const toast = useToast()
  const { canEdit } = useAccess()
  const [confirmAll, setConfirmAll] = useState(false)
  const [query, setQuery] = useState('')
  const { company } = useCompany()
  const entries = db.trash.filter((t) => visibleIn(db, company.id, t))
  const rows = entries.filter((t) => !query || `${t.label} ${t.collection} ${t.deletedBy}`.toLowerCase().includes(query.toLowerCase()))
  const onRestore = (id: string, label: string) => {
    const problem = restore(id)
    if (problem) toast.error(problem)
    else toast.success(`“${label}” restored.`)
  }
  return (
    <>
      <PageHeader title="Recycling" eyebrow="Settings" icon={<Recycle className="h-5 w-5" />} description={`Deleted records of ${company.name}, and common ones, wait here. Restore one to put it back, or remove it for good.`}
        actions={canEdit && entries.length ? <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmAll(true)}>Empty recycle bin</Button> : undefined} />
      <SearchInput value={query} onChange={setQuery} placeholder="Search deleted records…" className="w-full sm:w-80" />
      <TableShell>
        <Table className="min-w-[720px]">
          <THead><tr><Th>Record</Th><Th>Type</Th><Th>Deleted</Th><Th>By</Th><Th align="right">Actions</Th></tr></THead>
          <TBody>{rows.length === 0 ? <TableEmptyRow colSpan={5}>The recycle bin is empty</TableEmptyRow> : rows.map((t) => (
            <TR key={t.id}><Td>{strong(t.label)}</Td><Td><Badge tone="silver">{t.collection}</Badge></Td><Td className="whitespace-nowrap">{formatDateTime(t.deletedAt)}</Td><Td>{t.deletedBy}</Td>
              <Td align="right">{canEdit ? <div className="flex justify-end gap-1"><Button size="sm" variant="secondary" icon={<RotateCcw className="h-4 w-4" />} onClick={() => onRestore(t.id, t.label)}>Restore</Button><Button size="icon" variant="ghost" aria-label={`Delete ${t.label} permanently`} title="Delete permanently" className="text-rose-600 hover:bg-rose-50" onClick={() => { purge(t.id); toast.success('Removed permanently.') }} icon={<Trash2 className="h-4 w-4" />} /></div> : null}</Td></TR>
          ))}</TBody>
        </Table>
      </TableShell>
      <ConfirmDialog open={confirmAll} title="Empty recycle bin?" message={`${entries.length} record(s) will be removed permanently.`} confirmLabel="Empty bin" onConfirm={() => { entries.forEach((t) => purge(t.id)); setConfirmAll(false); toast.success('Recycle bin emptied.') }} onCancel={() => setConfirmAll(false)} />
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Sitemap                                                             */
/* ------------------------------------------------------------------ */

export function SitemapPage() {
  const { accessFor } = useAuth()
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const total = NAV_ITEMS.filter((i) => accessFor(i.access) !== 'none').length
  return (
    <>
      <PageHeader title="Sitemap" eyebrow="Settings" icon={<Archive className="h-5 w-5" />} description={`Every screen you can open — ${total} in total. Search to jump straight to one.`} />
      <div className="relative w-full sm:w-96"><SearchInput value={query} onChange={setQuery} placeholder="Find a screen…" /></div>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {SECTIONS.map((s) => {
          const items = NAV_ITEMS.filter((i) => i.section === s.id && accessFor(i.access) !== 'none' && (!q || `${i.label} ${i.description}`.toLowerCase().includes(q)))
          if (!items.length) return null
          const Icon = s.icon
          return (
            <Card key={s.id}>
              <div className="mb-3 flex items-center gap-2.5"><span className={`grid h-9 w-9 place-items-center rounded-xl ${s.tone}`}><Icon className="h-4.5 w-4.5" /></span><h3 className="text-[15px] font-bold text-navy-900">{s.title}</h3><Badge className="ml-auto">{items.length}</Badge></div>
              <ul className="flex flex-col">
                {items.map((i) => (
                  <li key={i.to}><Link to={i.to} className="group flex items-start gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-silver-50"><Search className="mt-1 h-3.5 w-3.5 shrink-0 text-silver-400 group-hover:text-sapphire-600" /><span className="min-w-0"><span className="block text-[13.5px] font-semibold text-navy-900">{i.label}</span><span className="block truncate text-xs text-silver-600">{i.description}</span></span></Link></li>
                ))}
              </ul>
            </Card>
          )
        })}
      </div>
    </>
  )
}

