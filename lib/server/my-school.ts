// Which school the current login belongs to. SERVER ONLY.

import { createClient } from '@/lib/supabase/server'
import { getIdentity } from './access'
import { schoolOfIdentity } from './read-pass'

/** The school of the signed login cookie, or null when nobody is logged in. */
export async function getMySchoolId(): Promise<string | null> {
  const id = await getIdentity()
  let classSchoolId: string | null = null
  // Older class logins do not carry the school: look it up from the class.
  if (id.classLogin && !id.classLogin.schoolId) {
    const supabase = await createClient()
    const { data } = await supabase.from('classes').select('school_id').eq('id', id.classLogin.classId).maybeSingle()
    classSchoolId = data?.school_id ?? null
  }
  return schoolOfIdentity(id, classSchoolId)
}
