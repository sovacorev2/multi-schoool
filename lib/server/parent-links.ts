// Private links to parent pages. SERVER ONLY.
//
// A link is the key to one child's results, so browsers cannot read the
// parent_links table (scripts/037). Staff get a link only through the actions
// in app/actions/parent-portal.ts; a parent must also know the last 4 digits
// of the phone number the link was made for.

import { cache } from 'react'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { COOKIE_OPTIONS, createSignedValue, readSignedValue } from '@/lib/auth-cookies'
import { whatsappNumber } from '@/lib/national-exams'
import { isLinkToken, linkPath, linkProblem, MAX_WRONG_TRIES, newLinkToken, openedSince, PHONE_REMEMBERED_SECONDS, type LinkProblem } from '@/lib/parent-portal'

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] : v) ?? null
const CHUNK = 100

export interface PortalSettings {
  on: boolean
  positions: boolean
}

/** Parent page switches of a school. Off if migration 037 has not run yet. */
export async function portalSettings(schoolId: string): Promise<PortalSettings> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('schools').select('feature_parent_portal, parent_positions, is_active').eq('id', schoolId).maybeSingle()
  if (error) console.error('[parent-portal] switches:', error.message)
  return { on: data?.feature_parent_portal === true && data.is_active !== false, positions: data?.parent_positions !== false }
}

export interface LinkLearner {
  id: string
  parent_phone: string | null
  status?: string | null
}

export interface LinkRow {
  learner_id: string
  token: string
  phone: string
  wrong_tries: number
  last_opened_at: string | null
}

export async function readLinks(learnerIds: string[]): Promise<Map<string, LinkRow>> {
  const supabase = await createClient()
  const out = new Map<string, LinkRow>()
  for (let i = 0; i < learnerIds.length; i += CHUNK) {
    const { data, error } = await supabase
      .from('parent_links').select('learner_id, token, phone, wrong_tries, last_opened_at').in('learner_id', learnerIds.slice(i, i + CHUNK))
    if (error) throw new Error(`parent links: ${error.message}`)
    for (const row of (data || []) as LinkRow[]) out.set(row.learner_id, row)
  }
  return out
}

/**
 * The link of every learner who can have one (still in the school, with a
 * Kenyan mobile number), making the missing ones. A link made for an older
 * phone number is replaced, so the old one stops working.
 */
export async function ensureLinks(learners: LinkLearner[], actor: string): Promise<Record<string, string>> {
  const due = new Map<string, string>()
  for (const l of learners) {
    const phone = whatsappNumber(l.parent_phone)
    if (phone && l.status !== 'left') due.set(l.id, phone)
  }
  const ids = [...due.keys()]
  if (ids.length === 0) return {}

  const supabase = await createClient()
  const have = await readLinks(ids)
  const missing = ids.filter((id) => !have.has(id))
  const changed = ids.filter((id) => have.has(id) && have.get(id)!.phone !== due.get(id))
  if (missing.length > 0) {
    const rows = missing.map((id) => ({ learner_id: id, token: newLinkToken(), phone: due.get(id), created_by: actor }))
    const { error } = await supabase.from('parent_links').upsert(rows, { onConflict: 'learner_id', ignoreDuplicates: true })
    if (error) throw new Error(`parent links: ${error.message}`)
  }
  for (const id of changed) await replaceLink(id, due.get(id)!, actor, have.get(id)!.token)

  // Read back what was really saved: two people may have opened the class at once.
  const now = missing.length + changed.length > 0 ? await readLinks(ids) : have
  return Object.fromEntries([...now.values()].filter((r) => r.phone === due.get(r.learner_id)).map((r) => [r.learner_id, linkPath(r.token)]))
}

/** Gives a learner a new link; the one they had stops working at once. */
export async function replaceLink(learnerId: string, phone: string, actor: string, oldToken?: string): Promise<void> {
  const supabase = await createClient()
  const fresh = {
    token: newLinkToken(), phone, wrong_tries: 0, created_by: actor, created_at: new Date().toISOString(), last_opened_at: null,
  }
  const { error } = oldToken
    ? await supabase.from('parent_links').update(fresh).eq('learner_id', learnerId).eq('token', oldToken)
    : await supabase.from('parent_links').upsert({ learner_id: learnerId, ...fresh }, { onConflict: 'learner_id' })
  if (error) throw new Error(`parent links: ${error.message}`)
}

// ---- The parent's side ----------------------------------------------------

export interface ParentSchool {
  id: string
  name: string
  code: string
  tagline: string | null
  logoUrl: string | null
  color: string | null
  email: string | null
  phone: string | null
  reportCards: boolean
  positions: boolean
}

