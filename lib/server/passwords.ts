// Password storage for class passwords and school admin passwords.
// SERVER ONLY.
//
// Three formats exist in the database today:
//   1. bcrypt ("$2a$..."/"$2b$...")   - what everything is stored as from now on
//   2. legacy "simpleHash"            - "<hex>_<length>_<base64 of the password>",
//      written by old teacher password setup. The base64 part IS the password,
//      so it was readable by anyone who saw the column.
//   3. plain text                     - admin-set passwords and defaults ("welcome")
// verifyStoredPassword accepts all three so nobody is locked out, and reports
// needsUpgrade so the caller can re-save a legacy value as bcrypt right after
// a successful login. Over time every stored password becomes bcrypt.

import bcrypt from 'bcryptjs'
import { timingSafeEqual } from 'crypto'

const BCRYPT_COST = 10

export function isBcryptHash(stored: string): boolean {
  return /^\$2[aby]\$\d{2}\$/.test(stored)
}

/** The old reversible format. Kept only to recognise and upgrade it. */
function legacySimpleHash(password: string): string {
  let hash = 0
  for (let i = 0; i < password.length; i++) {
    hash = ((hash << 5) - hash) + password.charCodeAt(i)
    hash = hash & hash
  }
  return hash.toString(16) + '_' + password.length + '_' + Buffer.from(password).toString('base64')
}

function isLegacySimpleHash(stored: string): boolean {
  return /^-?[0-9a-f]+_\d+_[A-Za-z0-9+/=]+$/.test(stored)
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST)
}

export async function verifyStoredPassword(
  input: string,
  stored: string | null | undefined
): Promise<{ ok: boolean; needsUpgrade: boolean }> {
  if (!stored || typeof input !== 'string' || input.length === 0) return { ok: false, needsUpgrade: false }
  if (isBcryptHash(stored)) {
    return { ok: await bcrypt.compare(input, stored), needsUpgrade: false }
  }
  if (isLegacySimpleHash(stored) && safeEqual(legacySimpleHash(input), stored)) {
    return { ok: true, needsUpgrade: true }
  }
  if (safeEqual(input, stored)) return { ok: true, needsUpgrade: true }
  return { ok: false, needsUpgrade: false }
}
