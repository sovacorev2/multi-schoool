'use client'

// Analysis > Combined Exams: the average of two or more exams, for one class
// or the whole grade. The rules are in lib/combined-exams.ts.

import { useMemo } from 'react'
import { Download, Layers, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { GenderFilter } from '@/components/gender-filter'
import { downloadCsv, GradeExamsChoice, printHtml, Stat, Td, Th, useGradeExams, type GradeExamsProps } from '@/components/grade-exams'
import { genderNote } from '@/lib/gender'
import { combineExams, movers, type CombinedRow } from '@/lib/combined-exams'
import { combinedExamsCsv, combinedExamsHtml, examLabel, PARTIAL_NOTE, short, signed } from '@/lib/combined-exams-print'

export function CombinedExams({ currentClass, school, sessions, selected, attemptPrint }: GradeExamsProps) {
  const choice = useGradeExams({ currentClass, school, sessions, selected, atLeast: 2 })
  const { exams, chosen, loaded, failed, retry, wholeGrade, gender, setGender, group, scope } = choice
  const result = useMemo(
    () => loaded && combineExams({ ...loaded, exams: chosen, classId: wholeGrade ? null : currentClass.id, schoolName: school.name, gender }),
    [loaded, chosen, wholeGrade, currentClass.id, school.name, gender],
  )
  const unit = result?.pointsEntry ? '' : '%'

  const print = () => { if (result) printHtml(combinedExamsHtml(result, { school: school.name, scope, showClass: wholeGrade })) }
  const download = () => { if (result) downloadCsv(combinedExamsCsv(result, wholeGrade), `${scope} combined exams ${selected.year}`) }

  return (
    <Card>
      <CardHeader className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2"><Layers className="h-5 w-5" aria-hidden="true" /> Combined Exams</CardTitle>
          {result && result.rows.length > 0 && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => attemptPrint(print, 'Print Combined Exams')}><Printer className="mr-1 h-4 w-4" aria-hidden="true" /> Print</Button>
              <Button size="sm" variant="outline" onClick={() => attemptPrint(download, 'Download Combined Exams')}><Download className="mr-1 h-4 w-4" aria-hidden="true" /> Excel (CSV)</Button>
            </div>
          )}
        </div>
        <GradeExamsChoice choice={choice} className={currentClass.name} title={`Tick the ${selected.year} exams to average. Each one counts equally.`} />
        {result && <GenderFilter learners={result.listed} value={gender} onChange={setGender} note={`Positions are still out of all of ${group}.`} />}
      </CardHeader>
      <CardContent className="space-y-6">
        {exams.length < 2 ? (
          <p className="py-8 text-center text-gray-600">{currentClass.name} has {exams.length === 1 ? 'only one exam' : 'no exams'} in {selected.year}. Two or more are needed for an average.</p>
        ) : chosen.length < 2 ? (
          <p className="py-8 text-center text-gray-600">Tick at least two exams.</p>
        ) : failed ? (
          <div className="py-8 text-center" role="alert">
            <p className="mb-3 text-red-700">The marks could not be loaded. Check the internet connection and try again.</p>
            <Button size="sm" onClick={retry}>Try again</Button>
          </div>
        ) : !result ? (
          <p className="py-8 text-center text-gray-600" role="status">Loading marks...</p>
        ) : result.rows.length === 0 ? (
          <p className="py-8 text-center text-gray-600">No marks have been entered for these exams{gender === 'all' ? '' : ` (${genderNote(gender)})`}.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Average of all chosen exams" value={`${short(result.classAverage)}${unit}`} note={`${result.rows.length} learners`} strong />
              {result.exams.map((e, i) => (
                <Stat key={e.key} label={examLabel(e)} value={`${short(result.examAverages[i].average)}${result.examAverages[i].average === null ? '' : unit}`} note={`${result.examAverages[i].learners} learners sat`} />
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <caption className="sr-only">Average of the chosen exams for {scope}</caption>
                <thead>
                  <tr className="bg-gray-100 text-left">
                    <Th>Pos</Th><Th>Name</Th>{wholeGrade && <Th>Class</Th>}
                    {result.subjects.map((s) => <Th key={s.key} center>{s.name}</Th>)}
                    <Th center>Total</Th><Th center>Average</Th><Th center>Level</Th>
                    {result.exams.map((e) => <Th key={e.key} center>{e.name}<span className="block font-normal text-gray-600">{e.term}</span></Th>)}
                    <Th center>Change</Th><Th center>Exams sat</Th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={row.id} className="odd:bg-white even:bg-gray-50">
                      <Td>{row.rank}</Td>
                      <Td><span className="whitespace-nowrap font-medium">{row.name}</span></Td>
                      {wholeGrade && <Td><span className="whitespace-nowrap">{row.className}</span></Td>}
                      {result.subjects.map((s) => {
                        const got = row.subjects[s.key]
                        return (
                          <Td key={s.key} center>
                            {got ? <>{short(got.average)}{got.partial && '*'}<span className="block text-xs text-gray-600">{got.level?.level}</span></> : '-'}
                          </Td>
                        )
                      })}
                      <Td center><b>{short(row.total)}</b></Td>
                      <Td center>{short(row.average)}</Td>
                      <Td center><b>{row.level?.level ?? '-'}</b></Td>
                      {row.examAverages.map((a, i) => <Td key={result.exams[i].key} center>{short(a)}</Td>)}
                      <Td center><Change row={row} /></Td>
                      <Td center>
                        <span className={row.examsSat < result.exams.length ? 'whitespace-nowrap rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-900' : 'whitespace-nowrap'}>
                          {row.examsSat} of {result.exams.length}
                        </span>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-1 text-sm text-gray-600">
              <p>{PARTIAL_NOTE}</p>
              <p>Position is by total. Change is the last exam sat minus the first.</p>
              {result.positionsOutOf && <p>Positions are by level, out of {result.positionsOutOf}.</p>}
              {result.withoutMarks.length > 0 && <p>No marks in these exams, so not ranked: {result.withoutMarks.join(', ')}.</p>}
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <section>
                <h3 className="mb-2 font-semibold">Subjects, best first</h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="bg-gray-100 text-left">
                        <Th>Subject</Th><Th center>Average</Th><Th center>Level</Th>
                        {result.exams.map((e) => <Th key={e.key} center>{e.name}<span className="block font-normal text-gray-600">{e.term}</span></Th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {[...result.subjects].sort((a, b) => b.average - a.average).map((s) => (
                        <tr key={s.key}>
                          <Td>{s.name}</Td><Td center><b>{short(s.average)}</b></Td><Td center>{s.level?.level ?? '-'}</Td>
                          {s.examAverages.map((a, i) => <Td key={result.exams[i].key} center>{short(a)}</Td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              <Movers rows={result.rows} showClass={wholeGrade} />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function Movers({ rows, showClass }: { rows: CombinedRow[]; showClass: boolean }) {
  const { improved, dropped } = movers(rows)
  const list = (title: string, learners: CombinedRow[], none: string) => (
    <section>
      <h3 className="mb-2 font-semibold">{title}</h3>
      {learners.length === 0 ? <p className="text-sm text-gray-600">{none}</p> : (
        <ol className="space-y-1 text-sm">
          {learners.map((r) => (
            <li key={r.id} className="flex justify-between gap-3 border-b py-1">
              <span>{r.name}{showClass && <span className="text-gray-600"> ({r.className})</span>}</span><Change row={r} />
            </li>
          ))}
        </ol>
      )}
    </section>
  )
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      {list('Most improved', improved, 'Nobody went up.')}
      {list('Most dropped', dropped, 'Nobody went down.')}
    </div>
  )
}

function Change({ row }: { row: CombinedRow }) {
  const color = !row.change ? 'text-gray-600' : row.change > 0 ? 'text-green-700' : 'text-red-700'
  return <span className={`font-medium ${color}`}>{signed(row.change)}</span>
}
