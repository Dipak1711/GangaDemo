/**
 * Main Menu → Dashboard → Personal notes: a small notes app (list on the left, the note on the right),
 * private to the signed-in user. Notes save themselves as you type.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CheckSquare, List, ListChecks, NotebookPen, Pin, PinOff, Search, SquarePen, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { insert, list, remove, update, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { useToast } from '@/store/ToastContext'
import { cn } from '@/lib/utils'
import { MyPageHeader } from '@/erp/personal'

/* ------------------------------------------------------------------ data */

export interface NotePage { id: string; body: string; pinned: boolean; created_at: string; updated_at: string }
const toNote = (r: Row): NotePage => ({ id: r.id, body: r.body ?? '', pinned: Boolean(r.pinned), created_at: r.created_at, updated_at: r.updated_at })
/** Pinned first, then the most recently changed. */
const byRecent = (a: NotePage, b: NotePage) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at)

/** The signed-in user's notes and the changes to them. */
export function usePersonalNotes(userId: string) {
  const toast = useToast()
  const [items, setItems] = useState<NotePage[] | null>(null)
  const [error, setError] = useState<string>()
  useEffect(() => {
    let current = true
    list('personal_note_pages', { user_id: userId }, '-updated_at')
      .then((rows) => current && setItems(rows.map(toNote)))
      .catch((e: unknown) => current && setError(e instanceof Error ? e.message : 'Could not load your notes.'))
    return () => { current = false }
  }, [userId])

  const replace = (row: NotePage) => setItems((cur) => cur?.map((n) => (n.id === row.id ? row : n)) ?? cur)
  const create = useCallback(async () => {
    const row = toNote(await insert('personal_note_pages', { body: '' }))
    setItems((cur) => [row, ...(cur ?? [])])
    return row
  }, [])
  const save = useCallback(async (id: string, body: string) => { replace(toNote(await update('personal_note_pages', { id }, { body }))) }, [])
  const setPinned = useCallback(async (id: string, pinned: boolean) => {
    try { replace(toNote(await update('personal_note_pages', { id }, { pinned }))) } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.') }
  }, [toast])
  const drop = useCallback(async (id: string) => {
    await remove('personal_note_pages', { id })
    setItems((cur) => cur?.filter((n) => n.id !== id) ?? cur)
  }, [])

  const sorted = useMemo(() => (items ? [...items].sort(byRecent) : null), [items])
  return { items: sorted, error, create, save, setPinned, drop }
}

export type PersonalNotes = ReturnType<typeof usePersonalNotes>

/* ------------------------------------------------------------------ text helpers */

const BULLET = '• '
const TODO = '☐ '
const DONE = '☑ '
const PREFIXES = [BULLET, TODO, DONE]
const stripPrefix = (line: string) => PREFIXES.reduce((l, p) => (l.startsWith(p) ? l.slice(p.length) : l), line)

/** The note's first line, as its title in the list. */
export const noteTitle = (body: string) => stripPrefix(body.split('\n').find((l) => l.trim()) ?? '').trim() || 'New note'
/** The first line after the title, as the grey preview in the list. */
const notePreview = (body: string) => {
  const lines = body.split('\n').filter((l) => l.trim())
  return lines.length > 1 ? stripPrefix(lines[1]).trim() : 'No additional text'
}

