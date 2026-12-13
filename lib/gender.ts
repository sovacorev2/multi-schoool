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

/** What a list is filtered to. */
export type GenderChoice = 'all' | GenderCode

/** Learners with no gender saved are in "all" only. */
export function matchesGender(value: string | null | undefined, choice: GenderChoice): boolean {
  return choice === 'all' || genderCode(value) === choice
}

/** For headings and file names: "Girls only", "Boys only", or nothing. */
export function genderNote(choice: GenderChoice): string {
  return choice === 'F' ? 'Girls only' : choice === 'M' ? 'Boys only' : ''
}
