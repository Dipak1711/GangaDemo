/**
 * Where the screens get their data. With Supabase on, every rule is enforced by
 * the database and these only pass requests on.
 */
import { supabase } from '@/lib/supabase'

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
  let query: any = client().from(table).select('*')
  for (const [column, value] of Object.entries(filters)) query = value === null ? query.is(column, null) : query.eq(column, value)
  if (order) query = query.order(order.replace(/^-/, ''), { ascending: !order.startsWith('-') })
  return unwrap<Row[]>(await query.limit(limit)) ?? []
}

export async function insert(table: string, values: Row): Promise<Row> {
  return unwrap<Row[]>(await client().from(table).insert(values).select())![0]
}

/** With `version`, the change is refused if somebody else saved the record in the meantime. */
export async function update(table: string, filters: Filters, values: Row, version?: number): Promise<Row> {
  let query: any = client().from(table).update(values)
  for (const [column, value] of Object.entries(filters)) query = query.eq(column, value)
  if (version !== undefined) query = query.eq('row_version', version)
  const rows = unwrap<Row[]>(await query.select()) ?? []
  if (!rows.length) throw new Error('Not saved. Someone else may have changed it, or you are not allowed to. Reload and try again.')
  return rows[0]
}

export async function remove(table: string, filters: Filters): Promise<void> {
  let query: any = client().from(table).delete()
  for (const [column, value] of Object.entries(filters)) query = query.eq(column, value)
  const rows = unwrap<Row[]>(await query.select()) ?? []
  if (!rows.length) throw new Error('You are not allowed to remove this.')
}

export async function rpc<T = any>(name: string, args: Row): Promise<T> {
  return unwrap<T>((await client().rpc(name, args)) as any)
}

/** Puts a file in the private store; nothing is ever overwritten. */
export async function uploadFile(path: string, file: File): Promise<void> {
  const { error } = await client().storage.from('documents').upload(path, file, { contentType: file.type || undefined, upsert: false })
  if (error) throw new Error(friendly(error as { message: string }))
}

/** A short-lived address for a stored file. With a name, it downloads under that name. */
export async function fileUrl(path: string, downloadAs?: string): Promise<string> {
  const { data, error } = await client().storage.from('documents').createSignedUrl(path, 60, downloadAs ? { download: downloadAs } : undefined)
  if (error || !data) throw new Error('Could not open the file.')
  return data.signedUrl
}
