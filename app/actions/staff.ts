'use server'

// Personal super admin logins. Anyone can call the first group (it is the
// login page); only the owner can call the second.

import { cookies } from 'next/headers'
import { after } from 'next/server'
import { randomBytes, randomUUID } from 'crypto'
import { createClient } from '@/lib/supabase/server'
import { createSignedValue, stampLoginChange, COOKIE_OPTIONS } from '@/lib/auth-cookies'
import { getIdentity, isUuid, logActivity, superAdminActor } from '@/lib/server/access'
import { hashLinkToken, isSharedPasswordOn } from '@/lib/server/staff'
import { hashPassword, verifyStoredPassword } from '@/lib/server/passwords'
import { clientIp, consumeQuota, clearFailures, isLockedOut, recordFailure, LIMITS, LOCKED_OUT_MESSAGE } from '@/lib/server/rate-limit'
import { sendMail } from '@/lib/mailer'
import { cleanStaffEmail, staffPasswordProblem, LINK_HOURS, STAFF_DOMAIN, type StaffMember, type SuperAdminSession } from '@/lib/staff'

type Result = { success: boolean; error?: string }
const OWNER_ONLY = 'Only the account owner can do this. Please log in again.'
const WRONG = 'Wrong email or password'
const LINK_USED = 'This link has expired or was already used. Ask for a new one on the login page.'

// Never taken from the request: a forged Host header would otherwise put
// someone else's site in an email that sets a super admin password.
const SITE = process.env.NODE_ENV === 'production' ? 'https://exams.shuletechsolutions.co.ke' : 'http://localhost:3000'

