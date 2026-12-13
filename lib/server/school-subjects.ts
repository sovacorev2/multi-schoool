// Every subject of a school, with the class it belongs to. SERVER ONLY.

import { createClient } from '@/lib/supabase/server'
import { fetchAllRows } from '@/lib/fetch-all-rows'
import { SUBJECT_COLUMNS, type SubjectRow } from '@/lib/standard-subjects'

export interface SchoolSubjects {
  classes: { id: string; name: string }[]
  rows: SubjectRow[]
}

/** Null if it could not be read. The caller checks who is asking. */
export async function loadSchoolSubjects(schoolId: string): Promise<SchoolSubjects | null> {
  const supabase = await createClient()
  const { data: classes, error } = await supabase.from('classes').select('id, name').eq('school_id', schoolId).order('display_order')
  if (error || !classes) return null
  if (classes.length === 0) return { classes: [], rows: [] }
  try {
    const rows = await fetchAllRows<SubjectRow>((from, to) =>
      supabase.from('subjects').select(SUBJECT_COLUMNS).in('class_id', classes.map((c) => c.id)).order('id').range(from, to) as any)
    return { classes, rows }
  } catch {
    return null
  }
}
