/**
 * Registrations, company documents and owner documents on Supabase.
 * Each one is a `documents` record with its files as `document_versions`. A registration is marked by
 * category "registration:<key>", an owner's paper by "owner:<owner id>"; everything else is a company document.
 * A file chosen on screen waits in the browser until Save, then goes to the private store.
 */
import { useEffect, useState } from 'react'
import type { DocSection, DocumentVersion, PartyDocument, RegistrationEntry } from '@/types'
import { insert, list, rpc, update, uploadFile, type Row } from '@/erp/db'
import { DEFAULT_REGISTRATIONS } from '@/lib/company'
import { deleteFile, loadFile } from '@/lib/fileStore'
import { lookups } from '../management/strategy/service'

type Actor = { userId: string; companyId: string }

/** Document types offered in one section (owner, company, branch, department or sales); with no section, every active type. */
export function useDocumentTypes(listKey: string, section?: DocSection) {
  const [labels, setLabels] = useState<{ label: string; active: boolean; sections: string[] }[]>([])
  useEffect(() => {
    let live = true
    list('dropdown_items', { list_key: listKey }, 'sort_order').then((rows) => live && setLabels(rows.map((r) => ({ label: r.label as string, active: Boolean(r.active), sections: (r.sections as string[] | null) ?? [] })))).catch(() => undefined)
    return () => { live = false }
  }, [listKey])
  return { active: labels.filter((l) => l.active && (!section || l.sections.includes(section))).map((l) => l.label), known: new Set(labels.map((l) => l.label)) }
}

const REG = 'registration:'
const OWNER = 'owner:'
const sb = (path: string) => `sb:${path}`
const isLocal = (id?: string) => Boolean(id) && !String(id).startsWith('sb:')

export interface Papers { registrations: RegistrationEntry[]; documents: PartyDocument[]; ownerDocuments: Record<string, PartyDocument[]> }

function toParty(doc: Row, versions: Row[], who: (id: string | null) => string): PartyDocument {
  const ordered = [...versions].sort((a, b) => a.version_no - b.version_no)
  const current = ordered[ordered.length - 1]
  const earlier = ordered.slice(0, -1)
  const history: DocumentVersion[] = earlier.map((v, i) => {
    const next = ordered[i + 1]
    return { id: sb(v.storage_path), number: v.note, fileName: v.file_name, mime: v.mime, size: v.size, uploadedAt: v.uploaded_at, uploadedBy: who(v.uploaded_by), replacedAt: next.uploaded_at, replacedBy: who(next.uploaded_by) }
  })
  return {
    docId: doc.id, code: doc.code, type: doc.title, number: doc.number, fileName: current?.file_name ?? '', mime: current?.mime, size: current?.size,
    id: current ? sb(current.storage_path) : undefined, uploadedAt: current?.uploaded_at, uploadedBy: current ? who(current.uploaded_by) : undefined, history,
  }
}

export async function loadPapers(actor: Actor, companyId: string): Promise<Papers> {
  const [docs, people] = await Promise.all([list('documents', { company_id: companyId, entity_type: 'company', entity_id: companyId, archived_at: null }, 'created_at'), lookups({ ...actor, companyId })])
  const versions = docs.length ? await list('document_versions', { company_id: companyId }, 'version_no') : []
  const who = (id: string | null) => (id ? people.who(id) : '')
  const party = (d: Row) => toParty(d, versions.filter((v) => v.document_id === d.id), who)
  const savedRegs = docs.filter((d) => String(d.category).startsWith(REG)).map((d) => ({ ...party(d), key: String(d.category).slice(REG.length), custom: !DEFAULT_REGISTRATIONS.some((r) => r.key === String(d.category).slice(REG.length)) }))
  const registrations: RegistrationEntry[] = [
    ...DEFAULT_REGISTRATIONS.map((d) => savedRegs.find((r) => r.key === d.key) ?? { key: d.key, type: d.title, number: '', fileName: '', history: [] }),
    ...savedRegs.filter((r) => r.custom),
  ]
  const ownerDocuments: Record<string, PartyDocument[]> = {}
  for (const d of docs.filter((x) => String(x.category).startsWith(OWNER))) (ownerDocuments[String(d.category).slice(OWNER.length)] ??= []).push(party(d))
  return {
    registrations, ownerDocuments,
    documents: docs.filter((d) => !String(d.category).startsWith(REG) && !String(d.category).startsWith(OWNER)).map(party),
  }
}

async function uploadLocal(companyId: string, docId: string, id: string, fileName: string, mime: string | undefined, number: string) {
  const blob = await loadFile(id)
  if (!blob) throw new Error(`The file ${fileName} is no longer in this browser. Choose it again.`)
  const extension = (fileName.split('.').pop() ?? 'bin').toLowerCase()
  const path = `${companyId}/${docId}/${crypto.randomUUID()}.${extension}`
  await uploadFile(path, new File([blob], fileName, { type: mime || blob.type }))
  await rpc('add_document_version', { p_document: docId, p_path: path, p_file_name: fileName, p_mime: mime ?? '', p_size: blob.size, p_note: number })
  await deleteFile(id).catch(() => undefined)
}

