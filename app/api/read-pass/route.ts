import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getIdentity } from '@/lib/server/access'
import { createReadPass, schoolOfIdentity, READ_PASS_SECONDS } from '@/lib/server/read-pass'

export const dynamic = 'force-dynamic'

// Gives a logged-in browser the pass for its own school (see
// lib/server/read-pass.ts). Takes no input: the school comes from the login.
export async function GET() {
  const reply = (token: string | null) =>
    NextResponse.json({ token, expiresIn: token ? READ_PASS_SECONDS : 0 }, { headers: { 'Cache-Control': 'no-store' } })

  const id = await getIdentity()
  let classSchoolId: string | null = null
  if (id.classLogin && !id.classLogin.schoolId) {
    const supabase = await createClient()
    const { data } = await supabase.from('classes').select('school_id').eq('id', id.classLogin.classId).maybeSingle()
    classSchoolId = data?.school_id ?? null
  }
  const schoolId = schoolOfIdentity(id, classSchoolId)
  if (!schoolId) return reply(null)

  const token = createReadPass(schoolId)
  if (!token) console.error('[read-pass] SUPABASE_JWT_SECRET is not set; logged-in pages cannot read school data after migration 030')
  return reply(token)
}
