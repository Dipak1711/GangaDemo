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
        <nav aria-label="Section pages" className="no-print -mb-1 flex gap-1 overflow-x-auto border-b border-silver-200">
          {visible.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              aria-current={pathname === t.to ? 'page' : undefined}
              className={cn('-mb-px shrink-0 border-b-2 px-3 py-2 text-[13px] font-semibold transition-colors', pathname === t.to ? 'border-[#ed7333] text-navy-900' : 'border-transparent text-silver-600 hover:text-navy-900')}
            >
              {t.text}
            </NavLink>
          ))}
        </nav>
      ) : null}
      {children}
    </>
  )
}
