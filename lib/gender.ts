// Learner gender. The database holds both styles ("M"/"F" from CSV imports,
// "Male"/"Female" from the old form), so never compare the raw value: use
// genderCode() for logic and genderLabel() for display.

export type GenderCode = 'M' | 'F'

export function genderCode(value: string | null | undefined): GenderCode | null {
  const v = (value ?? '').trim().toUpperCase()
  if (v === 'M' || v === 'MALE') return 'M'
  if (v === 'F' || v === 'FEMALE') return 'F'
  return null
}

export function genderLabel(value: string | null | undefined): string {
  const code = genderCode(value)
  return code === 'M' ? 'Male' : code === 'F' ? 'Female' : ''
}
