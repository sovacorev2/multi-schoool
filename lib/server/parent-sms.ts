// One SMS to the parent of one learner. SERVER ONLY. Shared by the results
// SMS and the reminders, so both obey the same rules:
//  * the number is the one saved for the learner, never one from the browser
//  * the school must be active and have SMS switched on
//  * the test school only reaches the team's own numbers
// The caller must already have checked who is logged in.

import { createClient } from '@/lib/supabase/server'
import { logActivity, type ClassAccess } from '@/lib/server/access'
import { sendTextSms } from '@/lib/server/sms'
import { isAllowedTestPhone, isTestSchool } from '@/lib/test-school'

export type SmsResult = { success: boolean; error?: string; status: number }

export async function sendParentSms(
  access: ClassAccess,
  learner: { name: string; parent_phone: string | null },
  message: string,
  what: string,
): Promise<SmsResult> {
  if (!access.schoolActive) return { success: false, error: 'School account is locked', status: 403 }
  const supabase = await createClient()
  const { data: school } = await supabase.from('schools').select('code, feature_bulk_sms').eq('id', access.schoolId).single()
  if (school?.feature_bulk_sms !== true) return { success: false, error: 'SMS is not enabled for this school', status: 403 }
  if (!learner.parent_phone) return { success: false, error: 'No parent phone number saved for this learner', status: 400 }
  if (isTestSchool(school.code) && !isAllowedTestPhone(learner.parent_phone, process.env.TEST_SCHOOL_PHONES)) {
    return { success: false, error: 'Test school: SMS only go to the team numbers.', status: 403 }
  }
  const result = await sendTextSms(learner.parent_phone, message.trim())
  await logActivity({
    schoolId: access.schoolId,
    classId: access.classId,
    action: result.success ? 'sms_sent' : 'sms_failed',
    details: `${what} SMS to parent of ${learner.name}`,
    actor: access.actor,
  })
  return { ...result, status: result.success ? 200 : 502 }
}
