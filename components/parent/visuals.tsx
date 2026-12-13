// The pictures on the parent page. Drawn on the server as plain SVG and CSS,
// so they cost a parent almost no data and need no script. Every picture also
// says its numbers in words.

import Link from 'next/link'
import type { ParentText } from '@/lib/parent-text'
import { countLevels, levelColors, LEVEL_COLORS, percentOf, shortExamName, shortTerm, trendPoints } from '@/lib/parent-visuals'
import type { ParentExam } from '@/lib/server/parent-results'

/** "EE2" on its level's colour. */
export function LevelChip({ level }: { level: string }) {
  const color = levelColors(level)
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-semibold text-gray-900"
      style={{ backgroundColor: color.tint }}
    >
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color.mark }} aria-hidden="true" />
      {level}
    </span>
  )
}

/** The average as a ring that fills up to 100%. */
export function ScoreRing({ average, level, label }: { average: number; level: string; label: string }) {
  const radius = 54
  const around = 2 * Math.PI * radius
  const filled = (percentOf(average, 100) / 100) * around
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="64" cy="64" r={radius} fill="none" stroke="#e5e7eb" strokeWidth="11" />
        {filled > 0 && (
          <circle
            cx="64" cy="64" r={radius} fill="none" stroke={levelColors(level).mark} strokeWidth="11"
            strokeLinecap="round" strokeDasharray={`${filled.toFixed(1)} ${around.toFixed(1)}`}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col-reverse items-center justify-center">
        <span className="text-sm text-gray-600">{label}</span>
        <span className="text-2xl font-bold leading-tight">{average.toFixed(1)}%</span>
      </div>
    </div>
  )
}

/** One bar cut by how many subjects reached each level. */
export function LevelSummary({ t, levels }: { t: ParentText; levels: string[] }) {
  const counts = countLevels(levels)
  if (counts.length === 0) return null
  return (
    <div>
      <h3 className="text-sm text-gray-600">{t.subjectsByLevel}</h3>
      <div className="mt-2 flex h-4 gap-0.5 overflow-hidden rounded" aria-hidden="true">
        {counts.map((c) => (
          <span key={c.group} style={{ flexGrow: c.count, flexBasis: 0, backgroundColor: LEVEL_COLORS[c.group].mark }} />
        ))}
      </div>
      <ul className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        {counts.map((c) => (
          <li key={c.group} className="flex items-center gap-2">
            <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: LEVEL_COLORS[c.group].mark }} aria-hidden="true" />
            <span><strong>{c.count}</strong> {t.levels[c.group]}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A mark as a bar, with a line where the child was in the exam before. */
export function MarkBar({ score, most, level, earlier }: { score: number; most: number; level: string; earlier?: number }) {
  return (
    <span className="relative block h-3.5" aria-hidden="true">
      <span className="absolute inset-x-0 top-[3px] h-2 rounded-r bg-gray-200">
        <span
          className="block h-full rounded-r"
          style={{ width: `${percentOf(score, most)}%`, backgroundColor: levelColors(level).mark }}
        />
      </span>
      {earlier !== undefined && (
        <span
          className="absolute top-0 h-3.5 w-[3px] -translate-x-1/2 bg-gray-900 ring-1 ring-white"
          style={{ left: `${percentOf(earlier, most)}%` }}
        />
      )}
    </span>
  )
}

const MOST_POINTS = 5
const PLOT = { left: 62, right: 318, top: 26, bottom: 130 }
const LINE = '#2a78d6'

/** The average in the last exams, oldest first. Tapping a point opens that exam. */
export function AverageTrend({ t, exams, chosenId, hrefFor, nameOf }: {
  t: ParentText
  /** newest first, as everywhere on the page */
  exams: ParentExam[]
  chosenId: string
  hrefFor: (exam: ParentExam) => string
  nameOf: (exam: ParentExam) => string
}) {
  const shown = exams.slice(0, MOST_POINTS).reverse()
  if (shown.length < 2) return null
  const points = trendPoints(shown.map((e) => e.average), PLOT)
  const line = points.map((p) => `${p.x},${p.y}`).join(' ')
  return (
    <section aria-labelledby="trend-title" className="rounded-xl border bg-white p-4">
      <h2 id="trend-title" className="text-lg font-semibold">{t.trend}</h2>
      <p className="text-sm text-gray-600">{t.trendHint}</p>
      <svg viewBox="0 0 360 172" className="mx-auto mt-2 block w-full max-w-lg" role="group" aria-labelledby="trend-title">
        {[0, 50, 100].map((v) => {
          const [{ y }] = trendPoints([v], PLOT)
          return (
            <g key={v} aria-hidden="true">
              <line x1="30" x2="354" y1={y} y2={y} stroke="#e5e7eb" strokeWidth="1" />
              <text x="24" y={y + 4} textAnchor="end" fontSize="11" fill="#4b5563">{v}</text>
            </g>
          )
        })}
        <polygon
          points={`${points[0].x},${PLOT.bottom} ${line} ${points[points.length - 1].x},${PLOT.bottom}`}
          fill={LINE} opacity="0.1" aria-hidden="true"
        />
        <polyline points={line} fill="none" stroke={LINE} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" />
        {shown.map((e, i) => {
          const { x, y } = points[i]
          const chosen = e.sessionId === chosenId
          const label = `${nameOf(e)}: ${e.average.toFixed(1)}%`
          return (
            <Link key={e.sessionId} href={hrefFor(e)} prefetch={false} aria-current={chosen ? 'true' : undefined} aria-label={label}>
              <title>{label}</title>
              <rect x={x - 32} y="0" width="64" height="172" fill="transparent" />
              <circle cx={x} cy={y} r={chosen ? 7 : 5} fill={chosen ? LINE : '#ffffff'} stroke={chosen ? '#ffffff' : LINE} strokeWidth="2" />
              <text x={x} y={y - 12} textAnchor="middle" fontSize="13" fontWeight={chosen ? 700 : 500} fill="#111827" stroke="#ffffff" strokeWidth="4" paintOrder="stroke">{Math.round(e.average)}%</text>
              <text x={x} y="148" textAnchor="middle" fontSize="11" fontWeight={chosen ? 700 : 400} fill="#111827">{shortExamName(e.exam)}</text>
              <text x={x} y="163" textAnchor="middle" fontSize="11" fill="#4b5563">{shortTerm(t.term(e.term))} {e.year}</text>
            </Link>
          )
        })}
      </svg>
      {exams.length > MOST_POINTS && <p className="text-sm text-gray-600">{t.trendLast(MOST_POINTS)}</p>}
    </section>
  )
}
