import Link from 'next/link'
import { examTitle, linkPath } from '@/lib/parent-portal'
import type { ParentLink } from '@/lib/server/parent-links'
import type { ExamDetail, NationalResult, ParentExam } from '@/lib/server/parent-results'

interface Props {
  link: ParentLink
  exams: ParentExam[]
  exam: ParentExam | null
  detail: ExamDetail | null
  national: NationalResult[]
}

const LEVELS: [string, string][] = [['EE', 'Exceeding Expectation'], ['ME', 'Meeting Expectation'], ['AE', 'Approaching Expectation'], ['BE', 'Below Expectation']]
const marksText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

/** One child's page: the chosen exam, all released exams, and national results. */
export function ParentResults({ link, exams, exam, detail, national }: Props) {
  const { learner, school } = link
  const page = linkPath(link.token)
  return (
    <div className="min-h-screen bg-gray-50 pb-10 text-gray-900">
      <header className="border-b-4 bg-white" style={{ borderColor: school.color || '#0f766e' }}>
        <div className="mx-auto flex max-w-2xl items-center gap-3 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {school.logoUrl && <img src={school.logoUrl} alt="" className="h-12 w-12 shrink-0 object-contain" />}
          <div className="min-w-0">
            <p className="text-sm text-gray-600">{school.name}</p>
            <h1 className="text-xl font-semibold leading-tight">{learner.name}</h1>
            <p className="text-sm text-gray-600">{learner.className}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-6 p-4">
        {!exam && national.length === 0 && (
          <p className="rounded-lg border bg-white p-5 text-gray-700">There are no results yet. They will appear here when the school releases them.</p>
        )}

        {exam && detail && (
          <section aria-labelledby="exam-title" className="overflow-hidden rounded-lg border bg-white">
            <div className="space-y-3 p-4">
              <div>
                <h2 id="exam-title" className="text-lg font-semibold">{exam.exam}</h2>
                <p className="text-sm text-gray-600">{exam.term} {exam.year}, {exam.className}</p>
              </div>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Fact label="Average" value={`${detail.average.toFixed(1)}%`} />
                <Fact label="Level" value={detail.level} />
                {detail.position && <Fact label="Position in class" value={`${detail.position.rank} of ${detail.position.of}`} />}
                {detail.overall && <Fact label={`Position in ${detail.overall.gradeName}`} value={`${detail.overall.rank} of ${detail.overall.of}`} />}
              </dl>
            </div>
            <table className="w-full border-t text-left">
              <thead className="bg-gray-100 text-sm text-gray-700">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Subject</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Marks</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Level</th>
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l) => (
                  <tr key={l.name} className="border-t">
                    <td className="px-4 py-2.5">{l.name}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{marksText(l.score)}</td>
                    <td className="px-4 py-2.5 text-right font-medium">{l.level}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-gray-100 font-semibold">
                  <td className="px-4 py-2.5">Total</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{marksText(detail.total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
            {school.reportCards && (
              <div className="border-t p-4">
                <Link href={`${page}/report?exam=${exam.sessionId}`} prefetch={false} className="flex h-12 items-center justify-center rounded-lg bg-teal-700 font-medium text-white hover:bg-teal-800">
                  Open the report card
                </Link>
              </div>
            )}
          </section>
        )}

        {exam && exams.length > 1 && (
          <section aria-labelledby="progress-title" className="rounded-lg border bg-white p-4">
            <h2 id="progress-title" className="font-semibold">All exams</h2>
            <p className="mb-3 text-sm text-gray-600">The bar is the average. Tap an exam to see its marks.</p>
            <ul className="space-y-1">
              {exams.map((e) => {
                const chosen = e.sessionId === exam.sessionId
                return (
                  <li key={e.sessionId}>
                    <Link
                      href={`${page}?exam=${e.sessionId}`} prefetch={false} aria-current={chosen ? 'true' : undefined}
                      className={`block rounded-md p-2 ${chosen ? 'bg-teal-50 ring-1 ring-teal-700' : 'hover:bg-gray-100'}`}
                    >
                      <span className="flex items-baseline justify-between gap-3 text-sm">
                        <span className={chosen ? 'font-semibold' : ''}>{examTitle(e)}</span>
                        <span className="shrink-0 font-medium tabular-nums">{e.average.toFixed(1)}% {e.level}</span>
                      </span>
                      <span className="mt-1.5 block h-2 rounded-full bg-gray-200" aria-hidden="true">
                        <span className="block h-2 rounded-full bg-teal-700" style={{ width: `${Math.min(100, e.average)}%` }} />
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {national.map((n) => (
          <section key={n.exam + n.year} aria-label={`${n.exam} ${n.year}`} className="overflow-hidden rounded-lg border bg-white">
            <div className="space-y-3 p-4">
              <div>
                <h2 className="text-lg font-semibold">{n.exam} {n.year}</h2>
                <p className="text-sm text-gray-600">{n.title}</p>
                {n.assessmentNumber && <p className="text-sm text-gray-600">Assessment number {n.assessmentNumber}</p>}
              </div>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Fact label="Total points" value={`${n.totalPoints} of ${n.maxTotal}`} />
                <Fact label="Overall level" value={n.level} />
              </dl>
            </div>
            <table className="w-full border-t text-left">
              <thead className="bg-gray-100 text-sm text-gray-700">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Learning area</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Points</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Level</th>
                </tr>
              </thead>
              <tbody>
                {n.areas.map((a) => (
                  <tr key={a.name} className="border-t">
                    <td className="px-4 py-2.5">{a.name}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{a.points}</td>
                    <td className="px-4 py-2.5 text-right font-medium">{a.level}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}

        {(exam || national.length > 0) && (
          <section className="text-sm text-gray-600">
            <h2 className="font-medium text-gray-800">What the levels mean</h2>
            <ul className="mt-1">{LEVELS.map(([code, text]) => <li key={code}>{code}: {text}</li>)}</ul>
          </section>
        )}

        <footer className="border-t pt-4 text-sm text-gray-600">
          <p>Questions about these results? Please contact the school{school.phone ? <> on <a className="font-medium text-teal-800 underline" href={`tel:${school.phone.replace(/[^\d+]/g, '')}`}>{school.phone}</a></> : ''}.</p>
          <p className="mt-1">This page is private. Please keep the link to yourself.</p>
        </footer>
      </main>
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-gray-600">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  )
}
