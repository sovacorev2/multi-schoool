// Paper and spreadsheet versions of Analysis > Combined Exams.

import { movers, type CombinedResult, type Exam } from './combined-exams.ts'

export const PARTIAL_NOTE = '* averaged from fewer exams, because a mark is missing. A missed exam is not counted as zero.'

export const examLabel = (e: Exam) => `${e.name}, ${e.term}`

/** One decimal, without a trailing ".0". */
export const short = (n: number | null | undefined) => (n === null || n === undefined ? '-' : String(Math.round(n * 10) / 10))

export const signed = (n: number | null) => (n === null ? '-' : n > 0 ? `+${short(n)}` : short(n))

export const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

// A cell starting with one of these would run as a formula in Excel.
export const cell = (v: unknown) => {
  const text = String(v ?? '')
  const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text)) && text !== '-' ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

export function combinedExamsCsv(r: CombinedResult, showClass: boolean): string {
  const head = [
    'Position', 'Name', ...(showClass ? ['Class'] : []), ...r.subjects.map((s) => s.name), 'Total', 'Average', 'Level', 'Points',
    ...r.exams.map((e) => `${examLabel(e)} average`), 'Change', 'Exams sat',
  ]
  const lines = r.rows.map((row) => [
    row.rank, row.name, ...(showClass ? [row.className] : []), ...r.subjects.map((s) => (row.subjects[s.key] ? short(row.subjects[s.key].average) : '')),
    short(row.total), short(row.average), row.level?.level ?? '', row.totalPoints,
    ...row.examAverages.map((a) => (a === null ? '' : short(a))), row.change === null ? '' : short(row.change), `${row.examsSat} of ${r.exams.length}`,
  ])
  return [head, ...lines].map((line) => line.map(cell).join(',')).join('\r\n')
}

export function combinedExamsHtml(r: CombinedResult, info: { school: string; scope: string; showClass: boolean }): string {
  const { improved, dropped } = movers(r.rows)
  const unit = r.pointsEntry ? '' : '%'
  const list = (title: string, rows: typeof improved) =>
    rows.length === 0 ? '' : `<div><h3>${title}</h3><ol>${rows.map((x) => `<li>${esc(x.name)} (${signed(x.change)})</li>`).join('')}</ol></div>`
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${esc(info.scope)} combined exams</title>
<style>
  * { box-sizing: border-box; font-family: Arial, sans-serif; }
  body { margin: 0; padding: 16px; color: #111; font-size: 10px; }
  h1 { font-size: 16px; margin: 0; text-align: center; text-transform: uppercase; }
  h2 { font-size: 12px; margin: 4px 0; text-align: center; }
  h3 { font-size: 11px; margin: 12px 0 4px; }
  p { margin: 4px 0; } .c { text-align: center; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #555; padding: 3px 4px; text-align: center; }
  th { background: #eee; } td.n, th.n { text-align: left; }
  small { display: block; color: #555; }
  tr { break-inside: avoid; } thead { display: table-header-group; }
  .two { display: flex; gap: 40px; } ol { margin: 0; padding-left: 18px; }
  @page { size: A4 landscape; margin: 10mm; } @media print { body { padding: 0; } * { print-color-adjust: exact; } }
</style></head><body>
<h1>${esc(info.school)}</h1>
<h2>${esc(info.scope)}: average of ${r.exams.length} exams, ${esc(r.exams[0]?.year ?? '')}</h2>
<p class="c">${r.exams.map((e, i) => `${esc(examLabel(e))}: ${short(r.examAverages[i].average)}${unit}`).join(' &nbsp;|&nbsp; ')} &nbsp;|&nbsp; <b>Average of all exams: ${short(r.classAverage)}${unit}</b></p>
<table><thead><tr><th>Pos</th><th class="n">Name</th>${info.showClass ? '<th>Class</th>' : ''}${r.subjects.map((s) => `<th>${esc(s.name)}</th>`).join('')}<th>Total</th><th>Average</th><th>Level</th>${r.exams.map((e) => `<th>${esc(e.name)}<small>${esc(e.term)}</small></th>`).join('')}<th>Change</th><th>Exams sat</th></tr></thead>
<tbody>${r.rows.map((row) => `<tr><td>${row.rank}</td><td class="n">${esc(row.name)}</td>${info.showClass ? `<td>${esc(row.className)}</td>` : ''}${r.subjects.map((s) => {
    const got = row.subjects[s.key]
    return got ? `<td>${short(got.average)}${got.partial ? '*' : ''}<small>${esc(got.level?.level ?? '')}</small></td>` : '<td>-</td>'
  }).join('')}<td><b>${short(row.total)}</b></td><td>${short(row.average)}</td><td><b>${esc(row.level?.level ?? '-')}</b></td>${row.examAverages.map((a) => `<td>${short(a)}</td>`).join('')}<td>${signed(row.change)}</td><td>${row.examsSat} of ${r.exams.length}</td></tr>`).join('')}
<tr><th></th><th class="n">Subject average</th>${info.showClass ? '<th></th>' : ''}${r.subjects.map((s) => `<th>${short(s.average)}<small>${esc(s.level?.level ?? '')}</small></th>`).join('')}<th></th><th>${short(r.classAverage)}</th><th></th>${r.examAverages.map((e) => `<th>${short(e.average)}</th>`).join('')}<th></th><th></th></tr></tbody></table>
<p>${PARTIAL_NOTE}${r.positionsOutOf ? ` Positions are by level, out of ${r.positionsOutOf}.` : ''}</p>
${r.withoutMarks.length > 0 ? `<p>No marks in these exams, so not ranked: ${r.withoutMarks.map(esc).join(', ')}.</p>` : ''}
<div class="two">${list('Most improved', improved)}${list('Most dropped', dropped)}</div>
</body></html>`
}
