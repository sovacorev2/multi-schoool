import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getClassAccess, isUuid, logActivity } from '@/lib/server/access'
import { sendTextSms, SMS_MAX_LENGTH } from '@/lib/server/sms'
import { isAllowedTestPhone, isTestSchool } from '@/lib/test-school'

// Sends one results SMS to a learner's parent.
//
// SECURITY: this used to accept any {mobile, message} from anyone, i.e. a
// free open SMS relay on ShuleTech's paid account. Now:
//  * the caller must be logged in to the learner's class (or be its admin)
//  * the number is the learner's stored parent_phone, never one from the browser
//  * the school must have bulk SMS enabled and be active
export async function POST(req: NextRequest) {
  let body: { learnerId?: unknown; message?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 })
  }
  const { learnerId, message } = body
  if (!isUuid(learnerId) || typeof message !== 'string' || !message.trim() || message.length > SMS_MAX_LENGTH) {
    return NextResponse.json({ success: false, error: 'learnerId and a message are required' }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: learner } = await supabase
    .from('learners')
    .select('id, name, class_id, parent_phone')
    .eq('id', learnerId)
    .maybeSingle()
  if (!learner) return NextResponse.json({ success: false, error: 'Learner not found' }, { status: 404 })

  const access = await getClassAccess(learner.class_id)
  if (!access) return NextResponse.json({ success: false, error: 'Your login has expired. Please log in again.' }, { status: 401 })
  if (!access.schoolActive) return NextResponse.json({ success: false, error: 'School account is locked' }, { status: 403 })

  const { data: school } = await supabase.from('schools').select('code, feature_bulk_sms').eq('id', access.schoolId).single()
  if (school?.feature_bulk_sms !== true) {
    return NextResponse.json({ success: false, error: 'SMS is not enabled for this school' }, { status: 403 })
  }
  if (!learner.parent_phone) {
    return NextResponse.json({ success: false, error: 'No parent phone number saved for this learner' }, { status: 400 })
  }

  if (isTestSchool(school.code) && !isAllowedTestPhone(learner.parent_phone, process.env.TEST_SCHOOL_PHONES)) {
    return NextResponse.json({ success: false, error: 'Test school: SMS only go to the team numbers.' }, { status: 403 })
  }

  const result = await sendTextSms(learner.parent_phone, message.trim())
  await logActivity({
    schoolId: access.schoolId,
    classId: access.classId,
    action: result.success ? 'sms_sent' : 'sms_failed',
    details: `Results SMS to parent of ${learner.name}`,
    actor: access.actor,
  })
  return NextResponse.json(result, { status: result.success ? 200 : 502 })
}
