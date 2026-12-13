'use server'

import { createClient } from '@/lib/supabase/server'
import { getIdentity, isUuid, logActivity, superAdminActor } from '@/lib/server/access'
import { hashPassword } from '@/lib/server/passwords'
import { clientIp, consumeQuota } from '@/lib/server/rate-limit'

// School record changes. SECURITY: these used to be browser writes with the
// public key, so anyone could unlock a school without paying, switch on paid
// features or rename a school. Now:
//  * superAdminUpdateSchool / superAdminCreateSchool: ShuleTech super admin.
//  * updateSchoolProfile: that school's admin (contact details and colour only).

type Result = { success: boolean; error?: string }

const BOOLEAN_FIELDS = new Set([
  'feature_report_cards',
  'feature_whatsapp_reports',
  'feature_sms',
  'feature_bulk_sms',
  'feature_certificates',
  'feature_pin_management',
  'feature_timetabling',
  'feature_exam_hub',
  'feature_parent_portal',
  'is_active',
])

const TEXT_LIMITS: Record<string, number> = {
  name: 150,
  short_name: 50,
  tagline: 200,
  logo_url: 500,
  primary_color: 20,
  address: 300,
  phone: 30,
  email: 200,
  payment_phone_number: 20,
}

const FEATURE_LABELS: Record<string, string> = {
  feature_report_cards: 'Report Cards',
  feature_whatsapp_reports: 'WhatsApp Reports',
  feature_sms: 'SMS Communications',
  feature_bulk_sms: 'Bulk SMS',
  feature_certificates: 'Certificates',
  feature_pin_management: 'PIN Management',
  feature_timetabling: 'Timetabling',
  feature_exam_hub: 'Exam Hub',
  feature_parent_portal: 'Parent Portal',
}

type Clean = { ok: true; value: unknown } | { ok: false; error: string }

function cleanField(field: string, value: unknown): Clean {
  if (BOOLEAN_FIELDS.has(field)) {
    return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: `${field} must be true or false` }
  }
  if (field in TEXT_LIMITS) {
    if (value === null || value === '') {
      return field === 'name' ? { ok: false, error: 'School name cannot be empty' } : { ok: true, value: null }
    }
    if (typeof value !== 'string') return { ok: false, error: `Invalid ${field}` }
    const t = value.trim()
    if (t.length > TEXT_LIMITS[field]) return { ok: false, error: `${field} is too long` }
    if (field === 'name' && !t) return { ok: false, error: 'School name cannot be empty' }
    if (field === 'primary_color' && t && !/^#[0-9a-f]{3,8}$/i.test(t)) return { ok: false, error: 'Colour must look like #1d4ed8' }
    if (field === 'logo_url' && t && !/^(https:\/\/|\/[^/])/i.test(t)) return { ok: false, error: 'Logo URL must start with https:// or /' }
    if (field === 'email' && t && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return { ok: false, error: 'Enter a valid email address' }
    return { ok: true, value: t || null }
  }
  if (field === 'subscription_plan') {
    return typeof value === 'string' && /^[a-z][a-z_-]{0,29}$/.test(value) ? { ok: true, value } : { ok: false, error: 'Invalid plan' }
  }
  if (field === 'subscription_expires_at') {
    if (value === null || value === '') return { ok: true, value: null }
    if (typeof value !== 'string' || !Number.isFinite(new Date(value).getTime())) return { ok: false, error: 'Invalid expiry date' }
    return { ok: true, value }
  }
  if (field === 'lock_override') {
    return value === null || typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: 'Invalid lock setting' }
  }
  if (field === 'payment_amount') {
    if (value === null) return { ok: true, value: null }
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10_000_000
      ? { ok: true, value }
      : { ok: false, error: 'Enter a valid amount' }
  }
  return { ok: false, error: `${field} cannot be changed here` }
}

function cleanUpdates(updates: Record<string, unknown>): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) return { ok: false, error: 'Nothing to save' }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(updates)) {
    const c = cleanField(k, v)
    if (!c.ok) return c
    out[k] = c.value
  }
  if (Object.keys(out).length === 0) return { ok: false, error: 'Nothing to save' }
  return { ok: true, value: out }
}

function describe(updates: Record<string, unknown>, schoolName: string): { action: string; details: string } {
  const keys = Object.keys(updates)
  if (keys.length === 1 && keys[0] in FEATURE_LABELS) {
    const on = updates[keys[0]] === true
    return { action: on ? 'feature_enabled' : 'feature_disabled', details: `${on ? 'Enabled' : 'Disabled'} ${FEATURE_LABELS[keys[0]]} for ${schoolName}` }
  }
  const parts = keys.map((k) => (k in TEXT_LIMITS ? k : `${k}=${JSON.stringify(updates[k])}`))
  return { action: 'school_updated', details: `Updated ${schoolName}: ${parts.join(', ')}`.slice(0, 1000) }
}