export interface ParentLink {
  id: string
  token: string
  phone: string
  wrongTries: number
  lastOpenedAt: string | null
  learner: { id: string; name: string; admissionNumber: string | null; className: string; classId: string }
  school: ParentSchool
}

export type LinkLookup = { ok: true; link: ParentLink } | { ok: false; problem: LinkProblem }

/**
 * The child behind a link, or why it may not be opened. Nothing here checks the
 * 4 digits. Read once per page view (the page and its title both need it).
 */
export const findLink = cache(async (token: unknown): Promise<LinkLookup> => {
  if (!isLinkToken(token)) return { ok: false, problem: 'closed' }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('parent_links')
    .select(`id, token, phone, wrong_tries, last_opened_at,
      learners:learner_id ( id, name, admission_number, parent_phone, status, class_id,
        classes:class_id ( id, name,
          schools:school_id ( id, name, code, tagline, logo_url, primary_color, email, phone, is_active, feature_report_cards, feature_parent_portal, parent_positions ) ) )`)
    .eq('token', token)
    .maybeSingle()
  if (error) throw new Error(`parent link: ${error.message}`)
  const learner = one(data?.learners as any)
  const cls = one(learner?.classes as any)
  const school = one(cls?.schools as any)
  if (!data || !learner || !cls || !school) return { ok: false, problem: 'closed' }

  const problem = linkProblem({
    linkPhone: data.phone,
    learnerPhone: learner.parent_phone,
    learnerStatus: learner.status,
    schoolActive: school.is_active !== false,
    portalOn: school.feature_parent_portal === true,
  })
  if (problem) return { ok: false, problem }
  return {
    ok: true,
    link: {
      id: data.id, token: data.token, phone: data.phone, wrongTries: data.wrong_tries, lastOpenedAt: data.last_opened_at,
      learner: { id: learner.id, name: learner.name, admissionNumber: learner.admission_number ?? null, className: cls.name, classId: cls.id },
      school: {
        id: school.id, name: school.name, code: school.code, tagline: school.tagline ?? null, logoUrl: school.logo_url ?? null,
        color: school.primary_color ?? null, email: school.email ?? null, phone: school.phone ?? null,
        reportCards: school.feature_report_cards === true, positions: school.parent_positions !== false,
      },
    },
  }
})

const COOKIE = 'parent_ok'

/** Has this phone already given the right 4 digits for this link? */
export async function phoneIsKnown(token: string): Promise<boolean> {
  const payload = readSignedValue((await cookies()).get(COOKIE)?.value)
  return payload?.role === 'parent' && payload.token === token
}

/** Server actions only. The cookie is sent back for this one link, never for the rest of the site. */
export async function rememberPhone(token: string): Promise<boolean> {
  const value = createSignedValue({ role: 'parent', token }, PHONE_REMEMBERED_SECONDS)
  if (!value) return false
  ;(await cookies()).set(COOKIE, value, { ...COOKIE_OPTIONS, maxAge: PHONE_REMEMBERED_SECONDS, path: linkPath(token) })
  return true
}

/**
 * Uses up one try before the answer is looked at, so many answers sent at the
 * same moment cannot get past the limit. 'again' means another answer was
 * being checked at that moment.
 */
export async function takeTry(link: ParentLink): Promise<'ok' | 'again' | 'blocked'> {
  if (link.wrongTries >= MAX_WRONG_TRIES) return 'blocked'
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('parent_links')
    .update({ wrong_tries: link.wrongTries + 1 })
    .eq('id', link.id).eq('token', link.token).eq('wrong_tries', link.wrongTries)
    .select('id')
  if (error) throw new Error(`parent link: ${error.message}`)
  return (data || []).length === 1 ? 'ok' : 'again'
}

/**
 * The page was opened: forget wrong tries when the digits were right, and note
 * the time for the school. Once an hour is enough, except for the first visit
 * after a release, which tells the school that this parent needs no reminder.
 */
export async function noteOpened(link: ParentLink, lastRelease: string | null, digitsWereRight = false): Promise<void> {
  const now = new Date()
  const last = link.lastOpenedAt
  const recent = !!last && now.getTime() - new Date(last).getTime() < 3600_000
  if (!digitsWereRight && recent && (!lastRelease || openedSince(last, lastRelease))) return
  const supabase = await createClient()
  const { error } = await supabase
    .from('parent_links')
    .update({ last_opened_at: now.toISOString(), ...(digitsWereRight ? { wrong_tries: 0 } : {}) })
    .eq('id', link.id).eq('token', link.token)
  if (error) console.error('[parent-portal] could not note the visit:', error.message)
}