// A valid hash of nothing in particular. Compared when the address is unknown
// so the reply takes as long as it does for a real one.
let decoyHash: Promise<string> | null = null

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Gives the person a fresh link (replacing any earlier one) and emails it. */
async function emailLink(person: { id: string; email: string; name: string }, why: 'invite' | 'reset'): Promise<Result> {
  const token = randomBytes(32).toString('base64url')
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('staff_accounts')
    .update({ link_hash: hashLinkToken(token), link_expires_at: new Date(Date.now() + LINK_HOURS * 3600_000).toISOString() })
    .eq('id', person.id)
    .neq('status', 'suspended')
    .select('id')
  if (error || !data?.length) return { success: false, error: 'Could not create the link' }
  // After the #, so the token never reaches server logs.
  const link = `${SITE}/super-admin/set-password#token=${token}`
  const intro = why === 'invite'
    ? 'You have been given a ShuleTech super admin login. Set your password to start using it.'
    : 'Use this link to set your ShuleTech super admin password.'
  const sent = await sendMail({
    to: person.email,
    subject: why === 'invite' ? 'Your ShuleTech super admin login' : 'Set your ShuleTech super admin password',
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#111827;max-width:520px">
<p>Hello ${escapeHtml(person.name)},</p>
<p>${intro}</p>
<p><a href="${link}" style="display:inline-block;background:#1d4ed8;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none">Set my password</a></p>
<p>The link works once and stops working after ${LINK_HOURS} hours.</p>
<p>If you did not expect this email, ignore it. Nothing changes until the link is used.</p>
</div>`,
  })
  if (!sent.success) console.error('[staff] could not email a link:', sent.error)
  return sent.success ? { success: true } : { success: false, error: 'The email could not be sent' }
}

export async function getSuperAdminSession(): Promise<SuperAdminSession> {
  const [id, sharedPasswordOn] = await Promise.all([getIdentity(), isSharedPasswordOn()])
  return { loggedIn: id.superAdmin, name: id.staff?.name ?? null, isOwner: id.staff?.isOwner === true, sharedPasswordOn }
}

export async function staffLogin(emailInput: string, password: string): Promise<Result> {
  const ip = await clientIp()
  const email = cleanStaffEmail(emailInput)
  // Two limits: guesses from one place, and guesses at one person from many.
  const ipKey = `super:${ip}`
  const emailKey = `staff:${email ?? 'unknown'}`
  if ((await isLockedOut(ipKey, LIMITS.superAdmin)) || (email && (await isLockedOut(emailKey, LIMITS.staffEmail)))) {
    return { success: false, error: LOCKED_OUT_MESSAGE }
  }
  const supabase = await createClient()
  const { data: person, error } = email
    ? await supabase.from('staff_accounts').select('id, status, password_hash, session_key').eq('email', email).maybeSingle()
    : { data: null, error: null }
  if (error) {
    console.error('[staff] login lookup failed:', error.message)
    return { success: false, error: 'Could not check your login just now. Please try again.' }
  }
  const usable = person?.status === 'active' && person.password_hash ? person : null
  const stored = usable ? usable.password_hash : await (decoyHash ??= hashPassword(randomUUID()))
  const typed = typeof password === 'string' && password.length <= 200 ? password : ''
  if (!(await verifyStoredPassword(typed, stored)).ok || !usable) {
    await recordFailure(ipKey)
    if (email) await recordFailure(emailKey)
    return { success: false, error: WRONG }
  }
  const cookie = createSignedValue({ role: 'super_admin', staffId: usable.id, key: usable.session_key })
  if (!cookie) return { success: false, error: 'Login is not configured on the server. Contact support.' }
  await Promise.all([
    clearFailures(ipKey),
    clearFailures(emailKey),
    supabase.from('staff_accounts').update({ last_login_at: new Date().toISOString() }).eq('id', usable.id),
  ])
  const store = await cookies()
  store.set('super_admin_auth', cookie, COOKIE_OPTIONS)
  stampLoginChange(store)
  return { success: true }
}

/** "First time, or forgot your password?" Gives the same answer for every
 * address, so it cannot be used to find out who has an account. */
export async function requestPasswordLink(emailInput: string): Promise<Result> {
  const email = cleanStaffEmail(emailInput)
  if (!email) return { success: false, error: `Use your @${STAFF_DOMAIN} email address` }
  if (!(await consumeQuota(`staff-link-ip:${await clientIp()}`, LIMITS.staffLinkIp))) {
    return { success: false, error: 'Too many requests. Please wait 15 minutes and try again.' }
  }
  // Sent after the reply, so the time taken gives nothing away either.
  after(async () => {
    const supabase = await createClient()
    const { data: person } = await supabase.from('staff_accounts').select('id, email, name, status').eq('email', email).maybeSingle()
    if (!person || person.status === 'suspended') return
    if (await consumeQuota(`staff-link:${email}`, LIMITS.staffLinkEmail)) await emailLink(person, 'reset')
  })
  return { success: true }
}

export async function setStaffPassword(token: string, password: string): Promise<Result> {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return { success: false, error: LINK_USED }
  const problem = staffPasswordProblem(password)
  if (problem) return { success: false, error: problem }
  const supabase = await createClient()
  // One statement, so two people with the same link cannot both use it.
  // The new session key logs the person out everywhere else.
  const { data, error } = await supabase
    .from('staff_accounts')
    .update({ password_hash: await hashPassword(password), status: 'active', session_key: randomUUID(), link_hash: null, link_expires_at: null })
    .eq('link_hash', hashLinkToken(token))
    .gt('link_expires_at', new Date().toISOString())
    .neq('status', 'suspended')
    .select('name, email')
  if (error) {
    console.error('[staff] could not set a password:', error.message)
    return { success: false, error: 'Could not save the password. Please try again.' }
  }
  if (!data?.length) return { success: false, error: LINK_USED }
  await clearFailures(`staff:${data[0].email}`)
  await logActivity({ schoolId: null, action: 'staff_password_set', details: `${data[0].name} set their super admin password`, actor: `${data[0].name} (ShuleTech)` })
  return { success: true }
}

// Owner only from here on.

async function owner(): Promise<{ staffId: string; actor: string } | null> {
  const id = await getIdentity()
  return id.staff?.isOwner && id.staff.staffId ? { staffId: id.staff.staffId, actor: superAdminActor(id) } : null
}

export async function listStaff(): Promise<{ success: true; staff: StaffMember[]; sharedPasswordOn: boolean } | { success: false; error: string }> {
  if (!(await owner())) return { success: false, error: OWNER_ONLY }
  const supabase = await createClient()
  const [{ data, error }, sharedPasswordOn] = await Promise.all([
    supabase.from('staff_accounts').select('id, email, name, role, status, last_login_at').order('created_at'),
    isSharedPasswordOn(),
  ])
  if (error) return { success: false, error: 'Could not load the team' }
  return { success: true, staff: data as StaffMember[], sharedPasswordOn }
}

export async function inviteStaff(nameInput: string, emailInput: string): Promise<Result> {
  const me = await owner()
  if (!me) return { success: false, error: OWNER_ONLY }
  const email = cleanStaffEmail(emailInput)
  const name = typeof nameInput === 'string' ? nameInput.trim().replace(/\s+/g, ' ') : ''
  if (name.length < 2 || name.length > 100) return { success: false, error: "Enter the person's name" }
  if (!email) return { success: false, error: `Only @${STAFF_DOMAIN} addresses can be invited` }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('staff_accounts')
    .insert({ email, name, invited_by: me.actor })
    .select('id, email, name')
    .single()
  if (error || !data) return { success: false, error: error?.code === '23505' ? 'That person is already on the team' : 'Could not add that person' }
  await logActivity({ schoolId: null, action: 'staff_invited', details: `Invited ${name} (${email}) as a super admin`, actor: me.actor })
  const sent = await emailLink(data, 'invite')
  return sent.success ? sent : { success: false, error: `${name} was added, but the email could not be sent. Use "Send link" to try again.` }
}

/** The person, if the owner may manage them. The owner's own row is never one. */
async function managed(id: string) {
  if (!isUuid(id)) return null
  const supabase = await createClient()
  const { data } = await supabase.from('staff_accounts').select('id, email, name, status, password_hash').eq('id', id).eq('role', 'staff').maybeSingle()
  return data
}

export async function sendStaffLink(id: string): Promise<Result> {
  if (!(await owner())) return { success: false, error: OWNER_ONLY }
  const person = await managed(id)
  if (!person) return { success: false, error: 'Person not found' }
  if (person.status === 'suspended') return { success: false, error: 'Restore this person first' }
  return emailLink(person, person.password_hash ? 'reset' : 'invite')
}

export async function setStaffSuspended(id: string, suspended: boolean): Promise<Result> {
  const me = await owner()
  if (!me) return { success: false, error: OWNER_ONLY }
  const person = await managed(id)
  if (!person) return { success: false, error: 'Person not found' }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('staff_accounts')
    .update({
      status: suspended === true ? 'suspended' : person.password_hash ? 'active' : 'invited',
      session_key: randomUUID(),
      link_hash: null,
      link_expires_at: null,
    })
    .eq('id', person.id)
    .select('id')
  if (error || !data?.length) return { success: false, error: 'Could not save the change' }
  await logActivity({ schoolId: null, action: suspended === true ? 'staff_suspended' : 'staff_restored', details: `${suspended === true ? 'Suspended' : 'Restored'} ${person.name} (${person.email})`, actor: me.actor })
  return { success: true }
}

export async function removeStaff(id: string): Promise<Result> {
  const me = await owner()
  if (!me) return { success: false, error: OWNER_ONLY }
  const person = await managed(id)
  if (!person) return { success: false, error: 'Person not found' }
  const supabase = await createClient()
  const { error } = await supabase.from('staff_accounts').delete().eq('id', person.id).eq('role', 'staff')
  if (error) return { success: false, error: 'Could not remove that person' }
  await logActivity({ schoolId: null, action: 'staff_removed', details: `Removed ${person.name} (${person.email}) from the super admin team`, actor: me.actor })
  return { success: true }
}

/** Only reachable from the owner's own login, so there is always a working
 * way in before the shared password stops. */
export async function turnOffSharedPassword(): Promise<Result> {
  const me = await owner()
  if (!me) return { success: false, error: OWNER_ONLY }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('staff_accounts')
    .update({ shared_password_off_at: new Date().toISOString() })
    .eq('id', me.staffId)
    .select('id')
  if (error || !data?.length) return { success: false, error: 'Could not turn it off' }
  await logActivity({ schoolId: null, action: 'shared_password_off', details: 'Turned off the shared super admin password', actor: me.actor })
  return { success: true }
}
