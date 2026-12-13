// Paper and spreadsheet versions of Analysis > Pathways.

import { cell, esc, examLabel, short } from './combined-exams-print.ts'
import type { PathwayResult } from './pathway-rankings.ts'

export const ESTIMATE_NOTE = "School estimate only. KNEC places learners with its own index, which also uses national averages it has not published."
export const RANKING_NOTE = 'Learners are ranked by their average mark in the subjects of the pathway. Points are rounded for each subject, as on the report card.'

const plural = (n: number) => `${n} learner${n === 1 ? '' : 's'}`

export function pathwaysCsv(r: PathwayResult): string {
  const lines = r.pathways.flatMap((p, i) => [
    ...(i > 0 ? [[]] : []),
    [`${p.name} (school estimate)`],
    ['Position', 'Name', 'Class', ...p.subjects.map((s) => s.name), 'Average', `Points out of ${p.maxPoints}`],
    ...p.rows.map((row) => [row.rank, row.name, row.className, ...row.marks.map(short), short(row.average), row.points]),
    ...p.incomplete.map((x) => ['Incomplete', x.name, x.className, `Missing: ${x.missing.join(', ')}`]),
  ])
  return lines.map((line) => line.map(cell).join(',')).join('\r\n')
}

export function pathwaysHtml(r: PathwayResult, info: { school: string; scope: string; showClass: boolean }): string {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${esc(info.scope)} pathways</title>
<style>
  * { box-sizing: border-box; font-family: Arial, sans-serif; }
  body { margin: 0; padding: 16px; color: #111; font-size: 11px; }
  h1 { font-size: 16px; margin: 0; text-align: center; text-transform: uppercase; }
  h2 { font-size: 13px; margin: 4px 0; text-align: center; }
  p { margin: 4px 0; } .c { text-align: center; }
  section + section { break-before: page; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #555; padding: 3px 5px; text-align: center; }
  th { background: #eee; } td.n, th.n { text-align: left; }
  tr { break-inside: avoid; } thead { display: table-header-group; }
  @page { size: A4 portrait; margin: 10mm; } @media print { body { padding: 0; } * { print-color-adjust: exact; } }
</style></head><body>
${r.pathways.map((p) => `<section>
<h1>${esc(info.school)}</h1>
<h2>${esc(p.name)} pathway: ${esc(info.scope)}</h2>
<p class="c">${r.exams.length > 1 ? 'Average of ' : ''}${r.exams.map((e) => `${esc(examLabel(e))} ${e.year}`).join(' + ')}</p>
<p class="c"><b>${esc(ESTIMATE_NOTE)}</b></p>
${p.rows.length === 0 ? '<p class="c">No learner has marks in every subject of this pathway.</p>' : `<table><thead><tr><th>Pos</th><th class="n">Name</th>${info.showClass ? '<th>Class</th>' : ''}${p.subjects.map((s) => `<th>${esc(s.name)}</th>`).join('')}<th>Average</th><th>Points /${p.maxPoints}</th></tr></thead>
<tbody>${p.rows.map((row) => `<tr><td>${row.rank}</td><td class="n">${esc(row.name)}</td>${info.showClass ? `<td>${esc(row.className)}</td>` : ''}${row.marks.map((m) => `<td>${short(m)}</td>`).join('')}<td><b>${short(row.average)}</b></td><td>${row.points}</td></tr>`).join('')}</tbody></table>`}
<p>${esc(RANKING_NOTE)}</p>
${p.incomplete.length > 0 ? `<p><b>Not ranked, marks missing (${plural(p.incomplete.length)}):</b> ${p.incomplete.map((x) => `${esc(x.name)} (${esc(x.missing.join(', '))})`).join('; ')}.</p>` : ''}
${r.withoutMarks.length > 0 ? `<p><b>No marks at all:</b> ${r.withoutMarks.map(esc).join(', ')}.</p>` : ''}
</section>`).join('\n')}
</body></html>`
}
