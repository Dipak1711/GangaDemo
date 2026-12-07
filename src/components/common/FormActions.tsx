import type { ReactNode } from 'react'

/** The buttons of a full-page form, kept in reach at the bottom of the screen. */
export function FormActions({ left, children }: { left?: ReactNode; children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface px-3.5 py-2.5 shadow-lift ring-1 ring-silver-200">
      <div>{left}</div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}
