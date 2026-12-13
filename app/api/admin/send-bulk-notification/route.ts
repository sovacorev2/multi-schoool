import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getSchoolAdmin, isUuid, logActivity } from '@/lib/server/access'
import { sendTextSms, normalizeKenyanMobile, SMS_MAX_LENGTH } from '@/lib/server/sms'
import { isAllowedTestPhone, isTestSchool } from '@/lib/test-school'

const MAX_CLASSES = 200

// Admin portal: SMS a message to the parents of every learner in chosen classes.
// SECURITY: used to run for anyone (any school, any message) on ShuleTech's
// paid SMS account. Now requires that school's signed admin login, and only
// sends to classes that belong to that school.
export async function POST(req: NextRequest) {
  let body: { schoolId?: unknown; message?: unknown; classIds?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }
  const { schoolId, message, classIds } = body
  if (
    !isUuid(schoolId) ||
    typeof message !== 'string' || !message.trim() || message.length > SMS_MAX_LENGTH - 120 ||
    !Array.isArray(classIds) || classIds.length === 0 || classIds.length > MAX_CLASSES || !classIds.every(isUuid)
  ) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }

  const admin = await getSchoolAdmin(schoolId)
  if (!admin) return NextResponse.json({ error: 'Please log in as the school admin again.' }, { status: 401 })

  const supabase = await createClient()
  const { data: school } = await supabase.from('schools').select('name, code, is_active').eq('id', schoolId).single()
  if (!school) return NextResponse.json({ error: 'School not found' }, { status: 404 })
  if (school.is_active === false) return NextResponse.json({ error: 'School account is locked' }, { status: 403 })

  // Only this school's classes, whatever the browser sent.
  const { data: classData } = await supabase.from('classes').select('id, name').in('id', classIds).eq('school_id', schoolId)
  const ownClassIds = (classData || []).map((c) => c.id)
  if (ownClassIds.length === 0) return NextResponse.json({ error: 'No classes found' }, { status: 400 })

  const { data: learners, error } = await supabase
    .from('learners')
    .select('id, name, parent_phone')
    .in('class_id', ownClassIds)
    .eq('status', 'active')
    .not('parent_phone', 'is', null)
  if (error) {
    console.error('[send-bulk-notification] error fetching learners:', error.message)
    return NextResponse.json({ error: 'Failed to fetch learners' }, { status: 500 })
  }

  // One SMS per parent number, even with several children.
  const phones = new Set<string>()
  for (const l of learners || []) {
    const n = normalizeKenyanMobile(l.parent_phone)
    if (n && (!isTestSchool(school.code) || isAllowedTestPhone(n, process.env.TEST_SCHOOL_PHONES))) phones.add(n)
  }
  if (phones.size === 0) {
    return NextResponse.json({ error: 'No learners with phone numbers found in selected classes' }, { status: 400 })
  }

  const formattedMessage = `${message.trim()}\n\n${school.name}\nPowered by Shuletech`
  let successCount = 0
  let failed = 0
  for (const phone of phones) {
    const r = await sendTextSms(phone, formattedMessage)
    if (r.success) successCount++
    else failed++
    // Small delay between sends to avoid provider rate limiting
    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  const classNames = (classData || []).map((c) => c.name).join(', ') || 'selected classes'
  await logActivity({
    schoolId,
    action: 'bulk_sms_sent',
    details: `Bulk SMS to ${successCount} parent(s) in ${classNames}${failed ? `, ${failed} failed` : ''}`,
    actor: admin.actor,
  })

  return NextResponse.json({
    success: true,
    totalRecipients: successCount,
    totalClasses: ownClassIds.length,
    failed,
    message: `Message sent to ${successCount} parent${successCount !== 1 ? 's' : ''} in ${classNames}${failed > 0 ? ` (${failed} failed)` : ''}`,
  })
}
