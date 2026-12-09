import { NextResponse } from 'next/server'
import { isSuperAdmin } from '@/lib/server/access'
import { textSmsCredentials } from '@/lib/server/sms'

/**
 * TextSMS account balance, for the super-admin SMS page.
 * SECURITY: super admin only (was public), and the API key now comes from
 * environment variables instead of being hardcoded in git.
 */
export async function GET() {
  if (!(await isSuperAdmin())) {
    return NextResponse.json({ success: false, error: 'Not authorized' }, { status: 401 })
  }
  const creds = textSmsCredentials()
  if (!creds) return NextResponse.json({ success: false, error: 'SMS is not configured on the server.' }, { status: 503 })

  try {
    const url = new URL('https://sms.textsms.co.ke/api/services/getbalanc/')
    url.searchParams.set('apikey', creds.apiKey)
    url.searchParams.set('partnerID', creds.partnerId)
    const response = await fetch(url.toString())
    const text = await response.text()
    let data: any
    try { data = JSON.parse(text) } catch { data = null }
    const balance = data?.responses?.[0]?.balance || 0
    return NextResponse.json({ success: response.ok, balance: parseFloat(balance) || 0 })
  } catch (error) {
    console.error('[textsms-balance] error:', error)
    return NextResponse.json({ success: false, error: 'Failed to fetch TextSMS balance' }, { status: 500 })
  }
}
