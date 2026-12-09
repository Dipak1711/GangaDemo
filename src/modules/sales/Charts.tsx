/** Small SVG charts for the sales dashboard. One axis, thin marks, direct labels, hover titles. */
import { useState, type ReactNode } from 'react'
import { Panel } from '@/erp/ui'

export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#6a4ce2', '#ee7fac', '#008a17', '#ec4647']
export const RAMP = ['#a9cdf4', '#7db3ee', '#4f98e8', '#257de0', '#1b62b5', '#144a8a']
const INK = '#475569'
const GRID = '#e2e8f0'

export const compact = (n: number) => (Math.abs(n) >= 1e7 ? `${(n / 1e7).toFixed(2)} Cr` : Math.abs(n) >= 1e5 ? `${(n / 1e5).toFixed(2)} L` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n * 100) / 100))

/** A headline figure with an optional small trend line. */
export function Kpi({ text, value, sub, trend, tone = SERIES[0] }: { text: string; value: string | number; sub?: string; trend?: number[]; tone?: string }) {
  return (
    <div className="flex items-end justify-between gap-3 rounded-lg border border-silver-200 bg-white px-4 py-3">
      <div className="min-w-0">
        <p className="text-xs text-silver-600">{text}</p>
        <p className="truncate text-2xl font-bold text-navy-900">{value}</p>
        {sub ? <p className="text-xs text-silver-600">{sub}</p> : null}
      </div>
      {trend && trend.length > 1 ? <Spark values={trend} tone={tone} /> : null}
    </div>
  )
}

function Spark({ values, tone }: { values: number[]; tone: string }) {
  const w = 84, h = 32, max = Math.max(...values, 1)
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 3 - (v / max) * (h - 8)}`).join(' ')
  return <svg width={w} height={h} aria-hidden><polyline points={pts} fill="none" stroke={tone} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /></svg>
}

/** Horizontal bars with the value written at the end of each. */
export function Bars({ rows, format = compact, colors = RAMP, empty = 'No records in this period.' }: { rows: Array<[string, number]>; format?: (n: number) => string; colors?: string[]; empty?: string }) {
  if (rows.length === 0 || rows.every(([, v]) => !v)) return <p className="text-sm text-silver-600">{empty}</p>
  const max = Math.max(...rows.map(([, v]) => v), 1)
  return (
    <ul className="flex flex-col gap-2">
      {rows.map(([name, v], i) => (
        <li key={name} className="grid grid-cols-[minmax(80px,28%)_1fr_auto] items-center gap-2 text-sm" title={`${name}: ${format(v)}`}>
          <span className="truncate text-navy-800">{name}</span>
          <span className="h-3 rounded-r-[4px] bg-silver-100"><span className="block h-3 rounded-r-[4px]" style={{ width: `${Math.max((v / max) * 100, v ? 2 : 0)}%`, background: colors[Math.min(i, colors.length - 1)] }} /></span>
          <span className="w-16 text-right font-semibold text-navy-900">{format(v)}</span>
        </li>
      ))}
    </ul>
  )
}

/** One bar split into segments, with a legend that carries the numbers. */
export function Segments({ rows, empty = 'No records in this period.' }: { rows: Array<[string, number]>; empty?: string }) {
  const total = rows.reduce((s, [, v]) => s + v, 0)
  if (!total) return <p className="text-sm text-silver-600">{empty}</p>
  return (
    <div>
      <div className="flex h-4 gap-[2px] overflow-hidden rounded">
        {rows.filter(([, v]) => v).map(([n, v], i) => <span key={n} title={`${n}: ${v}`} style={{ width: `${(v / total) * 100}%`, background: SERIES[i % SERIES.length] }} />)}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        {rows.filter(([, v]) => v).map(([n, v], i) => (
          <li key={n} className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-navy-800"><span className="size-2.5 rounded-sm" style={{ background: SERIES[i % SERIES.length] }} />{n}</span><span className="font-semibold text-navy-900">{v}</span></li>
        ))}
      </ul>
    </div>
  )
}

/** Area-and-line over months, hover shows the month's value. */
export function Trend({ labels, values, format = compact, tone = SERIES[0] }: { labels: string[]; values: number[]; format?: (n: number) => string; tone?: string }) {
  const [at, setAt] = useState<number | null>(null)
  const W = 560, H = 190, L = 44, R = 12, T = 14, B = 26
  const max = Math.max(...values, 1)
  const x = (i: number) => L + (values.length === 1 ? (W - L - R) / 2 : (i / (values.length - 1)) * (W - L - R))
  const y = (v: number) => T + (1 - v / max) * (H - T - B)
  const line = values.map((v, i) => `${x(i)},${y(v)}`).join(' ')
  const every = Math.ceil(labels.length / 8)
  if (!values.some(Boolean)) return <p className="text-sm text-silver-600">No records in this period.</p>
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" onMouseLeave={() => setAt(null)}>
      {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} stroke={GRID} /><text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize="10" fill={INK}>{compact(max * f)}</text></g>)}
      <polygon points={`${x(0)},${y(0)} ${line} ${x(values.length - 1)},${y(0)}`} fill={tone} opacity="0.12" />
      <polyline points={line} fill="none" stroke={tone} strokeWidth="2" strokeLinejoin="round" />
      {labels.map((l, i) => i % every === 0 ? <text key={l} x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill={INK}>{l}</text> : null)}
      {values.map((v, i) => <rect key={i} x={x(i) - (W - L - R) / values.length / 2} y={T} width={(W - L - R) / values.length} height={H - T - B} fill="transparent" onMouseEnter={() => setAt(i)} />)}
      {at !== null ? (
        <g pointerEvents="none">
          <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke={INK} strokeDasharray="3 3" />
          <circle cx={x(at)} cy={y(values[at])} r="4.5" fill={tone} stroke="#fff" strokeWidth="2" />
          <g transform={`translate(${Math.min(Math.max(x(at) - 50, L), W - R - 100)},${Math.max(y(values[at]) - 40, 2)})`}><rect width="100" height="32" rx="4" fill="#0f172a" /><text x="50" y="13" textAnchor="middle" fontSize="10" fill="#cbd5e1">{labels[at]}</text><text x="50" y="26" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">{format(values[at])}</text></g>
        </g>
      ) : null}
    </svg>
  )
}

/** A ring showing a share, with the figure in the middle. */
export function Ring({ share, text, sub, tone = SERIES[0] }: { share: number | null; text: string; sub: string; tone?: string }) {
  const r = 42, c = 2 * Math.PI * r, s = share === null ? 0 : Math.min(Math.max(share, 0), 1)
  return (
    <div className="flex items-center gap-4">
      <svg width="104" height="104" viewBox="0 0 104 104" aria-hidden>
        <circle cx="52" cy="52" r={r} fill="none" stroke={GRID} strokeWidth="10" />
        {s > 0 ? <circle cx="52" cy="52" r={r} fill="none" stroke={tone} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${s * c} ${c}`} transform="rotate(-90 52 52)" /> : null}
        <text x="52" y="58" textAnchor="middle" fontSize="18" fontWeight="700" fill="#0f172a">{share === null ? '—' : `${Math.round(s * 100)}%`}</text>
      </svg>
      <div><p className="font-semibold text-navy-900">{text}</p><p className="text-sm text-silver-600">{sub}</p></div>
    </div>
  )
}

export function Card({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return <Panel title={title} className={className}>{children}</Panel>
}
