import Link from 'next/link'
import { linkPath } from '@/lib/parent-portal'
import type { Progress } from '@/lib/parent-progress'
import { PARENT_TEXT, type Language, type ParentText } from '@/lib/parent-text'
import { LanguageButton } from '@/components/parent/language-button'
import type { ParentLink } from '@/lib/server/parent-links'
import type { ExamDetail, NationalResult, ParentExam, ParentNote } from '@/lib/server/parent-results'

interface Props {
  lang: Language
  link: ParentLink
  exams: ParentExam[]
  exam: ParentExam | null
  detail: ExamDetail | null
  /** the exam it is compared with */
  before: ParentExam | null
  progress: Progress | null
  notes: ParentNote[]
  national: NationalResult[]
}

const marksText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
const examName = (t: ParentText, e: ParentExam) => `${e.exam}, ${t.term(e.term)} ${e.year}`

/** One child's page: the chosen exam, all released exams, and national results. */
export function ParentResults({ lang, link, exams, exam, detail, before, progress, notes, national }: Props) {
  const t = PARENT_TEXT[lang]
  const { learner, school } = link
  const page = linkPath(link.token)
  const showChange = !!progress && Object.keys(progress.bySubject).length > 0
  return (
    <div lang={lang} className="min-h-screen bg-gray-50 pb-10 text-gray-900">
      <header className="border-b-4 bg-white" style={{ borderColor: school.color || '#0f766e' }}>
        <div className="mx-auto flex max-w-2xl items-center gap-3 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {school.logoUrl && <img src={school.logoUrl} alt="" className="h-12 w-12 shrink-0 object-contain" />}
          <div className="min-w-0 flex-1">
            <p className="text-sm text-gray-600">{school.name}</p>
            <h1 className="text-xl font-semibold leading-tight">{learner.name}</h1>
            <p className="text-sm text-gray-600">{learner.className}</p>
          </div>
          <LanguageButton lang={lang} />
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-6 p-4">
        {!exam && national.length === 0 && (
          <p className="rounded-lg border bg-white p-5 text-gray-700">{t.none}</p>
        )}

        {notes.map((n, i) => (
          <section key={i} className="rounded-lg border border-teal-700 bg-teal-50 p-4">
            <h2 className="text-sm font-semibold text-teal-900">{n.from === 'teacher' ? t.fromTeacher : t.fromSchool}</h2>
            <p className="mt-1 whitespace-pre-line break-words">{n.body}</p>
          </section>
        ))}

        {exam && progress && <HowTheyAreDoing t={t} progress={progress} before={before} />}

        {exam && detail && (
          <section aria-labelledby="exam-title" className="overflow-hidden rounded-lg border bg-white">
            <div className="space-y-3 p-4">
              <div>
                <h2 id="exam-title" className="text-lg font-semibold">{exam.exam}</h2>
                <p className="text-sm text-gray-600">{t.term(exam.term)} {exam.year}, {exam.className}</p>
              </div>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Fact label={t.average} value={`${detail.average.toFixed(1)}%`} />
                <Fact label={t.level} value={detail.level} />
                {detail.position && <Fact label={t.positionInClass} value={t.of(detail.position.rank, detail.position.of)} />}
                {detail.overall && <Fact label={t.positionIn(detail.overall.gradeName)} value={t.of(detail.overall.rank, detail.overall.of)} />}
              </dl>
            </div>
            <table className="w-full border-t text-left">
              <thead className="bg-gray-100 text-sm text-gray-700">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">{t.subject}</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">{t.marks}</th>
                  {showChange && <th scope="col" className="px-2 py-2 text-right font-medium">{t.change}</th>}
                  <th scope="col" className="px-4 py-2 text-right font-medium">{t.level}</th>
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l) => (
                  <tr key={l.name} className="border-t">
                    <td className="px-4 py-2.5">{l.name}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{marksText(l.score)}</td>
                    {showChange && <td className="px-2 py-2.5 text-right"><ChangeMark t={t} diff={progress!.bySubject[l.name]} /></td>}
                    <td className="px-4 py-2.5 text-right font-medium">{l.level}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-gray-100 font-semibold">
                  <td className="px-4 py-2.5">{t.total}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{marksText(detail.total)}</td>
                  {showChange && <td />}
                  <td />
                </tr>
              </tfoot>
            </table>
            {school.reportCards && (
              <div className="border-t p-4">
                <Link href={`${page}/report?exam=${exam.sessionId}`} prefetch={false} className="flex h-12 items-center justify-center rounded-lg bg-teal-700 font-medium text-white hover:bg-teal-800">
                  {t.reportCard}
                </Link>
              </div>
            )}
          </section>
        )}

        {exam && exams.length > 1 && (
          <section aria-labelledby="progress-title" className="rounded-lg border bg-white p-4">
            <h2 id="progress-title" className="font-semibold">{t.allExams}</h2>
            <p className="mb-3 text-sm text-gray-600">{t.allExamsHint}</p>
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
                        <span className={chosen ? 'font-semibold' : ''}>{examName(t, e)}</span>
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
                {n.assessmentNumber && <p className="text-sm text-gray-600">{t.assessmentNumber} {n.assessmentNumber}</p>}
              </div>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Fact label={t.totalPoints} value={t.of(n.totalPoints, n.maxTotal)} />
                <Fact label={t.overallLevel} value={n.level} />
              </dl>
            </div>
            <table className="w-full border-t text-left">
              <thead className="bg-gray-100 text-sm text-gray-700">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">{t.area}</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">{t.points}</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">{t.level}</th>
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
            <h2 className="font-medium text-gray-800">{t.levelsMean}</h2>
            <ul className="mt-1">{Object.entries(t.levels).map(([code, text]) => <li key={code}>{code}: {text}</li>)}</ul>
          </section>
        )}

        <footer className="border-t pt-4 text-sm text-gray-600">
          <p>{t.questions}{school.phone ? <> {t.on} <a className="font-medium text-teal-800 underline" href={`tel:${school.phone.replace(/[^\d+]/g, '')}`}>{school.phone}</a></> : ''}.</p>
          <p className="mt-1">{t.private}</p>
        </footer>
      </main>
    </div>
  )
}

