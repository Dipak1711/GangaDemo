/** G2 recruitment and hiring: manpower requests, job openings, candidates, interviews, and hiring into the employee master. */
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Briefcase, CalendarClock, ClipboardList, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { insert, list, rpc, type Row } from '@/erp/db'
import { ResourcePage, type ChildDef, type ResourceDef } from '@/erp/resource'
import { DocumentPanel } from '@/erp/documents'
import { useSession } from '@/erp/session'
import { Fields, formatDay, formatWhen, label, Loading, missing, Panel, Status, useAction, useLoad, type FieldDef } from '@/erp/ui'
import { col, DecisionPanel, EMPLOYMENT_TYPES, employeeField, HR_GROUP, opts, person, refField, statusCol, text, ymd } from './kit'

const departmentField = (key: string, labelText: string, required = false) => refField(key, labelText, 'departments', { required })
const STAGES = opts('applied', 'screening', 'interview', 'selected', 'offered', 'offer_accepted', 'offer_declined', 'rejected', 'withdrawn', 'on_hold', 'joined')
const ratingOptions: Array<[string, string]> = [['1', '1 – Poor'], ['2', '2 – Fair'], ['3', '3 – Good'], ['4', '4 – Very good'], ['5', '5 – Excellent']]

/* ------------------------------------------------------------------ manpower requests */

function RequestExtra({ record, reload }: { record: Row; reload: () => Promise<void> }) {
  const { userId, can, company } = useSession()
  const { run, busy } = useAction()
  const navigate = useNavigate()
  const { data: openings } = useLoad(() => list('p2_g_04_job_openings', { request_id: record.id }), [record.id])
  const open = async () => {
    let id = ''
    const designation = record.designation_id ? (await list('designations', { id: record.designation_id }))[0]?.name : ''
    const ok = await run(async () => {
      id = (await insert('p2_g_04_job_openings', { company_id: company!.id, request_id: record.id, title: designation || 'New position', department_id: record.department_id, designation_id: record.designation_id, branch_id: record.branch_id, vacancies: record.positions, employment_type: record.employment_type, description: record.justification })).id
    }, 'Job opening created.')
    if (ok) navigate(`/hr/recruitment/openings?id=${id}`)
  }
  return (
    <>
      <DecisionPanel kind="manpower" record={record} reload={reload} approve="hr.recruit.approve" read="hr.recruit.read" mine={record.created_by === userId} />
      {record.status === 'approved' ? (
        <Panel title="Job openings for this request" action={can('hr.recruit.manage') ? <Button size="sm" variant="outline" loading={busy} onClick={() => void open()}>Create job opening</Button> : null}>
          {!openings ? <Loading /> : openings.length === 0 ? <p className="text-sm text-silver-600">No opening yet.</p> : (
            <ul className="divide-y divide-silver-200 text-sm">{openings.map((o) => <li key={o.id} className="flex justify-between py-1.5"><Link className="font-semibold text-sapphire-700 hover:underline" to={`/hr/recruitment/openings?id=${o.id}`}>{o.code} · {o.title}</Link><Status value={o.status} /></li>)}</ul>
          )}
        </Panel>
      ) : null}
    </>
  )
}

export const REQUESTS: ResourceDef = {
  key: 'hr-requests', table: 'p2_g_03_manpower_requests', title: 'Manpower requests', singular: 'Manpower request', icon: ClipboardList, group: HR_GROUP, companyOwned: true, order: 'created_at',
  create: 'hr.recruit.manage', edit: 'hr.recruit.manage', locked: (r) => r.status !== 'submitted',
  title_of: (r) => `${r.code} · ${r.positions} position(s)`,
  columns: [col('code', 'Request'), { key: 'department_id', label: 'Department', render: (r, n) => n('department_id', r.department_id) }, { key: 'designation_id', label: 'Designation', render: (r, n) => n('designation_id', r.designation_id) },
    col('positions', 'Positions'), { key: 'reason', label: 'Reason', render: (r) => label(r.reason) }, { key: 'required_by', label: 'Needed by', render: (r) => formatDay(r.required_by) }, statusCol()],
  fields: [{ ...departmentField('department_id', 'Department', true), readOnlyOnEdit: true }, refField('designation_id', 'Designation', 'designations'), refField('branch_id', 'Branch', 'branches'),
    text('positions', 'Positions', { type: 'number', required: true }), { key: 'employment_type', label: 'Employment type', type: 'select', required: true, options: EMPLOYMENT_TYPES },
    { key: 'reason', label: 'Reason', type: 'select', required: true, options: opts('new_position', 'replacement', 'expansion', 'project', 'other') }, text('required_by', 'Needed by', { type: 'date' }),
    text('justification', 'Justification', { type: 'textarea', full: true })],
  defaults: { positions: 1, employment_type: 'permanent', reason: 'new_position' },
  extra: RequestExtra,
}

