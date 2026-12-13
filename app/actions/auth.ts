"use server"

import { createClient } from "@/lib/supabase/server"
import { cookies } from "next/headers"
import { randomInt } from "crypto"
import { createSignedValue, readSignedValue, stampLoginChange, COOKIE_OPTIONS, type AuthPayload } from "@/lib/auth-cookies"
import { hashPassword, verifyStoredPassword } from "@/lib/server/passwords"
import { clientIp, isLockedOut, recordFailure, clearFailures, LIMITS, LOCKED_OUT_MESSAGE } from "@/lib/server/rate-limit"
import { logActivity } from "@/lib/server/access"

const ADMIN_COOKIE = "admin_auth"
const CLASS_COOKIE = "teacher_auth"
const PIN_TEACHER_COOKIE = "teacher_pin_auth"
const LOGIN_NOT_CONFIGURED = "Login is not configured on the server. Contact support."

/** Sets a signed login cookie. Returns false (and sets nothing) if the
 * server has no signing secret, so callers fail closed instead of issuing a
 * forgeable cookie. See lib/auth-cookies.ts. */
async function setAuthCookie(name: string, payload: AuthPayload): Promise<boolean> {
  const value = createSignedValue(payload)
  if (!value) return false
  const cookieStore = await cookies()
  // One login per browser. A teacher who logs in on a computer where the
  // school admin was logged in must not keep the admin's rights (the server
  // checks the admin login first), and the other way round.
  if (name === CLASS_COOKIE || name === PIN_TEACHER_COOKIE) cookieStore.delete(ADMIN_COOKIE)
  if (name === ADMIN_COOKIE) {
    cookieStore.delete(CLASS_COOKIE)
    cookieStore.delete(PIN_TEACHER_COOKIE)
  }
  cookieStore.set(name, value, COOKIE_OPTIONS)
  stampLoginChange(cookieStore)
  return true
}

async function readAuthCookie(name: string): Promise<AuthPayload | null> {
  const cookieStore = await cookies()
  return readSignedValue(cookieStore.get(name)?.value)
}

/** The admin login, unless a teacher has logged in on this browser since:
 * then the teacher's (lower) rights apply until the admin logs in again. */
