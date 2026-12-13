// Login throttling. SERVER ONLY.
//
// Without this, a script could try all 10,000 four-digit PINs, or guess
// class/admin passwords, as fast as the server answers. Failed attempts are
// recorded in auth_failed_attempts (scripts/026) per "scope:key" (for
// example "pin:<schoolId>:<ip>") and a key with too many recent failures is
// refused until the window passes.
//
// If the table is missing or the database errors, this FAILS OPEN (logins
// still work) and logs loudly: locking every school out of the system would
// be worse than a temporary loss of throttling.

import { headers } from 'next/headers'
import { createClient } from '@/lib/supabase/server'

const WINDOW_MINUTES = 15

export const LIMITS = {
  pin: 10, // per school + IP, 15 min
  classPassword: 10, // per class + IP
  adminPassword: 8, // per school + IP
  superAdmin: 5, // per IP
  staffEmail: 20, // per staff address, from anywhere
  staffLinkIp: 5, // "set your password" emails asked for, per IP
  staffLinkEmail: 3, // and per staff address
} as const

export async function clientIp(): Promise<string> {
  const h = await headers()
  // Vercel sets x-forwarded-for; the first entry is the real client.
  const fwd = h.get('x-forwarded-for')
  return (fwd?.split(',')[0] || h.get('x-real-ip') || 'unknown').trim().slice(0, 64)
}

/** True if this key has used up its failed attempts in the current window. */
export async function isLockedOut(key: string, limit: number): Promise<boolean> {
  try {
    const supabase = await createClient()
    const since = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString()
    const { count, error } = await supabase
      .from('auth_failed_attempts')
      .select('id', { count: 'exact', head: true })
      .eq('attempt_key', key)
      .gte('attempted_at', since)
    if (error) {
      console.error('[rate-limit] check failed, allowing login:', error.message)
      return false
    }
    return (count ?? 0) >= limit
  } catch (err) {
    console.error('[rate-limit] check failed, allowing login:', err)
    return false
  }
}

export async function recordFailure(key: string): Promise<void> {
  try {
    const supabase = await createClient()
    const { error } = await supabase.from('auth_failed_attempts').insert({ attempt_key: key })
    if (error) console.error('[rate-limit] could not record failure:', error.message)
  } catch (err) {
    console.error('[rate-limit] could not record failure:', err)
  }
}

/** Successful login: forget earlier failures for this key. */
export async function clearFailures(key: string): Promise<void> {
  try {
    const supabase = await createClient()
    await supabase.from('auth_failed_attempts').delete().eq('attempt_key', key)
  } catch {
    // best effort
  }
}

/**
 * For public endpoints that must stay open (payment prompts, onboarding
 * uploads): counts EVERY call, not just failures. Returns false once the key
 * has used its quota for the window.
 */
export async function consumeQuota(key: string, limit: number): Promise<boolean> {
  if (await isLockedOut(key, limit)) return false
  await recordFailure(key)
  return true
}

export const LOCKED_OUT_MESSAGE = `Too many wrong attempts. Please wait ${WINDOW_MINUTES} minutes and try again.`
