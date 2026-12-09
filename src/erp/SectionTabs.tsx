/** Tab strip shown above the pages of one menu section, so the side menu stays short. */
import type { ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { cn } from '@/lib/utils'

export interface SectionTab {
  to: string
  text: string
  show: boolean
}

export function SectionTabs({ tabs, children }: { tabs: SectionTab[]; children: ReactNode }) {
  const { pathname } = useLocation()
  const visible = tabs.filter((t) => t.show)
  return (
    <>
      {visible.length > 1 ? (
        <nav aria-label="Section pages" role="tablist" className="no-print flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-silver-100 p-1 ring-1 ring-silver-200">
          {visible.map((t) => {
            const active = pathname === t.to
            return (
              <NavLink
                key={t.to}
                to={t.to}
                role="tab"
                aria-selected={active}
                aria-current={active ? 'page' : undefined}
                className={cn('shrink-0 rounded-lg px-4 py-1.5 text-[13px] font-semibold transition-colors', active ? 'bg-linear-to-r from-[#f58a4e] via-[#ed7333] to-[#d9622a] text-white shadow-flat' : 'text-silver-700 hover:bg-white hover:text-navy-900')}
              >
                {t.text}
              </NavLink>
            )
          })}
        </nav>
      ) : null}
      {children}
    </>
  )
}