async function readAdminCookie(): Promise<AuthPayload | null> {
  const cookieStore = await cookies()
  if (readSignedValue(cookieStore.get(CLASS_COOKIE)?.value) || readSignedValue(cookieStore.get(PIN_TEACHER_COOKIE)?.value)) return null
  return readSignedValue(cookieStore.get(ADMIN_COOKIE)?.value)
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_SECRET_LENGTH = 200

/** Re-save a correct legacy (plain or reversible) password as bcrypt. */
async function upgradeClassPassword(classId: string, password: string) {
  const supabase = await createClient()
  const { error } = await supabase.from("classes").update({ password: await hashPassword(password) }).eq("id", classId)
  if (error) console.error("[auth] class password upgrade failed:", error.message)
}

async function upgradeAdminPassword(schoolId: string, password: string) {
  const supabase = await createClient()
  const { error } = await supabase.from("school_credentials").update({ admin_password: await hashPassword(password) }).eq("school_id", schoolId)
  if (error) console.error("[auth] admin password upgrade failed:", error.message)
}

export async function verifyAdminPassword(password: string, schoolId?: string): Promise<{ success: boolean; error?: string }> {
  if (typeof password !== "string" || password.length === 0 || password.length > MAX_SECRET_LENGTH) {
    return { success: false, error: "Incorrect admin password" }
  }
  if (schoolId !== undefined && !UUID_RE.test(schoolId)) {
    return { success: false, error: "Incorrect admin password" }
  }
  const ip = await clientIp()
  const limitKey = `admin:${schoolId ?? "any"}:${ip}`
  if (await isLockedOut(limitKey, LIMITS.adminPassword)) {
    return { success: false, error: LOCKED_OUT_MESSAGE }
  }

  const supabase = await createClient()

  // The admin password lives in school_credentials, not on the schools row
  // itself - schools is read directly from the browser via the anon key
  // across dozens of call sites, and a table that anon can freely SELECT is
  // never a safe place for a credential no matter how the column itself is
  // locked down (Realtime's postgres_changes subscriptions in particular
  // broadcast full rows, bypassing column-level grants entirely). Splitting
  // it into its own table - with no anon/authenticated grants at all -
  // means schools keeps working exactly as before for every other field,
  // and the password is only ever reachable through this action's use of
  // the service-role client. schoolId is passed from the marklist page
  // context; if omitted we try to find any school whose password matches
  // (fallback for legacy callers).
  let adminPassword: string | null = null

  if (schoolId) {
    const { data, error } = await supabase
      .from("school_credentials")
      .select("admin_password")
      .eq("school_id", schoolId)
      .single()
    if (error) {
      console.error('[verifyAdminPassword] school_credentials query failed', { schoolId, code: error.code, message: error.message })
      return { success: false, error: "Something went wrong verifying the password. Please try again." }
    }
    adminPassword = data?.admin_password ?? null
  } else {
    // Fallback: check all schools - used when schoolId is not available
    const { data } = await supabase
      .from("school_credentials")
      .select("school_id, admin_password")
    for (const row of data || []) {
      const check = await verifyStoredPassword(password, row.admin_password)
      if (!check.ok) continue
      if (check.needsUpgrade) await upgradeAdminPassword(row.school_id, password)
      if (!(await setAuthCookie(ADMIN_COOKIE, { role: "admin", schoolId: row.school_id }))) {
        return { success: false, error: LOGIN_NOT_CONFIGURED }
      }
      await clearFailures(limitKey)
      return { success: true }
    }
    await recordFailure(limitKey)
    return { success: false, error: "Incorrect admin password" }
  }

  const check = await verifyStoredPassword(password, adminPassword)
  if (check.ok) {
    if (check.needsUpgrade) await upgradeAdminPassword(schoolId, password)
    if (!(await setAuthCookie(ADMIN_COOKIE, { role: "admin", schoolId }))) {
      return { success: false, error: LOGIN_NOT_CONFIGURED }
    }
    await clearFailures(limitKey)
    return { success: true }
  }
  await recordFailure(limitKey)
  return { success: false, error: "Incorrect admin password" }
}

export async function verifyTeacherPassword(classId: string, password: string): Promise<{ success: boolean; error?: string; needsSetup?: boolean; teacher_id?: string; pinEnabled?: boolean }> {
  if (!UUID_RE.test(classId)) return { success: false, error: "Class not found" }
  if (typeof password !== "string" || password.length === 0 || password.length > MAX_SECRET_LENGTH) {
    return { success: false, error: "Incorrect password" }
  }
  const ip = await clientIp()
  const limitKey = `class:${classId}:${ip}`
  if (await isLockedOut(limitKey, LIMITS.classPassword)) {
    return { success: false, error: LOCKED_OUT_MESSAGE }
  }

  const supabase = await createClient()
  const { data: classData, error } = await supabase
    .from("classes")
    .select("id, school_id, password, teacher_name")
    .eq("id", classId)
    .single()
  if (error || !classData) {
    return { success: false, error: "Class not found" }
  }

  if (!classData.password) {
    // Password not set yet, needs setup
    return { success: false, needsSetup: true }
  }

  // Accepts bcrypt, the old reversible format, and plain text (admin-set
  // passwords such as "welcome"); legacy values are re-saved as bcrypt.
  const check = await verifyStoredPassword(password, classData.password)
  if (!check.ok) {
    await recordFailure(limitKey)
    return { success: false, error: "Incorrect password" }
  }
  if (check.needsUpgrade) await upgradeClassPassword(classId, password)
  await clearFailures(limitKey)

  const { data: schoolData } = await supabase
    .from("schools")
    .select("enable_pin_login")
    .eq("id", classData.school_id)
    .single()
  const pinEnabled = schoolData?.enable_pin_login || false

  // The class teacher, matched by first name (existing behaviour). Only an
  // exact single match counts; .single() errors when several teachers share
  // a first name, which leaves teacherId null rather than guessing.
  const firstName = (classData.teacher_name || "").split(" ")[0]
  const { data: teacher } = firstName
    ? await supabase
        .from("teacher_accounts")
        .select("id")
        .ilike("first_name", firstName)
        .eq("school_id", classData.school_id)
        .single()
    : { data: null }

  if (!(await setAuthCookie(CLASS_COOKIE, { role: "class", classId, schoolId: classData.school_id ?? null, teacherId: teacher?.id ?? null }))) {
    return { success: false, error: LOGIN_NOT_CONFIGURED }
  }
  return { success: true, teacher_id: teacher?.id || classId, pinEnabled }
}

/**
 * Second step of the class login at /auth/teacher in schools with PIN login.
 * The PIN is looked up ONLY within the school that owns classId: PINs are
 * 4 digits and repeat across schools, and the old version searched every
 * school, so a PIN could log a teacher in as someone in another school.
 */
export async function verifyTeacherPin(pin: string, classId: string): Promise<{ success: boolean; error?: string; teacher_id?: string; teacher_name?: string }> {
  if (typeof pin !== "string" || !/^\d{4,8}$/.test(pin.trim()) || !UUID_RE.test(classId)) {
    return { success: false, error: "Incorrect PIN." }
  }
  const supabase = await createClient()

  try {
    const { data: cls } = await supabase.from("classes").select("school_id").eq("id", classId).single()
    if (!cls?.school_id) return { success: false, error: "Class not found" }

    const ip = await clientIp()
    const limitKey = `pin:${cls.school_id}:${ip}`
    if (await isLockedOut(limitKey, LIMITS.pin)) {
      return { success: false, error: LOCKED_OUT_MESSAGE }
    }

    const { data: teacher } = await supabase
      .from("teacher_accounts")
      .select("id, first_name, last_name")
      .eq("pin", pin.trim())
      .eq("school_id", cls.school_id)
      .eq("is_active", true)
      .maybeSingle()

    if (!teacher) {
      await recordFailure(limitKey)
      return { success: false, error: "PIN not found. Check the email sent to you." }
    }
    await clearFailures(limitKey)

    const name = `${teacher.first_name || ""} ${teacher.last_name || ""}`.trim() || "Teacher"
    if (!(await setAuthCookie(PIN_TEACHER_COOKIE, { role: "teacher", teacherId: teacher.id, schoolId: cls.school_id, name }))) {
      return { success: false, error: LOGIN_NOT_CONFIGURED }
    }
    return { success: true, teacher_id: teacher.id, teacher_name: teacher.first_name || "Teacher" }
  } catch (err) {
    console.error("[auth] PIN verification error:", err)
    return { success: false, error: "An error occurred during PIN verification." }
  }
}

export interface TeacherPinLoginResult {
  success: boolean
  error?: string
  teacher?: {
    id: string
    firstName: string
    lastName: string
    email: string
  }
  assignments?: { id: string; classId: string; subjectId: string | null; className: string; subjectName: string | null }[]
}

/**
 * Full teacher PIN login: verifies the PIN (and, for schools that gate PIN
 * login behind a shared "welcome" password, that password too) and returns
 * everything the teacher dashboard needs to build its session - without the
 * browser ever needing SELECT access to teacher_accounts.pin or
 * school_credentials.admin_password itself. Replaces what used to be
 * several near-identical direct Supabase queries duplicated across
 * app/teacher-pin-login/page.tsx and app/teacher-login/page.tsx.
 */
export async function teacherPinLogin(
  schoolId: string,
  pin: string,
  adminPassword?: string
): Promise<TeacherPinLoginResult> {
  if (!UUID_RE.test(schoolId) || typeof pin !== 'string' || !/^\d{4,8}$/.test(pin.trim())) {
    return { success: false, error: 'Invalid PIN or teacher not found. Please check and try again.' }
  }
  const limitKey = `pin:${schoolId}:${await clientIp()}`
  if (await isLockedOut(limitKey, LIMITS.pin)) {
    return { success: false, error: LOCKED_OUT_MESSAGE }
  }

  const supabase = await createClient()

  if (adminPassword !== undefined) {
    const { data: cred } = await supabase
      .from('school_credentials')
      .select('admin_password')
      .eq('school_id', schoolId)
      .single()
    if (!cred || !(await verifyStoredPassword(adminPassword, cred.admin_password)).ok) {
      await recordFailure(limitKey)
      return { success: false, error: 'Invalid welcome password. Please try again.' }
    }
  }

  const { data: teacher, error: teacherError } = await supabase
    .from('teacher_accounts')
    .select('id, first_name, last_name, email, is_active')
    .eq('pin', pin.trim())
    .eq('school_id', schoolId)
    .eq('is_active', true)
    .single()

  if (teacherError || !teacher) {
    await recordFailure(limitKey)
    return { success: false, error: 'Invalid PIN or teacher not found. Please check and try again.' }
  }
  await clearFailures(limitKey)

  const { data: assignments } = await supabase
    .from('teacher_assignments')
    .select('id, class_id, subject_id')
    .eq('user_id', teacher.id)
    .eq('school_id', schoolId)
    .eq('is_active', true)

  const classIds = [...new Set((assignments || []).map(a => a.class_id))]
  const subjectIds = [...new Set((assignments || []).map(a => a.subject_id).filter(Boolean))]

  const [{ data: classes }, { data: subjects }] = await Promise.all([
    classIds.length > 0 ? supabase.from('classes').select('id, name').in('id', classIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    subjectIds.length > 0 ? supabase.from('subjects').select('id, name').in('id', subjectIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ])
  const classNameById = new Map((classes || []).map(c => [c.id, c.name]))
  const subjectNameById = new Map((subjects || []).map(s => [s.id, s.name]))

  // Server-verifiable record of this PIN login. Until now a PIN login left
  // nothing the server could check (only localStorage), so no server action
  // could tell a real PIN teacher apart from anyone else.
  const teacherName = `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || 'Teacher'
  if (!(await setAuthCookie(PIN_TEACHER_COOKIE, { role: "teacher", teacherId: teacher.id, schoolId, name: teacherName }))) {
    return { success: false, error: LOGIN_NOT_CONFIGURED }
  }

  return {
    success: true,
    teacher: {
      id: teacher.id,
      firstName: teacher.first_name,
      lastName: teacher.last_name || '',
      email: teacher.email,
    },
    assignments: (assignments || []).map(a => ({
      id: a.id,
      classId: a.class_id,
      subjectId: a.subject_id,
      className: classNameById.get(a.class_id) || '',
      subjectName: a.subject_id ? (subjectNameById.get(a.subject_id) || null) : null,
    })),
  }
}

/**
 * Creates a new teacher account with a server-generated PIN - the browser
 * never needs SELECT access to teacher_accounts.pin to check uniqueness the
 * way the old client-side "generate and check" loop did. Returns the
 * generated PIN once, for the admin to relay/email to the teacher.
 */
export async function createTeacherAccount(
  schoolId: string,
  email: string,
  firstName: string,
  lastName: string,
  phoneNumber?: string | null
): Promise<{ success: boolean; error?: string; teacher?: { id: string; pin: string } }> {
  // Previously callable by anyone: it created a teacher in ANY school and
  // returned the new PIN, i.e. a ready-made login. Admin of that school only.
  if (!UUID_RE.test(schoolId) || !(await checkAdminAuth(schoolId))) {
    return { success: false, error: 'Please log in as the school admin again.' }
  }
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.length > 200) {
    return { success: false, error: 'Enter a valid email address' }
  }
  if (typeof firstName !== 'string' || !firstName.trim() || firstName.length > 100 || (lastName && lastName.length > 100)) {
    return { success: false, error: 'Enter the teacher\'s name' }
  }

  const supabase = await createClient()

  let pin = ''
  let isUnique = false
  for (let attempts = 0; attempts < 100 && !isUnique; attempts++) {
    // Cryptographically random (Math.random is predictable).
    pin = String(randomInt(0, 10000)).padStart(4, '0')
    const { data: existing } = await supabase
      .from('teacher_accounts')
      .select('id')
      .eq('pin', pin)
      .eq('school_id', schoolId)
    isUnique = !existing || existing.length === 0
  }
  if (!isUnique) {
    return { success: false, error: 'Failed to generate a unique PIN. Please try again.' }
  }

  const { data, error } = await supabase
    .from('teacher_accounts')
    .insert([{
      school_id: schoolId,
      email: email.trim().toLowerCase(),
      first_name: firstName.trim(),
      last_name: (lastName || '').trim(),
      phone_number: typeof phoneNumber === 'string' && phoneNumber.trim() ? phoneNumber.trim().slice(0, 20) : null,
      is_active: true,
      pin,
    }])
    .select('id')
    .single()

  if (error) {
    if (error.message.includes('unique')) {
      return { success: false, error: 'This email is already registered' }
    }
    return { success: false, error: 'Could not create the teacher account' }
  }

  await logActivity({ schoolId, action: 'teacher_created', details: `Created teacher account for ${firstName.trim()} ${(lastName || '').trim()}`.trim(), actor: 'School admin' })
  return { success: true, teacher: { id: data.id, pin } }
}

/** The admin-portal teacher-accounts page legitimately shows each teacher's
 * PIN (with a copy button) so the admin can relay it - that's a real,
 * intentional use of teacher_accounts.pin, unlike the login flows this
 * column was locked down against. Since there's no session-based way to
 * tell "an authenticated school admin" apart from anyone else at the
 * database role level (this app doesn't use Supabase Auth sessions), that
 * distinction has to be made here, gated by the same admin_auth cookie the
 * admin-portal itself requires, rather than by loosening the column grant
 * for anon in general. Returns a school_id-scoped map so a page can't
 * accidentally pull another school's PINs. */
export async function getTeacherPinsForSchool(schoolId: string): Promise<Record<string, string>> {
  if (!(await checkAdminAuth(schoolId))) return {}
  const supabase = await createClient()
  const { data } = await supabase
    .from('teacher_accounts')
    .select('id, pin')
    .eq('school_id', schoolId)
  const result: Record<string, string> = {}
  for (const row of data || []) result[row.id] = row.pin
  return result
}

/** Whether each class has a password. Passwords are stored hashed, so they
 * can no longer be displayed; an admin sets a new one instead of looking up
 * the old one. Admin of that school only. */
export async function getClassPasswordsForSchool(schoolId: string): Promise<Record<string, boolean>> {
  if (!(await checkAdminAuth(schoolId))) return {}
  const supabase = await createClient()
  const { data } = await supabase
    .from('classes')
    .select('id, password')
    .eq('school_id', schoolId)
  const result: Record<string, boolean> = {}
  for (const row of data || []) result[row.id] = !!row.password
  return result
}

/** Admin portal "Access & Passwords": set a class password (stored hashed). */
export async function setClassPassword(classId: string, newPassword: string): Promise<{ success: boolean; error?: string }> {
  if (!UUID_RE.test(classId)) return { success: false, error: 'Class not found' }
  if (typeof newPassword !== 'string' || newPassword.trim().length < 4 || newPassword.length > MAX_SECRET_LENGTH) {
    return { success: false, error: 'Password must be at least 4 characters' }
  }
  const supabase = await createClient()
  const { data: cls } = await supabase.from('classes').select('school_id').eq('id', classId).single()
  if (!cls || !(await checkAdminAuth(cls.school_id))) {
    return { success: false, error: 'Please log in as the school admin again.' }
  }
  const { data, error } = await supabase
    .from('classes')
    .update({ password: await hashPassword(newPassword.trim()) })
    .eq('id', classId)
    .select('id')
  if (error || !data || data.length === 0) return { success: false, error: 'Failed to update password' }
  await logActivity({ schoolId: cls.school_id, classId, action: 'class_password_changed', details: 'Class password changed', actor: 'School admin' })
  return { success: true }
}

export async function setupTeacherPassword(classId: string, password: string, confirmPassword: string): Promise<{ success: boolean; error?: string; teacher_id?: string }> {
  if (!UUID_RE.test(classId)) {
    return { success: false, error: "Class not found" }
  }
  if (password !== confirmPassword) {
    return { success: false, error: "Passwords do not match" }
  }

  if (password.length > MAX_SECRET_LENGTH) {
    return { success: false, error: "Password is too long" }
  }
  if (password.length < 6) {
    return { success: false, error: "Password must be at least 6 characters" }
  }
  
  const supabase = await createClient()
  
  // Check if password already set and get class/school info
  const { data: classData } = await supabase
    .from("classes")
    .select("password, teacher_name, school_id")
    .eq("id", classId)
    .single()

  if (!classData) {
    return { success: false, error: "Class not found" }
  }

  if (classData.password) {
    return { success: false, error: "Password already set. Contact admin to reset." }
  }
  
  // Set the password (bcrypt). The "password IS NULL" condition makes this
  // first-time setup atomic: if two people race, only the first one wins.
  const { data: updated, error } = await supabase
    .from("classes")
    .update({ password: await hashPassword(password) })
    .eq("id", classId)
    .is("password", null)
    .select("id")

  if (error) {
    return { success: false, error: "Failed to set password" }
  }
  if (!updated || updated.length === 0) {
    return { success: false, error: "Password already set. Contact admin to reset." }
  }

  // Get the actual teacher ID for this class
  const firstName = (classData.teacher_name || '').split(' ')[0]
  const { data: teacher } = firstName
    ? await supabase
        .from('teacher_accounts')
        .select('id')
        .ilike('first_name', firstName)
        .eq('school_id', classData.school_id)
        .single()
    : { data: null }

  const teacherId = teacher?.id || classId

  // Set auth cookie
  if (!(await setAuthCookie(CLASS_COOKIE, { role: "class", classId, schoolId: classData.school_id ?? null, teacherId: teacher?.id ?? null }))) {
    return { success: false, error: LOGIN_NOT_CONFIGURED }
  }

  return { success: true, teacher_id: teacherId }
}

export async function checkTeacherAuth(classId: string): Promise<boolean> {
  const auth = await readAuthCookie(CLASS_COOKIE)
  return auth?.role === "class" && auth.classId === classId
}

/** True if the request carries a valid (signed, unexpired) admin login. When
 * schoolId is given, the login must also be for THAT school: an admin of one
 * school must not be able to act on another school's data. */
export async function checkAdminAuth(schoolId?: string): Promise<boolean> {
  const auth = await readAdminCookie()
  if (auth?.role !== "admin") return false
  if (schoolId !== undefined) return !!auth.schoolId && auth.schoolId === schoolId
  return true
}

/** Server-side view of who is logged in, for server actions that authorize
 * per school/class. Every field comes from a signed cookie, never from
 * anything the browser can simply assert. */
export interface ServerIdentity {
  adminSchoolId: string | null
  classLogin: { classId: string; schoolId: string | null } | null
  pinTeacher: { teacherId: string; schoolId: string; name: string } | null
}

export async function getServerIdentity(): Promise<ServerIdentity> {
  const [admin, cls, pin] = await Promise.all([
    readAdminCookie(),
    readAuthCookie(CLASS_COOKIE),
    readAuthCookie(PIN_TEACHER_COOKIE),
  ])
  return {
    adminSchoolId: admin?.role === "admin" ? admin.schoolId : null,
    classLogin: cls?.role === "class" ? { classId: cls.classId, schoolId: cls.schoolId } : null,
    pinTeacher: pin?.role === "teacher" ? { teacherId: pin.teacherId, schoolId: pin.schoolId, name: pin.name } : null,
  }
}

export async function logoutTeacher(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(CLASS_COOKIE)
  cookieStore.delete(PIN_TEACHER_COOKIE)
  // Logging out of a class page logs this browser out completely, so a
  // shared staffroom computer never keeps an admin login behind.
  cookieStore.delete(ADMIN_COOKIE)
  stampLoginChange(cookieStore)
}

export async function logoutAdmin(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(ADMIN_COOKIE)
  stampLoginChange(cookieStore)
}

const MIN_ADMIN_PASSWORD = 6

export async function changeAdminPassword(currentPassword: string, newPassword: string, schoolId?: string): Promise<{ success: boolean; error?: string }> {
  // The school comes from the caller's own admin login. The old fallback
  // (".limit(1)") changed an ARBITRARY school's password when no schoolId
  // was passed.
  const auth = await readAdminCookie()
  const ownSchool = auth?.role === "admin" ? auth.schoolId : null
  const targetSchool = schoolId ?? ownSchool
  if (!targetSchool || targetSchool !== ownSchool) {
    return { success: false, error: "Please log in as the school admin again." }
  }
  if (typeof newPassword !== "string" || newPassword.length < MIN_ADMIN_PASSWORD || newPassword.length > MAX_SECRET_LENGTH) {
    return { success: false, error: `New password must be ${MIN_ADMIN_PASSWORD} to ${MAX_SECRET_LENGTH} characters` }
  }

  const supabase = await createClient()
  const { data: credData, error: fetchErr } = await supabase
    .from("school_credentials")
    .select("school_id, admin_password")
    .eq("school_id", targetSchool)
    .single()
  if (fetchErr || !credData) {
    return { success: false, error: "School not found" }
  }

  if (!(await verifyStoredPassword(currentPassword, credData.admin_password)).ok) {
    return { success: false, error: "Current password is incorrect" }
  }

  const { error } = await supabase
    .from("school_credentials")
    .update({ admin_password: await hashPassword(newPassword) })
    .eq("school_id", targetSchool)
  if (error) {
    return { success: false, error: "Failed to update password" }
  }
  return { success: true }
}

/** Super-admin resetting a school's admin password directly - unlike
 * changeAdminPassword, doesn't require knowing the current one. Upserts
 * since a school created before school_credentials existed may not have a
 * row yet. */
export async function setSchoolAdminPassword(schoolId: string, newPassword: string): Promise<{ success: boolean; error?: string }> {
  if (!(await checkSuperAdminAuth())) {
    return { success: false, error: "Not authorized" }
  }
  if (!UUID_RE.test(schoolId)) return { success: false, error: "School not found" }
  if (typeof newPassword !== "string" || newPassword.length < MIN_ADMIN_PASSWORD || newPassword.length > MAX_SECRET_LENGTH) {
    return { success: false, error: `Password must be ${MIN_ADMIN_PASSWORD} to ${MAX_SECRET_LENGTH} characters` }
  }
  const supabase = await createClient()
  const { error } = await supabase
    .from("school_credentials")
    .upsert({ school_id: schoolId, admin_password: await hashPassword(newPassword) }, { onConflict: "school_id" })
  if (error) {
    return { success: false, error: error.message }
  }
  return { success: true }
}

/** app/setup-school's onboarding flow setting the brand-new school's initial
 * admin password, right after creating the schools row. Anyone may call it
 * (onboarding is public), so it only works for a school created in the last
 * hour that has NO credentials yet: otherwise anyone could set the admin
 * password of an older school that predates school_credentials. */
export async function createSchoolCredentials(schoolId: string, adminPassword: string): Promise<{ success: boolean; error?: string }> {
  if (!UUID_RE.test(schoolId)) return { success: false, error: "School not found" }
  if (typeof adminPassword !== "string" || adminPassword.length < MIN_ADMIN_PASSWORD || adminPassword.length > MAX_SECRET_LENGTH) {
    return { success: false, error: `Password must be ${MIN_ADMIN_PASSWORD} to ${MAX_SECRET_LENGTH} characters` }
  }
  const supabase = await createClient()
  const { data: school } = await supabase.from("schools").select("id, created_at").eq("id", schoolId).single()
  if (!school) return { success: false, error: "School not found" }
  const ageMs = Date.now() - new Date(school.created_at).getTime()
  if (!(ageMs >= 0 && ageMs < 60 * 60 * 1000)) {
    return { success: false, error: "This school is already set up. Ask ShuleTech support to reset the admin password." }
  }
  // insert (not upsert): fails if credentials already exist
  const { error } = await supabase
    .from("school_credentials")
    .insert({ school_id: schoolId, admin_password: await hashPassword(adminPassword) })
  if (error) {
    return { success: false, error: "Could not save the admin password." }
  }
  return { success: true }
}

/** admin-portal's own "Access & Passwords" page setting a new admin
 * password for the school it's already authenticated into. */
export async function updateAdminPasswordForCurrentSchool(schoolId: string, newPassword: string): Promise<{ success: boolean; error?: string }> {
  if (!(await checkAdminAuth(schoolId))) {
    return { success: false, error: "Not authorized" }
  }
  if (typeof newPassword !== "string" || newPassword.length < MIN_ADMIN_PASSWORD || newPassword.length > MAX_SECRET_LENGTH) {
    return { success: false, error: `Password must be ${MIN_ADMIN_PASSWORD} to ${MAX_SECRET_LENGTH} characters` }
  }
  const supabase = await createClient()
  const { error } = await supabase
    .from("school_credentials")
    .upsert({ school_id: schoolId, admin_password: await hashPassword(newPassword) }, { onConflict: "school_id" })
  if (error) {
    return { success: false, error: error.message }
  }
  return { success: true }
}

const SUPER_ADMIN_COOKIE = "super_admin_auth"

/** The super-admin password used to live as a literal string constant in
 * app/super-admin/_shared/auth.ts, shipped straight into the client JS
 * bundle - readable by anyone who opened dev tools on /super-admin, no
 * database access needed at all. Reading it from a server-only env var and
 * verifying it here means it never reaches the browser in any form. */
export async function verifySuperAdminPassword(password: string): Promise<{ success: boolean; error?: string }> {
  const expected = process.env.SUPER_ADMIN_PASSWORD
  if (!expected) {
    console.error('[auth] SUPER_ADMIN_PASSWORD is not configured')
    return { success: false, error: "Super-admin login is not configured. Set SUPER_ADMIN_PASSWORD." }
  }
  const limitKey = `super:${await clientIp()}`
  if (await isLockedOut(limitKey, LIMITS.superAdmin)) {
    return { success: false, error: LOCKED_OUT_MESSAGE }
  }
  if (typeof password !== "string" || !(await verifyStoredPassword(password, expected)).ok) {
    await recordFailure(limitKey)
    return { success: false, error: "Invalid password" }
  }
  await clearFailures(limitKey)
  if (!(await setAuthCookie(SUPER_ADMIN_COOKIE, { role: "super_admin" }))) {
    return { success: false, error: LOGIN_NOT_CONFIGURED }
  }
  return { success: true }
}

export async function checkSuperAdminAuth(): Promise<boolean> {
  const auth = await readAuthCookie(SUPER_ADMIN_COOKIE)
  return auth?.role === "super_admin"
}

export async function logoutSuperAdmin(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(SUPER_ADMIN_COOKIE)
}

export interface PaymentHistoryRow {
  id: string
  amount: number
  phone_number: string | null
  ncba_transaction_id: string | null
  status: 'pending' | 'success' | 'failed'
  initiated_at: string
  completed_at: string | null
}

/** Super-admin-only read of a school's payment history - payment_transactions
 * holds real M-Pesa/NCBA phone numbers and transaction records, so this goes
 * through the service-role client with its own auth check rather than a
 * direct anon-key query from the browser. */
export async function getPaymentHistory(schoolId: string): Promise<PaymentHistoryRow[]> {
  if (!(await checkSuperAdminAuth())) return []
  const supabase = await createClient()
  const { data } = await supabase
    .from('payment_transactions')
    .select('id, amount, phone_number, ncba_transaction_id, status, initiated_at, completed_at')
    .eq('school_id', schoolId)
    .order('initiated_at', { ascending: false })
    .limit(20)
  return data || []
}

export async function resetClassPassword(classId: string): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient()

  // Previously unauthenticated: anyone could clear any class's password and
  // then claim the class via setupTeacherPassword (which accepts a new
  // password for any class that has none). Now only that school's admin, or
  // a super admin, may reset it.
  const { data: cls } = await supabase.from("classes").select("school_id").eq("id", classId).single()
  if (!cls) return { success: false, error: "Class not found" }
  if (!(await checkAdminAuth(cls.school_id)) && !(await checkSuperAdminAuth())) {
    return { success: false, error: "Not authorized. Please log in as the school admin again." }
  }

  const { error } = await supabase
    .from("classes")
    .update({ password: null })
    .eq("id", classId)
  
  if (error) {
    return { success: false, error: "Failed to reset password" }
  }
  
  return { success: true }
}

export async function getClassesForPasswordManagement(): Promise<{ id: string; name: string; hasPassword: boolean }[]> {
  // Was unauthenticated and returned every school's classes. Now: the
  // logged-in admin's own school only.
  const auth = await readAdminCookie()
  const schoolId = auth?.role === "admin" ? auth.schoolId : null
  if (!schoolId) return []

  const supabase = await createClient()

  const { data } = await supabase
    .from("classes")
    .select("id, name, password")
    .eq("school_id", schoolId)
    .order("display_order")
  
  return (data || []).map(c => ({
    id: c.id,
    name: c.name,
    hasPassword: !!c.password
  }))
}
