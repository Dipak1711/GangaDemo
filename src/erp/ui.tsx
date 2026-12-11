/** Small pieces shared by the Supabase screens, built on the app's own components. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { Field, Input, Select, Textarea, Checkbox } from '@/components/ui/Form'
import { useToast } from '@/store/ToastContext'
import { cn } from '@/lib/utils'
import type { Row } from '@/erp/db'

/** Loads data when `deps` change; `reload` fetches again without blanking the screen. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  const latest = useRef(0)
  const loadRef = useRef(load)
  loadRef.current = load
  const reload = useCallback(async () => {
    const call = ++latest.current
    try {
      const data = await loadRef.current()
      if (call === latest.current) setState({ data, loading: false })
    } catch (error) {
      if (call === latest.current) setState({ error: error instanceof Error ? error.message : 'Could not load.', loading: false })
    }
  }, [])
  useEffect(() => {
    setState({ loading: true })
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return { ...state, reload }
}

/** Runs one change at a time and reports the result. Returns true when it worked. */
export function useAction() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const run = useCallback(
    async (work: () => Promise<unknown>, success?: string) => {
      if (running.current) return false
      running.current = true
      setBusy(true)
      try {
        await work()
        if (success) toast.success(success)
        return true
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Something went wrong.')
        return false
      } finally {
        running.current = false
        setBusy(false)
      }
    },
    [toast],
  )
  return { run, busy }
}

export function Loading({ error }: { error?: string }) {
  return error ? (
    <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 ring-1 ring-rose-200">{error}</p>
  ) : (
    <div className="flex justify-center py-12" aria-busy="true"><Loader2 className="h-6 w-6 animate-spin text-silver-500" /></div>
  )
}

export function Panel({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-xl bg-surface p-4 shadow-card', className)}>
      {title || action ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-navy-900">{title}</h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  )
}

export function BackLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-silver-600 hover:text-navy-900">
      <ArrowLeft className="h-4 w-4" /> {children}
    </button>
  )
}

/* Each tone has a clearly tinted fill, a darker ring and text, and a solid dot, so a status reads at a glance. */
const TONES: Record<string, { chip: string; dot: string }> = {
  green: { chip: 'bg-emerald-100 text-emerald-900 ring-emerald-400', dot: 'bg-emerald-600' },
  blue: { chip: 'bg-sky-100 text-sky-900 ring-sky-400', dot: 'bg-sky-600' },
  orange: { chip: 'bg-amber-100 text-amber-900 ring-amber-400', dot: 'bg-amber-500' },
  red: { chip: 'bg-rose-100 text-rose-900 ring-rose-400', dot: 'bg-rose-600' },
  purple: { chip: 'bg-violet-100 text-violet-900 ring-violet-400', dot: 'bg-violet-600' },
  teal: { chip: 'bg-teal-100 text-teal-900 ring-teal-400', dot: 'bg-teal-600' },
  grey: { chip: 'bg-slate-200 text-slate-800 ring-slate-400', dot: 'bg-slate-500' },
}
const STATUS_TONE: Record<string, keyof typeof TONES> = {
  // done, good, live
  published: 'green', active: 'green', approved: 'green', completed: 'green', won: 'green', converted: 'green', resolved: 'green', delivered: 'green', accepted: 'green',
  present: 'green', joined: 'green', selected: 'green', offer_accepted: 'green', filled: 'green', attended: 'green', sent_to_finance: 'green', proceed: 'green',
  done: 'green', on_track: 'green', quoted: 'green', pass: 'green', passed: 'green', received: 'green', paid: 'green', available: 'green', current: 'green', ok: 'green',
  // started, waiting on others
  open: 'blue', submitted: 'blue', resubmitted: 'blue', in_progress: 'blue', new: 'blue', contacted: 'blue', preparing: 'blue', registered: 'blue', sent: 'blue',
  screening: 'blue', interview: 'blue', offered: 'blue', assigned: 'blue', ongoing: 'blue', manager_review: 'blue',
  confirmed: 'blue', released: 'blue', scheduled: 'blue', started: 'blue', identified: 'blue', applied: 'blue',
  // needs attention
  half_day: 'orange', self_review: 'orange', normal: 'blue', low: 'grey',
  pending: 'orange', pending_approval: 'orange', on_leave: 'orange', returned: 'orange', in_review: 'orange', qualified: 'orange', under_review: 'orange',
  awaiting_customer: 'orange', suspended: 'orange', at_risk: 'orange', high: 'orange', amending: 'orange', rework: 'orange', hold: 'orange', on_hold: 'orange', partial: 'orange',
  // planned, special
  holiday: 'purple', proposed: 'purple', probation: 'purple',
  planned: 'purple', revision: 'purple', amended: 'purple', superseded: 'purple', no_bid: 'purple',
  // problems
  rejected: 'red', blocked: 'red', disabled: 'red', urgent: 'red', confidential: 'red', lost: 'red', declined: 'red', delayed: 'red', overdue: 'red',
  absent: 'red', offer_declined: 'red', no_show: 'red', grievance: 'red',
  fail: 'red', failed: 'red', scrap: 'red', terminated: 'red', cancelled: 'red',
  // inactive, not started
  weekly_off: 'grey', withdrawn: 'grey', resigned: 'grey', not_applicable: 'grey',
  closed: 'grey', archived: 'grey', inactive: 'grey', exited: 'grey', expired: 'grey', not_started: 'grey', draft: 'grey', dormant: 'grey', prospect: 'grey',
}
export const label = (code: string) => code.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
export function Status({ value }: { value: string }) {
  const tone = TONES[STATUS_TONE[value] ?? 'grey']
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold whitespace-nowrap ring-1 ring-inset', tone.chip)}>
      <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', tone.dot)} aria-hidden="true" />
      {label(value)}
    </span>
  )
}

