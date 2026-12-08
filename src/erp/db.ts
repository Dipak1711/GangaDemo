/**
 * Where the screens get their data. With Supabase on, every rule is enforced by
 * the database and these only pass requests on. In the demo they use local.ts.
 */
import { supabase } from '@/lib/supabase'
import * as local from '@/erp/local'

export type Row = Record<string, any>
export type Filters = Record<string, string | number | boolean | null>

export function client() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

/** A message a user can act on, from whatever the server said. */
export function friendly(error: { code?: string; message?: string }): string {
  if (error.code === '23505') return 'A record with these details already exists.'
  if (error.code === '23503') return 'This is linked to other records.'
  if (error.code === '23514' || error.code === '22P02') return 'One of the values is not valid.'
  if (error.code === '42501' && !/allowed|only|approver/i.test(error.message ?? '')) return 'You are not allowed to do this.'
  if (/failed to fetch|network/i.test(error.message ?? '')) return 'Could not reach the server. Check your connection.'
  return error.message || 'Something went wrong.'
}

type Listener = (action: 'Created' | 'Updated' | 'Deleted', table: string, row: Row) => void
let listener: Listener | undefined
/** Demo only: lets the Activity Log hear about changes. */
export const onChange = (next: Listener | undefined) => { listener = next }

function unwrap<T>(result: { data: unknown; error: any }): T {
  if (result.error) throw new Error(friendly(result.error))
  return result.data as T
}

export async function list(table: string, filters: Filters = {}, order?: string, limit = 1000): Promise<Row[]> {
  if (!supabase) return local.list(table, filters, order, limit)
  let query: any = client().from(table).select('*')
  for (const [column, value] of Object.entries(filters)) query = value === null ? query.is(column, null) : query.eq(column, value)
  if (order) query = query.order(order.replace(/^-/, ''), { ascending: !order.startsWith('-') })
  return unwrap<Row[]>(await query.limit(limit)) ?? []
}

export async function insert(table: string, values: Row): Promise<Row> {
  if (!supabase) {
    const row = local.insert(table, values)
    listener?.('Created', table, row)
    return row
  }
  return unwrap<Row[]>(await client().from(table).insert(values).select())![0]
}

/** With `version`, the change is refused if somebody else saved the record in the meantime. */
export async function update(table: string, filters: Filters, values: Row, version?: number): Promise<Row> {
  if (!supabase) {
    const row = local.update(table, filters, values, version)
    listener?.('Updated', table, row)
    return row
  }
  let query: any = client().from(table).update(values)
  for (const [column, value] of Object.entries(filters)) query = query.eq(column, value)
  if (version !== undefined) query = query.eq('row_version', version)
  const rows = unwrap<Row[]>(await query.select()) ?? []
  if (!rows.length) throw new Error('Not saved. Someone else may have changed it, or you are not allowed to. Reload and try again.')
  return rows[0]
}

export async function remove(table: string, filters: Filters): Promise<void> {
  if (!supabase) {
    local.remove(table, filters)
    listener?.('Deleted', table, {})
    return
  }
  let query: any = client().from(table).delete()
  for (const [column, value] of Object.entries(filters)) query = query.eq(column, value)
  const rows = unwrap<Row[]>(await query.select()) ?? []
  if (!rows.length) throw new Error('You are not allowed to remove this.')
}

export async function rpc<T = any>(name: string, args: Row): Promise<T> {
  if (!supabase) {
    const result = local.rpc(name, args) as T
    if (name === 'publish_announcement') listener?.('Updated', 'announcements', {})
    if (name.endsWith('_approval')) listener?.(name === 'submit_approval' ? 'Created' : 'Updated', 'approval requests', { name: args.p_title })
    return result
  }
  return unwrap<T>((await client().rpc(name, args)) as any)
}

/** Puts a file in the private store; nothing is ever overwritten. */
export async function uploadFile(path: string, file: File): Promise<void> {
  if (!supabase) return local.upload(path, file)
  const { error } = await supabase.storage.from('documents').upload(path, file, { contentType: file.type || undefined, upsert: false })
  if (error) throw new Error(friendly(error as { message: string }))
}

/** A short-lived address for a stored file. With a name, it downloads under that name. */
export async function fileUrl(path: string, downloadAs?: string): Promise<string> {
  if (!supabase) return URL.createObjectURL(await local.download(path))
  const { data, error } = await supabase.storage.from('documents').createSignedUrl(path, 60, downloadAs ? { download: downloadAs } : undefined)
  if (error || !data) throw new Error('Could not open the file.')
  return data.signedUrl
}
