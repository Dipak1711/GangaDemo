/** A5 screens: department performance and review acknowledgement. */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Activity, Archive, ClipboardCheck, Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input, Select, Textarea } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { Table, TableShell, TBody, Td, TR } from '@/components/ui/Table'
import { useSession } from '@/erp/session'
import { BackLink, Fields, formatDay, formatWhen, label, Loading, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { empty, head, History, named, noRecords, useActor, type Choice2 } from '../strategy/pages'
import { fy } from '../strategy/rules'
import { sourceLabel } from '../goals/rules'
import { currentReadings, performance, type Indicator, type Review } from './service'

const today = () => new Date().toISOString().slice(0, 10)

/** Periods a reading can be entered for: months, or financial-year quarters, up to the current one. */
function periodChoices(frequency: Indicator['frequency']): Choice2[] {
  const now = new Date()
  const out: Choice2[] = []
  if (frequency === 'monthly') {
    for (let i = 0; i < 24; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
      out.push([start, d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })])
    }
  } else {
    for (let i = 0; i < 12; i++) {
      const q = Math.floor(now.getMonth() / 3) - i
      const year = now.getFullYear() + Math.floor(q / 4)
      const month = ((((q % 4) + 4) % 4) * 3)
      const start = `${year}-${String(month + 1).padStart(2, '0')}-01`
      const fyStart = month >= 3 ? year : year - 1
      const number = month >= 3 ? (month - 3) / 3 + 1 : 4
      out.push([start, `${fy(fyStart)} Q${number}`])
    }
  }
  return out
}

const periodName = (i: Indicator, start: string) => periodChoices(i.frequency).find(([v]) => v === start)?.[1] ?? formatDay(start)

/** Better, worse or the same as the period before, in the indicator's own direction. */
function trend(i: Indicator, current: Array<{ value: number }>): string {
  if (current.length < 2) return '—'
  const diff = current[0].value - current[1].value
  if (diff === 0) return 'No change'
  const better = i.direction === 'higher_is_better' ? diff > 0 : diff < 0
  return `${diff > 0 ? '↑' : '↓'} ${better ? 'Better' : 'Worse'}`
}

/* ================================================================== department detail */

