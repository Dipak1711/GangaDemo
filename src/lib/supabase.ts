import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/**
 * Set only when Supabase is switched on in .env.local. While it is null the app
 * runs as the browser demo with its built-in accounts and data.
 */
export const supabase = import.meta.env.VITE_SUPABASE_LOGIN === 'true' && url && anonKey ? createClient(url, anonKey) : null
