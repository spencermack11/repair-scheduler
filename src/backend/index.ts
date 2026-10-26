import { demoBackend } from './demo'
import { supabaseBackend } from './supabase'
import type { Backend } from './types'

// Live when the Supabase settings are present (same .env values as the elevator scheduler), otherwise demo mode.
export function pickBackend(): Backend {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  return url && key ? supabaseBackend(url, key) : demoBackend()
}
