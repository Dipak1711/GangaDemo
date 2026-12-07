import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { Sparkline, type SparkTone } from '@/components/ui/Sparkline'
import { cn } from '@/lib/utils'

export type StatTone = 'sapphire' | 'blue' | 'emerald' | 'amber' | 'rose' | 'violet' | 'navy' | 'cyan' | 'gold'

/* Every card shares one neutral style; `tone` only colours a trend line. */
const SPARKS: Record<StatTone, SparkTone> = { sapphire: 'sapphire', blue: 'sapphire', emerald: 'emerald', amber: 'gold', rose: 'rose', violet: 'violet', navy: 'slate', cyan: 'sapphire', gold: 'gold' }

export interface StatCardProps {
  label: string
  /** A number animates on reveal; a rendered node is placed as-is. */
  value: ReactNode | number
  numericValue?: number
  format?: (value: number) => string
  icon?: ReactNode
  tone?: StatTone
  hint?: ReactNode
  /** Signed change, e.g. 12.4 for +12.4%. */
  trend?: { value: number; label?: string }
  trendGoodWhenUp?: boolean
  spark?: number[]
  footer?: ReactNode
  onClick?: () => void
  className?: string
}

export function StatCard({
  label,
  value,
  numericValue,
  format,
  icon,
  tone = 'sapphire',
  hint,
  trend,
  trendGoodWhenUp = true,
  spark,
  footer,
  onClick,
  className,
}: StatCardProps) {
  const animated = numericValue ?? (typeof value === 'number' ? value : undefined)
  const up = (trend?.value ?? 0) >= 0
  const good = up === trendGoodWhenUp

  const hasFooter = Boolean(trend || hint || (spark && spark.length > 1) || footer)

  const body = (
    <>
      {/* Label and icon on top, the figure large below. */}
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 pt-1 text-[13px] leading-snug font-semibold text-silver-700">{label}</p>
        {icon ? (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-silver-100 text-navy-700 ring-1 ring-silver-200 ring-inset">
            {icon}
          </span>
        ) : null}
      </div>
      <p className="mt-3 text-[34px] leading-none font-extrabold tracking-[-0.03em] text-navy-900">
        {animated !== undefined ? <AnimatedNumber value={animated} format={format} /> : value}
      </p>

      {hasFooter ? (
        <div className="relative mt-auto flex flex-col gap-2 pt-2">
          {trend || hint ? (
            <div className="flex items-center gap-2">
              {trend ? (
                <span
                  className={cn(
                    'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-bold ring-1 ring-inset',
                    good
                      ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                      : 'bg-rose-50 text-rose-700 ring-rose-200',
                  )}
                >
                  {up ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                  {up ? '+' : ''}
                  {trend.value.toFixed(1)}%
                </span>
              ) : null}
              {hint ? <span className="min-w-0 truncate text-[12.5px] text-silver-600">{hint}</span> : null}
            </div>
          ) : null}

          {spark && spark.length > 1 ? <Sparkline data={spark} tone={SPARKS[tone]} height={22} /> : null}

          {footer}
        </div>
      ) : null}
    </>
  )

  const shell = cn(
    'group relative flex h-full w-full min-h-[144px] flex-col overflow-hidden rounded-xl bg-surface p-4 text-left shadow-card ring-1 ring-silver-200',
    'lift',
    onClick && 'pressable cursor-pointer',
    className,
  )

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={shell}>
        {body}
      </button>
    )
  }

  return (
    <div className={shell}>
      {body}
    </div>
  )
}
