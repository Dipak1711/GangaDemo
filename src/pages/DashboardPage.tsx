import { Link, useNavigate } from 'react-router-dom'
import { Building2, LayoutDashboard, Network, Store, UserCog, UserRoundCheck } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader } from '@/components/ui/Card'
import { EmptyState, PageHeader } from '@/components/ui/Layout'
import { StatCard, type StatCardProps } from '@/components/ui/StatCard'
import { useData } from '@/store/DataContext'
import { useAuth } from '@/store/AuthContext'
import { useCompany } from '@/hooks/useCompany'
import { visibleIn } from '@/lib/scope'
import { formatDateTime } from '@/lib/utils'
import { ActiveBadge } from '@/pages/common'

export function DashboardPage() {
  const { db } = useData()
  const { user, accessFor } = useAuth()
  const navigate = useNavigate()
  const { company, branches, departments, designations } = useCompany()
  const activity = db.activity.filter((a) => visibleIn(db, company.id, a))
  const seesCompany = accessFor('company') !== 'none'
  const seesAdmin = accessFor('admin') !== 'none'
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const openBranches = branches.filter((b) => b.status === 'Open').length
  const activeUsers = db.users.filter((u) => u.status === 'Active').length

  const stat = (label: string, count: number, icon: StatCardProps['icon'], tone: StatCardProps['tone'], hint: string, to: string, allowed: boolean): StatCardProps => ({
    label, value: count, numericValue: count, icon, tone, hint, onClick: allowed ? () => navigate(to) : undefined,
  })
  const stats = [
    stat('Open branches', openBranches, <Store className="h-5 w-5" />, 'sapphire', `${branches.length} in total`, '/company/branches', seesCompany),
    stat('Departments', departments.length, <Network className="h-5 w-5" />, 'emerald', 'Across all branches', '/company/departments', seesCompany),
    stat('Designations', designations.length, <UserRoundCheck className="h-5 w-5" />, 'violet', 'With responsible persons', '/company/designations', seesCompany),
    stat('Active users', activeUsers, <UserCog className="h-5 w-5" />, 'amber', `${db.roles.length} roles`, '/admin/users', seesAdmin),
  ]

  return (
    <>
      <PageHeader
        eyebrow={`${greeting}, ${user?.name.split(' ')[0] ?? ''}`}
        icon={<LayoutDashboard className="h-5 w-5" />}
        title="Ganga Dashboard"
        description={`${company.name} — branches, teams and access at a glance.`}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((s) => <StatCard key={s.label} {...s} />)}
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Branches" subtitle="Offices, works and depots" icon={<Building2 className="h-4 w-4" />} accent="sapphire" action={seesCompany ? <Link to="/company/branches" className="text-xs font-bold text-sapphire-700 hover:underline">View all</Link> : undefined} />
          {branches.length === 0 ? <EmptyState title="No branches yet" /> : (
            <ul className="mt-3 flex flex-col divide-y divide-silver-200">
              {branches.map((b) => (
                <li key={b.id} className="flex items-center gap-3 py-2.5">
                  <Badge tone="info" className="shrink-0 font-mono">{b.code}</Badge>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-navy-900">{b.name}</span>
                    <span className="block truncate text-xs text-silver-600">{[b.city, b.state].filter(Boolean).join(', ') || 'Address not set'}</span>
                  </span>
                  <ActiveBadge status={b.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        {seesAdmin ? (
          <Card>
            <CardHeader title="Recent activity" subtitle="Latest changes and sign-ins" accent="emerald" action={<Link to="/admin/activity" className="text-xs font-bold text-sapphire-700 hover:underline">Activity log</Link>} />
            {activity.length === 0 ? <EmptyState title="No activity yet" /> : (
              <ul className="mt-3 flex flex-col divide-y divide-silver-200">
                {activity.slice(0, 8).map((a) => (
                  <li key={a.id} className="py-2.5">
                    <span className="block truncate text-[13px] font-medium text-navy-900">{a.detail}</span>
                    <span className="block truncate text-xs text-silver-600">{a.user} · {a.action} · {formatDateTime(a.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}
      </div>
    </>
  )
}