/** Makes the stored documents match `after`. `category` says what kind of paper this is. */
async function saveGroup(
  companyId: string, category: (d: PartyDocument) => string, confidentiality: 'internal' | 'confidential', before: PartyDocument[], after: PartyDocument[],
  entity: { type: string; id: string } = { type: 'company', id: companyId }, extra: Row = {},
  /** 'coded': everything except new documents left without a code. 'blank': only those. 'all': both. */
  pass: 'coded' | 'blank' | 'all' = 'all',
) {
  const blankNew = (d: PartyDocument) => !d.docId && !(d.code ?? '').trim()
  if (pass === 'blank') after = after.filter(blankNew)
  else if (pass === 'coded') after = after.filter((d) => !blankNew(d))
  if (pass !== 'blank') for (const old of before) {
    if (old.docId && !after.some((d) => d.docId === old.docId)) {
      const row = (await list('documents', { id: old.docId }))[0]
      if (row) await update('documents', { id: old.docId }, { archived_at: new Date().toISOString() }, row.row_version)
    }
  }
  for (const d of after) {
    const sequence = [...(d.history ?? []), d]
    const hasNewFile = sequence.some((v) => isLocal(v.id))
    const previous = before.find((b) => b.docId && b.docId === d.docId)
    const entry = d as RegistrationEntry
    if (!d.docId) {
      // A registration with neither number nor file is just an empty slot.
      if (!(d.number ?? '').trim() && !hasNewFile) continue
      const doc = await insert('documents', { ...extra, company_id: companyId, entity_type: entity.type, entity_id: entity.id, title: d.type, category: category(d), number: (d.number ?? '').trim(), ...((d.code ?? '').trim() ? { code: (d.code ?? '').trim() } : {}), confidentiality })
      for (const v of sequence) if (isLocal(v.id)) await uploadLocal(companyId, doc.id, v.id!, v.fileName, v.mime, v.number ?? '')
      void entry
      continue
    }
    if (hasNewFile) for (const v of sequence) if (isLocal(v.id)) await uploadLocal(companyId, d.docId, v.id!, v.fileName, v.mime, v.number ?? '')
    if (pass !== 'blank' && previous && ((previous.number ?? '') !== (d.number ?? '').trim() || previous.type !== d.type)) {
      const row = (await list('documents', { id: d.docId }))[0]
      await update('documents', { id: d.docId }, { number: (d.number ?? '').trim(), title: d.type }, row?.row_version)
    }
  }
}

export async function savePapers(companyId: string, ownerIds: Record<string, string>, before: Papers | null, after: Papers) {
  const none: PartyDocument[] = []
  // Documents with a typed or generated code go in first, so a document left blank (which takes the next free code)
  // can never take a code someone chose for another document in the same save.
  for (const pass of ['coded', 'blank'] as const) {
    await saveGroup(companyId, (d) => REG + (d as RegistrationEntry).key, 'internal', before?.registrations ?? none, after.registrations, undefined, {}, pass)
    await saveGroup(companyId, (d) => d.type, 'internal', before?.documents ?? none, after.documents, undefined, {}, pass)
    for (const [tempId, docs] of Object.entries(after.ownerDocuments)) {
      const real = ownerIds[tempId]
      if (real) await saveGroup(companyId, () => OWNER + real, 'confidential', before?.ownerDocuments[real] ?? none, docs, undefined, {}, pass)
    }
  }
}

/* ------------------------------------------------------------------ branches and departments */

async function partiesOf(actor: Actor, companyId: string, docs: Row[]) {
  const people = await lookups({ ...actor, companyId })
  const versions = docs.length ? await list('document_versions', { company_id: companyId }, 'version_no') : []
  const who = (id: string | null) => (id ? people.who(id) : '')
  return (d: Row) => toParty(d, versions.filter((v) => v.document_id === d.id), who)
}

/** Papers of every branch of the company, by branch id. */
export async function loadBranchPapers(actor: Actor, companyId: string): Promise<Record<string, PartyDocument[]>> {
  const docs = await list('documents', { company_id: companyId, entity_type: 'branch', archived_at: null }, 'created_at')
  const party = await partiesOf(actor, companyId, docs)
  const out: Record<string, PartyDocument[]> = {}
  for (const d of docs) (out[d.entity_id] ??= []).push(party(d))
  return out
}
export const saveBranchPapers = (companyId: string, branchId: string, before: PartyDocument[], after: PartyDocument[]) =>
  saveGroup(companyId, (d) => d.type, 'internal', before, after, { type: 'branch', id: branchId })

/** Papers of every department of the company, by department id. */
export async function loadDepartmentPapers(actor: Actor, companyId: string): Promise<Record<string, PartyDocument[]>> {
  const docs = (await list('documents', { company_id: companyId, entity_type: 'company', archived_at: null }, 'created_at')).filter((d) => String(d.category).startsWith('department:'))
  const party = await partiesOf(actor, companyId, docs)
  const out: Record<string, PartyDocument[]> = {}
  for (const d of docs) (out[String(d.category).slice('department:'.length)] ??= []).push(party(d))
  return out
}
export const saveDepartmentPapers = (companyId: string, departmentId: string, before: PartyDocument[], after: PartyDocument[]) =>
  saveGroup(companyId, () => 'department:' + departmentId, 'internal', before, after, { type: 'company', id: companyId }, { department_id: departmentId })
