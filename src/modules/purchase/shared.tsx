/** Small pieces used across the Purchase and Warehouse screens. */
import { useMemo } from 'react'
import { list, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { formatWhen, Loading, Panel, useLoad } from '@/erp/ui'

export const money = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const qty = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 })
export const byName = (r: Row) => r.name
export const isoDay = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)

/** Names for ids that appear in tables: items, vendors, warehouses, units, currencies. */
export function useLookups() {
  const { company } = useSession()
  const { data, error, reload } = useLoad(async () => {
    const cid = company!.id
    const [items, vendors, warehouses, units, currencies, bins] = await Promise.all([
      list('items', {}, 'name', 5000).catch(() => [] as Row[]), list('vendors', {}, 'name', 5000).catch(() => [] as Row[]),
      list('warehouses', { company_id: cid }, 'name').catch(() => [] as Row[]), list('units', {}, 'code').catch(() => [] as Row[]), list('currencies', {}, 'code').catch(() => [] as Row[]),
      list('storage_locations', { company_id: cid }, 'code', 5000).catch(() => [] as Row[]),
    ])
    return { items, vendors, warehouses, units, currencies, bins }
  }, [company!.id])
  const maps = useMemo(() => {
    const m = (rows: Row[] | undefined, f: (r: Row) => string) => new Map((rows ?? []).map((r) => [r.id as string, f(r)]))
    return {
      item: m(data?.items, (r) => `${r.name}`), itemCode: m(data?.items, (r) => `${r.code} · ${r.name}`), vendor: m(data?.vendors, (r) => r.name), warehouse: m(data?.warehouses, (r) => r.name),
      unit: m(data?.units, (r) => r.code), currency: m(data?.currencies, (r) => r.code), bin: m(data?.bins, (r) => r.code),
    }
  }, [data])
  const name = (kind: keyof typeof maps, id?: string | null) => (id ? maps[kind].get(id) ?? '—' : '—')
  return { data, error, reload, name, ready: data !== undefined }
}

/** History of a purchase or stock record, newest first. */
export function PurchaseTimeline({ type, id }: { type: string; id: string }) {
  const { data, error } = useLoad(() => list('purchase_events', { entity_type: type, entity_id: id }, '-created_at', 100), [type, id])
  return (
    <Panel title="History">
      {data === undefined ? <Loading error={error} /> : data.length === 0 ? <p className="text-sm text-silver-600">Nothing recorded yet.</p> : (
        <ul className="divide-y divide-silver-200 text-sm">
          {data.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><strong className="text-navy-900">{e.subject}</strong>{e.notes ? <span className="text-silver-600"> · {e.notes}</span> : null}</span>
              <span className="text-xs text-silver-600">{formatWhen(e.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

export const anyOf = (can: (k: string) => boolean, spec: string) => spec.split('|').some((k) => can(k))

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Form'
import { rpc } from '@/erp/db'
import { Status, useAction } from '@/erp/ui'

export interface ActionDef {
  text: string
  fn: string
  args: Row | ((reason: string) => Row)
  done: string
  /** Ask for a reason first; the reason is passed to `args`. */
  reason?: boolean
  outline?: boolean
}

/** A row of buttons that each call a database function; those that need a reason ask for it first. */
export function ActionRow({ actions, reload, children }: { actions: ActionDef[]; reload: () => Promise<void>; children?: React.ReactNode }) {
  const { run, busy } = useAction()
  const [ask, setAsk] = useState<{ action: ActionDef; text: string } | null>(null)
  const go = (a: ActionDef, reason = '') => void run(async () => { await rpc(a.fn, typeof a.args === 'function' ? a.args(reason) : a.args); setAsk(null); await reload() }, a.done)
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {actions.map((a) => <Button key={a.text} size="sm" variant={a.outline === false ? undefined : 'outline'} disabled={busy} onClick={() => (a.reason ? setAsk({ action: a, text: '' }) : go(a))}>{a.text}</Button>)}
        {children}
      </div>
      {ask ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Input className="w-72" aria-label="Reason" placeholder="Reason" value={ask.text} onChange={(e) => setAsk({ ...ask, text: e.target.value })} />
          <Button size="sm" loading={busy} disabled={!ask.text.trim()} onClick={() => go(ask.action, ask.text.trim())}>Confirm: {ask.action.text.toLowerCase()}</Button>
        </div>
      ) : null}
    </div>
  )
}

/** A heading panel with the status chip and a line of facts above the buttons. */
export function StatusPanel({ status, facts, children }: { status: string; facts?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <Panel title="Status" action={<Status value={status} />}>
      {facts ? <div className="mb-2 flex flex-col gap-1 text-sm text-navy-800">{facts}</div> : null}
      {children}
    </Panel>
  )
}
