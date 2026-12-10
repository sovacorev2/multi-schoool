'use client'

// KJSEA/KPSEA combined marklist: every stream of the grade ranked together,
// a stream comparison and the grade's level distribution. Printable.

import { useEffect, useMemo, useState } from 'react'
import { getNationalExamCombined, type NationalExamCombined } from '@/app/actions/national-exams'
import { NATIONAL_EXAMS, combineStreams, levelForPoints, type NationalExamCode } from '@/lib/national-exams'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { AlertCircle, Loader2 } from 'lucide-react'
import { LevelBadge } from './level-badge'

interface Props {
  schoolId: string
  classId: string
  exam: NationalExamCode
  year: number
}

export function CombinedResults({ schoolId, classId, exam, year }: Props) {
  const def = NATIONAL_EXAMS[exam]
  const [data, setData] = useState<NationalExamCombined | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    getNationalExamCombined({ schoolId, classId, exam, year }).then((res) => {
      if (cancelled) return
      if (res.ok) setData(res)
      else {
        setData(null)
        setError(res.error)
      }
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [schoolId, classId, exam, year])

  const combined = useMemo(() => (data ? combineStreams(exam, data.streams) : null), [data, exam])

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading all streams...
      </div>
    )
  }
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    )
  }
  if (!data || !combined || combined.candidates === 0) {
    return <p className="p-6 text-center text-muted-foreground">No results entered yet in any stream.</p>
  }

  return (
    <div id="national-exam-print" className="space-y-6">
      <div className="text-center">
        <h2 className="text-lg font-bold">{data.schoolName}</h2>
        <p className="font-semibold">
          {def.code} {year} Combined Results: {data.streams.map((s) => s.className).join(', ')}
        </p>
        <p className="text-sm text-muted-foreground">
          {combined.candidates} candidate(s) with results. Mean:{' '}
          {combined.meanPoints !== null ? `${combined.meanPoints} points (${combined.meanLevel?.level ?? '-'})` : '-'}
        </p>
      </div>

      <section className="break-inside-avoid">
        <h3 className="mb-2 font-semibold">Stream comparison</h3>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/60">
              <tr>
                <th className="px-2 py-2 text-left">Stream</th>
                <th className="px-2 py-2 text-center">Candidates</th>
                <th className="px-2 py-2 text-center">Mean pts</th>
                <th className="px-2 py-2 text-center">Mean level</th>
                {def.learningAreas.map((a) => (
                  <th key={a.code} className="px-1 py-2 text-center" title={a.name}>{a.code}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...combined.streams]
                .sort((a, b) => (b.meanPoints ?? -1) - (a.meanPoints ?? -1))
                .map((s) => (
                  <tr key={s.classId} className="border-t border-border">
                    <td className="px-2 py-1 font-medium">{s.className}</td>
                    <td className="px-2 py-1 text-center">{s.candidates}</td>
                    <td className="px-2 py-1 text-center">{s.meanPoints ?? '-'}</td>
                    <td className="px-2 py-1 text-center"><LevelBadge level={s.meanLevel} /></td>
                    {def.learningAreas.map((a) => (
                      <td key={a.code} className="px-1 py-1 text-center">{s.areaMeans[a.code] ?? '-'}</td>
                    ))}
                  </tr>
                ))}
              <tr className="border-t-2 border-border font-semibold">
                <td className="px-2 py-1">All streams</td>
                <td className="px-2 py-1 text-center">{combined.candidates}</td>
                <td className="px-2 py-1 text-center">{combined.meanPoints ?? '-'}</td>
                <td className="px-2 py-1 text-center"><LevelBadge level={combined.meanLevel} /></td>
                {combined.areas.map((a) => (
                  <td key={a.code} className="px-1 py-1 text-center">{a.meanPoints ?? '-'}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">Learning area columns show the mean points of each stream.</p>
      </section>

      <section className="break-inside-avoid">
        <h3 className="mb-2 font-semibold">Overall level distribution</h3>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/60">
              <tr>
                {def.levels.map((l) => (
                  <th key={l.level} className="px-2 py-2 text-center">{l.level}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {def.levels.map((l) => (
                  <td key={l.level} className="px-2 py-1 text-center">{combined.levelCounts[l.level] || 0}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h3 className="mb-2 font-semibold">Combined ranked results</h3>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/60">
              <tr>
                <th className="px-2 py-2 text-left">Pos</th>
                <th className="px-2 py-2 text-left">Learner</th>
                <th className="px-2 py-2 text-left">Stream</th>
                <th className="px-2 py-2 text-center">Str. pos</th>
                <th className="px-2 py-2 text-left">Assessment No.</th>
                {def.learningAreas.map((a) => (
                  <th key={a.code} className="px-1 py-2 text-center" title={a.name}>{a.code}</th>
                ))}
                <th className="px-2 py-2 text-center">Total</th>
                <th className="px-2 py-2 text-center">Mean</th>
                <th className="px-2 py-2 text-center">Level</th>
              </tr>
            </thead>
            <tbody>
              {combined.rows.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-2 py-1">{r.position ?? '-'}</td>
                  <td className="px-2 py-1">
                    {r.name}
                    {!r.complete && <span className="ml-1 text-xs text-amber-600">(incomplete)</span>}
                  </td>
                  <td className="px-2 py-1">{r.className}</td>
                  <td className="px-2 py-1 text-center">{r.streamPosition ?? '-'}</td>
                  <td className="px-2 py-1">{r.assessmentNumber ?? ''}</td>
                  {def.learningAreas.map((a) => (
                    <td key={a.code} className="px-1 py-1 text-center">
                      <LevelBadge level={levelForPoints(exam, r.points[a.code])} />
                    </td>
                  ))}
                  <td className="px-2 py-1 text-center font-semibold">{r.totalPoints}/{r.maxTotal}</td>
                  <td className="px-2 py-1 text-center">{r.meanPoints ?? '-'}</td>
                  <td className="px-2 py-1 text-center"><LevelBadge level={r.overallLevel} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Positions are by total points (equal totals share a position). Overall level is the level of each
          learner&apos;s mean points, a school summary for analysis, not a KNEC-issued grade.
        </p>
      </section>
    </div>
  )
}