function DepartmentView({ id, name, onBack }: { id: string; name: string; onBack: () => void }) {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const { data, error, reload } = useLoad(() => performance.department(actor, id), [id, actor.companyId])
  const [form, setForm] = useState<Partial<Indicator> | null>(null)
  const [reading, setReading] = useState<{ indicator: Indicator; period: string; value: string; note: string } | null>(null)
  const [review, setReview] = useState<Partial<Review> | null>(null)
  const [openIndicator, setOpenIndicator] = useState<string | null>(null)
  if (!data) return <Loading error={error} />
  const { people, sources } = data
  const manage = can('perf.manage')
  const enter = can('perf.enter')
  const act = async (work: () => Promise<unknown>, done: string) => { if (await run(work, done)) await reload() }
  const live = data.indicators.filter((i) => !i.archived_at)
  const indicatorFields: FieldDef[] = [
    { key: 'name', label: 'Indicator', required: true, full: true },
    { key: 'unit', label: 'Unit', required: true },
    { key: 'frequency', label: 'Measured', type: 'select', required: true, readOnlyOnEdit: true, options: [['monthly', 'Monthly'], ['quarterly', 'Quarterly']] },
    { key: 'direction', label: 'Better when', type: 'select', required: true, options: [['higher_is_better', 'Higher'], ['lower_is_better', 'Lower']] },
    { key: 'target_id', label: 'Goal target', type: 'select', options: data.targets },
    { key: 'source_key', label: 'Value comes from', type: 'select', options: sources.map((s): Choice2 => [s.key, `${s.label}${s.connected ? '' : ' (not connected)'}`]) },
  ]
  const reviewFields: FieldDef[] = [
    { key: 'period_start', label: 'From', type: 'date', required: true },
    { key: 'period_end', label: 'To', type: 'date', required: true },
    { key: 'summary', label: 'Summary', type: 'textarea', required: true, full: true },
    { key: 'issues', label: 'Issues', type: 'textarea', full: true },
    { key: 'actions', label: 'Actions planned', type: 'textarea', full: true },
  ]
  const saveIndicator = async () => { if (await run(() => performance.saveIndicator(actor, id, form!), 'Saved.')) { setForm(null); await reload() } }
  const saveReading = async () => {
    if (await run(() => performance.addReading(reading!.indicator.id, reading!.period, reading!.value, reading!.note), 'Reading recorded.')) { setReading(null); await reload() }
  }
  const saveReview = async (submit: boolean) => {
    if (submit && !window.confirm('Submit for acknowledgement? It cannot be edited unless it is returned.')) return
    const ok = await run(async () => {
      const reviewId = await performance.saveReview(actor, id, review!)
      if (submit) await performance.submitReview(reviewId)
    }, submit ? 'Submitted.' : 'Draft saved.')
    if (ok) { setReview(null); await reload() }
  }

  return (
    <>
      <BackLink onClick={onBack}>All departments</BackLink>
      <PageHeader title={name} eyebrow="Management · Department performance" icon={<Activity className="h-5 w-5" />}
        actions={manage && !form ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ frequency: 'monthly', direction: 'higher_is_better' })}>Add indicator</Button> : null} />

      {form ? (
        <Panel title={form.id ? 'Edit indicator' : 'New indicator'}>
          <Fields fields={indicatorFields} draft={form} isNew={!form.id} onChange={(next) => setForm(next as Partial<Indicator>)} />
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setForm(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void saveIndicator()}>Save</Button>
          </div>
        </Panel>
      ) : null}

      {reading ? (
        <Panel title={`Enter a reading: ${reading.indicator.name}`}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Select aria-label="Period" value={reading.period} onChange={(e) => setReading({ ...reading, period: e.target.value })}>
              <option value="">Choose the period…</option>{periodChoices(reading.indicator.frequency).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </Select>
            <Input type="number" step="any" aria-label="Value" placeholder={`Value (${reading.indicator.unit})`} value={reading.value} onChange={(e) => setReading({ ...reading, value: e.target.value })} />
            <Input aria-label="Note" placeholder="Note" value={reading.note} onChange={(e) => setReading({ ...reading, note: e.target.value })} />
          </div>
          <p className="mt-2 text-sm text-silver-600">Entering a period again corrects it; the earlier entry stays in the history.</p>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReading(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => void saveReading()}>Save reading</Button>
          </div>
        </Panel>
      ) : null}

      <Panel title="Indicators">
        <TableShell>
          <Table>
            {head(['Indicator', 'Measured', 'Goal target', 'Source', 'Latest', 'Change', ''])}
            <TBody>
              {live.map((i) => {
                const current = currentReadings(data.readings.filter((r) => r.indicator_id === i.id))
                const source = sourceLabel(i, sources)
                return (
                  <TR key={i.id} onClick={() => setOpenIndicator(openIndicator === i.id ? null : i.id)}>
                    <Td><strong className="text-navy-900">{i.name}</strong><p className="text-xs text-silver-600">{i.code} · {i.unit} · {i.direction === 'higher_is_better' ? 'higher is better' : 'lower is better'}</p></Td>
                    <Td>{label(i.frequency)}</Td>
                    <Td>{named(data.targets, i.target_id)}</Td>
                    <Td>{source}</Td>
                    <Td>{source === 'Not connected' ? 'Not connected' : current[0] ? <>{current[0].value} {i.unit}<p className="text-xs text-silver-600">{periodName(i, current[0].period_start)}</p></> : 'No data'}</Td>
                    <Td>{source === 'Not connected' ? '—' : trend(i, current)}</Td>
                    <Td>
                      <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                        {enter && !i.source_key ? <Button size="sm" variant="outline" onClick={() => setReading({ indicator: i, period: '', value: '', note: '' })}>Enter reading</Button> : null}
                        {manage ? <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => setForm(i)}><Pencil className="h-4 w-4" /></Button> : null}
                        {manage ? <Button size="icon" variant="ghost" aria-label="Archive" disabled={busy} onClick={() => { if (window.confirm('Archive this indicator? Its readings stay.')) void act(() => performance.archiveIndicator(i), 'Archived.') }}><Archive className="h-4 w-4" /></Button> : null}
                      </span>
                    </Td>
                  </TR>
                )
              })}
              {live.length === 0 ? noRecords(7) : null}
            </TBody>
          </Table>
        </TableShell>
        {openIndicator ? (
          <div className="mt-3 border-t border-silver-200 pt-3 text-sm">
            <p className="mb-1 font-semibold text-navy-900">Readings: {data.indicators.find((i) => i.id === openIndicator)?.name}</p>
            <ul className="divide-y divide-silver-200">
              {[...data.readings.filter((r) => r.indicator_id === openIndicator)].sort((a, b) => b.period_start.localeCompare(a.period_start) || b.created_at.localeCompare(a.created_at)).map((r) => (
                <li key={r.id} className="py-1.5">
                  <strong>{periodName(data.indicators.find((i) => i.id === openIndicator)!, r.period_start)}</strong>: {r.value}
                  <span className="text-silver-600"> · {r.origin === 'manual' ? 'Entered manually' : 'Connected'} · {people.who(r.created_by)} · {formatWhen(r.created_at)}</span>
                  {r.note ? <span className="text-navy-800"> · {r.note}</span> : null}
                </li>
              ))}
              {data.readings.every((r) => r.indicator_id !== openIndicator) ? <li className="py-1.5 text-silver-600">No readings yet.</li> : null}
            </ul>
          </div>
        ) : null}
      </Panel>

      {review ? (
        <Panel title={review.id ? `Edit review ${review.code}` : 'New review'}>
          <Fields fields={reviewFields} draft={review} onChange={(next) => setReview(next as Partial<Review>)} />
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReview(null)}>Cancel</Button>
            <Button variant="outline" disabled={busy} onClick={() => void saveReview(false)}>Save draft</Button>
            <Button loading={busy} onClick={() => void saveReview(true)}>Submit</Button>
          </div>
        </Panel>
      ) : null}

      <Panel title="Reviews" action={enter && !review ? <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setReview({ period_start: '', period_end: today() })}>New review</Button> : null}>
        <TableShell>
          <Table>
            {head(['Review', 'Period', 'Summary', 'Status', ''])}
            <TBody>
              {data.reviews.map((r) => (
                <TR key={r.id}>
                  <Td><strong className="text-navy-900">{r.code}</strong></Td>
                  <Td>{formatDay(r.period_start)} to {formatDay(r.period_end)}</Td>
                  <Td><p className="max-w-md whitespace-pre-wrap">{r.summary || '—'}</p>{r.status === 'returned' && r.decision_comment ? <p className="text-xs text-rose-700">Returned: {r.decision_comment}</p> : null}</Td>
                  <Td><Status value={r.status === 'returned' ? 'pending' : r.status} /></Td>
                  <Td>{enter && (r.status === 'draft' || r.status === 'returned') ? <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => setReview(r)}><Pencil className="h-4 w-4" /></Button> : null}</Td>
                </TR>
              ))}
              {data.reviews.length === 0 ? noRecords(5) : null}
            </TBody>
          </Table>
        </TableShell>
        {data.events.length ? <div className="mt-3 border-t border-silver-200 pt-3"><History events={data.events} people={people} /></div> : null}
      </Panel>
    </>
  )
}