/** Super admin: change any allowed field of a school. */
export async function superAdminUpdateSchool(schoolId: string, updates: Record<string, unknown>): Promise<Result> {
  const id = await getIdentity()
  if (!isUuid(schoolId)) return { success: false, error: 'School not found' }
  if (!id.superAdmin) return { success: false, error: 'Please log in as the super admin again.' }
  const c = cleanUpdates(updates)
  if (!c.ok) return { success: false, error: c.error }
  const supabase = await createClient()
  const { data, error } = await supabase.from('schools').update(c.value).eq('id', schoolId).select('name').maybeSingle()
  if (error) return { success: false, error: error.message.includes('column') ? `${error.message} (a database migration may still need to be run)` : 'Could not save the change' }
  if (!data) return { success: false, error: 'School not found' }
  const d = describe(c.value, data.name)
  await logActivity({ schoolId, action: d.action, details: d.details, actor: superAdminActor(id) })
  return { success: true }
}

/** Super admin: create a school. */
export async function superAdminCreateSchool(input: {
  name: string
  code: string
  address?: string | null
  phone?: string | null
  email?: string | null
}): Promise<{ success: boolean; error?: string; school?: any }> {
  const id = await getIdentity()
  if (!id.superAdmin) return { success: false, error: 'Please log in as the super admin again.' }
  const code = typeof input?.code === 'string' ? input.code.trim().toLowerCase().replace(/\s+/g, '-') : ''
  if (!/^[a-z0-9][a-z0-9-]{1,49}$/.test(code)) return { success: false, error: 'School code: letters, numbers and dashes only' }
  const c = cleanUpdates({ name: input.name, address: input.address ?? null, phone: input.phone ?? null, email: input.email ?? null })
  if (!c.ok) return { success: false, error: c.error }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('schools')
    .insert({
      ...c.value,
      code,
      feature_report_cards: false,
      feature_whatsapp_reports: false,
      feature_certificates: false,
      feature_bulk_sms: false,
      subscription_plan: 'basic',
    })
    .select()
    .single()
  if (error || !data) return { success: false, error: error?.code === '23505' ? 'That school code is already taken' : 'Could not create the school' }
  await logActivity({ schoolId: data.id, action: 'school_created', details: `Created school ${data.name} (${code})`, actor: superAdminActor(id) })
  return { success: true, school: data }
}

const PROFILE_FIELDS = new Set(['name', 'short_name', 'tagline', 'email', 'phone', 'address', 'primary_color'])

/** School admin: update the school's own name, contact details and colour. */
export async function updateSchoolProfile(schoolId: string, updates: Record<string, unknown>): Promise<Result> {
  if (!isUuid(schoolId)) return { success: false, error: 'School not found' }
  const id = await getIdentity()
  if (id.adminSchoolId !== schoolId && !id.superAdmin) return { success: false, error: 'Please log in as the school admin again.' }
  for (const k of Object.keys(updates || {})) {
    if (!PROFILE_FIELDS.has(k)) return { success: false, error: `${k} cannot be changed here` }
  }
  const c = cleanUpdates(updates)
  if (!c.ok) return { success: false, error: c.error }
  const supabase = await createClient()
  const { error } = await supabase.from('schools').update(c.value).eq('id', schoolId)
  if (error) return { success: false, error: 'Could not save the school settings' }
  await logActivity({ schoolId, action: 'school_settings_updated', details: 'Updated school information: name, contact, address, color', actor: id.adminSchoolId === schoolId ? 'School admin' : superAdminActor(id) })
  return { success: true }
}

// ---- Self-service school registration (/setup-school) ---------------------

export interface RegisterSchoolInput {
  name: string
  short_name?: string | null
  code: string
  tagline?: string | null
  email?: string | null
  phone?: string | null
  address?: string | null
  primary_color?: string | null
  logo_url?: string | null
  admin_password: string
  classes: { name: string; display_order: number }[]
}

const DEFAULT_EXAM_TYPES = ['Opener', 'Mid-Term', 'End-Term']
const BASE_TERMS = ['Term 1', 'Term 2', 'Term 3']

