'use client'

import { useMemo } from 'react'
import type { SheetLearner } from '@/app/actions/national-exams'
import {
  NATIONAL_EXAMS,
  analyzeAreas,
  levelForPoints,
  rankByTotal,
  summarizeLearner,
  type NationalExamCode,
} from '@/lib/national-exams'
import { LevelBadge } from './level-badge'
import { ReleasePanel, useNationalRelease } from '@/components/parent-release'
import { WhatsAppBulkSender, WhatsAppResultButton } from './whatsapp-send'

interface Props {
  exam: NationalExamCode
  year: number
  schoolName: string
  classId: string
  className: string
  learners: SheetLearner[]
  /** show WhatsApp buttons (class teacher / admin, school has WhatsApp results on) */
  whatsapp?: boolean
}

/** Ranked results sheet plus per-learning-area analysis. Printable. */
export function ResultsAnalysis({ exam, year, schoolName, classId, className, learners, whatsapp = false }: Props) {
  const def = NATIONAL_EXAMS[exam]
  const release = useNationalRelease(classId, exam, year)

  const { ranked, areaStats, overallCounts, classMean, withResults } = useMemo(() => {
    const rows = learners.map((l) => ({ learner: l, id: l.id, ...summarizeLearner(exam, l.points) }))
    const positions = rankByTotal(rows)
    const withResults = rows.filter((r) => r.areasEntered > 0)
    const ranked = [...withResults].sort((a, b) => (positions.get(a.id) ?? 0) - (positions.get(b.id) ?? 0) || a.learner.name.localeCompare(b.learner.name))
    const overallCounts: Record<string, number> = Object.fromEntries(def.levels.map((l) => [l.level, 0]))
    withResults.forEach((r) => {
      if (r.overallLevel) overallCounts[r.overallLevel.level] += 1
    })
    const means = withResults.map((r) => r.meanPoints).filter((m): m is number => m !== null)
    const classMean = means.length ? Math.round((means.reduce((s, m) => s + m, 0) / means.length) * 100) / 100 : null
    return {
      ranked: ranked.map((r) => ({ ...r, position: positions.get(r.id) ?? null })),
      areaStats: analyzeAreas(exam, learners.map((l) => l.points)),
      overallCounts,
      classMean,
      withResults: withResults.length,
    }
  }, [learners, exam, def.levels])

  if (withResults === 0) {
    return <p className="p-6 text-center text-muted-foreground">No results entered yet.</p>
  }

  const incomplete = ranked.filter((r) => !r.complete).length
  return (
    <div id="national-exam-print" className="space-y-6">
      <ReleasePanel state={release} title={`${exam} ${year} for ${className}`} classId={classId} warning={incomplete > 0 ? `${incomplete} ${incomplete === 1 ? 'candidate has' : 'candidates have'} no result yet in some learning areas.` : null} />
      <div className="text-center">
        <h2 className="text-lg font-bold">{schoolName}</h2>
        <p className="font-semibold">
          {def.code} {year} Results: {className}
        </p>
        <p className="text-sm text-muted-foreground">
          {withResults} candidate(s) with results. Class mean:{' '}
          {classMean !== null ? `${classMean} points (${levelForPoints(exam, Math.round(classMean))?.level ?? '-'})` : '-'}
        </p>
        {whatsapp && (
          <div className="mt-3 flex justify-center print:hidden">
            <WhatsAppBulkSender exam={exam} year={year} schoolName={schoolName} className={className} learners={ranked.map((r) => r.learner)} linkFor={release.linkFor} />
          </div>
        )}
      </div>

      <section>
        <h3 className="mb-2 font-semibold">Ranked results</h3>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/60">
              <tr>
                <th className="px-2 py-2 text-left">Pos</th>
                <th className="px-2 py-2 text-left">Learner</th>
                <th className="px-2 py-2 text-left">Assessment No.</th>
                {def.learningAreas.map((a) => (
                  <th key={a.code} className="px-1 py-2 text-center" title={a.name}>{a.code}</th>
                ))}
                <th className="px-2 py-2 text-center">Total</th>
                <th className="px-2 py-2 text-center">Mean</th>
                <th className="px-2 py-2 text-center">Level</th>
                {whatsapp && <th className="px-2 py-2 text-center print:hidden">Parent</th>}
              </tr>
            </thead>
            <tbody>
              {ranked.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-2 py-1">{r.position ?? '-'}</td>
                  <td className="px-2 py-1">
                    {r.learner.name}
                    {!r.complete && <span className="ml-1 text-xs text-amber-600">(incomplete)</span>}
                  </td>
                  <td className="px-2 py-1">{r.learner.assessmentNumber ?? ''}</td>
                  {def.learningAreas.map((a) => (
                    <td key={a.code} className="px-1 py-1 text-center">
                      <LevelBadge level={levelForPoints(exam, r.learner.points[a.code])} />
                    </td>
                  ))}
                  <td className="px-2 py-1 text-center font-semibold">{r.totalPoints}/{r.maxTotal}</td>
                  <td className="px-2 py-1 text-center">{r.meanPoints ?? '-'}</td>
                  <td className="px-2 py-1 text-center"><LevelBadge level={r.overallLevel} /></td>
                  {whatsapp && (
                    <td className="px-2 py-1 text-center print:hidden">
                      <WhatsAppResultButton exam={exam} year={year} schoolName={schoolName} className={className} learner={r.learner} linkFor={release.linkFor} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="break-inside-avoid">
        <h3 className="mb-2 font-semibold">Learning area analysis</h3>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/60">
              <tr>
                <th className="px-2 py-2 text-left">Learning area</th>
                <th className="px-2 py-2 text-center">Entries</th>
                <th className="px-2 py-2 text-center">Mean pts</th>
                <th className="px-2 py-2 text-center">Mean level</th>
                {def.levels.map((l) => (
                  <th key={l.level} className="px-1 py-2 text-center">{l.level}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {areaStats.map((a) => (
                <tr key={a.code} className="border-t border-border">
                  <td className="px-2 py-1">{a.name}</td>
                  <td className="px-2 py-1 text-center">{a.entered}</td>
                  <td className="px-2 py-1 text-center">{a.meanPoints ?? '-'}</td>
                  <td className="px-2 py-1 text-center"><LevelBadge level={a.meanLevel} /></td>
                  {def.levels.map((l) => (
                    <td key={l.level} className="px-1 py-1 text-center">{a.levelCounts[l.level] || ''}</td>
                  ))}
                </tr>
              ))}
              <tr className="border-t-2 border-border font-semibold">
                <td className="px-2 py-1">Overall (by mean)</td>
                <td className="px-2 py-1 text-center">{withResults}</td>
                <td className="px-2 py-1 text-center">{classMean ?? '-'}</td>
                <td className="px-2 py-1 text-center">
                  <LevelBadge level={classMean !== null ? levelForPoints(exam, Math.round(classMean)) : null} />
                </td>
                {def.levels.map((l) => (
                  <td key={l.level} className="px-1 py-1 text-center">{overallCounts[l.level] || ''}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Overall level is the level of each learner&apos;s mean points rounded to the nearest point. It is a school
          summary for analysis, not a KNEC-issued grade.
        </p>
      </section>
    </div>
  )
}