const pad = (n: number) => String(n).padStart(2, '0')
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
/** Short date for the list: time today, weekday this week, otherwise dd/mm/yy. */
const listDate = (iso: string) => {
  const d = new Date(iso)
  const now = new Date()
  if (sameDay(d, now)) return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
  const days = Math.floor((now.setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days === 1) return 'Yesterday'
  if (days < 7) return d.toLocaleDateString('en-IN', { weekday: 'long' })
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`
}
/** "8 December 2026 at 4:53 PM", shown above the note. */
const stamp = (iso: string) => {
  const d = new Date(iso)
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })} at ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`
}
/** Which heading a note sits under in the list. */
const groupOf = (n: NotePage) => {
  if (n.pinned) return 'Pinned'
  const d = new Date(n.updated_at)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const days = Math.floor((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return 'Previous 7 Days'
  if (days < 30) return 'Previous 30 Days'
  if (d.getFullYear() === today.getFullYear()) return d.toLocaleDateString('en-IN', { month: 'long' })
  return String(d.getFullYear())
}

/** Changes every line the selection touches, and keeps those lines selected. */
function editLines(el: HTMLTextAreaElement, change: (lines: string[]) => string[]) {
  const text = el.value
  const from = text.lastIndexOf('\n', el.selectionStart - 1) + 1
  const endAt = text.indexOf('\n', el.selectionEnd)
  const to = endAt === -1 ? text.length : endAt
  const changed = change(text.slice(from, to).split('\n')).join('\n')
  return { text: text.slice(0, from) + changed + text.slice(to), start: from, end: from + changed.length }
}
const toggleBullets = (lines: string[]) => (lines.every((l) => l.startsWith(BULLET)) ? lines.map((l) => l.slice(BULLET.length)) : lines.map((l) => BULLET + stripPrefix(l)))
const toggleChecklist = (lines: string[]) => (lines.every((l) => l.startsWith(TODO) || l.startsWith(DONE)) ? lines.map(stripPrefix) : lines.map((l) => TODO + stripPrefix(l)))
const toggleTicks = (lines: string[]) => lines.map((l) => (l.startsWith(TODO) ? DONE + l.slice(TODO.length) : l.startsWith(DONE) ? TODO + l.slice(DONE.length) : l))

/* ------------------------------------------------------------------ editor */

// Notes whose editor is on screen. React may close and reopen an editor straight away (in development it
// does so on purpose), so an empty note is only thrown away once its editor has stayed closed.
const openEditors = new Map<string, number>()

function NoteEditor({ note, notes, onDeleted }: { note: NotePage; notes: PersonalNotes; onDeleted: () => void }) {
  const toast = useToast()
  const [text, setText] = useState(note.body)
  const [status, setStatus] = useState<'saved' | 'saving' | 'unsaved' | 'error'>('saved')
  const area = useRef<HTMLTextAreaElement>(null)
  const latest = useRef(note.body)
  const stored = useRef(note.body)
  const timer = useRef<number | undefined>(undefined)
  const deleted = useRef(false)

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current)
    if (deleted.current || latest.current === stored.current) return
    const body = latest.current
    setStatus('saving')
    try { await notes.save(note.id, body); stored.current = body; setStatus(latest.current === body ? 'saved' : 'unsaved') }
    catch { setStatus('error') }
  }, [notes, note.id])

  // Leaving the note: keep what was typed, and throw away a note left empty (as a notes app does).
  useEffect(() => {
    openEditors.set(note.id, (openEditors.get(note.id) ?? 0) + 1)
    return () => {
      const left = (openEditors.get(note.id) ?? 1) - 1
      if (left > 0) openEditors.set(note.id, left)
      else openEditors.delete(note.id)
      window.clearTimeout(timer.current)
      if (deleted.current) return
      if (latest.current !== stored.current && latest.current.trim()) {
        const body = latest.current
        stored.current = body
        void notes.save(note.id, body).catch(() => undefined)
      }
      if (!latest.current.trim()) {
        window.setTimeout(() => { if (!openEditors.has(note.id)) void notes.drop(note.id).catch(() => undefined) }, 400)
      }
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Keep typing safe if the tab is closed.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (latest.current !== stored.current) { void flush(); e.preventDefault() } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [flush])

  const change = (value: string, select?: [number, number]) => {
    setText(value)
    latest.current = value
    setStatus('unsaved')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush(), 700)
    if (select) requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(select[0], select[1]) })
  }
  const format = (how: (lines: string[]) => string[]) => {
    if (!area.current) return
    const next = editLines(area.current, how)
    change(next.text, [next.start, next.end])
  }
  // Enter carries a bullet or checkbox on to the next line; Enter on an empty one ends the list.
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
    const el = e.currentTarget
    const from = el.value.lastIndexOf('\n', el.selectionStart - 1) + 1
    const line = el.value.slice(from, el.selectionStart)
    const prefix = PREFIXES.find((p) => line.startsWith(p))
    if (!prefix) return
    e.preventDefault()
    if (line === prefix) { change(el.value.slice(0, from) + el.value.slice(el.selectionStart), [from, from]); return }
    const carry = prefix === DONE ? TODO : prefix
    const at = el.selectionStart
    change(`${el.value.slice(0, at)}\n${carry}${el.value.slice(el.selectionEnd)}`, [at + 1 + carry.length, at + 1 + carry.length])
  }
  const del = async () => {
    if (text.trim() && !window.confirm(`Delete “${noteTitle(text)}”?`)) return
    deleted.current = true
    window.clearTimeout(timer.current)
    try { await notes.drop(note.id); toast.success('Note deleted.'); onDeleted() }
    catch (e) { deleted.current = false; toast.error(e instanceof Error ? e.message : 'Could not delete.') }
  }

  const tool = (label: string, icon: ReactNode, onClick: () => void, active = false) => (
    <button type="button" title={label} aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      className={cn('grid h-9 w-9 place-items-center rounded-lg transition', active ? 'bg-amber-100 text-amber-800' : 'text-silver-700 hover:bg-silver-100 hover:text-navy-900')}>{icon}</button>
  )
  const statusText = { saved: 'Saved', saving: 'Saving…', unsaved: 'Editing…', error: 'Not saved — check your connection' }[status]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-silver-200 px-3 py-2">
        {tool('Bulleted list', <List className="h-[18px] w-[18px]" />, () => format(toggleBullets))}
        {tool('Checklist', <ListChecks className="h-[18px] w-[18px]" />, () => format(toggleChecklist))}
        {tool('Tick / untick checklist item', <CheckSquare className="h-[18px] w-[18px]" />, () => format(toggleTicks))}
        <span className={cn('ml-auto text-xs', status === 'error' ? 'font-semibold text-rose-700' : 'text-silver-500')} aria-live="polite">{statusText}</span>
        <span className="mx-1 h-5 w-px bg-silver-200" />
        {tool(note.pinned ? 'Unpin note' : 'Pin note', note.pinned ? <PinOff className="h-[18px] w-[18px]" /> : <Pin className="h-[18px] w-[18px]" />, () => void notes.setPinned(note.id, !note.pinned), note.pinned)}
        <button type="button" title="Delete note" aria-label="Delete note" onClick={() => void del()} className="grid h-9 w-9 place-items-center rounded-lg text-rose-600 transition hover:bg-rose-50 hover:text-rose-700"><Trash2 className="h-[18px] w-[18px]" /></button>
      </div>
      <p className="pt-4 pb-1 text-center text-xs font-medium text-silver-500">{stamp(note.updated_at)}</p>
      <textarea ref={area} value={text} autoFocus={!note.body} spellCheck aria-label="Note"
        onChange={(e) => change(e.target.value)} onBlur={() => void flush()} onKeyDown={onKeyDown}
        placeholder="Start writing… The first line becomes the title."
        className="min-h-0 w-full flex-1 resize-none border-0 bg-transparent px-6 pt-2 pb-8 text-[15px] leading-7 text-navy-900 outline-none placeholder:text-silver-400 sm:px-10" />
    </div>
  )
}