/**
 * Creates a school with its admin password, classes, default exam types and
 * base sessions, all on the server. SECURITY: this used to be a chain of
 * browser writes with the public key (and stored the class passwords in
 * plain text). Super admin only (it used to be open to the public); also
 * validated, rate limited per IP, and cleaned up if a step fails.
 */
export async function registerSchool(input: RegisterSchoolInput): Promise<{ success: boolean; error?: string; schoolId?: string; code?: string }> {
  // ShuleTech staff only: this page used to be open to anyone on the internet.
  if (!(await getIdentity()).superAdmin) return { success: false, error: 'Please log in as the super admin first.' }
  const ip = await clientIp()
  if (!(await consumeQuota(`register-school:${ip}`, 3))) {
    return { success: false, error: 'Too many schools registered from this network. Please wait 15 minutes or contact ShuleTech.' }
  }

  const code = typeof input?.code === 'string' ? input.code.trim().toLowerCase() : ''
  if (!/^[a-z0-9][a-z0-9-]{1,49}$/.test(code)) return { success: false, error: 'School code: 2 to 50 letters, numbers and dashes' }
  const c = cleanUpdates({
    name: input.name,
    short_name: input.short_name ?? null,
    tagline: input.tagline ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
    address: input.address ?? null,
    primary_color: input.primary_color ?? null,
    logo_url: input.logo_url ?? null,
  })
  if (!c.ok) return { success: false, error: c.error }
  const pw = input.admin_password
  if (typeof pw !== 'string' || pw.length < 6 || pw.length > 200) return { success: false, error: 'Admin password must be 6 to 200 characters' }

  const classes = Array.isArray(input.classes) ? input.classes : []
  if (classes.length > 200) return { success: false, error: 'Too many classes' }
  const seen = new Set<string>()
  const cleanClasses: { name: string; display_order: number }[] = []
  for (const cls of classes) {
    const name = typeof cls?.name === 'string' ? cls.name.trim().replace(/\s+/g, ' ') : ''
    if (!name || name.length > 100) return { success: false, error: 'Invalid class name' }
    if (seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    const order = Number.isInteger(cls.display_order) && cls.display_order >= 0 && cls.display_order <= 1_000_000 ? cls.display_order : 0
    cleanClasses.push({ name, display_order: order })
  }

  const supabase = await createClient()
  const { data: clash } = await supabase.from('schools').select('id').eq('code', code).maybeSingle()
  if (clash) return { success: false, error: 'A school with this code already exists. Please choose a different code.' }

  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .insert({ ...c.value, code, is_active: true })
    .select('id, name')
    .single()
  if (schoolError || !school) {
    return { success: false, error: schoolError?.code === '23505' ? 'A school with this code already exists.' : 'Could not create the school' }
  }

  const undo = async (msg: string) => {
    // Best effort: remove the half-created school so the code can be reused.
    await supabase.from('sessions').delete().eq('school_id', school.id)
    await supabase.from('exam_types').delete().eq('school_id', school.id)
    await supabase.from('classes').delete().eq('school_id', school.id)
    await supabase.from('school_credentials').delete().eq('school_id', school.id)
    await supabase.from('schools').delete().eq('id', school.id)
    return { success: false, error: msg }
  }

  const { error: credError } = await supabase
    .from('school_credentials')
    .insert({ school_id: school.id, admin_password: await hashPassword(pw) })
  if (credError) return undo('Could not save the admin password')

  if (cleanClasses.length > 0) {
    // No password: nobody can log in to a class until the school admin sets one
    // under Access & Passwords.
    const { error } = await supabase.from('classes').insert(cleanClasses.map((k) => ({ ...k, school_id: school.id, password: '' })))
    if (error) return undo('Could not create the classes')
  }

  const { error: etError } = await supabase
    .from('exam_types')
    .insert(DEFAULT_EXAM_TYPES.map((name, idx) => ({ name, school_id: school.id, display_order: idx + 1 })))
  if (etError) console.error('[registerSchool] exam types:', etError.message)

  const { data: newClasses } = await supabase.from('classes').select('id').eq('school_id', school.id)
  if (newClasses && newClasses.length > 0) {
    const year = new Date().getFullYear()
    const { error } = await supabase.from('sessions').insert(
      newClasses.flatMap((k) => BASE_TERMS.map((term) => ({ class_id: k.id, year, term, is_active: true, school_id: school.id }))),
    )
    if (error) console.error('[registerSchool] base sessions:', error.message)
  }

  await logActivity({ schoolId: school.id, action: 'school_registered', details: `School ${school.name} (${code}) registered with ${cleanClasses.length} classes`, actor: 'Self-service registration' })
  return { success: true, schoolId: school.id, code }
}
