'use server'

import { findLink, noteOpened, rememberPhone, takeTry } from '@/lib/server/parent-links'
import { fourDigits, MAX_WRONG_TRIES } from '@/lib/parent-portal'

// The only thing a parent can send us: the last 4 digits of their number.

/** A reason, not a sentence: the page says it in the parent's language. */
export type OpenProblem =
  | { reason: 'needFour' | 'closed' | 'tooMany' | 'again' | 'notReady' | 'noCheck' }
  | { reason: 'wrongDigits'; left: number }

export async function openParentPage(token: string, typed: string): Promise<{ ok: true } | ({ ok: false } & OpenProblem)> {
  const digits = fourDigits(typed)
  if (!digits) return { ok: false, reason: 'needFour' }
  try {
    const found = await findLink(token)
    if (!found.ok) return { ok: false, reason: 'closed' }
    const turn = await takeTry(found.link)
    if (turn === 'blocked') return { ok: false, reason: 'tooMany' }
    if (turn === 'again') return { ok: false, reason: 'again' }
    if (found.link.phone.slice(-4) !== digits) {
      const left = MAX_WRONG_TRIES - found.link.wrongTries - 1
      return left === 0 ? { ok: false, reason: 'tooMany' } : { ok: false, reason: 'wrongDigits', left }
    }
    if (!(await rememberPhone(found.link.token))) return { ok: false, reason: 'notReady' }
    await noteOpened(found.link, null, true)
    return { ok: true }
  } catch (err) {
    console.error('[parent-access]', err)
    return { ok: false, reason: 'noCheck' }
  }
}
