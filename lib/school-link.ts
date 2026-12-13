import { whatsappNumber } from '@/lib/national-exams'

/** Where a school's teachers log in: straight to the PIN screen if the school
 * uses PINs, otherwise to its class list. */
export function schoolLoginPath(school: { code: string; feature_pin_management?: boolean | null }): string {
  const code = encodeURIComponent(school.code)
  return school.feature_pin_management ? `/teacher-pin-login?school=${code}` : `/?school=${code}`
}

/** A WhatsApp chat with the message ready to send. Null if the number is wrong. */
export function whatsappLink(phone: string | null | undefined, message: string): string | null {
  const to = whatsappNumber(phone)
  return to ? `https://wa.me/${to}?text=${encodeURIComponent(message)}` : null
}
