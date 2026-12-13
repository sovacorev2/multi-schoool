'use client'

export const dynamic = 'force-dynamic'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertCircle, CheckCircle2, Circle, Loader2, Lock } from 'lucide-react'
import { useSchool } from '@/lib/school-context'
import { correctExamYear, getYearChecklist, lockYearExams, type YearChecklist, type YearExam } from '@/app/actions/school-year'
import { PromotionList } from '@/components/promotion-list'
import { StartSchoolYear } from '@/components/start-school-year'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

function StepTitle({ n, done, children }: { n: number; done: boolean; children: React.ReactNode }) {
  return (
    <CardTitle className="flex items-center gap-2 text-base">
      {done ? <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-label="Done" /> : <Circle className="w-5 h-5 text-gray-400" aria-label="To do" />}
      {n}. {children}
    </CardTitle>
  )
}

const label = (e: YearExam) => `${e.className}: ${e.exam}, ${e.term} ${e.year}`
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export default function NewSchoolYearPage() {
  const { currentSchool } = useSchool()
  const schoolId = currentSchool?.id
  const [data, setData] = useState<YearChecklist | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isBusy, setIsBusy] = useState(false)
  // Year chosen for each wrongly dated exam, by exam id
  const [newYear, setNewYear] = useState<Record<string, number>>({})

  const load = useCallback(async () => {
    if (!schoolId) return
    try {
      const res = await getYearChecklist(schoolId)
      if (res.ok) setData(res.data)
      else setError(res.error)
    } catch (err) {
      console.error('[new-year]', err)
      setError('Could not load the school year. Check your connection and refresh the page.')
    }
    setIsLoading(false)
  }, [schoolId])

  useEffect(() => { load() }, [load])

  const act = async (run: () => Promise<{ success: boolean; error?: string }>, done: string) => {
    setIsBusy(true)
    setError(null)
    setNotice(null)
    try {
      const res = await run()
      if (res.success) setNotice(done)
      else setError(res.error || 'Nothing was changed. Please try again.')
    } catch (err) {
      console.error('[new-year]', err)
      setError('Could not save. Check your connection and try again.')
    }
    await load()
    setIsBusy(false)
  }

  const lockAll = () => {
    if (!schoolId || !data) return
    if (!confirm(`Lock all ${data.year} exams?\n\nTeachers will no longer be able to change ${data.year} marks. Everyone can still view and print them. You can unlock any exam on the Overview page.`)) return
    act(() => lockYearExams(schoolId, data.year), `All ${data.year} exams are locked.`)
  }

  const correct = (exam: YearExam, year: number) => {
    if (!schoolId) return
    if (!confirm(`Move this exam and all its marks to ${year}?\n\n${label(exam)}`)) return
    act(() => correctExamYear(schoolId, exam.id, year), `Moved to ${year}: ${exam.className}, ${exam.exam}, ${exam.term}.`)
  }

  if (isLoading) {
    return <div className="flex items-center gap-2 text-muted-foreground p-6"><Loader2 className="w-4 h-4 animate-spin" /> Loading the school year...</div>
  }

  return (
    <div className="space-y-6">
      {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}
      {notice && <Alert><CheckCircle2 className="h-4 w-4" /><AlertDescription>{notice}</AlertDescription></Alert>}

      {data && schoolId && (
        <>
          <p className="text-sm text-muted-foreground">
            Close {data.year} and open {data.year + 1} in four steps. Nothing is deleted: {data.year} exams, marks and report cards stay saved.
            Classes, subjects, teachers and passwords carry over.
          </p>

          <Card>
            <CardHeader>
              <StepTitle n={1} done={data.incomplete.length === 0}>Check {data.year} marks</StepTitle>
              <CardDescription>
                {data.incomplete.length === 0
                  ? `No missing marks found in ${plural(data.examCount, 'exam')}.`
                  : `${data.incomplete.length} of ${plural(data.examCount, 'exam')} may have missing marks. If a learner was absent or a subject was not examined, leave it as it is.`}
              </CardDescription>
            </CardHeader>
            {data.incomplete.length > 0 && (
              <CardContent>
                <ul className="divide-y border rounded-lg text-sm max-h-96 overflow-y-auto">
                  {data.incomplete.map((e) => (
                    <li key={e.id} className="p-3">
                      <span className="font-medium">{label(e)}</span>
                      <span className="block text-muted-foreground">
                        {e.learnersSat === 0
                          ? 'No marks entered'
                          : [
                              e.subjectsEmpty > 0 && `${plural(e.subjectsEmpty, 'subject')} with no marks`,
                              e.subjectsPartial > 0 && `${plural(e.subjectsPartial, 'subject')} missing some learners`,
                            ].filter(Boolean).join(', ')}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            )}
          </Card>

          <Card>
            <CardHeader>
              <StepTitle n={2} done={data.pending.length === 0}>Promote learners</StepTitle>
              <CardDescription>
                {data.pending.length === 0 ? `Every class was promoted at the end of ${data.year}.` : `Move every learner to their ${data.year + 1} class, one class at a time or all together.`}{' '}
                <Link href="/admin-portal/promotions" className="font-medium text-blue-700 underline">{data.pending.length === 0 ? 'See or undo promotions' : 'Open Promotions'}</Link>
              </CardDescription>
            </CardHeader>
            {data.pending.length > 0 && <CardContent><PromotionList schoolId={schoolId} pendingOnly onPromoted={load} /></CardContent>}
          </Card>

          <Card>
            <CardHeader>
              <StepTitle n={3} done={data.openExamCount === 0}>Lock {data.year} exams</StepTitle>
              <CardDescription>
                {data.openExamCount === 0
                  ? `No ${data.year} exams are open.`
                  : `${plural(data.openExamCount, `${data.year} exam`)} can still be changed by teachers. Lock them when all marks are in.`}
              </CardDescription>
            </CardHeader>
            {data.openExamCount > 0 && (
              <CardContent>
                <Button variant="outline" onClick={lockAll} disabled={isBusy}>
                  <Lock className="w-4 h-4 mr-2" /> Lock all {data.year} exams
                </Button>
              </CardContent>
            )}
          </Card>

          <div className="space-y-2">
            <p className="font-semibold flex items-center gap-2">
              {data.currentYear > data.year ? <CheckCircle2 className="w-5 h-5 text-emerald-600" aria-label="Done" /> : <Circle className="w-5 h-5 text-gray-400" aria-label="To do" />}
              4. Start {data.year + 1}
            </p>
            <StartSchoolYear key={data.pending.map((c) => c.name).join()} schoolId={schoolId} onStarted={load} showClasses={false} />
          </div>

          {data.wronglyDated.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Exams that may be under the wrong year</CardTitle>
                <CardDescription>Choose the right year to move the exam and its marks. If the year is correct, leave it.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y border rounded-lg text-sm">
                  {data.wronglyDated.map((e) => (
                    <li key={e.id} className="p-3 flex flex-wrap items-center justify-between gap-3">
                      <span className="font-medium">{label(e)}</span>
                      <span className="flex items-center gap-2">
                        <select
                          aria-label={`Right year for ${label(e)}`}
                          className="border rounded px-2 py-1 bg-background"
                          value={newYear[e.id] ?? ''}
                          onChange={(ev) => setNewYear((prev) => ({ ...prev, [e.id]: Number(ev.target.value) }))}
                        >
                          <option value="" disabled>Right year</option>
                          {[0, 1, 2, 3].map((i) => data.currentYear - i).filter((y) => y !== e.year).map((y) => <option key={y} value={y}>{y}</option>)}
                        </select>
                        <Button size="sm" variant="outline" disabled={isBusy || !newYear[e.id]} onClick={() => correct(e, newYear[e.id])}>Move</Button>
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