/* ------------------------------------------------------------------ job openings */

function OpeningExtra({ record }: { record: Row; reload: () => Promise<void> }) {
  const { data } = useLoad(() => list('p2_g_05_candidates', { opening_id: record.id }, 'created_at'), [record.id])
  return (
    <Panel title={`Candidates (${data?.length ?? 0}) · ${record.filled} of ${record.vacancies} filled`} action={<Link className="text-sm font-semibold text-sapphire-700 hover:underline" to="/hr/recruitment/candidates?new=1">Add candidate</Link>}>
      {!data ? <Loading /> : data.length === 0 ? <p className="text-sm text-silver-600">No candidates yet.</p> : (
        <ul className="divide-y divide-silver-200 text-sm">{data.map((c) => <li key={c.id} className="flex justify-between gap-2 py-1.5"><Link className="font-semibold text-sapphire-700 hover:underline" to={`/hr/recruitment/candidates?id=${c.id}`}>{person(c)} <span className="font-normal text-silver-600">{c.code}</span></Link><Status value={c.stage} /></li>)}</ul>
      )}
    </Panel>
  )
}

export const OPENINGS: ResourceDef = {
  key: 'hr-openings', table: 'p2_g_04_job_openings', title: 'Job openings', singular: 'Job opening', icon: Briefcase, group: HR_GROUP, companyOwned: true, order: 'code',
  create: 'hr.recruit.manage', edit: 'hr.recruit.manage', title_of: (r) => `${r.code} · ${r.title}`,
  columns: [col('title', 'Opening'), col('code', 'Code'), { key: 'department_id', label: 'Department', render: (r, n) => n('department_id', r.department_id) },
    { key: 'vacancies', label: 'Filled', render: (r) => `${r.filled} / ${r.vacancies}`, sortValue: (r) => r.vacancies - r.filled }, { key: 'closes_on', label: 'Closes', render: (r) => formatDay(r.closes_on) }, statusCol()],
  fields: [text('title', 'Title', { required: true }), { ...departmentField('department_id', 'Department', true), readOnlyOnEdit: true }, refField('designation_id', 'Designation', 'designations'), refField('branch_id', 'Branch', 'branches'),
    text('vacancies', 'Vacancies', { type: 'number', required: true }), { key: 'employment_type', label: 'Employment type', type: 'select', required: true, options: EMPLOYMENT_TYPES },
    text('experience', 'Experience'), text('qualification', 'Qualification'), text('salary_range', 'Salary range'),
    text('opened_on', 'Opened on', { type: 'date', required: true }), text('closes_on', 'Closes on', { type: 'date' }),
    { key: 'status', label: 'Status', type: 'select', required: true, options: [...opts('open', 'on_hold', 'closed'), ['filled', 'Filled (by hiring)']] },
    { key: 'request_id', label: 'From manpower request', readOnlyOnEdit: true, ref: { table: 'p2_g_03_manpower_requests', companyOnly: true, label: (r) => `${r.code} (${label(r.status)})`, where: (r) => r.status === 'approved' } },
    text('description', 'Job description', { type: 'textarea', full: true })],
  defaults: { vacancies: 1, employment_type: 'permanent', status: 'open', opened_on: ymd() },
  extra: OpeningExtra,
}

/* ------------------------------------------------------------------ candidates and hiring */

const INTERVIEW_FIELDS: FieldDef[] = [
  text('round', 'Round', { type: 'number', required: true }), text('round_name', 'Round name'), text('scheduled_at', 'Date and time', { type: 'datetime', required: true }),
  { key: 'mode', label: 'Mode', type: 'select', required: true, options: opts('in_person', 'phone', 'video') }, text('location', 'Place / link'),
  employeeField('interviewer_id', 'Interviewer'), { key: 'status', label: 'Status', type: 'select', required: true, options: opts('scheduled', 'completed', 'cancelled', 'no_show') },
  { key: 'rating', label: 'Rating', type: 'select', nullable: true, options: ratingOptions }, { key: 'recommendation', label: 'Recommendation', type: 'select', nullable: true, options: opts('proceed', 'hold', 'reject') }, text('feedback', 'Feedback'),
]
const INTERVIEWS_CHILD: ChildDef = { title: 'Interviews', table: 'p2_g_06_interviews', parentKey: 'candidate_id', from: (c) => ({ company_id: c.company_id }), order: 'scheduled_at', noRemove: true, fields: INTERVIEW_FIELDS }

