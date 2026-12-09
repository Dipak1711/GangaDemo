/** Side menu with sections that open and close, and a narrow icons-only mode on wide screens. */
import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { ChevronDown, X, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface NavEntry {
  to: string
  text: string
  icon: LucideIcon
  show: boolean
  /** Other paths that belong to this entry (its tabs), so it stays highlighted on them. */
  also?: string[]
}

export interface NavGroup {
  title: string
  icon: LucideIcon
  /** Open when the app starts. */
  open?: boolean
  entries: NavEntry[]
}

export function Sidebar({ groups, open, mini, onClose }: { groups: NavGroup[]; open: boolean; mini: boolean; onClose: () => void }) {
  const { pathname } = useLocation()
  // Only what the user has clicked is remembered; otherwise the section of the current screen is open too.
  // The choice is kept on this computer.
  const [chosen, setChosen] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem('ganga.nav') ?? '{}') } catch { return {} } })
  const choose = (title: string, value: boolean) => setChosen((c) => { const next = { ...c, [title]: value }; localStorage.setItem('ganga.nav', JSON.stringify(next)); return next })

  return (
    <>
      {open ? <div className="no-print animate-fade-in fixed inset-0 z-30 bg-black/50 backdrop-blur-sm lg:hidden" onClick={onClose} aria-hidden="true" /> : null}
      <aside
        className={cn(
          'sidebar-chrome no-print fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col border-r border-silver-200',
          'shadow-[0_8px_32px_-18px_rgba(223,101,39,0.35)] dark:shadow-none',
          'transition-[transform,width] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:translate-x-0 lg:self-start lg:shadow-none',
          open ? 'translate-x-0' : '-translate-x-full',
          mini && 'lg:w-[72px]',
        )}
        aria-label="Main navigation"
      >
        <div className={cn('flex items-center gap-2.5 px-4 py-3', mini && 'lg:justify-center lg:px-0')}>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-linear-to-br from-[#f58a4e] via-[#ed7333] to-[#d9622a] text-[15px] font-black text-white shadow-flat ring-1 ring-inset ring-white/40">G</span>
          <div className={cn('min-w-0 flex-1', mini && 'lg:hidden')}>
            <p className="truncate text-[15px] leading-tight font-extrabold tracking-[-0.02em] text-navy-900">Ganga</p>
            <p className="mt-0.5 truncate text-[10.5px] font-semibold tracking-[0.2em] text-gold-600 uppercase">ERP Suite</p>
          </div>
          <button type="button" onClick={onClose} className="hit pressable rounded-lg p-1.5 text-silver-600 transition-colors hover:bg-silver-100 hover:text-navy-900 lg:hidden" aria-label="Close navigation">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className={cn('flex-1 overflow-y-auto px-3 pb-4', mini && 'lg:px-2.5')}>
          {groups.map((group) => {
            const items = group.entries.filter((e) => e.show)
            if (!items.length) return null
            const here = items.some((e) => e.to === pathname || e.also?.includes(pathname))
            const isClosed = !(chosen[group.title] ?? (group.open || here))
            const GroupIcon = group.icon
            return (
              <div key={group.title} className="mb-1.5">
                <button
                  type="button"
                  onClick={() => choose(group.title, isClosed)}
                  aria-expanded={!isClosed}
                  className={cn('pressable flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-silver-100 dark:hover:bg-white/[0.06]', mini && 'lg:hidden')}
                >
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-silver-100 text-navy-700 ring-1 ring-inset ring-silver-200"><GroupIcon className="h-4 w-4" /></span>
                  <span className="flex-1 truncate text-[13.5px] font-semibold text-navy-900">{group.title}</span>
                  <ChevronDown className={cn('h-4 w-4 shrink-0 text-silver-500 transition-transform duration-200', isClosed && '-rotate-90')} />
                </button>

                <div className={cn('grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]', !isClosed || mini ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')} aria-hidden={isClosed && !mini ? true : undefined}>
                  <div className="min-h-0 overflow-hidden">
                    <ul className={cn('mt-0.5 mb-1.5 ml-[19px] flex flex-col gap-0.5 border-l border-blue-100 pl-2.5', mini && 'lg:mt-1 lg:mb-1.5 lg:ml-0 lg:items-center lg:gap-1 lg:border-l-0 lg:pl-0')}>
                      {items.map(({ to, text, icon: Icon, also }) => (
                        <li key={to} className={cn(mini && 'lg:w-full')}>
                          <NavLink
                            to={to}
                            end={to === '/'}
                            onClick={onClose}
                            title={text}
                            tabIndex={isClosed && !mini ? -1 : undefined}
                            className={({ isActive: exact }) => { const isActive = exact || Boolean(also?.includes(pathname)); return cn(
                              'group relative flex items-center gap-2.5 rounded-lg px-1.5 py-1 text-[13px] font-medium transition-[background-color,color,translate,box-shadow] duration-200 ease-out',
                              isActive ? 'bg-linear-to-r from-[#f58a4e] via-[#ed7333] to-[#d9622a] font-semibold text-white shadow-flat' : 'text-silver-700 hover:translate-x-0.5 hover:bg-silver-100 hover:text-navy-900 dark:hover:bg-white/[0.06]',
                              mini && 'lg:h-9 lg:justify-center lg:px-0',
                            ) }}
                          >
                            {({ isActive: exact }) => { const isActive = exact || Boolean(also?.includes(pathname)); return (
                              <>
                                <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-lg transition-[transform,background-color] duration-200 group-hover:scale-105', isActive ? 'bg-white/25 text-white' : 'bg-silver-100 text-navy-700 ring-1 ring-inset ring-silver-200')}>
                                  <Icon className="h-4 w-4" />
                                </span>
                                <span className={cn('flex-1 truncate', mini && 'lg:hidden')}>{text}</span>
                              </>
                            ) }}
                          </NavLink>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )
          })}
        </nav>
      </aside>
    </>
  )
}