/* ------------------------------------------------------------------ page */

/** Main Menu → Dashboard → Personal notes card. `?id=` opens a given note. */
export function MyNotePage() {
  const { userId } = useSession()
  const toast = useToast()
  const notes = usePersonalNotes(userId)
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const all = notes.items ?? []
  const shown = query.trim() ? all.filter((n) => n.body.toLowerCase().includes(query.trim().toLowerCase())) : all
  // The note named in the address, or the first one when that note no longer exists.
  const selected = all.find((n) => n.id === params.get('id')) ?? all[0]
  const open = (id?: string) => setParams(id ? { id } : {}, { replace: true })

  const groups = useMemo(() => {
    const out: Array<{ title: string; items: NotePage[] }> = []
    for (const n of shown) {
      const g = groupOf(n)
      if (out[out.length - 1]?.title !== g) out.push({ title: g, items: [] })
      out[out.length - 1].items.push(n)
    }
    return out
  }, [shown])

  const newNote = async () => {
    if (creating) return
    setCreating(true)
    try { setQuery(''); open((await notes.create()).id) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not create a note.') }
    finally { setCreating(false) }
  }

  return (
    <>
      <MyPageHeader title="Personal notes" icon={<NotebookPen className="h-5 w-5" />} intro="Only you can see your notes. They save as you type; the first line is the title." />
      {notes.error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200">{notes.error}</p> : null}
      <div className="grid h-[calc(100dvh-14rem)] min-h-[540px] grid-cols-1 overflow-hidden rounded-2xl bg-surface shadow-card ring-1 ring-silver-200 md:grid-cols-[320px_minmax(0,1fr)]">
        {/* Notes list */}
        <aside className="flex max-h-72 min-h-0 flex-col border-b border-silver-200 bg-silver-50/80 md:max-h-none md:border-r md:border-b-0">
          <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
            <div>
              <h2 className="text-[15px] font-bold text-navy-900">All notes</h2>
              <p className="text-xs text-silver-600">{all.length} note{all.length === 1 ? '' : 's'}</p>
            </div>
            <Button variant="outline" size="icon" aria-label="New note" title="New note" loading={creating} onClick={() => void newNote()} icon={<SquarePen className="h-4 w-4" />} />
          </div>
          <label className="mx-4 mb-2 flex items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-silver-200 focus-within:ring-sapphire-300">
            <Search className="h-4 w-4 text-silver-500" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes" aria-label="Search notes" className="w-full bg-transparent text-sm text-navy-900 outline-none placeholder:text-silver-400" />
          </label>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {!notes.items ? <p className="px-3 py-4 text-sm text-silver-600">Loading…</p>
              : !shown.length ? <p className="px-3 py-6 text-center text-sm text-silver-600">{query ? 'No notes match your search.' : 'No notes yet.'}</p>
                : groups.map((g) => (
                  <section key={g.title} className="mt-2">
                    <h3 className="px-3 pt-2 pb-1 text-xs font-bold tracking-wide text-silver-600">{g.title}</h3>
                    <ul className="flex flex-col gap-0.5">
                      {g.items.map((n) => {
                        const on = n.id === selected?.id
                        return (
                          <li key={n.id}>
                            <button type="button" onClick={() => open(n.id)} aria-current={on || undefined}
                              className={cn('w-full rounded-lg px-3 py-2.5 text-left transition', on ? 'bg-amber-100 ring-1 ring-amber-300' : 'hover:bg-silver-100')}>
                              <span className="flex items-center gap-1.5">
                                {n.pinned ? <Pin className="h-3 w-3 shrink-0 text-amber-600" /> : null}
                                <span className="truncate text-sm font-bold text-navy-900">{noteTitle(n.body)}</span>
                              </span>
                              <span className="mt-0.5 flex gap-2 text-xs">
                                <span className="shrink-0 font-medium text-navy-700">{listDate(n.updated_at)}</span>
                                <span className="truncate text-silver-600">{notePreview(n.body)}</span>
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                ))}
          </div>
        </aside>

        {/* The open note */}
        <main className="flex min-h-0 flex-col">
          {selected ? (
            <NoteEditor key={selected.id} note={selected} notes={notes} onDeleted={() => open(all.find((n) => n.id !== selected.id)?.id)} />
          ) : notes.items ? (
            <div className="m-auto flex flex-col items-center gap-3 p-8 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-amber-100 text-amber-700"><NotebookPen className="h-7 w-7" /></span>
              <p className="text-sm text-silver-600">{all.length ? 'Choose a note on the left.' : 'Write your first note.'}</p>
              <Button icon={<SquarePen className="h-4 w-4" />} loading={creating} onClick={() => void newNote()}>New note</Button>
            </div>
          ) : null}
        </main>
      </div>
    </>
  )
}
