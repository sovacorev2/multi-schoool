// TextSMS sending. SERVER ONLY.
//
// The API key used to be hardcoded in three route files (and therefore in
// git). It now comes only from environment variables:
//   TEXTSMS_API_KEY, TEXTSMS_PARTNER_ID, TEXTSMS_SHORTCODE (optional)
// The key that was in git must be rotated in the TextSMS dashboard.

export const SMS_MAX_LENGTH = 800

export function isSmsConfigured(): boolean {
  return !!process.env.TEXTSMS_API_KEY && !!process.env.TEXTSMS_PARTNER_ID
}

export function textSmsCredentials(): { apiKey: string; partnerId: string; shortcode: string } | null {
  const apiKey = process.env.TEXTSMS_API_KEY
  const partnerId = process.env.TEXTSMS_PARTNER_ID
  if (!apiKey || !partnerId) return null
  return { apiKey, partnerId, shortcode: process.env.TEXTSMS_SHORTCODE || 'TextSMS' }
}

/** 07xx / 7xx / +2547xx / 2547xx -> 2547xxxxxxxx. Null if not a Kenyan mobile. */
export function normalizeKenyanMobile(raw: string | null | undefined): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '')
  let n = digits
  if (n.startsWith('254')) n = n.slice(3)
  else if (n.startsWith('0')) n = n.slice(1)
  return /^[17]\d{8}$/.test(n) ? `254${n}` : null
}

export async function sendTextSms(mobile: string, message: string): Promise<{ success: boolean; error?: string }> {
  const creds = textSmsCredentials()
  if (!creds) return { success: false, error: 'SMS is not configured on the server.' }
  const to = normalizeKenyanMobile(mobile)
  if (!to) return { success: false, error: 'Invalid phone number' }
  if (!message || message.length > SMS_MAX_LENGTH) return { success: false, error: 'Message is empty or too long' }

  try {
    const url = new URL('https://sms.textsms.co.ke/api/services/sendsms/')
    url.searchParams.set('apikey', creds.apiKey)
    url.searchParams.set('partnerID', creds.partnerId)
    url.searchParams.set('message', message)
    url.searchParams.set('shortcode', creds.shortcode)
    url.searchParams.set('mobile', to)
    const response = await fetch(url.toString())
    const text = await response.text()
    let data: any
    try { data = JSON.parse(text) } catch { data = null }
    // TextSMS returns "response-code" (with hyphen) in a responses array
    const ok = response.ok && data?.responses?.[0]?.['response-code'] === 200
    return ok ? { success: true } : { success: false, error: 'SMS provider rejected the message' }
  } catch (err) {
    console.error('[sms] send failed:', err)
    return { success: false, error: 'Could not reach the SMS provider' }
  }
}
