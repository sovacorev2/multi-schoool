'use server'

import { findLink, noteOpened, rememberPhone, takeTry } from '@/lib/server/parent-links'
import { fourDigits, MAX_WRONG_TRIES } from '@/lib/parent-portal'

// The only thing a parent can send us: the last 4 digits of their number.

export async function openParentPage(token: string, typed: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const digits = fourDigits(typed)
  if (!digits) return { ok: false, error: 'Enter 4 numbers.' }
  try {
    const found = await findLink(token)
    if (!found.ok) return { ok: false, error: 'This link no longer works. Please ask the school for a new one.' }
    const turn = await takeTry(found.link)
    if (turn === 'blocked') return { ok: false, error: 'Too many wrong tries. Please ask the school for a new link.' }
    if (turn === 'again') return { ok: false, error: 'Please try again.' }
    if (found.link.phone.slice(-4) !== digits) {
      const left = MAX_WRONG_TRIES - found.link.wrongTries - 1
      return { ok: false, error: left === 0
        ? 'Too many wrong tries. Please ask the school for a new link.'
        : `Those are not the last 4 digits of the number the school has.${left <= 3 ? ` ${left} ${left === 1 ? 'try' : 'tries'} left.` : ''}` }
    }
    if (!(await rememberPhone(found.link.token))) return { ok: false, error: 'This page is not ready yet. Please try again later.' }
    await noteOpened(found.link, true)
    return { ok: true }
  } catch (err) {
    console.error('[parent-access]', err)
    return { ok: false, error: 'Could not check the number. Please try again.' }
  }
}
