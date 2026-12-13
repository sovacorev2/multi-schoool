'use server'

// Who has not opened a released exam, and reminding them. Class teacher or
// school admin only. The reminder text is written here, never by the browser.

import { createClient } from '@/lib/supabase/server'
import { examForStaff, learnersInExam, type ExamLearner } from '@/lib/server/parent-exams'
import { ensureLinks, readLinks } from '@/lib/server/parent-links'
import { sendParentSms } from '@/lib/server/parent-sms'
import { MAX_WRONG_TRIES, openedSince } from '@/lib/parent-portal'
import { reminderSms, reminderWhatsapp } from '@/lib/results-message'
import { whatsappNumber } from '@/lib/national-exams'
import { SITE_URL } from '@/lib/site-url'

const REMIND_AGAIN_AFTER = 20 * 3600_000

export interface ParentVisit {
  learnerId: string
  name: string
  /** none: no usable number. blocked: too many wrong tries, needs a new link */
  state: 'none' | 'blocked' | 'waiting' | 'opened'
  remindedAt: string | null
  /** for wa.me; only while waiting */
  whatsapp: { phone: string; text: string } | null
}

export interface Visits {
  parents: ParentVisit[]
  /** the school can send SMS */
  sms: boolean
}

async function schoolOf(schoolId: string): Promise<{ name: string; sms: boolean }> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('schools').select('name, feature_bulk_sms').eq('id', schoolId).single()
  if (error) throw new Error(error.message)
  return { name: data.name, sms: data.feature_bulk_sms === true }
}

async function lastReminders(sessionId: string): Promise<Map<string, string>> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('parent_reminders').select('learner_id, sent_at').eq('session_id', sessionId).limit(1000)
  // Before migration 038 the list still works, without the reminder dates.
  if (error) console.error('[parent-reminders]', error.message)
  return new Map((data || []).map((r) => [r.learner_id as string, r.sent_at as string]))
}

export async function getVisits(sessionId: string, origin: string): Promise<{ ok: true; visits: Visits } | { ok: false; error: string }> {
  const found = await examForStaff(sessionId)
  if (!found.ok) return found
  const { access, exam } = found
  if (!exam.releasedAt) return { ok: false, error: 'Release the exam first.' }
  try {
    const learners = await learnersInExam(sessionId)
    const paths = await ensureLinks(learners, access.actor)
    const [rows, reminded, school] = await Promise.all([readLinks(Object.keys(paths)), lastReminders(sessionId), schoolOf(access.schoolId)])
    const site = /^https?:\/\/[\w.:-]+$/.test(origin) ? origin : SITE_URL
    const parents = learners.map((l): ParentVisit => {
      const row = paths[l.id] ? rows.get(l.id) : undefined
      const state = !row ? 'none' : openedSince(row.last_opened_at, exam.releasedAt!) ? 'opened' : row.wrong_tries >= MAX_WRONG_TRIES ? 'blocked' : 'waiting'
      return {
        learnerId: l.id, name: l.name, state, remindedAt: reminded.get(l.id) ?? null,
        whatsapp: state === 'waiting'
          ? { phone: row!.phone, text: reminderWhatsapp({ schoolName: school.name, learnerName: l.name, exam: exam.title, link: `${site}${paths[l.id]}` }) }
          : null,
      }
    })
    return { ok: true, visits: { parents, sms: school.sms } }
  } catch (err) {
    console.error('[getVisits]', err)
    return { ok: false, error: 'Could not check who has opened it. Please try again.' }
  }
}

async function waitingLearner(sessionId: string, learnerId: string) {
  const found = await examForStaff(sessionId)
  if (!found.ok) return found
  if (!found.exam.releasedAt) return { ok: false as const, error: 'Release the exam first.' }
  const learner: ExamLearner | undefined = (await learnersInExam(sessionId)).find((l) => l.id === learnerId)
  if (!learner) return { ok: false as const, error: 'This learner has no marks in this exam.' }
  return { ...found, learner, releasedAt: found.exam.releasedAt }
}

/** The WhatsApp message was opened on the teacher's phone: keep the day. */
export async function noteWhatsappReminder(sessionId: string, learnerId: string): Promise<void> {
  try {
    const found = await waitingLearner(sessionId, learnerId)
    if (!found.ok) return
    const supabase = await createClient()
    const { error } = await supabase.from('parent_reminders').upsert(
      { session_id: sessionId, learner_id: learnerId, channel: 'whatsapp', sent_by: found.access.actor, sent_at: new Date().toISOString() },
      { onConflict: 'session_id,learner_id' })
    if (error) console.error('[noteWhatsappReminder]', error.message)
  } catch (err) {
    console.error('[noteWhatsappReminder]', err)
  }
}

export type ReminderResult = { result: 'sent' | 'skipped' } | { result: 'failed'; error: string }

/** One reminder by SMS. Skips parents who have opened the page or were reminded today. */
export async function remindBySms(sessionId: string, learnerId: string): Promise<ReminderResult> {
  const failed = (error: string): ReminderResult => ({ result: 'failed', error })
  try {
    const found = await waitingLearner(sessionId, learnerId)
    if (!found.ok) return failed(found.error)
    const { access, exam, learner } = found
    if (!whatsappNumber(learner.parent_phone)) return failed('No usable phone number')
    const path = (await ensureLinks([learner], access.actor))[learnerId]
    const row = (await readLinks([learnerId])).get(learnerId)
    if (!path || !row) return failed('This learner has no link')
    if (openedSince(row.last_opened_at, found.releasedAt) || row.wrong_tries >= MAX_WRONG_TRIES) return { result: 'skipped' }

    // Claim the reminder before paying for it, so two people pressing the
    // button together send one SMS.
    const supabase = await createClient()
    const claim = { channel: 'sms', sent_by: access.actor, sent_at: new Date().toISOString() }
    const cutoff = new Date(Date.now() - REMIND_AGAIN_AFTER).toISOString()
    const again = await supabase.from('parent_reminders').update(claim)
      .eq('session_id', sessionId).eq('learner_id', learnerId).lt('sent_at', cutoff).select('learner_id')
    if (again.error) return failed('Reminders are not ready yet. Please contact ShuleTech.')
    if (again.data.length === 0) {
      const first = await supabase.from('parent_reminders').insert({ session_id: sessionId, learner_id: learnerId, ...claim })
      if (first.error?.code === '23505') return { result: 'skipped' }
      if (first.error) return failed('Could not send. Please try again.')
    }

    const school = await schoolOf(access.schoolId)
    const sent = await sendParentSms(access, learner, reminderSms({ schoolName: school.name, learnerName: learner.name, exam: exam.title, link: `${SITE_URL}${path}` }), 'Reminder')
    if (sent.success) return { result: 'sent' }
    await supabase.from('parent_reminders').delete().eq('session_id', sessionId).eq('learner_id', learnerId).eq('sent_at', claim.sent_at)
    return failed(sent.error || 'The SMS was not sent')
  } catch (err) {
    console.error('[remindBySms]', err)
    return failed('Could not send. Please try again.')
  }
}
