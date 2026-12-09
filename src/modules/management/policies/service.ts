/** What the A8 screens call. Policies are saved to tables; versions move between statuses through database functions. */
import { insert, list, rpc, update, type Row } from '@/erp/db'
import { lookups } from '../strategy/service'
import type { ApprovalEvent } from '../strategy/types'

type Actor = { userId: string; companyId: string }

export interface Policy {
  id: string; company_id: string; row_version: number; code: string; kind: 'policy' | 'sop'; title: string; category: string
  owner_department_id: string | null; audience_department_id: string | null; review_every_months: number | null; archived_at: string | null
}
export interface PolicyVersion {
  id: string; company_id: string; row_version: number; policy_id: string; version_no: number; summary: string; body: string
  document_id: string | null; effective_from: string | null; review_due: string | null; change_note: string
  status: 'draft' | 'submitted' | 'approved' | 'rejected' | 'superseded' | 'archived'
  submitted_at: string | null; submitted_by: string | null; decided_at: string | null; decided_by: string | null; decision_comment: string | null
}
export interface Acknowledgement { id: string; version_id: string; employee_id: string; acknowledged_at: string }

export const reviewOverdue = (v?: Pick<PolicyVersion, 'review_due'> | null) => !!v?.review_due && v.review_due < new Date().toISOString().slice(0, 10)

async function base(actor: Actor) {
  const where = { company_id: actor.companyId }
  const [policies, versions, acks, employees, people] = await Promise.all([
    list('mgmt_policies', where, 'code'),
    list('mgmt_policy_versions', where, '-version_no'),
    list('mgmt_policy_acknowledgements', where),
    list('employees', where),
    lookups(actor),
  ])
  return {
    policies: policies as unknown as Policy[], versions: versions as unknown as PolicyVersion[], acks: acks as unknown as Acknowledgement[], people,
    myEmployeeId: (employees.find((e: Row) => e.user_id === actor.userId)?.id as string | undefined) ?? null,
  }
}

export const policies = {
  list: base,

  async detail(actor: Actor, id: string) {
    const all = await base(actor)
    const policy = all.policies.find((p) => p.id === id)
    if (!policy) throw new Error('This item was not found, or you are not allowed to see it.')
    const versions = all.versions.filter((v) => v.policy_id === id)
    const events = versions.length ? await Promise.all(versions.map((v) => list('mgmt_approval_events', { company_id: actor.companyId, entity_type: 'policy_version', entity_id: v.id }, '-created_at'))) : []
    return { ...all, policy, versions, events: events.flat() as unknown as ApprovalEvent[] }
  },

  async save(actor: Actor, input: Partial<Policy>): Promise<string> {
    if (!input.title?.trim()) throw new Error('Title is required.')
    const values = {
      title: input.title.trim(), category: (input.category ?? '').trim(), owner_department_id: input.owner_department_id || null,
      audience_department_id: input.audience_department_id || null, review_every_months: input.review_every_months ? Number(input.review_every_months) : null,
    }
    if (input.id) { await update('mgmt_policies', { id: input.id }, values, input.row_version); return input.id }
    const row = await insert('mgmt_policies', { ...values, kind: input.kind ?? 'policy', company_id: actor.companyId })
    await rpc('mgmt_policy_version_draft', { p_policy: row.id })
    return row.id
  },
  newVersion: (policyId: string) => rpc('mgmt_policy_version_draft', { p_policy: policyId }),
  saveVersion: (v: PolicyVersion, values: Partial<PolicyVersion>) =>
    update('mgmt_policy_versions', { id: v.id }, {
      summary: (values.summary ?? '').trim(), body: values.body ?? '', effective_from: values.effective_from || null, change_note: (values.change_note ?? '').trim(),
    }, v.row_version),
  submit: (id: string) => rpc('mgmt_policy_submit', { p_version: id, p_comment: '' }),
  decide: (id: string, decision: 'approved' | 'rejected', comment: string) => rpc('mgmt_policy_decide', { p_version: id, p_decision: decision, p_comment: comment }),
  archiveVersion: (id: string, comment: string) => rpc('mgmt_policy_archive_version', { p_version: id, p_comment: comment }),
  acknowledge: (id: string) => rpc('mgmt_policy_acknowledge', { p_version: id }),
  archivePolicy: (p: Policy) => update('mgmt_policies', { id: p.id }, { archived_at: p.archived_at ? null : new Date().toISOString() }, p.row_version),
}
