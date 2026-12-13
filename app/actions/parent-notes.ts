'use server'

// The teacher's message on the parent pages: one for the whole class and, if
// wanted, one about a single child. Parents see them with the exam once it is
// released. Class teacher or school admin only.

import { createClient } from '@/lib/supabase/server'
import { logActivity } from '@/lib/server/access'
import { examForStaff, learnersInExam } from '@/lib/server/parent-exams'
import { cleanNote } from '@/lib/parent-portal'

export interface ExamNotes {
  classNote: string
  learners: { id: string; name: string; note: string }[]
}

const NOT_READY = 'Messages are not ready yet. Please contact ShuleTech.'

export async function getExamNotes(sessionId: string): Promise<{ ok: true; notes: ExamNotes } | { ok: false; error: string }> {
  const found = await examForStaff(sessionId)
  if (!found.ok) return found
  const supabase = await createClient()
  try {
    const [learners, cls, own] = await Promise.all([
      learnersInExam(sessionId),
      supabase.from('parent_class_notes').select('body').eq('session_id', sessionId).maybeSingle(),
      supabase.from('parent_learner_notes').select('learner_id, body').eq('session_id', sessionId).limit(1000),
    ])
    const failed = cls.error || own.error
    if (failed) {
      console.error('[getExamNotes]', failed.message)
      return { ok: false, error: NOT_READY }
    }
    const byLearner = new Map((own.data || []).map((n) => [n.learner_id as string, n.body as string]))
    return { ok: true, notes: { classNote: cls.data?.body ?? '', learners: learners.map((l) => ({ id: l.id, name: l.name, note: byLearner.get(l.id) ?? '' })) } }
  } catch (err) {
    console.error('[getExamNotes]', err)
    return { ok: false, error: 'Could not load the messages. Please try again.' }
  }
}

/** Saves one message; empty text removes it. `learnerId` null means the whole class. */
export async function saveExamNote(sessionId: string, learnerId: string | null, text: string): Promise<{ success: boolean; error?: string }> {
  const body = cleanNote(text)
  if (body === null) return { success: false, error: 'The message is too long.' }
  const found = await examForStaff(sessionId)
  if (!found.ok) return { success: false, error: found.error }
  const { access, exam } = found
  try {
    let about = access.className
    if (learnerId !== null) {
      const learner = (await learnersInExam(sessionId)).find((l) => l.id === learnerId)
      if (!learner) return { success: false, error: 'This learner has no marks in this exam.' }
      about = learner.name
    }
    const supabase = await createClient()
    const row = { session_id: sessionId, body, signed_as: access.role === 'admin' ? 'school' : 'teacher', updated_by: access.actor, updated_at: new Date().toISOString() }
    const { error } = learnerId === null
      ? body
        ? await supabase.from('parent_class_notes').upsert(row, { onConflict: 'session_id' })
        : await supabase.from('parent_class_notes').delete().eq('session_id', sessionId)
      : body
        ? await supabase.from('parent_learner_notes').upsert({ ...row, learner_id: learnerId }, { onConflict: 'session_id,learner_id' })
        : await supabase.from('parent_learner_notes').delete().eq('session_id', sessionId).eq('learner_id', learnerId)
    if (error) {
      console.error('[saveExamNote]', error.message)
      return { success: false, error: 'The message was not saved. Please try again.' }
    }
    await logActivity({
      schoolId: access.schoolId, classId: access.classId, action: 'parent_message_saved', actor: access.actor,
      details: `${body ? 'Wrote' : 'Removed'} the message to parents: ${about}, ${exam.title}`,
    })
    return { success: true }
  } catch (err) {
    console.error('[saveExamNote]', err)
    return { success: false, error: 'The message was not saved. Please try again.' }
  }
}
