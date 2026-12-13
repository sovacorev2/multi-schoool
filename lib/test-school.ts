// SHULETECH ACADEMY: the virtual school used for testing on the live system
// (scripts/029). It is never billed, never counted in school totals, and its
// SMS only reach numbers the team lists in TEST_SCHOOL_PHONES.

export const TEST_SCHOOL_CODE = 'shuletech-academy'

export function isTestSchool(code: string | null | undefined): boolean {
  return code === TEST_SCHOOL_CODE
}

/** example.com is reserved and reaches nobody; mail to it only bounces. */
export function isTestEmail(email: string | null | undefined): boolean {
  return /@example\.com$/i.test((email ?? '').trim())
}

/** Last nine digits, so 07.., +2547.. and 2547.. compare equal. */
function lastNine(phone: string): string {
  return phone.replace(/\D/g, '').slice(-9)
}

/** allowList: comma-separated phone numbers (the TEST_SCHOOL_PHONES setting). */
export function isAllowedTestPhone(phone: string | null | undefined, allowList: string | null | undefined): boolean {
  const target = lastNine(phone ?? '')
  if (target.length !== 9) return false
  return (allowList ?? '').split(',').some((p) => lastNine(p) === target)
}
