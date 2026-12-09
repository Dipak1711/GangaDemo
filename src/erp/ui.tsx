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

const TONES: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  blue: 'bg-sky-50 text-sky-800 ring-sky-200',
  orange: 'bg-orange-50 text-orange-800 ring-orange-200',
  red: 'bg-rose-50 text-rose-800 ring-rose-200',
  grey: 'bg-silver-100 text-silver-700 ring-silver-200',
}
const STATUS_TONE: Record<string, keyof typeof TONES> = {
  published: 'green', active: 'green', open: 'blue', approved: 'green', completed: 'green', submitted: 'blue', resubmitted: 'blue',
  in_progress: 'blue', pending: 'orange', on_leave: 'orange', returned: 'orange',
  rejected: 'red', blocked: 'red', disabled: 'red', urgent: 'red', high: 'orange', confidential: 'red',
  closed: 'grey', cancelled: 'grey', archived: 'grey', inactive: 'grey', exited: 'grey',
  new: 'blue', in_review: 'orange', won: 'green', contacted: 'blue', qualified: 'orange', converted: 'green', lost: 'red', quoted: 'green',
  preparing: 'blue', registered: 'blue', under_review: 'orange', awaiting_customer: 'orange', resolved: 'green', suspended: 'orange', pending_approval: 'orange', declined: 'red', expired: 'grey', superseded: 'grey', not_started: 'grey', on_track: 'green', at_risk: 'orange', delayed: 'red', planned: 'orange', done: 'green', draft: 'grey', sent: 'blue', accepted: 'green', confirmed: 'blue', delivered: 'green',
}
export const label = (code: string) => code.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
export function Status({ value }: { value: string }) {
  return <span className={cn('inline-block rounded-full px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap ring-1 ring-inset', TONES[STATUS_TONE[value] ?? 'grey'])}>{label(value)}</span>
}

export const formatWhen = (value?: string | null) =>
  value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—'
export const formatDay = (value?: string | null) =>
  value ? new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'

export interface FieldDef {
  key: string
  label: string
  type?: 'text' | 'textarea' | 'number' | 'date' | 'email' | 'select' | 'checkbox' | 'lines'
  required?: boolean
  options?: Array<[string, string]>
  /** Choices taken from another table. */
  ref?: { table: string; label: (row: Row) => string; companyOnly?: boolean; filter?: Record<string, string>; /** What is stored when it is not the row id (a list value). */ value?: (row: Row) => string; /** Keeps only some rows. */ where?: (row: Row) => boolean }
  full?: boolean
  readOnlyOnEdit?: boolean
}

/** Form values as the database expects them: empty choices and numbers become "no value". */
export function toValues(fields: FieldDef[], draft: Row): Row {
  const out: Row = {}
  for (const f of fields) {
    const v = draft[f.key]
    if (f.type === 'checkbox') out[f.key] = Boolean(v)
    else if (f.type === 'lines') out[f.key] = String(Array.isArray(v) ? v.join('\n') : (v ?? '')).split('\n').map((s) => s.trim()).filter(Boolean)
    else if (f.type === 'number') out[f.key] = v === '' || v === undefined || v === null ? null : Number(v)
    else if (f.type === 'date' || f.ref) out[f.key] = v || null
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
            ) : (
              <Input type={f.type ?? 'text'} step={f.type === 'number' ? 'any' : undefined} value={value ?? ''} disabled={off} invalid={invalid} onChange={(e) => set(e.target.value)} />
            )}
          </Field>
        )
      })}
    </div>
  )
}
