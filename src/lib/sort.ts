/**
 * Column sorting for tables: a header click goes Ascending → Descending → back to the table's own order.
 * Empty values always sit at the bottom, whichever way the column is sorted.
 */
import { isValidElement, useCallback, useMemo, useState, type ReactNode } from 'react'

export type SortDir = 'asc' | 'desc'
export interface SortState { key: string; dir: SortDir }
export type SortValue = string | number | boolean | null | undefined

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NUMBER = /^-?[\d,]*\.?\d+$/

/** Whether a stored value can be sorted on as it is (ids are not; their names are). */
export const sortable = (v: unknown): v is SortValue => v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && !UUID.test(v))

/** The plain text inside a rendered cell, so a cell drawn with tags still sorts by what it says. */
export function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children)
  return ''
}

const blank = (v: SortValue) => v === null || v === undefined || v === '' || v === '—'
const asNumber = (v: SortValue) => (typeof v === 'number' ? v : typeof v === 'string' && NUMBER.test(v.trim()) ? Number(v.replace(/,/g, '')) : NaN)

/** Compares two cell values: numbers as numbers, text A–Z with numbers inside read as numbers (EMP-2 before EMP-10). */
export function compareValues(a: SortValue, b: SortValue, dir: SortDir): number {
  if (blank(a) || blank(b)) return blank(a) === blank(b) ? 0 : blank(a) ? 1 : -1
  const na = asNumber(a)
  const nb = asNumber(b)
  const base = !Number.isNaN(na) && !Number.isNaN(nb)
    ? na - nb
    : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
  return dir === 'asc' ? base : -base
}

/** Sorts a copy of the rows; rows that compare equal keep their order. */
export function sortRows<T>(rows: T[], value: (row: T) => SortValue, dir: SortDir): T[] {
  return rows.map((row, i) => ({ row, i, v: value(row) })).sort((x, y) => compareValues(x.v, y.v, dir) || x.i - y.i).map((x) => x.row)
}

/**
 * Sorts rows that form a tree (each may name a `parent_id`), keeping children right under their parent:
 * parents are sorted among themselves, and each parent's children among themselves.
 */
export function sortTree<T extends { id: string; parent_id?: string | null }>(rows: T[], value: (row: T) => SortValue, dir: SortDir): T[] {
  const ids = new Set(rows.map((r) => r.id))
  const kids = new Map<string | null, T[]>()
  for (const r of rows) {
    const parent = r.parent_id && ids.has(r.parent_id) ? r.parent_id : null
    kids.set(parent, [...(kids.get(parent) ?? []), r])
  }
  const out: T[] = []
  const walk = (parent: string | null) => { for (const r of sortRows(kids.get(parent) ?? [], value, dir)) { out.push(r); walk(r.id) } }
  walk(null)
  return out
}

/** The sort of one table: which column, which way, and the 3-click cycle. */
export function useSort(onChange?: () => void) {
  const [sort, setSort] = useState<SortState | null>(null)
  const cycle = useCallback((key: string) => {
    setSort((cur) => (!cur || cur.key !== key ? { key, dir: 'asc' } : cur.dir === 'asc' ? { key, dir: 'desc' } : null))
    onChange?.()
  }, [onChange])
  return useMemo(() => ({ sort, cycle, reset: () => setSort(null) }), [sort, cycle])
}

/**
 * Sorting for a page that draws its own table: give the rows and, per column key, what it sorts by.
 * With `tree`, rows keep their children (by `parent_id`) right under them.
 */
export function useSortedRows<T>(rows: T[], values: Record<string, (row: T) => SortValue>, opts: { tree?: boolean; onChange?: () => void } = {}) {
  const { sort, cycle } = useSort(opts.onChange)
  const sorted = useMemo(() => {
    const value = sort ? values[sort.key] : undefined
    if (!sort || !value) return rows
    return opts.tree
      ? (sortTree(rows as unknown as Array<{ id: string; parent_id?: string | null }>, value as unknown as (r: { id: string }) => SortValue, sort.dir) as unknown as T[])
      : sortRows(rows, value, sort.dir)
  }, [rows, sort, values, opts.tree])
  return { rows: sorted, sort, cycle }
}
