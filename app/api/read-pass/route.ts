import { NextResponse } from 'next/server'
import { getMySchoolId } from '@/lib/server/my-school'
import { createReadPass, READ_PASS_SECONDS } from '@/lib/server/read-pass'

export const dynamic = 'force-dynamic'

// Gives a logged-in browser the pass for its own school (see
// lib/server/read-pass.ts). Takes no input: the school comes from the login.
export async function GET() {
  const reply = (token: string | null) =>
    NextResponse.json({ token, expiresIn: token ? READ_PASS_SECONDS : 0 }, { headers: { 'Cache-Control': 'no-store' } })

  const schoolId = await getMySchoolId()
  if (!schoolId) return reply(null)

  const token = createReadPass(schoolId)
  if (!token) console.error('[read-pass] SUPABASE_JWT_SECRET is not set; logged-in pages cannot read school data after migration 030')
  return reply(token)
}
