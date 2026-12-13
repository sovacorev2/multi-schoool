import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getClassAccess, isUuid } from '@/lib/server/access'
import { SMS_MAX_LENGTH } from '@/lib/server/sms'
import { sendParentSms } from '@/lib/server/parent-sms'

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

  const { status, ...result } = await sendParentSms(access, learner, message, 'Results')
  return NextResponse.json(result, { status })
}