function HirePanel({ candidate }: { candidate: Row }) {
  const { can, company } = useSession()
  const { run, busy } = useAction()
  const navigate = useNavigate()
  const { data } = useLoad(async () => {
    const opening = candidate.opening_id ? (await list('p2_g_04_job_openings', { id: candidate.opening_id }))[0] : undefined
    const [branches, departments, designations, employees] = await Promise.all([list('branches', { company_id: company!.id }, 'code'), list('departments', { company_id: company!.id }, 'code'), list('designations', { company_id: company!.id }, 'name'), list('employees', { company_id: company!.id }, 'code')])
    return { opening, branches, departments, designations, employees }
  }, [candidate.id])
  const [draft, setDraft] = useState<Row | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  if (!data) return null
  const choices = (rows: Row[]): Array<[string, string]> => rows.filter((r) => !r.archived_at).map((r) => [r.id, r.name])
  const fields: FieldDef[] = [
    { key: 'branch_id', label: 'Branch', type: 'select', required: true, options: choices(data.branches) },
    { key: 'department_id', label: 'Department', type: 'select', required: true, options: choices(data.departments) },
    { key: 'designation_id', label: 'Designation', type: 'select', required: true, options: choices(data.designations) },
    { key: 'manager_id', label: 'Reporting manager', type: 'select', options: data.employees.filter((e) => e.status !== 'exited').map((e) => [e.id, `${person(e)} · ${e.code}`]) },
    text('joining_date', 'Joining date', { type: 'date', required: true }),
    { key: 'employment_type', label: 'Employment type', type: 'select', required: true, options: EMPLOYMENT_TYPES },
  ]
  const start = () => setDraft({ branch_id: data.opening?.branch_id, department_id: data.opening?.department_id, designation_id: candidate.offer_designation_id ?? data.opening?.designation_id, joining_date: candidate.offer_joining_date ?? ymd(), employment_type: 'probation' })
  const hire = async () => {
    if (!draft) return
    const found = missing(fields, draft)
    setErrors(found)
    if (Object.keys(found).length) return
    let id = ''
    const ok = await run(async () => { id = await rpc<string>('p2_g_hire', { p_candidate: candidate.id, p_branch: draft.branch_id, p_department: draft.department_id, p_designation: draft.designation_id, p_manager: draft.manager_id || null, p_joining: draft.joining_date, p_employment_type: draft.employment_type }) }, 'Hired. The employee record and onboarding checklist are ready.')
    if (ok) navigate(`/hr/employees?id=${id}`)
  }
  return (
    <Panel title="Hire" action={!draft ? <Button size="sm" icon={<UserPlus className="h-4 w-4" />} onClick={start}>Hire this candidate</Button> : null}>
      <p className="text-sm text-silver-600">Creates the employee record, first post, employment details and onboarding checklist in one step. If an employee with the same email or phone already exists, nothing is created.</p>
      {draft ? (
        <div className="mt-3 rounded-lg bg-silver-50 p-3 ring-1 ring-silver-200">
          <Fields fields={fields} draft={draft} onChange={setDraft} errors={errors} />
          <div className="mt-3 flex justify-end gap-2"><Button size="sm" variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button size="sm" loading={busy} disabled={!can('employee.create')} onClick={() => void hire()}>Create employee</Button></div>
        </div>
      ) : null}
    </Panel>
  )
}

function CandidateExtra({ record }: { record: Row; reload: () => Promise<void> }) {
  const { can } = useSession()
  return (
    <>
      {record.employee_id ? (
        <Panel><p className="text-sm text-emerald-800">Hired. <Link className="font-semibold text-sapphire-700 hover:underline" to={`/hr/employees?id=${record.employee_id}`}>Open the employee record</Link></p></Panel>
      ) : ['selected', 'offered', 'offer_accepted'].includes(record.stage) && can('hr.recruit.manage') ? <HirePanel candidate={record} /> : null}
      <DocumentPanel companyId={record.company_id} entityType="hr_candidate" entityId={record.id} />
    </>
  )
}

