import type { SupabaseClient } from '@supabase/supabase-js'

export interface Account {
  id: string
  email: string
  name: string
}
type Result = { ok: true; account: Account } | { ok: false; error: string }

const UNREACHABLE = 'Could not reach the server. Check your connection and try again.'

/**
 * The signed-in account, if it may use the app. While data is still kept in the
 * browser, roles cannot be applied to it, so only System Administrators get in.
 */
export async function readAccount(client: SupabaseClient, id: string): Promise<Result> {
  const [profile, admin] = await Promise.all([
    client.from('user_profiles').select('display_name, email, status').eq('id', id).maybeSingle(),
    client.from('system_admins').select('user_id').eq('user_id', id).maybeSingle(),
  ])
  if (profile.error || admin.error) return { ok: false, error: UNREACHABLE }
  if (!profile.data || profile.data.status !== 'active') return { ok: false, error: 'This account is disabled. Contact an administrator.' }
  if (!admin.data) return { ok: false, error: 'This account has no access yet. For now only a System Administrator can sign in.' }
  return { ok: true, account: { id, email: profile.data.email, name: profile.data.display_name || profile.data.email } }
}

export async function signIn(client: SupabaseClient, email: string, password: string): Promise<Result> {
  const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password })
  if (error || !data.user) return { ok: false, error: !error?.status || error.status >= 500 ? UNREACHABLE : error.status === 429 ? 'Too many attempts. Wait a minute and try again.' : 'Invalid email or password.' }
  const result = await readAccount(client, data.user.id)
  if (!result.ok) await client.auth.signOut({ scope: 'local' })
  return result
}

export async function changePassword(client: SupabaseClient, email: string, current: string, next: string): Promise<string | null> {
  const check = await client.auth.signInWithPassword({ email, password: current })
  if (check.error) return check.error.status === 400 ? 'Current password is incorrect.' : UNREACHABLE
  const { error } = await client.auth.updateUser({ password: next })
  return error ? error.message : null
}