export function PerformancePage() {
  const actor = useActor()
  const [params, setParams] = useSearchParams()
  const { data, error, reload } = useLoad(() => performance.overview(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const open = data.people.departments.find(([v]) => v === params.get('department'))
  if (open) return <DepartmentView id={open[0]} name={open[1]} onBack={() => { setParams({}); void reload() }} />
  return (
    <>
      <PageHeader title="Department performance" eyebrow="Management" icon={<Activity className="h-5 w-5" />} />
      <TableShell>
        <Table>
          {head(['Department', 'Indicators', 'Latest review', 'Status'])}
          <TBody>
            {data.people.departments.map(([id, name]) => {
              const last = data.reviews.filter((r) => r.department_id === id)[0]
              return (
                <TR key={id} onClick={() => setParams({ department: id })}>
                  <Td><button type="button" className="text-left font-semibold text-navy-900 hover:underline">{name}</button></Td>
                  <Td>{data.indicators.filter((i) => i.department_id === id && !i.archived_at).length}</Td>
                  <Td>{last ? `${last.code} · ${formatDay(last.period_start)} to ${formatDay(last.period_end)}` : 'No review yet'}</Td>
                  <Td>{last ? <Status value={last.status === 'returned' ? 'pending' : last.status} /> : '—'}</Td>
                </TR>
              )
            })}
            {data.people.departments.length === 0 ? noRecords(4) : null}
          </TBody>
        </Table>
      </TableShell>
    </>
  )
}

/* ================================================================== acknowledgement */

export function ReviewsPage() {
  const actor = useActor()
  const { can } = useSession()
  const { run, busy } = useAction()
  const [params, setParams] = useSearchParams()
  const [comment, setComment] = useState('')
  const [status, setStatus] = useState('submitted')
  const { data, error, reload } = useLoad(() => performance.pendingReviews(actor), [actor.companyId])
  if (!data) return <Loading error={error} />
  const acknowledge = can('perf.acknowledge')
  const departments = data.people.departments
  const rows = data.reviews.filter((r) => r.status !== 'draft' && (!status || r.status === status))
  const open = rows.find((r) => r.id === params.get('id')) ?? data.reviews.find((r) => r.id === params.get('id'))
  const decide = async (r: Review, decision: 'acknowledged' | 'returned') => {
    if (await run(() => performance.decideReview(r.id, decision, comment), decision === 'acknowledged' ? 'Acknowledged.' : 'Returned.')) { setComment(''); setParams({}); await reload() }
  }
  if (open) {
    return (
      <>
        <BackLink onClick={() => setParams({})}>All reviews</BackLink>
        <PageHeader title={`${open.code} · ${named(departments, open.department_id)}`} eyebrow="Management · Performance review" icon={<ClipboardCheck className="h-5 w-5" />} actions={<Status value={open.status === 'returned' ? 'pending' : open.status} />} />
        <Panel title={`${formatDay(open.period_start)} to ${formatDay(open.period_end)}`}>
          <div className="flex flex-col gap-3 text-sm">
            {([['Summary', open.summary], ['Issues', open.issues], ['Actions planned', open.actions]] as const).map(([t, v]) => (
              <div key={t}><p className="text-xs font-semibold tracking-wide text-silver-600 uppercase">{t}</p><p className="whitespace-pre-wrap text-navy-900">{v || '—'}</p></div>
            ))}
            <p className="text-silver-600">Submitted by {data.people.who(open.submitted_by)} on {formatWhen(open.submitted_at)}</p>
          </div>
        </Panel>
        {acknowledge && open.status === 'submitted' ? (
          <Panel>
            <Textarea rows={2} placeholder="Comment (needed when returning)" value={comment} onChange={(e) => setComment(e.target.value)} />
            <div className="mt-2 flex justify-end gap-2">
              <Button variant="outline" disabled={busy} onClick={() => void decide(open, 'returned')}>Return</Button>
              <Button loading={busy} onClick={() => void decide(open, 'acknowledged')}>Acknowledge</Button>
            </div>
          </Panel>
        ) : null}
      </>
    )
  }
  return (
    <>
      <PageHeader title="Performance reviews" eyebrow="Management · Department performance" icon={<ClipboardCheck className="h-5 w-5" />} />
      <Select className="w-52" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="submitted">Waiting</option><option value="acknowledged">Acknowledged</option><option value="returned">Returned</option><option value="">All</option>
      </Select>
      <TableShell>
        <Table>
          {head(['Review', 'Department', 'Period', 'Submitted', 'Status'])}
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} onClick={() => setParams({ id: r.id })}>
                <Td><button type="button" className="font-semibold text-navy-900 hover:underline">{r.code}</button></Td>
                <Td>{named(departments, r.department_id)}</Td>
                <Td>{formatDay(r.period_start)} to {formatDay(r.period_end)}</Td>
                <Td>{r.submitted_at ? `${formatDay(r.submitted_at)} · ${data.people.who(r.submitted_by)}` : '—'}</Td>
                <Td><Status value={r.status === 'returned' ? 'pending' : r.status} /></Td>
              </TR>
            ))}
            {rows.length === 0 ? noRecords(5) : null}
          </TBody>
        </Table>
      </TableShell>
      {rows.length === 0 ? empty('Nothing here.') : null}
    </>
  )
}
