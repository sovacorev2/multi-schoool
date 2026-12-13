'use client'

// What the whole-grade analysis pages (Combined Exams, Pathways) share:
// choosing exams, one class or the whole grade, and reading the marks.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { createClient } from '@/lib/supabase/client'
import { cachedFetch, TTL } from '@/lib/query-cache'
import { fetchAllRows } from '@/lib/fetch-all-rows'
import { genderNote, type GenderChoice } from '@/lib/gender'
import { getGradeName } from '@/lib/grade-ranking'
import { fetchMarkedOutsiders } from '@/lib/session-learners'
import { classesInGrade, examsOf, type CombinedInput, type CombinedLearner, type ExamSession } from '@/lib/combined-exams'
import { examLabel } from '@/lib/combined-exams-print'
import { SUBJECT_COLUMNS, type SubjectRow } from '@/lib/standard-subjects'

export interface GradeExamsProps {
  currentClass: { id: string; name: string }
  school: { id: string; name: string }
  /** The exams of this class. */
  sessions: ExamSession[]
  /** The exam chosen at the top of the page. */
  selected: ExamSession
  /** Asks for the admin password first, like the other printouts. */
  attemptPrint: (action: () => void, label?: string) => void
}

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

/** `atLeast` is how many exams must be ticked before anything is read. */
export function useGradeExams({ currentClass, school, sessions, selected, atLeast }: Omit<GradeExamsProps, 'attemptPrint'> & { atLeast: number }) {
  const exams = useMemo(() => examsOf(sessions.filter((s) => s.year === selected.year)), [sessions, selected.year])
  const [picked, setPicked] = useState<string[]>([])
  const [wholeGrade, setWholeGrade] = useState(false)
  const [gender, setGender] = useState<GenderChoice>('all')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  // Start with the exam chosen at the top of the page. An average starts with
  // the exams of its term, or of the year if the term has only one.
  const selectedKey = examsOf([selected])[0]?.key
  useEffect(() => {
    const term = exams.filter((e) => e.term === selected.term)
    const start = atLeast < 2 ? exams.filter((e) => e.key === selectedKey) : term.length > 1 ? term : exams
    setPicked(start.map((e) => e.key))
  }, [exams, selected.term, selectedKey, atLeast])

  const chosen = useMemo(() => exams.filter((e) => picked.includes(e.key)), [exams, picked])
  const keys = chosen.map((e) => e.key).join()

  useEffect(() => {
    if (chosen.length < atLeast) return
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
  }, [keys, school.id, currentClass.name, selected.year, attempt, atLeast])

  const streams = loaded?.classes.length ?? 1
  const gradeName = getGradeName(currentClass.name)
  const group = wholeGrade ? `${gradeName} (all streams)` : currentClass.name
  const scope = gender === 'all' ? group : `${group}, ${genderNote(gender)}`
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  return {
    exams, picked, setPicked, chosen, wholeGrade, setWholeGrade, gender, setGender, streams, gradeName, group, scope, failed, retry,
    /** The marks of the ticked exams; null while they are being read. */
    loaded: loaded && loaded.keys === keys && chosen.length >= atLeast ? loaded : null,
  }
}

/** The exams to tick, and one class or the whole grade. */
export function GradeExamsChoice({ choice, className, title }: { choice: ReturnType<typeof useGradeExams>; className: string; title: string }) {
  const { exams, picked, setPicked, streams, wholeGrade, setWholeGrade, gradeName } = choice
  return (
    <>
        {exams.length > 1 && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{title}</legend>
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
            <Button size="sm" variant={wholeGrade ? 'outline' : 'default'} aria-pressed={!wholeGrade} onClick={() => setWholeGrade(false)}>{className}</Button>
            <Button size="sm" variant={wholeGrade ? 'default' : 'outline'} aria-pressed={wholeGrade} onClick={() => setWholeGrade(true)}>Whole {gradeName}</Button>
          </div>
        )}
    </>
  )
}

export function printHtml(html: string) {
  const page = window.open('', '_blank')
  if (!page) { alert('Please allow popups to print'); return }
  page.document.write(html)
  page.document.close()
  page.focus()
  setTimeout(() => page.print(), 300)
}

export function downloadCsv(csv: string, name: string) {
  // The mark at the start makes Excel read accents correctly.
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${name}.csv`.replace(/[^\w.() -]+/g, '_')
  link.click()
  URL.revokeObjectURL(url)
}

export function Stat({ label, value, note, strong }: { label: string; value: string; note: string; strong?: boolean }) {
  return (
    <div className={`rounded-lg border p-3 ${strong ? 'border-blue-300 bg-blue-50' : ''}`}>
      <p className="text-sm text-gray-600">{label}</p>
      <p className="text-2xl font-bold text-gray-900">{value}</p>
      <p className="text-xs text-gray-600">{note}</p>
    </div>
  )
}

export function Th({ children, center }: { children: React.ReactNode; center?: boolean }) {
  return <th scope="col" className={`border border-gray-300 px-2 py-2 align-bottom ${center ? 'text-center' : ''}`}>{children}</th>
}

export function Td({ children, center }: { children: React.ReactNode; center?: boolean }) {
  return <td className={`border border-gray-300 px-2 py-1.5 ${center ? 'text-center' : ''}`}>{children}</td>
}
