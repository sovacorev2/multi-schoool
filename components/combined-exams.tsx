'use client'

// Analysis > Combined Exams: the average of two or more exams, for one class
// or the whole grade. The rules are in lib/combined-exams.ts.

import { useEffect, useMemo, useState } from 'react'
import { Download, Layers, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { GenderFilter } from '@/components/gender-filter'
import { createClient } from '@/lib/supabase/client'
import { cachedFetch, TTL } from '@/lib/query-cache'
import { fetchAllRows } from '@/lib/fetch-all-rows'
import { genderNote, type GenderChoice } from '@/lib/gender'
import { getGradeName } from '@/lib/grade-ranking'
import { fetchMarkedOutsiders } from '@/lib/session-learners'
import {
  classesInGrade, combineExams, examsOf, movers, type CombinedInput, type CombinedLearner, type CombinedRow, type ExamSession,
} from '@/lib/combined-exams'
import { SUBJECT_COLUMNS, type SubjectRow } from '@/lib/standard-subjects'
import { combinedExamsCsv, combinedExamsHtml, examLabel, PARTIAL_NOTE, short, signed } from '@/lib/combined-exams-print'

type Loaded = Pick<CombinedInput, 'classes' | 'sessions' | 'subjects' | 'learners' | 'marks'> & { keys: string }

async function loadGrade(schoolId: string, className: string, year: number, examKeys: string[]): Promise<Loaded> {
  const supabase = createClient()
  const schoolClasses = await cachedFetch(
    `classes:${schoolId}`,
    () => supabase.from('classes_public').select('id, name, school_id, display_order').eq('school_id', schoolId).order('display_order').then((r: any) => r.data ?? []),
    TTL.STATIC,
  )
  const classes = classesInGrade(schoolClasses as { id: string; name: string }[], getGradeName(className))
  const classIds = classes.map((c) => c.id)
  const [allSessions, subjects, listed] = await Promise.all([
    fetchAllRows<ExamSession>((from, to) =>
      supabase.from('sessions').select('id, class_id, exam_type_id, term, year, exam_types(name, display_order)')
        .in('class_id', classIds).eq('year', year).order('id').range(from, to) as any),
    fetchAllRows<SubjectRow>((from, to) =>
      supabase.from('subjects').select(SUBJECT_COLUMNS).in('class_id', classIds).order('id').range(from, to)),
    fetchAllRows<CombinedLearner>((from, to) =>
      supabase.from('learners').select('id, name, class_id, gender, status, class_since_year').in('class_id', classIds).order('id').range(from, to)),
  ])
  const chosen = new Set(examKeys)
  const sessions = allSessions.filter((s) => examsOf([s]).some((e) => chosen.has(e.key)))
  const sessionIds = sessions.map((s) => s.id)
  const marks = sessionIds.length === 0 ? [] : await fetchAllRows<CombinedInput['marks'][number]>((from, to) =>
    supabase.from('marks').select('session_id, learner_id, subject_id, score').in('session_id', sessionIds).order('id').range(from, to))
  // Learners who sat these exams and have since moved up, completed or left.
  const outsiders = await fetchMarkedOutsiders(supabase, listed, marks)
  return { keys: examKeys.join(), classes, sessions, subjects, learners: [...listed, ...outsiders], marks }
}

interface Props {
  currentClass: { id: string; name: string }
  school: { id: string; name: string }
  /** The exams of this class. */
  sessions: ExamSession[]
  /** The exam chosen at the top of the page. */
  selected: { term: string; year: number }
  /** Asks for the admin password first, like the other printouts. */
  attemptPrint: (action: () => void, label?: string) => void
}

export function CombinedExams({ currentClass, school, sessions, selected, attemptPrint }: Props) {
  const exams = useMemo(() => examsOf(sessions.filter((s) => s.year === selected.year)), [sessions, selected.year])
  const [picked, setPicked] = useState<string[]>([])
  const [wholeGrade, setWholeGrade] = useState(false)
  const [gender, setGender] = useState<GenderChoice>('all')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  // Start with the exams of the chosen term, or of the year if there is only one.
  useEffect(() => {
    const term = exams.filter((e) => e.term === selected.term)
    setPicked((term.length > 1 ? term : exams).map((e) => e.key))
  }, [exams, selected.term])

  const chosen = useMemo(() => exams.filter((e) => picked.includes(e.key)), [exams, picked])
  const keys = chosen.map((e) => e.key).join()

  useEffect(() => {
    if (chosen.length < 2) return
    let current = true
    setFailed(false)
    loadGrade(school.id, currentClass.name, selected.year, chosen.map((e) => e.key))
      .then((data) => { if (current) setLoaded(data) })
      .catch((e) => {
        console.error('[combined-exams]', e)
        if (current) setFailed(true)
      })
    return () => { current = false }
    // `keys` stands for `chosen`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, school.id, currentClass.name, selected.year, attempt])

  const result = useMemo(
    () => loaded && loaded.keys === keys && chosen.length > 1
      ? combineExams({ ...loaded, exams: chosen, classId: wholeGrade ? null : currentClass.id, schoolName: school.name, gender })
      : null,
    [loaded, keys, chosen, wholeGrade, currentClass.id, school.name, gender],
  )

  const streams = loaded?.classes.length ?? 1
  const gradeName = getGradeName(currentClass.name)
  const group = wholeGrade ? `${gradeName} (all streams)` : currentClass.name
  const scope = gender === 'all' ? group : `${group}, ${genderNote(gender)}`
  const unit = result?.pointsEntry ? '' : '%'

  const print = () => {
    if (!result) return
    const page = window.open('', '_blank')
    if (!page) { alert('Please allow popups to print'); return }
    page.document.write(combinedExamsHtml(result, { school: school.name, scope, showClass: wholeGrade }))
    page.document.close()
    page.focus()
    setTimeout(() => page.print(), 300)
  }

  const download = () => {
    if (!result) return
    // The mark at the start makes Excel read accents correctly.
    const url = URL.createObjectURL(new Blob(['﻿', combinedExamsCsv(result, wholeGrade)], { type: 'text/csv;charset=utf-8;' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${scope} combined exams ${selected.year}.csv`.replace(/[^\w.() -]+/g, '_')
    link.click()
    URL.revokeObjectURL(url)
  }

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
        {exams.length > 1 && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Tick the {selected.year} exams to average. Each one counts equally.</legend>
            <div className="flex flex-wrap gap-2">
              {exams.map((e) => (
                <label key={e.key} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                  <Checkbox
                    checked={picked.includes(e.key)}
                    onCheckedChange={(on) => setPicked((p) => (on === true ? [...p, e.key] : p.filter((k) => k !== e.key)))}
                  />
                  {examLabel(e)}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {streams > 1 && (
          <div className="flex gap-2" role="group" aria-label="Learners to show">
            <Button size="sm" variant={wholeGrade ? 'outline' : 'default'} aria-pressed={!wholeGrade} onClick={() => setWholeGrade(false)}>{currentClass.name}</Button>
            <Button size="sm" variant={wholeGrade ? 'default' : 'outline'} aria-pressed={wholeGrade} onClick={() => setWholeGrade(true)}>Whole {gradeName}</Button>
          </div>
        )}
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
            <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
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

function Stat({ label, value, note, strong }: { label: string; value: string; note: string; strong?: boolean }) {
  return (
    <div className={`rounded-lg border p-3 ${strong ? 'border-blue-300 bg-blue-50' : ''}`}>
      <p className="text-sm text-gray-600">{label}</p>
      <p className="text-2xl font-bold text-gray-900">{value}</p>
      <p className="text-xs text-gray-600">{note}</p>
    </div>
  )
}

function Th({ children, center }: { children: React.ReactNode; center?: boolean }) {
  return <th scope="col" className={`border border-gray-300 px-2 py-2 align-bottom ${center ? 'text-center' : ''}`}>{children}</th>
}

function Td({ children, center }: { children: React.ReactNode; center?: boolean }) {
  return <td className={`border border-gray-300 px-2 py-1.5 ${center ? 'text-center' : ''}`}>{children}</td>
}