export const CANDIDATES: ResourceDef = {
  key: 'hr-candidates', table: 'p2_g_05_candidates', title: 'Candidates', singular: 'Candidate', icon: UserPlus, group: HR_GROUP, companyOwned: true, order: 'created_at',
  create: 'hr.recruit.manage', edit: 'hr.recruit.manage', locked: (r) => r.stage === 'joined', title_of: (r) => `${person(r)} · ${r.code}`,
  columns: [{ key: 'first_name', label: 'Candidate', render: (r) => person(r), sortValue: (r) => person(r) }, col('code', 'Code'), { key: 'opening_id', label: 'Opening', render: (r, n) => n('opening_id', r.opening_id) },
    col('phone', 'Phone'), { key: 'source', label: 'Source', render: (r) => label(r.source) }, statusCol('stage', 'Stage')],
  fields: [text('first_name', 'First name', { required: true }), text('last_name', 'Last name'), text('email', 'Email', { type: 'email' }), text('phone', 'Phone'),
    { key: 'opening_id', label: 'Job opening', ref: { table: 'p2_g_04_job_openings', companyOnly: true, label: (r) => `${r.code} · ${r.title}` } },
    { key: 'source', label: 'Source', type: 'select', required: true, options: opts('referral', 'job_portal', 'website', 'walk_in', 'campus', 'consultant', 'internal', 'other') },
    text('current_company', 'Current company'), text('experience_years', 'Experience (years)', { type: 'number' }), text('location', 'Location'),
    text('current_ctc', 'Current CTC (yearly)', { type: 'number' }), text('expected_ctc', 'Expected CTC (yearly)', { type: 'number' }), text('notice_days', 'Notice period (days)', { type: 'number' }),
    { key: 'stage', label: 'Stage', type: 'select', required: true, options: STAGES }, text('rejection_reason', 'Rejection reason'),
    refField('offer_designation_id', 'Offered designation', 'designations'), text('offer_ctc', 'Offered CTC (yearly)', { type: 'number' }), text('offer_date', 'Offer date', { type: 'date' }), text('offer_joining_date', 'Joining date in offer', { type: 'date' }),
    text('notes', 'Notes', { type: 'textarea', full: true })],
  defaults: { source: 'job_portal', stage: 'applied' },
  children: [INTERVIEWS_CHILD],
  extra: CandidateExtra,
}

/* ------------------------------------------------------------------ interviews (HR, and each interviewer for their own) */

export const INTERVIEWS: ResourceDef = {
  key: 'hr-interviews', table: 'p2_g_06_interviews', title: 'Interviews', singular: 'Interview', icon: CalendarClock, group: HR_GROUP, companyOwned: true, order: 'scheduled_at',
  create: 'hr.recruit.manage', edit: '*', title_of: (r) => `Interview round ${r.round}`,
  columns: [{ key: 'candidate_id', label: 'Candidate', render: (r, n) => n('candidate_id', r.candidate_id) }, { key: 'round', label: 'Round', render: (r) => `${r.round}${r.round_name ? ` · ${r.round_name}` : ''}` },
    { key: 'scheduled_at', label: 'When', render: (r) => formatWhen(r.scheduled_at), sortValue: (r) => r.scheduled_at }, { key: 'interviewer_id', label: 'Interviewer', render: (r, n) => n('interviewer_id', r.interviewer_id) },
    { key: 'rating', label: 'Rating', render: (r) => (r.rating ? `${r.rating} / 5` : '—') }, statusCol()],
  fields: [{ key: 'candidate_id', label: 'Candidate', required: true, readOnlyOnEdit: true, ref: { table: 'p2_g_05_candidates', companyOnly: true, label: (r) => `${person(r)} · ${r.code}` } }, ...INTERVIEW_FIELDS],
  defaults: { round: 1, mode: 'in_person', status: 'scheduled' },
}

export const RequestsPage = () => <ResourcePage key="hr-requests" def={REQUESTS} />
export const OpeningsPage = () => <ResourcePage key="hr-openings" def={OPENINGS} />
export const CandidatesPage = () => <ResourcePage key="hr-candidates" def={CANDIDATES} />
export const InterviewsPage = () => <ResourcePage key="hr-interviews" def={INTERVIEWS} />
