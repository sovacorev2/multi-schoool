// Signed, tamper-proof login cookies. SERVER ONLY: import this from server
// actions and route handlers, never from a client component.
//
// Why: the admin/teacher cookies used to be plain JSON such as
// {"authenticated":true,"role":"admin"}. httpOnly stops page scripts from
// reading them, but anyone can still type that value into their own browser
// (or curl) and every server-side check accepted it. Each cookie value is now
// "<base64url payload>.<HMAC-SHA256 signature>", and a value whose signature
// does not match, or whose expiry has passed, is treated as "not logged in".
//
// Old unsigned cookies simply fail verification, so after this ships every
// admin/teacher logs in once more. Nothing else changes for them.

import { createHmac, randomUUID, timingSafeEqual } from 'crypto'

export const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 8 // 8 hours, same as before

export type AuthPayload =
  | { role: 'admin'; schoolId: string | null }
  // teacherId: the teacher matched to the class at class-password login (if
  // any), so PIN-managed schools can apply that teacher's subject limits.
  | { role: 'class'; classId: string; schoolId: string | null; teacherId?: string | null }
  | { role: 'teacher'; teacherId: string; schoolId: string; name: string }
  // staffId and key are absent for the shared password. The server checks them
  // against staff_accounts on every request (lib/server/staff.ts).
  | { role: 'super_admin'; staffId?: string; key?: string }
  // One parent link, on a phone that gave the right last 4 digits.
  | { role: 'parent'; token: string }

type Stamped = AuthPayload & { exp: number }

function getSecret(): string | null {
  // A dedicated secret is preferred. The service-role key is an acceptable
  // fallback: it is server-only and already required by lib/supabase/server.
  // There is deliberately NO fallback to the anon key, which is public.
  return process.env.AUTH_COOKIE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || null
}

function sign(data: string, secret: string): string {
  return createHmac('sha256', secret).update(`auth-cookie-v1.${data}`).digest('base64url')
}

/** Returns the cookie value, or null if no signing secret is configured
 * (callers must then refuse the login rather than set an unsigned cookie). */
export function createSignedValue(payload: AuthPayload, maxAgeSeconds = COOKIE_MAX_AGE_SECONDS): string | null {
  const secret = getSecret()
  if (!secret) {
    console.error('[auth-cookies] No AUTH_COOKIE_SECRET or SUPABASE_SERVICE_ROLE_KEY set; refusing to issue a login cookie')
    return null
  }
  const stamped: Stamped = { ...payload, exp: Math.floor(Date.now() / 1000) + maxAgeSeconds }
  const data = Buffer.from(JSON.stringify(stamped)).toString('base64url')
  return `${data}.${sign(data, secret)}`
}

/** Verifies signature and expiry. Returns the payload or null. */
export function readSignedValue(value: string | undefined | null): AuthPayload | null {
  if (!value) return null
  const secret = getSecret()
  if (!secret) return null

  const dot = value.lastIndexOf('.')
  if (dot <= 0) return null
  const data = value.slice(0, dot)
  const given = Buffer.from(value.slice(dot + 1))
  const expected = Buffer.from(sign(data, secret))
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null

  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as Stamped
    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) return null
    const { exp: _exp, ...payload } = parsed
    return payload as AuthPayload
  } catch {
    return null
  }
}

export const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  maxAge: COOKIE_MAX_AGE_SECONDS,
  path: '/',
}

/** Marks a login or logout in a cookie the page can read (it holds a random
 * value, nothing secret), so an open page stops using the previous login's
 * school pass. See lib/supabase/read-pass-fetch.ts. */
export function stampLoginChange(store: { set: (name: string, value: string, options: object) => unknown }): void {
  store.set('login_rev', randomUUID(), { ...COOKIE_OPTIONS, httpOnly: false })
}