/** A short reading of the marks, for a parent who will not study the table. */
function HowTheyAreDoing({ t, progress, before }: { t: ParentText; progress: Progress; before: ParentExam | null }) {
  const { average } = progress
  const size = average === null ? '' : marksText(Math.abs(average))
  const since = before ? examName(t, before) : ''
  const scores = (list: Progress['strongest']) => list.map((s) => `${s.name} (${marksText(s.score)})`).join(', ')
  const lines: [string, string][] = []
  if (progress.strongest.length > 0) lines.push([t.strongest, scores(progress.strongest)])
  if (progress.improved) lines.push([t.improved, `${progress.improved.name} (+${marksText(progress.improved.diff)})`])
  if (progress.dropped) lines.push([t.dropped, `${progress.dropped.name} (-${marksText(Math.abs(progress.dropped.diff))})`])
  if (progress.support.length > 0) lines.push([t.support, scores(progress.support)])
  if (average === null && lines.length === 0 && !progress.allMeeting) return null
  return (
    <section aria-labelledby="doing-title" className="rounded-lg border bg-white p-4">
      <h2 id="doing-title" className="text-lg font-semibold">{t.progress}</h2>
      {average !== null && (
        <p className={`mt-1 font-medium ${average > 0 ? 'text-emerald-800' : average < 0 ? 'text-amber-900' : 'text-gray-800'}`}>
          {average > 0 ? t.averageUp(size, since) : average < 0 ? t.averageDown(size, since) : t.averageSame(since)}
        </p>
      )}
      {progress.sharedSubjects !== null && <p className="text-sm text-gray-600">{t.shared(progress.sharedSubjects)}</p>}
      {progress.allMeeting && <p className="mt-1">{t.allMeeting}</p>}
      {lines.length > 0 && (
        <dl className="mt-3 space-y-2">
          {lines.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-4 border-t pt-2">
              <dt className="text-gray-600">{label}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

function ChangeMark({ t, diff }: { t: ParentText; diff: number | undefined }) {
  if (diff === undefined) return null
  const size = marksText(Math.abs(diff))
  const [mark, words, color] = diff > 0
    ? [`▲ ${size}`, t.up(size), 'text-emerald-800']
    : diff < 0 ? [`▼ ${size}`, t.down(size), 'text-amber-900'] : ['=', t.same, 'text-gray-600']
  return (
    <span className={`whitespace-nowrap font-medium tabular-nums ${color}`}>
      <span aria-hidden="true">{mark}</span>
      <span className="sr-only">{words}</span>
    </span>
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