export const formatWhen = (value?: string | null) =>
  value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—'
export const formatDay = (value?: string | null) =>
  value ? new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'

export interface FieldDef {
  key: string
  label: string
  /** datetime: a local date and time, stored as a timestamp. */
  type?: 'text' | 'textarea' | 'number' | 'date' | 'datetime' | 'time' | 'email' | 'select' | 'checkbox' | 'lines'
  required?: boolean
  options?: Array<[string, string]>
  /** Choices taken from another table. */
  ref?: { table: string; label: (row: Row) => string; companyOnly?: boolean; filter?: Record<string, string>; /** What is stored when it is not the row id (a list value). */ value?: (row: Row) => string; /** Keeps only some rows. */ where?: (row: Row) => boolean }
  full?: boolean
  readOnlyOnEdit?: boolean
  /** An empty choice is saved as no value (for number or checked columns). */
  nullable?: boolean
}

/** A stored timestamp (or what was typed) as the value of a datetime-local input. */
export function localDateTime(value: unknown): string {
  if (!value) return ''
  const s = String(value)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return s
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** Form values as the database expects them: empty choices and numbers become "no value". */
export function toValues(fields: FieldDef[], draft: Row): Row {
  const out: Row = {}
  for (const f of fields) {
    const v = draft[f.key]
    if (f.type === 'checkbox') out[f.key] = Boolean(v)
    else if (f.type === 'lines') out[f.key] = String(Array.isArray(v) ? v.join('\n') : (v ?? '')).split('\n').map((s) => s.trim()).filter(Boolean)
    else if (f.type === 'number') out[f.key] = v === '' || v === undefined || v === null ? null : Number(v)
    else if (f.nullable && (v === '' || v === undefined || v === null)) out[f.key] = null
    else if (f.type === 'datetime') out[f.key] = v ? new Date(v).toISOString() : null
    else if (f.type === 'date' || f.type === 'time' || f.ref) out[f.key] = v || null
    else out[f.key] = typeof v === 'string' ? v.trim() : (v ?? (f.type === 'select' ? null : ''))
  }
  return out
}

export function missing(fields: FieldDef[], draft: Row): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const f of fields) if (f.required && !String(draft[f.key] ?? '').trim()) errors[f.key] = `${f.label} is required.`
  return errors
}

export function Fields({ fields, draft, onChange, errors = {}, options = {}, disabled, isNew = true, className }: {
  fields: FieldDef[]
  draft: Row
  onChange: (next: Row) => void
  errors?: Record<string, string>
  options?: Record<string, Array<[string, string]>>
  disabled?: boolean
  isNew?: boolean
  className?: string
}) {
  return (
    <div className={cn('grid gap-3 sm:grid-cols-2 xl:grid-cols-3', className)}>
      {fields.map((f) => {
        const value = draft[f.key]
        const set = (v: unknown) => onChange({ ...draft, [f.key]: v })
        const off = disabled || (f.readOnlyOnEdit && !isNew)
        const invalid = Boolean(errors[f.key])
        const choices = f.ref ? (options[f.key] ?? []) : (f.options ?? [])
        if (f.type === 'checkbox') return <Checkbox key={f.key} className="self-end pb-2" label={f.label} checked={Boolean(value)} disabled={off} onChange={(e) => set(e.target.checked)} />
        return (
          <Field key={f.key} label={f.label} required={f.required} error={errors[f.key]} className={cn(f.full && 'sm:col-span-2 xl:col-span-3')}>
            {f.type === 'select' || f.ref ? (
              <Select value={value ?? ''} disabled={off} invalid={invalid} onChange={(e) => set(e.target.value)}>
                {!f.required || !value ? <option value="">{f.required ? 'Choose…' : '—'}</option> : null}
                {choices.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
              </Select>
            ) : f.type === 'textarea' || f.type === 'lines' ? (
              <Textarea rows={2} value={Array.isArray(value) ? value.join('\n') : (value ?? '')} disabled={off} invalid={invalid} onChange={(e) => set(e.target.value)} />
            ) : f.type === 'datetime' ? (
              <Input type="datetime-local" value={localDateTime(value)} disabled={off} invalid={invalid} onChange={(e) => set(e.target.value)} />
            ) : (
              <Input type={f.type ?? 'text'} step={f.type === 'number' ? 'any' : undefined} value={value ?? ''} disabled={off} invalid={invalid} onChange={(e) => set(e.target.value)} />
            )}
          </Field>
        )
      })}
    </div>
  )
}
