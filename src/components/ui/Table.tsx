import type { ReactNode, ThHTMLAttributes, TdHTMLAttributes } from 'react'
import { ArrowDown, ArrowUp, ChevronsUpDown, Inbox } from 'lucide-react'
import { useSortedRows, type SortState, type SortValue } from '@/lib/sort'
import { cn } from '@/lib/utils'

export function TableShell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-xl bg-surface shadow-card', className)}>
      <div className="overflow-x-auto">{children}</div>
    </div>
  )
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return <table className={cn('w-full min-w-[720px] border-collapse text-sm', className)}>{children}</table>
}

export function THead({ children }: { children: ReactNode }) {
  return (
    <thead className="border-b border-silver-200 bg-silver-50 text-left">
      {children}
    </thead>
  )
}

export function TBody({ children }: { children: ReactNode }) {
  return <tbody className="divide-y divide-silver-200">{children}</tbody>
}

export function TR({
  children,
  className,
  onClick,
  selected = false,
}: {
  children: ReactNode
  className?: string
  onClick?: () => void
  selected?: boolean
}) {
  return (
    <tr
      onClick={onClick}
      aria-selected={selected || undefined}
      className={cn(
        'row-hover transition-colors',
        selected ? 'bg-silver-100' : 'hover:bg-silver-50 hover:shadow-[inset_3px_0_0_0_#ed7333]',
        onClick && 'cursor-pointer',
        className,
      )}
    >
      {children}
    </tr>
  )
}

export function Th({
  children,
  className,
  align = 'left',
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement> & { align?: 'left' | 'right' | 'center' }) {
  return (
    <th
      className={cn(
        'px-3.5 py-2 text-[11px] font-bold tracking-[0.06em] whitespace-nowrap text-silver-600 uppercase',
        align === 'right' && 'text-right',
        align === 'center' && 'text-center',
        className,
      )}
      {...rest}
    >
      {children}
    </th>
  )
}

/**
 * A column heading that sorts: click once for A → Z, again for Z → A, a third time for the table's own order.
 * The arrow shows the current way; the faint double arrow means "not sorted".
 */
export function SortTh({ label, sortKey, sort, onSort, align = 'left', className }: {
  label: ReactNode; sortKey: string; sort: SortState | null; onSort: (key: string) => void; align?: 'left' | 'right' | 'center'; className?: string
}) {
  const dir = sort?.key === sortKey ? sort.dir : null
  const next = dir === 'asc' ? 'descending' : dir === 'desc' ? 'default order' : 'ascending'
  return (
    <Th align={align} className={cn('p-0', className)} aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}>
      <button type="button" onClick={() => onSort(sortKey)} title={`Sort ${next}`}
        className={cn('group inline-flex w-full items-center gap-1 px-3.5 py-2 uppercase transition-colors hover:text-navy-900 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600',
          align === 'right' && 'justify-end', align === 'center' && 'justify-center', dir && 'text-sapphire-700')}>
        <span>{label}</span>
        {dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
          : dir === 'desc' ? <ArrowDown className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
            : <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-35 transition-opacity group-hover:opacity-80" />}
      </button>
    </Th>
  )
}

/** A heading row where every column with a `key` sorts on click; columns without one stay plain. */
export function SortHead({ columns, sort, onSort }: {
  columns: Array<{ key?: string; label: ReactNode; align?: 'left' | 'right' | 'center'; className?: string }>; sort: SortState | null; onSort: (key: string) => void
}) {
  return (
    <THead>
      <tr>
        {columns.map((c, i) => (c.key
          ? <SortTh key={c.key} label={c.label} sortKey={c.key} sort={sort} onSort={onSort} align={c.align} className={c.className} />
          : <Th key={`plain-${i}`} align={c.align} className={c.className}>{c.label}</Th>))}
      </tr>
    </THead>
  )
}

export function Td({
  children,
  className,
  align = 'left',
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement> & { align?: 'left' | 'right' | 'center' }) {
  return (
    <td
      className={cn(
        'px-3.5 py-2 align-middle leading-snug text-navy-800',
        align === 'right' && 'text-right tnum',
        align === 'center' && 'text-center',
        className,
      )}
      {...rest}
    >
      {children}
    </td>
  )
}

export function TableEmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-10">
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-silver-100 text-silver-500 ring-1 ring-silver-200 ring-inset">
            <Inbox className="h-5 w-5" />
          </span>
          <p className="text-sm font-medium text-navy-800">{children}</p>
          <p className="max-w-sm text-xs text-silver-600">
            Adjust the search or filters above, or add a new record to fill this list.
          </p>
        </div>
      </td>
    </tr>
  )
}

/**
 * Sorting for a page that draws its own table, without moving its hooks: wrap the table and
 * draw it from the sorted rows. `values` says what each sortable column sorts by.
 */
export function Sorted<T>({ rows, values, tree, children }: {
  rows: T[]; values: Record<string, (row: T) => SortValue>; tree?: boolean
  children: (sorted: T[], sort: SortState | null, onSort: (key: string) => void) => ReactNode
}) {
  const s = useSortedRows(rows, values, { tree })
  return <>{children(s.rows, s.sort, s.cycle)}</>
}
