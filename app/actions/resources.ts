'use server'

import { randomUUID } from 'crypto'
import { createClient } from '@/lib/supabase/server'
import { getIdentity, isSuperAdmin, isUuid, superAdminActor } from '@/lib/server/access'

// Resource Centre uploads (super admin). SECURITY: the browser used to
// upload to, and delete from, the public "resources" storage bucket with the
// public key, and write the resources table directly, so anyone could host
// files there or delete every school's resources. Now the server checks the
// super admin login and hands out a one-time signed upload URL; the file
// still goes straight from the browser to storage (exam PDFs exceed the
// serverless request size limit), and the database row is written here.

const RESOURCE_TYPES = new Set(['exam', 'marking_scheme', 'scheme_of_work', 'cbc_project', 'other'])
const MAX_BYTES = 25 * 1024 * 1024
const BUCKET = 'resources'

function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t ? t.slice(0, max) : null
}

function safeExtension(fileName: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(fileName)
  return m ? `.${m[1].toLowerCase()}` : ''
}

/** Super admin: the library list (never the file itself, which can be large). */
export async function listResources(): Promise<{ success: boolean; error?: string; resources: any[] }> {
  if (!(await isSuperAdmin())) return { success: false, error: 'Please log in as the super admin again.', resources: [] }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('resources')
    .select('id, resource_type, title, description, class_level, subject, term, file_name, file_size_bytes, storage_path, created_at')
    .order('created_at', { ascending: false })
  if (error) return { success: false, error: 'Could not load the resources', resources: [] }
  return { success: true, resources: data || [] }
}

/** The super admin, or the admin of an active school that has the Resource Centre. */
async function canOpenResources(): Promise<boolean> {
  const id = await getIdentity()
  if (id.superAdmin) return true
  if (!id.adminSchoolId) return false
  const supabase = await createClient()
  const { data } = await supabase.from('schools').select('feature_exam_hub, is_active').eq('id', id.adminSchoolId).maybeSingle()
  return data?.feature_exam_hub === true && data.is_active !== false
}

/**
 * The address of one file. The bucket is private (migration 034), so this is
 * a link that works for five minutes. Files from before the bucket existed
 * are stored in the row itself as a data: URL.
 */
export async function getResourceFile(id: string): Promise<{ success: boolean; error?: string; url?: string }> {
  if (!(await canOpenResources())) return { success: false, error: 'Please log in again as the admin.' }
  if (!isUuid(id)) return { success: false, error: 'Resource not found' }
  const supabase = await createClient()
  const { data } = await supabase.from('resources').select('file_data_url, storage_path').eq('id', id).maybeSingle()
  if (!data) return { success: false, error: 'Resource not found' }
  if (!data.storage_path) return { success: true, url: data.file_data_url }
  const { data: signed, error } = await supabase.storage.from(BUCKET).createSignedUrl(data.storage_path, 300)
  if (error || !signed) {
    console.error('[getResourceFile]', error?.message)
    return { success: false, error: 'Could not open the file. Please try again.' }
  }
  return { success: true, url: signed.signedUrl }
}

/** Step 1: get a signed URL to upload one file into the resources bucket. */
export async function createResourceUpload(
  resourceType: string,
  fileName: string,
  sizeBytes: number,
): Promise<{ success: boolean; error?: string; path?: string; token?: string }> {
  if (!(await isSuperAdmin())) return { success: false, error: 'Please log in as the super admin again.' }
  if (!RESOURCE_TYPES.has(resourceType)) return { success: false, error: 'Choose a resource type' }
  if (typeof fileName !== 'string' || !fileName || fileName.length > 255) return { success: false, error: 'Invalid file name' }
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_BYTES) return { success: false, error: 'File is too large (max 25MB)' }

  const path = `${resourceType}/${randomUUID()}${safeExtension(fileName)}`
  const supabase = await createClient()
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path)
  if (error || !data) return { success: false, error: 'Could not prepare the upload' }
  return { success: true, path: data.path, token: data.token }
}

/** Step 2: record the uploaded file. */
export async function saveResource(input: {
  path: string
  resource_type: string
  title: string
  description?: string | null
  class_level?: string | null
  subject?: string | null
  term?: string | null
  file_name: string
  file_size_bytes: number
}): Promise<{ success: boolean; error?: string }> {
  const id = await getIdentity()
  if (!id.superAdmin) return { success: false, error: 'Please log in as the super admin again.' }
  if (!RESOURCE_TYPES.has(input?.resource_type)) return { success: false, error: 'Choose a resource type' }
  const path = typeof input.path === 'string' ? input.path : ''
  if (!new RegExp(`^${input.resource_type}/[0-9a-f-]{36}(\\.[a-z0-9]{1,8})?$`).test(path)) return { success: false, error: 'Invalid upload' }
  const title = cleanText(input.title, 200)
  if (!title) return { success: false, error: 'Enter a title' }
  const fileName = cleanText(input.file_name, 255)
  if (!fileName) return { success: false, error: 'Invalid file name' }
  const size = Number.isInteger(input.file_size_bytes) && input.file_size_bytes > 0 && input.file_size_bytes <= MAX_BYTES ? input.file_size_bytes : 0

  const supabase = await createClient()
  const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(path)
  const { error } = await supabase.from('resources').insert({
    resource_type: input.resource_type,
    title,
    description: cleanText(input.description, 2000),
    class_level: cleanText(input.class_level, 50),
    subject: cleanText(input.subject, 100),
    term: cleanText(input.term, 20),
    file_data_url: urlData.publicUrl,
    storage_path: path,
    file_name: fileName,
    file_size_bytes: size,
    uploaded_by: superAdminActor(id),
  })
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])
    return { success: false, error: 'Could not save the resource' }
  }
  return { success: true }
}

/** Delete a resource and its stored file. */
export async function deleteResource(id: string): Promise<{ success: boolean; error?: string }> {
  if (!(await isSuperAdmin())) return { success: false, error: 'Please log in as the super admin again.' }
  if (!isUuid(id)) return { success: false, error: 'Resource not found' }
  const supabase = await createClient()
  const { data: row } = await supabase.from('resources').select('id, storage_path').eq('id', id).maybeSingle()
  if (!row) return { success: false, error: 'Resource not found' }
  const { error } = await supabase.from('resources').delete().eq('id', id)
  if (error) return { success: false, error: 'Could not delete the resource' }
  if (row.storage_path) await supabase.storage.from(BUCKET).remove([row.storage_path])
  return { success: true }
}
