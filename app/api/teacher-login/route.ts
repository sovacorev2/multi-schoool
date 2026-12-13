import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import bcrypt from 'bcryptjs'
import { createClient } from '@/lib/supabase/server'
import { createSignedValue, stampLoginChange, COOKIE_OPTIONS } from '@/lib/auth-cookies'
import { isUuid } from '@/lib/server/access'
import { clientIp, isLockedOut, recordFailure, clearFailures, LIMITS, LOCKED_OUT_MESSAGE } from '@/lib/server/rate-limit'

// Email + password teacher login (schools without PIN management).
// Was broken (createClient() not awaited, so every login threw) and had no
// brute-force protection. Now: throttled per school + IP, and it issues the
// same signed teacher login cookie as PIN login, so server actions can
// recognise the teacher.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  const schoolId = body?.schoolId

  if (!email || !password || !isUuid(schoolId) || email.length > 200 || password.length > 200) {
    return NextResponse.json({ error: 'Email, password, and school are required' }, { status: 400 })
  }

  const limitKey = `teacher-email:${schoolId}:${await clientIp()}`
  if (await isLockedOut(limitKey, LIMITS.classPassword)) {
    return NextResponse.json({ error: LOCKED_OUT_MESSAGE }, { status: 429 })
  }

  const supabase = await createClient()
  const { data: teacher } = await supabase
    .from('teacher_accounts')
    .select('id, email, first_name, last_name, password')
    .eq('email', email)
    .eq('school_id', schoolId)
    .eq('is_active', true)
    .maybeSingle()

  const ok = !!teacher?.password && (await bcrypt.compare(password, teacher.password))
  if (!teacher || !ok) {
    await recordFailure(limitKey)
    return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 })
  }
  await clearFailures(limitKey)

  const { data: assignments } = await supabase
    .from('teacher_assignments')
    .select('id, class_id, subject_id, is_active')
    .eq('user_id', teacher.id)
    .eq('school_id', schoolId)
    .eq('is_active', true)

  const classIds = [...new Set((assignments || []).map((a) => a.class_id))]
  const subjectIds = [...new Set((assignments || []).map((a) => a.subject_id).filter(Boolean))]
  const [{ data: classes }, { data: subjects }] = await Promise.all([
    classIds.length ? supabase.from('classes').select('id, name').in('id', classIds) : Promise.resolve({ data: [] }),
    subjectIds.length ? supabase.from('subjects').select('id, name').in('id', subjectIds) : Promise.resolve({ data: [] }),
  ])

  const name = `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || 'Teacher'
  const signed = createSignedValue({ role: 'teacher', teacherId: teacher.id, schoolId, name })
  if (!signed) return NextResponse.json({ error: 'Login is not configured on the server. Contact support.' }, { status: 500 })
  const store = await cookies()
  store.set('teacher_pin_auth', signed, COOKIE_OPTIONS)
  stampLoginChange(store)

  // Same response shape as before (app/teacher-login/page.tsx reads it).
  return NextResponse.json({
    success: true,
    teacher: { id: teacher.id, email: teacher.email, name },
    assignments: assignments || [],
    assignedClasses: classes || [],
    assignedSubjects: subjects || [],
  })
}
