// The school pass: a short-lived token the database checks on every read
// made directly from the browser. SERVER ONLY.
//
// Pages read learners, marks and teacher details straight from Supabase with
// the public key. Migration 030 makes the database return those rows only to
// a request whose token names the same school. The token is signed here from
// the caller's own login cookie, so a browser cannot choose the school.
//
// The role stays "anon": the pass can read nothing that the rules do not
// allow for that school, and it can never write.

import { createHmac } from 'crypto'
import type { Identity } from './access'

export const READ_PASS_SECONDS = 15 * 60

const encode = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url')

/** The one school this login belongs to, or null. classSchoolId is the school
 * of the class in a class login whose cookie does not carry the school. */
export function schoolOfIdentity(id: Identity, classSchoolId: string | null = null): string | null {
  return id.pinTeacher?.schoolId ?? id.classLogin?.schoolId ?? (id.classLogin ? classSchoolId : null) ?? id.adminSchoolId
}

/** Returns the signed token, or null when SUPABASE_JWT_SECRET is not set. */
export function createReadPass(schoolId: string, nowSeconds = Math.floor(Date.now() / 1000)): string | null {
  const secret = process.env.SUPABASE_JWT_SECRET?.trim()
  if (!secret) return null
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ role: 'anon', school_id: schoolId, exp: nowSeconds + READ_PASS_SECONDS })}`
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`
}
