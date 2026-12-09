import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getIdentity, isUuid } from '@/lib/server/access'

// Saves a school's logo (as a data URL on schools.logo_url).
// SECURITY: used to let anyone replace ANY school's logo. Now the signed-in
// admin of that school, or the super admin, only; images only (no SVG,
// which can carry scripts); 1MB cap because it is stored in the database.
const VALID_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])
const MAX_BYTES = 1024 * 1024

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData()
    const file = formData.get('file')
    const schoolId = formData.get('schoolId')

    if (!(file instanceof File) || !isUuid(schoolId)) {
      return NextResponse.json({ error: 'Missing file or schoolId' }, { status: 400 })
    }

    const id = await getIdentity()
    if (id.adminSchoolId !== schoolId && !id.superAdmin) {
      return NextResponse.json({ error: 'Please log in as the school admin again.' }, { status: 401 })
    }

    if (!VALID_TYPES.has(file.type)) {
      return NextResponse.json({ error: 'Please upload a JPG, PNG, GIF or WebP image.' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'Logo too large. Maximum size is 1MB.' }, { status: 400 })
    }

    const base64 = Buffer.from(await file.arrayBuffer()).toString('base64')
    const dataUrl = `data:${file.type};base64,${base64}`

    const supabase = await createClient()
    const { data: school, error: updateError } = await supabase
      .from('schools')
      .update({ logo_url: dataUrl })
      .eq('id', schoolId)
      .select('id, name, logo_url')
      .single()
    if (updateError || !school) {
      console.error('[upload-school-logo] update failed:', updateError?.message)
      return NextResponse.json({ error: 'Could not save the logo' }, { status: 500 })
    }

    return NextResponse.json({ success: true, message: 'Logo uploaded successfully', school, logoUrl: dataUrl })
  } catch (error) {
    console.error('[upload-school-logo] error:', error)
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 })
  }
}
