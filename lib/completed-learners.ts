// Admin Portal > Completed Learners: the class lists of learners who finished
// school, for the screen, paper and Excel. Pure.

import { cell, esc, short } from './combined-exams-print.ts'
import { genderLabel } from './gender.ts'
import { gradeNumberFromClassName, whatsappNumber } from './national-exams.ts'

export interface CompletedLearner {
  id: string
  name: string
  admissionNumber: string | null
  gender: string | null
  parentPhone: string | null
  /** the class they finished in, by the name it had then */
  className: string
  /** null when they have no marks in the class's last exam */
  average: number | null
  level: string | null
  national: { exam: string; points: number; outOf: number; level: string } | null
}

export interface CompletedClass {
  className: string
  /** the class's last exam with marks that year */
  lastExam: string | null
  learners: CompletedLearner[]
}

/** Highest grade first, its streams and learners by name. */
export function groupCompleted(learners: CompletedLearner[], lastExams: Record<string, string>): CompletedClass[] {
  const groups = new Map<string, CompletedLearner[]>()
  for (const l of learners) groups.set(l.className, [...(groups.get(l.className) ?? []), l])
  return [...groups]
    .map(([className, list]) => ({
      className,
      lastExam: lastExams[className] ?? null,
      learners: list.sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) =>
      (gradeNumberFromClassName(b.className) ?? 0) - (gradeNumberFromClassName(a.className) ?? 0)
      || a.className.localeCompare(b.className, undefined, { numeric: true }))
}

/** By name, admission number or parent's phone. Classes left empty are dropped. */
export function searchCompleted(classes: CompletedClass[], typed: string): CompletedClass[] {
  const q = typed.trim().toLowerCase()
  if (!q) return classes
  const digits = /^[\d\s+]+$/.test(q) ? q.replace(/\D/g, '').replace(/^(254|0)/, '') : ''
  const found = (l: CompletedLearner) =>
    l.name.toLowerCase().includes(q)
    || (l.admissionNumber ?? '').toLowerCase().includes(q)
    || (digits !== '' && (l.parentPhone ?? '').replace(/\D/g, '').includes(digits))
  return classes.map((c) => ({ ...c, learners: c.learners.filter(found) })).filter((c) => c.learners.length > 0)
}

export const averageText = (l: CompletedLearner) => (l.average === null ? '-' : `${short(l.average)}% ${l.level ?? ''}`.trim())
export const nationalText = (l: CompletedLearner) =>
  l.national ? `${l.national.exam} ${l.national.points} of ${l.national.outOf}, ${l.national.level}` : '-'

export function completedCsv(classes: CompletedClass[], year: number): string {
  const head = ['Year', 'Class', 'Name', 'Admission number', 'Gender', 'Parent phone', 'Last exam', 'Average %', 'Level', 'National exam', 'Points', 'Out of', 'National level']
  const lines = classes.flatMap((c) => c.learners.map((l) => [
    year, c.className, l.name, l.admissionNumber ?? '', genderLabel(l.gender),
    // 2547... because Excel drops the 0 of 07...
    whatsappNumber(l.parentPhone) ?? l.parentPhone ?? '',
    l.average === null ? '' : c.lastExam ?? '', l.average === null ? '' : short(l.average), l.level ?? '',
    l.national?.exam ?? '', l.national?.points ?? '', l.national?.outOf ?? '', l.national?.level ?? '',
  ]))
  return [head, ...lines].map((line) => line.map(cell).join(',')).join('\r\n')
}

export function completedHtml(classes: CompletedClass[], info: { school: string; year: number }): string {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${esc(info.school)} completed ${info.year}</title>
<style>
  * { box-sizing: border-box; font-family: Arial, sans-serif; }
  body { margin: 0; padding: 16px; color: #111; font-size: 11px; }
  h1 { font-size: 16px; margin: 0; text-align: center; text-transform: uppercase; }
  h2 { font-size: 13px; margin: 4px 0; text-align: center; }
  section + section { break-before: page; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #555; padding: 4px; text-align: left; }
  th { background: #eee; } tr { break-inside: avoid; } thead { display: table-header-group; }
  @page { size: A4; margin: 10mm; } @media print { body { padding: 0; } * { print-color-adjust: exact; } }
</style></head><body>
${classes.map((c) => `<section><h1>${esc(info.school)}</h1>
<h2>${esc(c.className)}: learners who completed in ${info.year} (${c.learners.length})</h2>
<table><thead><tr><th>No.</th><th>Name</th><th>Adm. no.</th><th>Gender</th><th>Parent phone</th><th>${esc(c.lastExam ?? 'Last exam')}</th><th>National exam</th></tr></thead>
<tbody>${c.learners.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}</td><td>${esc(l.admissionNumber || '-')}</td><td>${esc(genderLabel(l.gender))}</td><td>${esc(l.parentPhone || '-')}</td><td>${esc(averageText(l))}</td><td>${esc(nationalText(l))}</td></tr>`).join('')}</tbody></table></section>`).join('\n')}
</body></html>`
}
