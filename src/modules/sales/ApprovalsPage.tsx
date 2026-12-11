/** Pricing and approvals: quotations waiting for a decision, with the discount given and the company limit. */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Form'
import { PageHeader } from '@/components/ui/Layout'
import { list, rpc, type Row } from '@/erp/db'
import { useSession } from '@/erp/session'
import { formatDay, Loading, Panel, useAction, useLoad } from '@/erp/ui'
import { money } from './quotations'

export function ApprovalsPage() {
  const { company, can } = useSession()
  const companyId = company!.id
  const { run, busy } = useAction()
  const [reject, setReject] = useState<{ id: string; reason: string } | null>(null)
  const { data, error, reload } = useLoad(async () => {
    const [quotes, totals, customers, settings, orders, orderTotals] = await Promise.all([
      list('sales_quotations', { company_id: companyId, status: 'pending_approval' }, 'submitted_at'),
      rpc<Row[]>('crm_quote_totals', { p_company: companyId }),
      list('customers'), list('app_settings'),
      can('crm.order.read') ? list('sales_orders', { company_id: companyId, status: 'pending_approval' }, 'submitted_at') : Promise.resolve([] as Row[]),
      can('crm.order.read') ? rpc<Row[]>('crm_order_totals', { p_company: companyId }) : Promise.resolve([] as Row[]),
    ])
    return { quotes, totals, customers, orders, orderTotals, limit: settings[0]?.sales_discount_limit }
  }, [companyId])
  const decide = (id: string, decision: string, comment = '', fn = 'crm_quote_decide') => void run(async () => { await rpc(fn, { p_id: id, p_decision: decision, p_comment: comment }); setReject(null); await reload() }, decision === 'approved' ? 'Approved.' : 'Rejected.')
  return (
    <>
      <PageHeader title="Pricing and approvals" />
      {data === undefined ? <Loading error={error} /> : (
        <Panel title="Waiting for approval" action={<span className="text-sm text-silver-600">Discount limit without approval: {data.limit ?? '—'}%</span>}>
          {data.quotes.length === 0 ? <p className="text-sm text-silver-600">Nothing is waiting.</p> : (
            <ul className="divide-y divide-silver-200 text-sm">
              {data.quotes.map((q) => {
                const t = data.totals.find((x) => x.quotation_id === q.id)
                return (
                  <li key={q.id} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <Link className="font-semibold text-navy-900 underline" to={`/sales/quotations?id=${q.id}`}>{q.code}{q.revision_no > 1 ? ` · rev ${q.revision_no}` : ''}</Link>
                        <span className="text-silver-600"> · {data.customers.find((c) => c.id === q.customer_id)?.name ?? '—'} · submitted {formatDay(q.submitted_at)}</span>
                      </span>
                      <span className="text-navy-800">Total {t ? money(Number(t.total)) : '—'} · highest discount {t ? `${t.max_discount}%` : '—'}</span>
                    </div>
                    {can('crm.quotation.approve') ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Button size="sm" disabled={busy} onClick={() => decide(q.id, 'approved')}>Approve</Button>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => setReject({ id: q.id, reason: '' })}>Reject</Button>
                        {reject && reject.id === q.id ? (
                          <>
                            <Input className="w-72" aria-label="Reason" placeholder="Reason" value={reject.reason} onChange={(e) => setReject({ id: q.id, reason: e.target.value })} />
                            <Button size="sm" loading={busy} disabled={!reject.reason.trim()} onClick={() => decide(q.id, 'rejected', reject.reason.trim())}>Confirm reject</Button>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>
      )}
      {data && can('crm.order.read') ? (
        <Panel title="Orders waiting for approval">
          {data.orders.length === 0 ? <p className="text-sm text-silver-600">Nothing is waiting.</p> : (
            <ul className="divide-y divide-silver-200 text-sm">
              {data.orders.map((o) => {
                const t = data.orderTotals.find((x) => x.order_id === o.id)
                return (
                  <li key={o.id} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <Link className="font-semibold text-navy-900 underline" to={`/sales/orders?id=${o.id}`}>{o.code}</Link>
                        <span className="text-silver-600"> · {data.customers.find((c) => c.id === o.customer_id)?.name ?? '—'} · submitted {formatDay(o.submitted_at)}</span>
                      </span>
                      <span className="text-navy-800">Total {t ? money(Number(t.total)) : '—'}</span>
                    </div>
                    {can('crm.order.approve') ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Button size="sm" disabled={busy} onClick={() => decide(o.id, 'approved', '', 'crm_order_decide')}>Approve</Button>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => setReject({ id: o.id, reason: '' })}>Reject</Button>
                        {reject && reject.id === o.id ? (
                          <>
                            <Input className="w-72" aria-label="Reason" placeholder="Reason" value={reject.reason} onChange={(e) => setReject({ id: o.id, reason: e.target.value })} />
                            <Button size="sm" loading={busy} disabled={!reject.reason.trim()} onClick={() => decide(o.id, 'rejected', reject.reason.trim(), 'crm_order_decide')}>Confirm reject</Button>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>
      ) : null}
    </>
  )
}
