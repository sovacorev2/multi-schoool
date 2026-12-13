'use server'

import { createClient } from '@/lib/supabase/server'
import { logActivity, schoolAdminActor } from '@/lib/server/access'
import { loadSchoolSubjects } from '@/lib/server/school-subjects'
import {
  alignSubjects, findClashes, isStandardCode, OTHER, standardLabel, SUBJECT_LEVELS, subjectKey, subjectLevel, subjectsByLevel,
  type LevelSubjects, type SubjectLevel,
} from '@/lib/standard-subjects'

// Admin Portal > Subjects: say which standard subject each of the school's
// subjects is, and the order they print in. School admin only. Nothing here
// changes a subject's name, marks, teachers or timetable.

const LOGIN_AGAIN = 'Please log in as the school admin again.'
const COULD_NOT_READ = 'Could not read the subjects. Please try again.'

export interface SchoolSubjectList {
  classes: { id: string; name: string }[]
  levels: LevelSubjects[]
}

export async function getSchoolSubjects(schoolId: string): Promise<{ ok: true; data: SchoolSubjectList } | { ok: false; error: string }> {
  if (!(await schoolAdminActor(schoolId))) return { ok: false, error: LOGIN_AGAIN }
  const school = await loadSchoolSubjects(schoolId)
  if (!school) return { ok: false, error: COULD_NOT_READ }
  return { ok: true, data: { classes: school.classes, levels: subjectsByLevel(school.classes, school.rows) } }
}

async function inChunks(ids: string[], run: (chunk: string[]) => PromiseLike<{ error: unknown }>): Promise<boolean> {
  for (let i = 0; i < ids.length; i += 100) if ((await run(ids.slice(i, i + 100))).error) return false
  return true
}

/** Save which standard subject (or OTHER) each spelling of a level is. */
export async function saveSubjectMatches(
  schoolId: string,
  level: SubjectLevel,
  matches: { name: string; code: string }[],
): Promise<{ success: boolean; error?: string }> {
  const actor = await schoolAdminActor(schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  if (!Array.isArray(matches) || matches.some((m) => typeof m?.name !== 'string' || (m.code !== OTHER && !isStandardCode(m.code)))) {
    return { success: false, error: 'Choose a subject from the list for every name.' }
  }
  const school = await loadSchoolSubjects(schoolId)
  if (!school) return { success: false, error: COULD_NOT_READ }
  const own = subjectsByLevel(school.classes, school.rows).find((l) => l.level === level)
  const codes = new Map(matches.map((m) => [subjectKey(m.name), m.code]))
  if (!own || own.spellings.length !== codes.size || own.spellings.some((s) => !codes.has(s.name))) {
    return { success: false, error: 'The subjects have changed since you opened this page. Refresh it and try again.' }
  }
  const clash = findClashes(own.spellings.map((s) => ({ ...s, code: codes.get(s.name)! })))[0]
  if (clash) {
    const cls = school.classes.find((c) => c.id === clash.classId)?.name
    return { success: false, error: `${clash.names.join(' and ')} are both in ${cls}, so they cannot both be ${standardLabel(clash.code, level)}.` }
  }

  const levelClasses = new Set(school.classes.filter((c) => subjectLevel(c.name) === level).map((c) => c.id))
  const changed = school.rows.filter((r) => levelClasses.has(r.class_id) && r.standard_code !== codes.get(subjectKey(r.name)))
  if (changed.length === 0) return { success: true }
  const supabase = await createClient()
  // Empty them first, so two subjects can swap. If it stops half way they are
  // simply waiting to be confirmed again.
  const emptied = await inChunks(changed.filter((r) => r.standard_code).map((r) => r.id), (ids) =>
    supabase.from('subjects').update({ standard_code: null }).in('id', ids))
  let saved = emptied
  for (const code of new Set(changed.map((r) => codes.get(subjectKey(r.name))!))) {
    if (!saved) break
    saved = await inChunks(changed.filter((r) => codes.get(subjectKey(r.name)) === code).map((r) => r.id), (ids) =>
      supabase.from('subjects').update({ standard_code: code }).in('id', ids))
  }
  if (!saved) return { success: false, error: 'Not everything was saved. Check the list and press Confirm again.' }

  const names = [...new Set(changed.map((r) => subjectKey(r.name)))]
  await logActivity({
    schoolId, action: 'subjects_matched', actor,
    details: `${SUBJECT_LEVELS.find((l) => l.level === level)?.label}: ${names.map((n) => `${n} = ${codes.get(n) === OTHER ? 'not on the list' : standardLabel(codes.get(n)!, level)}`).join('; ')}`,
  })
  return { success: true }
}

/** Save the order the subjects of a level print in. `names` is the whole list, first to last. */
export async function saveSubjectOrder(schoolId: string, level: SubjectLevel, names: string[]): Promise<{ success: boolean; error?: string }> {
  const actor = await schoolAdminActor(schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  if (!Array.isArray(names) || names.some((n) => typeof n !== 'string')) return { success: false, error: 'Nothing was saved.' }
  const school = await loadSchoolSubjects(schoolId)
  if (!school) return { success: false, error: COULD_NOT_READ }
  const levelClasses = new Set(school.classes.filter((c) => subjectLevel(c.name) === level).map((c) => c.id))
  const aligned = alignSubjects(school.rows.filter((r) => levelClasses.has(r.class_id)))
  if (new Set(names).size !== names.length || names.length !== aligned.names.length || aligned.names.some((n) => !names.includes(n))) {
    return { success: false, error: 'The subjects have changed since you opened this page. Refresh it and try again.' }
  }
  const supabase = await createClient()
  for (const [i, name] of names.entries()) {
    const ids = aligned.subjects.filter((s) => s.name === name && s.sort_order !== i + 1).map((s) => s.id)
    if (!(await inChunks(ids, (chunk) => supabase.from('subjects').update({ sort_order: i + 1 }).in('id', chunk)))) {
      return { success: false, error: 'Not all of the new order was saved. Please save it again.' }
    }
  }
  await logActivity({ schoolId, action: 'subjects_ordered', actor, details: `${SUBJECT_LEVELS.find((l) => l.level === level)?.label}: ${names.join(', ')}` })
  return { success: true }
}
