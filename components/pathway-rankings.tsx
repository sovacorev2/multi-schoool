'use client'

// Analysis > Pathways: learners ranked for each KJSEA pathway, for one class or
// the whole grade, from one exam or several. The rules are in
// lib/pathway-rankings.ts.

import { useMemo, useState } from 'react'
import { Download, Printer, Signpost } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { GenderFilter } from '@/components/gender-filter'
import { downloadCsv, GradeExamsChoice, printHtml, Stat, Td, Th, useGradeExams, type GradeExamsProps } from '@/components/grade-exams'
import { genderNote } from '@/lib/gender'
import { short } from '@/lib/combined-exams-print'
import { rankPathways } from '@/lib/pathway-rankings'
import { ESTIMATE_NOTE, pathwaysCsv, pathwaysHtml, RANKING_NOTE } from '@/lib/pathway-rankings-print'
import type { PathwayName } from '@/lib/pathways'

export function PathwayRankings({ currentClass, school, sessions, selected, attemptPrint }: GradeExamsProps) {
  const choice = useGradeExams({ currentClass, school, sessions, selected, atLeast: 1 })
  const { chosen, loaded, failed, retry, wholeGrade, gender, setGender, group, scope } = choice
  const [name, setName] = useState<PathwayName>('STEM')
  const result = useMemo(
    () => loaded && rankPathways({ ...loaded, exams: chosen, classId: wholeGrade ? null : currentClass.id, schoolName: school.name, gender }),
    [loaded, chosen, wholeGrade, currentClass.id, school.name, gender],
  )
  const pathway = result?.pathways.find((p) => p.name === name)

  const print = () => { if (result) printHtml(pathwaysHtml(result, { school: school.name, scope, showClass: wholeGrade })) }
  const download = () => { if (result) downloadCsv(pathwaysCsv(result), `${scope} pathways ${selected.year}`) }

  return (
    <Card>
      <CardHeader className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2"><Signpost className="h-5 w-5" aria-hidden="true" /> Pathways</CardTitle>
          {result && result.pathways.some((p) => p.rows.length > 0) && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => attemptPrint(print, 'Print Pathways')}><Printer className="mr-1 h-4 w-4" aria-hidden="true" /> Print</Button>
              <Button size="sm" variant="outline" onClick={() => attemptPrint(download, 'Download Pathways')}><Download className="mr-1 h-4 w-4" aria-hidden="true" /> Excel (CSV)</Button>
            </div>
          )}
        </div>
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{ESTIMATE_NOTE}</p>
        <GradeExamsChoice choice={choice} className={currentClass.name} title={`Tick one ${selected.year} exam, or several to use their average.`} />
        {result && <GenderFilter learners={result.listed} value={gender} onChange={setGender} note={`Positions are still out of all of ${group}.`} />}
      </CardHeader>
      <CardContent className="space-y-6">
        {chosen.length === 0 ? (
          <p className="py-8 text-center text-gray-600">Tick at least one exam.</p>
        ) : failed ? (
          <div className="py-8 text-center" role="alert">
            <p className="mb-3 text-red-700">The marks could not be loaded. Check the internet connection and try again.</p>
            <Button size="sm" onClick={retry}>Try again</Button>
          </div>
        ) : !result || !pathway ? (
          <p className="py-8 text-center text-gray-600" role="status">Loading marks...</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Pathway">
              {result.pathways.map((p) => (
                <Button key={p.name} size="sm" variant={p.name === name ? 'default' : 'outline'} aria-pressed={p.name === name} onClick={() => setName(p.name)}>{p.name}</Button>
              ))}
            </div>
            <p className="text-sm text-gray-600">{pathway.name} uses {pathway.subjects.map((s) => s.name).join(', ')}.</p>

            {pathway.rows.length === 0 ? (
              <p className="py-6 text-center text-gray-600">No learner{gender === 'all' ? '' : ` (${genderNote(gender)})`} has marks in every subject of this pathway{chosen.length > 1 ? ' in these exams' : ' in this exam'}.</p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Stat label={`Average in ${pathway.name}`} value={`${short(pathway.rows.reduce((sum, r) => sum + r.average, 0) / pathway.rows.length)}%`} note={`${pathway.rows.length} ${pathway.rows.length === 1 ? 'learner' : 'learners'} ranked`} strong />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <caption className="sr-only">{pathway.name} ranking for {scope}</caption>
                    <thead>
                      <tr className="bg-gray-100 text-left">
                        <Th>Pos</Th><Th>Name</Th>{wholeGrade && <Th>Class</Th>}
                        {pathway.subjects.map((s) => <Th key={s.area} center>{s.name}</Th>)}
                        <Th center>Average</Th><Th center>Points /{pathway.maxPoints}</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {pathway.rows.map((r) => (
                        <tr key={r.id} className="odd:bg-white even:bg-gray-50">
                          <Td>{r.rank}</Td>
                          <Td><span className="whitespace-nowrap font-medium">{r.name}</span></Td>
                          {wholeGrade && <Td><span className="whitespace-nowrap">{r.className}</span></Td>}
                          {r.marks.map((m, i) => <Td key={pathway.subjects[i].area} center>{short(m)}</Td>)}
                          <Td center><b>{short(r.average)}</b></Td>
                          <Td center>{r.points}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-sm text-gray-600">{RANKING_NOTE}</p>
              </>
            )}

            {pathway.incomplete.length > 0 && (
              <section>
                <h3 className="mb-2 font-semibold">Not ranked: marks missing ({pathway.incomplete.length})</h3>
                <ul className="space-y-1 text-sm">
                  {pathway.incomplete.map((x) => (
                    <li key={x.id} className="border-b py-1">
                      <span className="font-medium">{x.name}</span>{wholeGrade && <span className="text-gray-600"> ({x.className})</span>}: no {x.missing.join(', ')}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {result.withoutMarks.length > 0 && <p className="text-sm text-gray-600">No marks at all, so not ranked: {result.withoutMarks.join(', ')}.</p>}
          </>
        )}
      </CardContent>
    </Card>
  )
}
