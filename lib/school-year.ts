// School year rules. Pure functions: safe in the browser and on the server.

/**
 * The academic year a promotion run closes. From September it is the current
 * year; from January to August it can only be last year, because this year has
 * not ended. Picking the wrong one hides promoted learners from the new
 * year's mark sheets, so the admin is not asked.
 */
export function promotionYear(now: Date = new Date()): number {
  return now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1
}

/** A learner who already has a class for the year after `academicYear` must not be promoted for it again. */
export function alreadyPlaced(learner: { class_since_year?: number | null }, academicYear: number): boolean {
  return !!learner.class_since_year && learner.class_since_year > academicYear
}

/** A new school year can be started from October of the year before. */
export function canStartYear(year: number, now: Date = new Date()): boolean {
  return year <= now.getFullYear() || (year === now.getFullYear() + 1 && now.getMonth() >= 9)
}

/** Years for a page's year filter, newest first. Always includes the selected year, so the filter is never blank. */
export function yearOptions(sessions: { year: number }[], selectedYear: string): number[] {
  const years = new Set(sessions.map((s) => s.year))
  if (selectedYear) years.add(Number(selectedYear))
  return [...years].sort((a, b) => b - a)
}

export function yearNotStartedMessage(year: number): string {
  return `Your school has not started ${year} yet. Ask the school admin to open New School Year in the Admin Portal, promote the learners and press Start ${year}.`
}

export function pastYearMessage(year: number, schoolYear: number): string {
  return `Your school is now in ${schoolYear}, so only the school admin can create an exam for ${year}. Exams already created for ${year} can still be opened.`
}

/**
 * Does an exam look saved under the wrong year? True for a year later than
 * the one it was created in, unless the school had started that year by then,
 * and for a past year when it was created too late to be last year's work.
 * Only a hint: the admin decides.
 */
export function looksWronglyDated(
  exam: { year: number; created_at: string },
  startedAt: string | undefined,
): boolean {
  const created = new Date(exam.created_at)
  if (Number.isNaN(created.getTime())) return false
  const createdYear = created.getFullYear()
  if (exam.year > createdYear) return !startedAt || created < new Date(startedAt)
  if (exam.year === createdYear - 1) return created.getMonth() >= 2
  return exam.year < createdYear - 1
}
