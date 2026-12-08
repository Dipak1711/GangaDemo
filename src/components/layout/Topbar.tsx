import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, ChevronDown, Command, KeyRound, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, Building } from 'lucide-react'
import { useData } from '@/store/DataContext'
import { useAuth } from '@/store/AuthContext'
import { useClickOutside, useTheme } from '@/hooks'
import { NAV_ITEMS } from '@/config/nav'
import { searchIndex } from '@/erp/local'
import { cn, nameOf } from '@/lib/utils'
import { useCompany, useSwitchCompany } from '@/hooks/useCompany'
import { ChangePasswordDialog } from '@/components/common/ChangePasswordDialog'

interface SearchResult {
  id: string
  label: string
  sub: string
  to: string
  group: string
}

export function Topbar({ onMenuClick, onToggleCollapse, mini }: { onMenuClick: () => void; onToggleCollapse: () => void; mini: boolean }) {
  const { db } = useData()
  const { user, role, logout, accessFor } = useAuth()
  const { theme, toggle: toggleTheme } = useTheme()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const searchRef = useClickOutside<HTMLDivElement>(() => setSearchOpen(false))
  const menuRef = useClickOutside<HTMLDivElement>(() => setMenuOpen(false))
  const [companyOpen, setCompanyOpen] = useState(false)
  const companyRef = useClickOutside<HTMLDivElement>(() => setCompanyOpen(false))
  const [passwordOpen, setPasswordOpen] = useState(false)
  const { company, branches, departments, designations } = useCompany()
  const switchCompany = useSwitchCompany()
  const maySwitch = accessFor('company') !== 'none'


  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchInputRef.current?.focus()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const index = useMemo<SearchResult[]>(() => {
    const out: SearchResult[] = NAV_ITEMS.filter((n) => accessFor(n.access) !== 'none').map((n) => ({ id: n.to, label: n.label, sub: '', to: n.to, group: 'Screen' }))
    if (accessFor('company') !== 'none') {
      db.companies.forEach((c) => out.push({ id: c.id, label: c.name, sub: [c.code, c.city].filter(Boolean).join(' · '), to: `/company/profile?id=${c.id}`, group: 'Company' }))
      branches.forEach((b) => out.push({ id: b.id, label: b.name, sub: [b.code, b.city].filter(Boolean).join(' · '), to: '/company/branches', group: 'Branch' }))
      departments.forEach((d) => out.push({ id: d.id, label: d.name, sub: nameOf(branches, d.branchId), to: '/company/departments', group: 'Department' }))
      designations.forEach((d) => out.push({ id: d.id, label: d.name, sub: [d.person, nameOf(departments, d.departmentId)].filter(Boolean).join(' · '), to: '/company/designations', group: 'Designation' }))
    }
    // Records of the new screens, read only while the search box is in use.
    if (searchOpen) out.push(...searchIndex(company.id))
    if (accessFor('admin') !== 'none') db.users.forEach((u) => out.push({ id: u.id, label: u.name, sub: u.username, to: '/admin/users', group: 'User' }))
    return out
  }, [db, accessFor, branches, departments, designations, company.id, searchOpen])

  const results = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return []
    return index.filter((e) => `${e.label} ${e.sub} ${e.group}`.toLowerCase().includes(term)).slice(0, 8)
  }, [index, query])

  useEffect(() => setActiveIndex(0), [query])

  const openResult = (r: SearchResult) => {
    navigate(r.to, { state: { openId: r.id } })
    setQuery('')
    setSearchOpen(false)
  }

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSearchOpen(true)
      setActiveIndex((c) => Math.min(c + 1, Math.max(results.length - 1, 0)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((c) => Math.max(c - 1, 0))
    } else if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault()
      openResult(results[activeIndex])
    } else if (event.key === 'Escape') {
      setSearchOpen(false)
      event.currentTarget.blur()
    }
  }

  const initials = (user?.name ?? 'G').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()

  return (
    <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-silver-200 bg-surface/85 px-4 backdrop-blur-xl lg:px-6">
      <button
        type="button"
        onClick={onMenuClick}
        className="hit pressable grid h-9 w-9 shrink-0 place-items-center rounded-full border border-silver-200 bg-surface text-navy-700 shadow-flat transition-colors hover:bg-silver-50 lg:hidden"
        aria-label="Open navigation"
      >
        <Menu className="h-4.5 w-4.5" />
      </button>
      <button
        type="button"
        onClick={onToggleCollapse}
        className="hit pressable hidden h-9 w-9 shrink-0 place-items-center rounded-full border border-silver-200 bg-surface text-navy-700 shadow-flat transition-colors hover:bg-silver-50 lg:grid"
        aria-label={mini ? 'Expand sidebar' : 'Collapse sidebar'}
        title={mini ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        {mini ? <PanelLeftOpen className="h-4.5 w-4.5" /> : <PanelLeftClose className="h-4.5 w-4.5" />}
      </button>

      <div ref={searchRef} className="relative w-full max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-silver-500" aria-hidden="true" />
        <input
          ref={searchInputRef}
          value={query}
          role="combobox"
          aria-expanded={searchOpen && Boolean(query.trim())}
          aria-controls="topbar-search-results"
          aria-autocomplete="list"
          aria-label="Search screens, companies, branches, departments and users"
          onChange={(e) => {
            setQuery(e.target.value)
            setSearchOpen(true)
          }}
          onFocus={() => setSearchOpen(true)}
          onKeyDown={onSearchKeyDown}
          placeholder="Search screens, branches, users…"
          className="h-9 w-full rounded-lg border border-silver-200 bg-silver-50 pr-16 pl-10 text-[16px] text-navy-900 transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-silver-600 hover:border-silver-300 focus:border-blue-500 focus:bg-surface focus:ring-2 focus:ring-blue-100 focus:outline-none sm:text-sm"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 items-center gap-0.5 rounded-md border border-silver-200 bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-silver-600 sm:flex">
          <Command className="h-2.5 w-2.5" />K
        </kbd>

        {searchOpen && query.trim() ? (
          <div id="topbar-search-results" role="listbox" className="animate-pop-in absolute inset-x-0 top-11 z-30 origin-top overflow-hidden rounded-xl bg-surface shadow-panel">
            {results.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-silver-600">No matching records found.</p>
            ) : (
              <ul className="max-h-80 divide-y divide-silver-200 overflow-y-auto">
                {results.map((r, i) => (
                  <li key={`${r.group}-${r.id}`} role="option" aria-selected={i === activeIndex}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(i)}
                      onClick={() => openResult(r)}
                      className={cn('flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors', i === activeIndex ? 'bg-blue-50' : 'hover:bg-silver-50')}
                    >
                      <span className="rounded-md bg-silver-100 px-1.5 py-0.5 text-[10px] font-bold tracking-wide whitespace-nowrap text-silver-600 uppercase">{r.group}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-navy-900">{r.label}</span>
                        {r.sub ? <span className="block truncate text-xs text-silver-600">{r.sub}</span> : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <div ref={companyRef} className="relative">
          <button
            type="button"
            onClick={() => setCompanyOpen((v) => !v)}
            disabled={!maySwitch}
            aria-expanded={companyOpen}
            aria-label={`Current company: ${company.name}`}
            title={maySwitch ? 'Switch company' : company.name}
            className="pressable flex h-9 items-center gap-2 rounded-full border border-silver-200 bg-surface px-3 text-[12px] font-semibold text-navy-700 shadow-flat transition-colors enabled:hover:bg-silver-50"
          >
            <Building className="h-4 w-4 shrink-0 text-sapphire-600" />
            <span className="hidden max-w-[190px] truncate md:inline">{company.name}</span>
            {maySwitch ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-silver-500" /> : null}
          </button>
          {companyOpen ? (
            <div className="animate-pop-in absolute right-0 top-11 z-30 w-[min(300px,calc(100vw-2rem))] origin-top-right overflow-hidden rounded-xl bg-surface shadow-panel">
              <p className="border-b border-silver-100 bg-silver-50/70 px-4 py-3 text-[13px] font-bold text-navy-900">Switch company</p>
              <ul className="max-h-72 overflow-y-auto">
                {db.companies.map((c) => {
                  const current = c.id === company.id
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        aria-current={current}
                        onClick={() => { setCompanyOpen(false); if (!current) switchCompany(c) }}
                        className={cn('flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-silver-50', current && 'bg-sapphire-50')}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-navy-900">{c.name}</span>
                          <span className="block truncate text-xs text-silver-600">{[c.code, c.city].filter(Boolean).join(' · ')}</span>
                        </span>
                        {current ? <Check className="h-4 w-4 shrink-0 text-sapphire-700" /> : null}
                      </button>
                    </li>
                  )
                })}
              </ul>
              <Link to="/company/profile" onClick={() => setCompanyOpen(false)} className="block border-t border-silver-100 px-4 py-2.5 text-center text-xs font-bold text-blue-700 hover:bg-silver-50">Manage companies</Link>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          className="hit pressable grid h-9 w-9 place-items-center rounded-full border border-silver-200 bg-surface text-navy-700 shadow-flat transition-colors hover:bg-silver-50"
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
        </button>

        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            className="pressable flex items-center gap-2.5 rounded-full border border-silver-200 bg-surface py-1 pr-3 pl-1 shadow-flat transition-colors hover:bg-silver-50"
          >
            <span className="grid h-7 w-7 place-items-center rounded-full bg-linear-to-br from-[#ed7333] to-[#d6581e] text-[10.5px] font-bold text-white shadow-[inset_0_1px_0_0_rgba(255,255,255,0.25)] ring-2 ring-gold-300/70">{initials}</span>
            <span className="hidden text-left leading-tight sm:block">
              <span className="block text-[11.5px] font-bold text-navy-900">{user?.name}</span>
              <span className="block text-[10px] text-silver-600">{role?.name}</span>
            </span>
            <ChevronDown className="hidden h-3.5 w-3.5 text-silver-500 sm:block" />
          </button>
          {menuOpen ? (
            <div className="animate-pop-in absolute right-0 top-11 z-30 w-60 origin-top-right overflow-hidden rounded-xl bg-surface shadow-panel">
              <div className="border-b border-silver-100 bg-silver-50/70 px-4 py-3">
                <p className="truncate text-[13px] font-bold text-navy-900">{user?.name}</p>
                <p className="truncate text-xs text-silver-600">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={() => { setMenuOpen(false); setPasswordOpen(true) }}
                className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-[13px] font-medium text-navy-800 hover:bg-silver-50"
              >
                <KeyRound className="h-4 w-4" /> Change password
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  logout()
                }}
                className="flex w-full items-center gap-2 border-t border-silver-100 px-4 py-2.5 text-left text-[13px] font-semibold text-rose-700 hover:bg-rose-50"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          ) : null}
        </div>
      </div>
      <ChangePasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </header>
  )
}
