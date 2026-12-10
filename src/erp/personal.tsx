/**
 * Main Menu → Dashboard: the signed-in user's own reminder calendar, the due-today
 * banner and the highlighted personal note. Everything here is private to that user
 * (the database only ever returns their own rows).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlarmClock, AlertTriangle, ArrowLeft, Bell, BellRing, CalendarClock, CalendarDays, Check, ChevronLeft, ChevronRight, ListChecks, ListTodo, NotebookPen, Pin, Plus, Save, Trash2, Truck, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Field, Input, Select, Textarea } from '@/components/ui/Form'
import { insert, list, remove, update, type Row } from '@/erp/db'
import { formatWhen, Panel, useAction } from '@/erp/ui'
import { useSession } from '@/erp/session'
import { PageHeader } from '@/components/ui/Layout'
import { useToast } from '@/store/ToastContext'
import { cn } from '@/lib/utils'

/* ------------------------------------------------------------------ dates (local, not UTC) */

const pad = (n: number) => String(n).padStart(2, '0')
/** A date as YYYY-MM-DD in the user's own time zone. */
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parseDay = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
const dayLabel = (s: string, opts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) => parseDay(s).toLocaleDateString('en-IN', opts)
const timeLabel = (t?: string | null) => {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`
}
const daysBetween = (from: string, to: string) => Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000)
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/* ------------------------------------------------------------------ reminders */

export type ReminderKind = 'task' | 'meeting' | 'delivery' | 'reminder'
export interface Reminder { id: string; title: string; kind: ReminderKind; due_date: string; due_time: string | null; note: string; done_at: string | null; row_version: number }

const KINDS: Record<ReminderKind, { label: string; icon: typeof Bell; chip: string; dot: string }> = {
  task: { label: 'Task', icon: ListTodo, chip: 'bg-sapphire-50 text-sapphire-700 ring-sapphire-200', dot: 'bg-sapphire-500' },
  meeting: { label: 'Meeting', icon: Users, chip: 'bg-violet-50 text-violet-700 ring-violet-200', dot: 'bg-violet-500' },
  delivery: { label: 'Delivery', icon: Truck, chip: 'bg-teal-50 text-teal-700 ring-teal-200', dot: 'bg-teal-500' },
  reminder: { label: 'Reminder', icon: Bell, chip: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500' },
}

const toReminder = (r: Row): Reminder => ({
  id: r.id, title: r.title, kind: r.kind, due_date: r.due_date, due_time: r.due_time ? String(r.due_time).slice(0, 5) : null, note: r.note ?? '', done_at: r.done_at, row_version: r.row_version,
})
const byTime = (a: Reminder, b: Reminder) => a.due_date.localeCompare(b.due_date) || (a.due_time ?? '99').localeCompare(b.due_time ?? '99') || a.title.localeCompare(b.title)

/* ------------------------------------------------------------------ the reminder store (one per signed-in user) */

/** When a timed reminder is due, as a moment in the user's own time zone. */
const dueAt = (r: Reminder) => (r.due_time ? new Date(`${r.due_date}T${r.due_time}:00`).getTime() : null)
// Which "It is time" pop-ups this user has already closed, kept on this computer.
const ackKey = (userId: string) => `ganga.reminder-alerts.${userId}`
const readAcks = (userId: string) => { try { return new Set<string>(JSON.parse(localStorage.getItem(ackKey(userId)) ?? '[]') as string[]) } catch { return new Set<string>() } }
const writeAcks = (userId: string, acks: Set<string>) => { try { localStorage.setItem(ackKey(userId), JSON.stringify([...acks].slice(-300))) } catch { /* storage full or blocked */ } }

function useReminderStore(userId: string) {
  const toast = useToast()
  const [items, setItems] = useState<Reminder[] | null>(null)
  const [error, setError] = useState<string>()
  const [acks, setAcks] = useState<Set<string>>(() => readAcks(userId))
  const load = useCallback(async () => {
    try { setItems((await list('personal_reminders', { user_id: userId }, 'due_date')).map(toReminder)); setError(undefined) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load your reminders.') }
  }, [userId])
  useEffect(() => {
    setItems(null)
    setAcks(readAcks(userId))
    void load()
    // Pick up reminders added on another tab or device every few minutes.
    const timer = window.setInterval(() => void load(), 5 * 60_000)
    return () => window.clearInterval(timer)
  }, [userId, load])

  const acknowledge = useCallback((ids: string[]) => {
    setAcks((cur) => { const next = new Set(cur); ids.forEach((id) => next.add(id)); writeAcks(userId, next); return next })
  }, [userId])

  const add = useCallback(async (values: Pick<Reminder, 'title' | 'kind' | 'due_date' | 'due_time' | 'note'>) => {
    const row = toReminder(await insert('personal_reminders', { ...values, title: values.title.trim(), note: values.note.trim(), due_time: values.due_time || null }))
    setItems((cur) => [...(cur ?? []), row])
    // A time already well past when it is added does not ring; the banner lists it instead.
    const at = dueAt(row)
    if (at !== null && at < Date.now() - 60_000) acknowledge([row.id])
    return row
  }, [acknowledge])

  /** Ticks an item done (or back to pending) straight away, and puts it back if the save fails. */
  const toggle = useCallback(async (item: Reminder) => {
    const done_at = item.done_at ? null : new Date().toISOString()
    setItems((cur) => cur?.map((r) => (r.id === item.id ? { ...r, done_at } : r)) ?? cur)
    try {
      const row = await update('personal_reminders', { id: item.id }, { done_at })
      setItems((cur) => cur?.map((r) => (r.id === item.id ? toReminder(row) : r)) ?? cur)
    } catch (e) {
      setItems((cur) => cur?.map((r) => (r.id === item.id ? item : r)) ?? cur)
      toast.error(e instanceof Error ? e.message : 'Could not save.')
    }
  }, [toast])

  const drop = useCallback(async (item: Reminder) => {
    await remove('personal_reminders', { id: item.id })
    setItems((cur) => cur?.filter((r) => r.id !== item.id) ?? cur)
  }, [])

  return { items, error, acks, add, toggle, drop, acknowledge }
}

type Reminders = ReturnType<typeof useReminderStore>
const RemindersContext = createContext<Reminders | null>(null)

/** Keeps the user's reminders for every page, and rings the "It is time" alert on whichever page is open. */
export function PersonalRemindersProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const store = useReminderStore(userId)
  return (
    <RemindersContext.Provider value={store}>
      {children}
      <ReminderAlert reminders={store} />
    </RemindersContext.Provider>
  )
}

/** The signed-in user's reminders and the changes to them. */
export function usePersonalReminders(): Reminders {
  const store = useContext(RemindersContext)
  if (!store) throw new Error('usePersonalReminders needs PersonalRemindersProvider.')
  return store
}

/* ------------------------------------------------------------------ alert tune */

let audio: AudioContext | null = null
function audioContext() {
  if (!audio) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    audio = new Ctor()
  }
  return audio
}
// Browsers only allow sound once the user has clicked or typed on the page; wake the sound up then.
if (typeof window !== 'undefined') {
  const wake = () => { void audioContext()?.resume().catch(() => undefined); window.removeEventListener('pointerdown', wake); window.removeEventListener('keydown', wake) }
  window.addEventListener('pointerdown', wake)
  window.addEventListener('keydown', wake)
}

/** A short, soft three-note chime, made in the browser (no sound file). */
export function playChime() {
  const ctx = audioContext()
  if (!ctx) return
  void ctx.resume().catch(() => undefined)
  const start = ctx.currentTime + 0.05
  ;[880, 1174.66, 1567.98, 1174.66].forEach((freq, i) => {
    const t = start + i * 0.16
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.22, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.8)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t)
    osc.stop(t + 0.85)
  })
}

/* ------------------------------------------------------------------ "It is time" alert */

/** Pops up over any page when a timed reminder for today is due, with a chime, until the user clicks OK. */
function ReminderAlert({ reminders }: { reminders: Reminders }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(timer) }, [])
  const today = ymd(new Date(now))
  const due = (reminders.items ?? [])
    .filter((r) => !r.done_at && r.due_date === today && !reminders.acks.has(r.id) && (dueAt(r) ?? Infinity) <= now)
    .sort(byTime)
  const ids = due.map((r) => r.id).join(',')
  const boxRef = useRef<HTMLDivElement>(null)

  // Ring when the alert appears (or another item joins it), and twice more while nobody answers.
  useEffect(() => {
    if (!ids) return
    playChime()
    boxRef.current?.querySelector<HTMLButtonElement>('[data-alert-ok]')?.focus()
    let rings = 1
    const timer = window.setInterval(() => { if (rings++ >= 3) window.clearInterval(timer); else playChime() }, 8_000)
    return () => window.clearInterval(timer)
  }, [ids])

  if (!due.length) return null
  const close = () => reminders.acknowledge(due.map((r) => r.id))
  const markDone = () => { due.forEach((r) => void reminders.toggle(r)); close() }
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-navy-950/45 p-4 backdrop-blur-sm">
      <div ref={boxRef} role="alertdialog" aria-modal="true" aria-labelledby="reminder-alert-title" className="w-full max-w-lg overflow-hidden rounded-2xl bg-surface shadow-panel ring-1 ring-silver-200">
        <div className="h-1.5 bg-linear-to-r from-amber-400 to-amber-500" />
        <div className="flex flex-col gap-5 p-6">
          <div className="flex items-center gap-4">
            <span className="grid h-14 w-14 shrink-0 -rotate-6 place-items-center rounded-2xl bg-amber-100 text-amber-700 shadow-sm ring-1 ring-amber-200">
              <BellRing className="h-7 w-7 animate-pulse" />
            </span>
            <div>
              <p className="text-xs font-bold tracking-[0.12em] text-amber-700 uppercase">Calendar reminder</p>
              <h2 id="reminder-alert-title" className="text-2xl font-extrabold tracking-tight text-navy-900">It is time{due.length > 1 ? ` · ${due.length} reminders` : ''}</h2>
            </div>
          </div>
          <ul className="flex max-h-[45vh] flex-col gap-2.5 overflow-y-auto">
            {due.map((r) => (
              <li key={r.id} className="rounded-xl bg-silver-50 px-4 py-3.5 ring-1 ring-silver-200">
                <p className="text-lg font-bold text-navy-900">{r.title}</p>
                <p className="mt-1.5 flex flex-wrap items-center gap-2.5 text-sm text-navy-800">
                  <KindChip kind={r.kind} />
                  <span className="inline-flex items-center gap-1.5"><CalendarClock className="h-4 w-4 text-silver-600" />{dayLabel(r.due_date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} · {timeLabel(r.due_time)}</span>
                </p>
                {r.note ? <p className="mt-1.5 text-sm whitespace-pre-wrap text-silver-700">{r.note}</p> : null}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-silver-600">Stays on screen until you click OK.</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={markDone}>Mark done</Button>
              <Button data-alert-ok icon={<Check className="h-4 w-4" />} onClick={close} className="min-w-28">OK</Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function KindChip({ kind }: { kind: ReminderKind }) {
  const k = KINDS[kind]
  const Icon = k.icon
  return <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1', k.chip)}><Icon className="h-3 w-3" />{k.label}</span>
}

function TickBox({ done, onClick, label }: { done: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={done} aria-label={label} onClick={onClick}
      className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-md ring-1 transition', done ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-white ring-silver-400 hover:ring-emerald-600')}>
      {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
    </button>
  )
}

/* ------------------------------------------------------------------ due-today banner */

/** Open items due today or earlier, shown at the top of the Dashboard each time it opens. */
export function DueBanner({ reminders, onOpenDay }: { reminders: Reminders; onOpenDay: (day: string) => void }) {
  const [hidden, setHidden] = useState(false)
  const today = ymd(new Date())
  const due = (reminders.items ?? []).filter((r) => !r.done_at && r.due_date <= today).sort(byTime)
  if (hidden || !due.length) return null
  const overdue = due.filter((r) => r.due_date < today).length
  const todayCount = due.length - overdue
  return (
    <section role="alert" className={cn('overflow-hidden rounded-xl ring-1 shadow-card', overdue ? 'bg-rose-50 ring-rose-200' : 'bg-amber-50 ring-amber-200')}>
      <div className="flex items-start gap-3 px-4 py-3">
        <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white', overdue ? 'bg-rose-600' : 'bg-amber-500')}>
          {overdue ? <AlertTriangle className="h-5 w-5" /> : <AlarmClock className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className={cn('text-[15px] font-bold', overdue ? 'text-rose-900' : 'text-amber-900')}>
            {[todayCount ? `${todayCount} item${todayCount === 1 ? '' : 's'} due today` : '', overdue ? `${overdue} overdue` : ''].filter(Boolean).join(' · ')}
          </h2>
          <p className="text-xs text-silver-700">From your personal calendar. Tick an item once it is done.</p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Hide for now" title="Hide for now" onClick={() => setHidden(true)} icon={<X className="h-4 w-4" />} />
      </div>
      <ul className="divide-y divide-black/5 border-t border-black/5 bg-white/60">
        {due.slice(0, 8).map((r) => {
          const late = daysBetween(r.due_date, today)
          return (
            <li key={r.id} className="flex items-center gap-3 px-4 py-2">
              <TickBox done={false} onClick={() => void reminders.toggle(r)} label={`Mark “${r.title}” done`} />
              <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-medium text-navy-900 hover:underline" onClick={() => onOpenDay(r.due_date)}>{r.title}</button>
              <KindChip kind={r.kind} />
              <span className={cn('w-28 shrink-0 text-right text-xs font-semibold', late ? 'text-rose-700' : 'text-amber-800')}>
                {late ? `Overdue · ${late} day${late === 1 ? '' : 's'}` : r.due_time ? `Today · ${timeLabel(r.due_time)}` : 'Today'}
              </span>
            </li>
          )
        })}
      </ul>
      {due.length > 8 ? <p className="border-t border-black/5 bg-white/60 px-4 py-1.5 text-xs text-silver-700">+ {due.length - 8} more — see the calendar below.</p> : null}
    </section>
  )
}

/** The close button of a tool opened from its card. */
function CloseTool({ onClose }: { onClose?: () => void }) {
  return onClose ? <Button variant="ghost" size="icon" aria-label="Close" title="Close" onClick={onClose} icon={<X className="h-4 w-4" />} /> : null
}

/* ------------------------------------------------------------------ calendar */

function DayList({ items, reminders, empty, showDate }: { items: Reminder[]; reminders: Reminders; empty: string; showDate?: boolean }) {
  const { run } = useAction()
  if (!items.length) return <p className="rounded-xl bg-silver-50 py-5 text-center text-sm text-silver-600 ring-1 ring-silver-200">{empty}</p>
  return (
    <ul className="divide-y divide-silver-200">
      {items.map((r) => (
        <li key={r.id} className="flex items-start gap-3 py-2.5">
          <span className="pt-0.5"><TickBox done={Boolean(r.done_at)} onClick={() => void reminders.toggle(r)} label={r.done_at ? `Mark “${r.title}” not done` : `Mark “${r.title}” done`} /></span>
          <span className="w-[4.5rem] shrink-0 pt-0.5 text-sm font-medium text-silver-700">
            {showDate ? dayLabel(r.due_date, { day: 'numeric', month: 'short' }) : r.due_time ? timeLabel(r.due_time) : 'All day'}
          </span>
          <span className="min-w-0 flex-1">
            <span className={cn('block truncate text-[15px] font-semibold', r.done_at ? 'text-silver-500 line-through' : 'text-navy-900')}>{r.title}</span>
            {r.note ? <span className="block truncate text-xs text-silver-600" title={r.note}>{r.note}</span> : null}
          </span>
          <KindChip kind={r.kind} />
          <Button variant="outline" size="icon" aria-label={`Delete “${r.title}”`} title="Delete this item" className="text-silver-600 hover:bg-rose-50 hover:text-rose-700"
            onClick={() => { if (window.confirm(`Delete “${r.title}”?`)) void run(() => reminders.drop(r), 'Deleted.') }} icon={<Trash2 className="h-4 w-4" />} />
        </li>
      ))}
    </ul>
  )
}

function Progress({ items }: { items: Reminder[] }) {
  const done = items.filter((r) => r.done_at).length
  const pct = items.length ? Math.round((done / items.length) * 100) : 0
  return (
    <div className="flex items-center gap-2.5">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-silver-200"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} /></div>
      <span className="shrink-0 text-xs font-semibold text-silver-700"><span className="text-emerald-700">{done} done</span> · <span className="text-amber-700">{items.length - done} pending</span></span>
    </div>
  )
}

/** Title, date, time, type and an optional note; the date starts on the chosen day. */
function AddReminder({ day, reminders, focusKey, onAdded }: { day: string; reminders: Reminders; focusKey: number; onAdded?: (day: string) => void }) {
  const { run, busy } = useAction()
  const blank = { title: '', due_date: day, kind: 'task' as ReminderKind, due_time: '', note: '' }
  const [draft, setDraft] = useState(blank)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const formRef = useRef<HTMLFormElement>(null)
  const focusTitle = () => formRef.current?.querySelector<HTMLInputElement>('input[name=title]')?.focus()
  useEffect(() => { if (focusKey) focusTitle() }, [focusKey])
  const set = (patch: Partial<typeof blank>) => { setDraft((d) => ({ ...d, ...patch })); setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in patch)))) }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const found: Record<string, string> = {}
    if (!draft.title.trim()) found.title = 'Enter a title.'
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.due_date)) found.due_date = 'Choose a date.'
    if (Object.keys(found).length) { setErrors(found); if (found.title) focusTitle(); return }
    const ok = await run(() => reminders.add({ ...draft, due_time: draft.due_time || null }), `Added for ${dayLabel(draft.due_date, { day: 'numeric', month: 'short' })}.`)
    if (ok) { onAdded?.(draft.due_date); setDraft({ ...blank, due_date: draft.due_date }); setErrors({}) }
  }
  return (
    <form ref={formRef} onSubmit={(e) => void submit(e)} className="flex flex-col gap-3 rounded-2xl bg-silver-50/70 p-4 ring-1 ring-silver-200" noValidate>
      <Field label="Title" htmlFor="rem-title" required error={errors.title}>
        <Input id="rem-title" name="title" value={draft.title} maxLength={200} invalid={Boolean(errors.title)} placeholder="e.g. Order #5 customer delivery" onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Date" htmlFor="rem-date" required error={errors.due_date}>
          <Input id="rem-date" type="date" value={draft.due_date} invalid={Boolean(errors.due_date)} onChange={(e) => set({ due_date: e.target.value })} />
        </Field>
        <Field label="Time" htmlFor="rem-time" hint="Optional — rings an alert">
          <Input id="rem-time" type="time" value={draft.due_time} onChange={(e) => set({ due_time: e.target.value })} />
        </Field>
        <Field label="Type" htmlFor="rem-kind">
          <Select id="rem-kind" value={draft.kind} onChange={(e) => set({ kind: e.target.value as ReminderKind })}>
            {(Object.keys(KINDS) as ReminderKind[]).map((k) => <option key={k} value={k}>{KINDS[k].label}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Note" htmlFor="rem-note">
        <Textarea id="rem-note" rows={2} maxLength={2000} value={draft.note} placeholder="Optional" onChange={(e) => set({ note: e.target.value })} />
      </Field>
      <Button type="submit" size="lg" loading={busy} icon={<Plus className="h-4 w-4" />} className="w-full">Add event</Button>
    </form>
  )
}

/** Monthly calendar: click a day to see its items and add new ones. */
export function ReminderCalendar({ reminders, selected, onSelect, focusKey, owner, className }: {
  reminders: Reminders; selected: string; onSelect: (day: string) => void; focusKey: number; owner?: string; className?: string
}) {
  const today = ymd(new Date())
  const [month, setMonth] = useState(() => { const d = parseDay(selected); return new Date(d.getFullYear(), d.getMonth(), 1) })
  // Follow the selected day when it is picked from outside (e.g. from the banner).
  useEffect(() => { const d = parseDay(selected); setMonth((m) => (m.getFullYear() === d.getFullYear() && m.getMonth() === d.getMonth() ? m : new Date(d.getFullYear(), d.getMonth(), 1))) }, [selected])

  const byDay = useMemo(() => {
    const map = new Map<string, Reminder[]>()
    for (const r of [...(reminders.items ?? [])].sort(byTime)) map.set(r.due_date, [...(map.get(r.due_date) ?? []), r])
    return map
  }, [reminders.items])

  const cells = useMemo(() => {
    const start = new Date(month)
    start.setDate(1 - ((month.getDay() + 6) % 7)) // back to Monday
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d })
  }, [month])
  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1))
  const dayItems = byDay.get(selected) ?? []

  return (
    <section className={cn('rounded-2xl bg-surface p-5 shadow-card ring-1 ring-silver-200 sm:p-6', className)}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-silver-600">Tasks, meetings and reminders{owner ? ` for ${owner}` : ''} · private to you</p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => { setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1)); onSelect(today) }}>Today</Button>
          <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => shift(-1)} icon={<ChevronLeft className="h-4 w-4" />} />
          <span className="w-36 text-center text-[15px] font-bold text-navy-900">{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</span>
          <Button variant="outline" size="icon" aria-label="Next month" onClick={() => shift(1)} icon={<ChevronRight className="h-4 w-4" />} />
        </div>
      </div>
      {reminders.error ? <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200">{reminders.error}</p> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {/* Month grid */}
        <div>
          <div className="grid grid-cols-7 gap-2 text-center text-xs font-semibold tracking-wide text-silver-500 uppercase">{WEEKDAYS.map((w) => <span key={w}>{w}</span>)}</div>
          <div className="mt-2 grid grid-cols-7 gap-2" role="grid" aria-label="Calendar">
            {cells.map((d) => {
              const key = ymd(d)
              const items = byDay.get(key) ?? []
              const pending = items.filter((r) => !r.done_at)
              const inMonth = d.getMonth() === month.getMonth()
              const isSel = key === selected
              const isToday = key === today
              const late = pending.length > 0 && key < today
              return (
                <button key={key} type="button" role="gridcell" aria-selected={isSel} onClick={() => onSelect(key)}
                  aria-label={`${dayLabel(key)}${items.length ? `, ${pending.length} pending, ${items.length - pending.length} done` : ''}`}
                  className={cn('flex h-14 flex-col items-center justify-center gap-1 rounded-xl text-base font-semibold ring-1 transition sm:h-[4.5rem]',
                    isSel ? 'bg-sapphire-600 text-white shadow-flat ring-sapphire-600'
                      : isToday ? 'bg-sapphire-50 text-sapphire-800 ring-2 ring-sapphire-300'
                        : inMonth ? 'bg-white text-navy-900 ring-silver-200 hover:ring-silver-400 hover:shadow-sm' : 'bg-silver-50/60 text-silver-400 ring-silver-100 hover:ring-silver-300')}>
                  <span>{d.getDate()}</span>
                  <span className="flex h-2 items-center gap-0.5">
                    {pending.slice(0, 3).map((r) => <span key={r.id} className={cn('h-1.5 w-1.5 rounded-full', isSel ? 'bg-white' : late ? 'bg-rose-500' : KINDS[r.kind].dot)} />)}
                    {items.length && !pending.length ? <Check className={cn('h-3 w-3', isSel ? 'text-white' : 'text-emerald-600')} strokeWidth={3} /> : null}
                    {pending.length > 3 ? <span className={cn('text-[9px] leading-none', isSel ? 'text-white' : 'text-silver-600')}>+{pending.length - 3}</span> : null}
                  </span>
                </button>
              )
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-silver-600">
            {(Object.keys(KINDS) as ReminderKind[]).map((k) => <span key={k} className="flex items-center gap-1.5"><span className={cn('h-2 w-2 rounded-full', KINDS[k].dot)} />{KINDS[k].label}</span>)}
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-500" />Overdue</span>
          </div>
        </div>

        {/* Selected day */}
        <div className="flex min-w-0 flex-col gap-4">
          <div>
            <h3 className="text-xl font-bold text-navy-900">{dayLabel(selected, { day: 'numeric', month: 'short', year: 'numeric' })}{selected === today ? ' · Today' : ` · ${dayLabel(selected, { weekday: 'long' })}`}</h3>
            {dayItems.length ? <div className="mt-2"><Progress items={dayItems} /></div> : null}
          </div>
          {reminders.items ? <DayList items={dayItems} reminders={reminders} empty="Nothing planned for this day." /> : <p className="text-sm text-silver-600">Loading…</p>}
          <AddReminder key={selected} day={selected} reminders={reminders} focusKey={focusKey} onAdded={(d) => { if (d !== selected) onSelect(d) }} />
        </div>
      </div>
    </section>
  )
}

/** Today's items with a done / pending count, kept in view whatever day the calendar shows. */
export function TodayCard({ reminders, onOpen, onClose }: { reminders: Reminders; onOpen: () => void; onClose?: () => void }) {
  const today = ymd(new Date())
  const items = (reminders.items ?? []).filter((r) => r.due_date === today).sort(byTime)
  return (
    <Panel title={<span className="flex items-center gap-2"><ListTodo className="h-4 w-4 text-sapphire-700" />Today’s tasks</span>}
      action={<span className="flex items-center gap-2"><button type="button" className="text-xs font-semibold text-sapphire-700 hover:underline" onClick={onOpen}>+ Add</button><CloseTool onClose={onClose} /></span>}>
      {items.length ? <div className="mb-2.5"><Progress items={items} /></div> : null}
      {reminders.items ? <DayList items={items} reminders={reminders} empty="Nothing for today. Click a date in the calendar to add one." /> : <p className="text-sm text-silver-600">Loading…</p>}
    </Panel>
  )
}

/* ------------------------------------------------------------------ personal note */

/** The user's own note: loaded once, shared by the card preview and the editor. */
export function usePersonalNote(userId: string) {
  const toast = useToast()
  const [saved, setSaved] = useState<Row | null | undefined>(undefined) // undefined = loading, null = none yet
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    list('personal_notes', { user_id: userId })
      .then((rows) => current && setSaved(rows[0] ?? null))
      .catch((e: unknown) => current && setError(e instanceof Error ? e.message : 'Could not load your note.'))
    return () => { current = false }
  }, [userId])
  const save = useCallback(async (body: string) => {
    setBusy(true)
    try {
      const row = saved ? await update('personal_notes', { user_id: userId }, { body }, saved.row_version) : await insert('personal_notes', { body })
      setSaved(row)
      toast.success('Note saved.')
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the note.')
      return false
    } finally {
      setBusy(false)
    }
  }, [saved, userId, toast])
  return { saved, body: (saved?.body as string | undefined) ?? '', error, busy, save, loading: saved === undefined && !error }
}

type PersonalNote = ReturnType<typeof usePersonalNote>

/** A highlighted note only its writer can see, kept until they change it. */
export function PersonalNoteCard({ note, onClose }: { note: PersonalNote; onClose?: () => void }) {
  const [text, setText] = useState(note.body)
  // Pick up the stored text once it arrives.
  useEffect(() => { if (!note.loading) setText(note.body) }, [note.loading]) // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = !note.loading && text !== note.body
  const save = () => { if (dirty && !note.busy) void note.save(text) }

  let status: ReactNode = null
  if (note.error) status = <span className="text-rose-700">{note.error}</span>
  else if (note.loading) status = 'Loading…'
  else if (dirty) status = <span className="font-semibold text-amber-800">Unsaved changes</span>
  else if (note.saved) status = `Saved ${formatWhen(note.saved.updated_at)}`
  else status = 'Only you can see this note.'

  return (
    <section className="flex flex-col overflow-hidden rounded-xl bg-amber-50 shadow-card ring-2 ring-amber-300">
      <header className="flex items-center gap-2 border-b border-amber-200 bg-amber-100/80 px-4 py-2.5">
        <Pin className="h-4 w-4 rotate-45 text-amber-700" />
        <h2 className="text-[15px] font-bold text-amber-950">Personal note</h2>
        <span className="ml-auto rounded-md bg-white/70 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">High priority · private</span>
        <CloseTool onClose={onClose} />
      </header>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <Textarea aria-label="Personal note" rows={14} maxLength={5000} value={text} disabled={note.loading || Boolean(note.error)} autoFocus
          placeholder="Write what you must not forget — it shows on the Dashboard every time you open it."
          className="flex-1 resize-y border-amber-200 bg-white/80 text-[15px] leading-relaxed text-navy-900"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); save() } }} />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-silver-700">{status}</span>
          <div className="flex items-center gap-1.5">
            {dirty ? <Button size="sm" variant="ghost" onClick={() => setText(note.body)}>Discard</Button> : null}
            <Button size="sm" icon={<Save className="h-4 w-4" />} loading={note.busy} disabled={!dirty} onClick={save} title="Save (Ctrl/⌘ + Enter)">Save note</Button>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ dashboard cards */

const TILE = {
  teal: { icon: 'bg-teal-50 text-teal-700', glow: 'from-teal-50', ring: 'ring-teal-400' },
  emerald: { icon: 'bg-emerald-50 text-emerald-700', glow: 'from-emerald-50', ring: 'ring-emerald-400' },
  rose: { icon: 'bg-rose-50 text-rose-700', glow: 'from-rose-50', ring: 'ring-rose-400' },
  amber: { icon: 'bg-amber-100 text-amber-700', glow: 'from-amber-50', ring: 'ring-amber-400' },
}

/** A dashboard card in the "tap to open" style: icon, big figure, title, one line under it. */
function ToolTile({ tone, icon, value, unit, title, sub, active, highlight, onClick }: {
  tone: keyof typeof TILE; icon: ReactNode; value: ReactNode; unit?: string; title: string; sub: ReactNode; active?: boolean; highlight?: boolean; onClick: () => void
}) {
  const t = TILE[tone]
  return (
    <button type="button" onClick={onClick}
      className={cn('group relative flex min-h-[176px] flex-col items-start overflow-hidden rounded-2xl bg-surface p-5 text-left shadow-card ring-1 transition hover:-translate-y-0.5 hover:shadow-lift',
        active ? `ring-2 ${t.ring}` : highlight ? 'ring-amber-200' : 'ring-silver-200')}>
      <span aria-hidden="true" className={cn('pointer-events-none absolute inset-0 bg-linear-to-bl via-transparent to-transparent', t.glow, highlight ? 'opacity-100' : 'opacity-70')} />
      <span className={cn('relative grid h-11 w-11 place-items-center rounded-xl', t.icon)}>{icon}</span>
      <span className="relative mt-4 flex items-baseline gap-1.5">
        <span className="text-[32px] leading-none font-extrabold tracking-tight text-navy-900">{value}</span>
        {unit ? <span className="text-base font-semibold text-silver-500">{unit}</span> : null}
      </span>
      <span className="relative mt-2 text-[15px] font-semibold text-navy-900">{title}</span>
      <span className="relative mt-0.5 line-clamp-2 text-xs text-silver-600">{sub}</span>
    </button>
  )
}

/** Where each personal tool lives. */
export const MY_PAGES = { calendar: '/my/calendar', today: '/my/today', note: '/my/note' }
export const calendarDay = (day: string) => `${MY_PAGES.calendar}?day=${day}`

/** The row of personal cards on the Dashboard; each opens its own page. */
export function PersonalTools({ reminders, note }: { reminders: Reminders; note: PersonalNote }) {
  const navigate = useNavigate()
  const today = ymd(new Date())
  const all = reminders.items ?? []
  const todays = all.filter((r) => r.due_date === today)
  const todayDone = todays.filter((r) => r.done_at).length
  const monthCount = all.filter((r) => r.due_date.startsWith(today.slice(0, 7))).length
  const overdue = all.filter((r) => !r.done_at && r.due_date < today).sort(byTime)
  const week = ymd(new Date(Date.now() + 7 * 86_400_000))
  const upcoming = all.filter((r) => !r.done_at && r.due_date > today && r.due_date <= week).length
  const preview = note.body.trim()
  const loading = !reminders.items

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <ToolTile tone="teal" icon={<CalendarDays className="h-5 w-5" />} value={loading ? '–' : monthCount} unit={monthCount === 1 ? 'event' : 'events'} title="Calendar"
        sub={`This month · ${upcoming} in the next 7 days · tap to open`} onClick={() => navigate(MY_PAGES.calendar)} />
      <ToolTile tone="emerald" icon={<ListChecks className="h-5 w-5" />} value={loading ? '–' : `${todayDone}/${todays.length}`} unit="done" title="Today’s tasks"
        sub={todays.length ? `${todays.length - todayDone} pending · tap to open` : 'Nothing for today · tap to add'} onClick={() => navigate(MY_PAGES.today)} />
      <ToolTile tone="rose" icon={<AlertTriangle className="h-5 w-5" />} value={loading ? '–' : overdue.length} unit="overdue" title="Overdue reminders"
        sub={overdue.length ? `Oldest: ${overdue[0].title} · tap to open` : 'All caught up · tap to open'}
        onClick={() => navigate(overdue.length ? calendarDay(overdue[0].due_date) : MY_PAGES.calendar)} />
      <ToolTile tone="amber" highlight icon={<NotebookPen className="h-5 w-5" />} value={<span className="text-[26px]">Personal note</span>} title={note.saved ? `Saved ${formatWhen(note.saved.updated_at)}` : 'Private to you'}
        sub={note.loading ? 'Loading…' : preview ? <span className="text-navy-800">“{preview}”</span> : 'Nothing written yet · tap to write'} onClick={() => navigate(MY_PAGES.note)} />
    </div>
  )
}

/* ------------------------------------------------------------------ own pages */

/** Page title with the Back button on the right and a line under it. */
function MyPageHeader({ title, icon, intro }: { title: string; icon: ReactNode; intro: string }) {
  const navigate = useNavigate()
  return (
    <div className="flex flex-col gap-1.5">
      <PageHeader title={title} eyebrow="Main Menu · Dashboard" icon={icon}
        actions={<Button variant="outline" icon={<ArrowLeft className="h-4 w-4" />} onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}>Back</Button>} />
      <p className="text-sm text-silver-600">{intro}</p>
    </div>
  )
}

/** Main Menu → Dashboard → Calendar card. `?day=YYYY-MM-DD` opens a given day. */
export function MyCalendarPage() {
  const { name } = useSession()
  const reminders = usePersonalReminders()
  const [params, setParams] = useSearchParams()
  const asked = params.get('day')
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : ymd(new Date())
  const [focusKey, setFocusKey] = useState(0)
  return (
    <>
      <MyPageHeader title="Calendar" icon={<CalendarDays className="h-5 w-5" />} intro="Your tasks, meetings and delivery reminders. Click a day to see it or add an event. Give a time to get an alert with a sound." />
      <DueBanner reminders={reminders} onOpenDay={(d) => setParams({ day: d }, { replace: true })} />
      <ReminderCalendar reminders={reminders} selected={day} focusKey={focusKey} owner={name.split(' ')[0]}
        onSelect={(d) => { setParams({ day: d }, { replace: true }); setFocusKey((n) => n + 1) }} />
    </>
  )
}

/** Main Menu → Dashboard → Today's tasks card. */
export function MyTodayPage() {
  const navigate = useNavigate()
  const reminders = usePersonalReminders()
  const today = ymd(new Date())
  const overdue = (reminders.items ?? []).filter((r) => !r.done_at && r.due_date < today).sort(byTime)
  return (
    <>
      <MyPageHeader title="Today’s tasks" icon={<ListChecks className="h-5 w-5" />} intro={`${dayLabel(today)} · tick items off as you finish them.`} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <TodayCard reminders={reminders} onOpen={() => document.querySelector<HTMLInputElement>('#add-today input[name=title]')?.focus()} />
          {overdue.length ? (
            <Panel title={<span className="flex items-center gap-2 text-rose-800"><AlertTriangle className="h-4 w-4" />Still open from earlier days</span>}
              action={<button type="button" className="text-xs font-semibold text-sapphire-700 hover:underline" onClick={() => navigate(calendarDay(overdue[0].due_date))}>Open in calendar</button>}>
              <DayList items={overdue} reminders={reminders} empty="" showDate />
            </Panel>
          ) : null}
        </div>
        <div id="add-today"><AddReminder day={today} reminders={reminders} focusKey={0} /></div>
      </div>
    </>
  )
}

/** Main Menu → Dashboard → Personal note card. */
export function MyNotePage() {
  const { userId } = useSession()
  const note = usePersonalNote(userId)
  return (
    <>
      <MyPageHeader title="Personal note" icon={<NotebookPen className="h-5 w-5" />} intro="Only you can see this note. It shows on your Dashboard card every time you open it." />
      {note.loading ? <p className="text-sm text-silver-600">Loading…</p> : <PersonalNoteCard note={note} />}
    </>
  )
}
