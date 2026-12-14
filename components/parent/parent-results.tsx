import { Fragment } from 'react'
import Link from 'next/link'
import { Award, ChevronRight, FileText, HeartHandshake, MessageSquareText, Star, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react'
import { linkPath } from '@/lib/parent-portal'
import type { Progress, SubjectScore } from '@/lib/parent-progress'
import { PARENT_TEXT, type Language, type ParentText } from '@/lib/parent-text'
import { headerColors, initials } from '@/lib/parent-visuals'
import { InstallResults } from '@/components/parent/install-results'
import { LanguageButton } from '@/components/parent/language-button'
import { AverageTrend, LevelChip, LevelSummary, MarkBar, ScoreRing } from '@/components/parent/visuals'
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
  const header = headerColors(school.color)
  const showChange = !!progress && Object.keys(progress.bySubject).length > 0
  return (
    <div lang={lang} className="min-h-screen bg-gray-50 pb-10 text-gray-900">
      {/* With cookies, because the answer depends on the 4 digits. */}
      <link rel="manifest" href={`${page}/manifest`} crossOrigin="use-credentials" />
      <header className="border-b" style={{ backgroundColor: header.background, color: header.text }}>
        <div className="mx-auto max-w-2xl space-y-4 px-4 pb-6 pt-4">
          <div className="flex items-center gap-3">
            {school.logoUrl && (
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white p-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={school.logoUrl} alt="" className="max-h-full max-w-full object-contain" />
              </span>
            )}
            <p className="min-w-0 flex-1 break-words font-medium leading-tight">{school.name}</p>
            <LanguageButton lang={lang} />
          </div>
          <div className="flex items-center gap-4">
            <span aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-white text-2xl font-bold text-gray-900">
              {initials(learner.name)}
            </span>
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-bold leading-tight">{learner.name}</h1>
              <p>{learner.className}</p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-6 p-4">
        {!exam && national.length === 0 && (
          <p className="rounded-lg border bg-white p-5 text-gray-700">{t.none}</p>
        )}

        {notes.map((n, i) => (
          <section key={i} className="flex gap-3 rounded-xl border border-teal-700 bg-teal-50 p-4">
            <MessageSquareText className="h-6 w-6 shrink-0 text-teal-800" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-teal-900">{n.from === 'teacher' ? t.fromTeacher : t.fromSchool}</h2>
              <p className="mt-1 whitespace-pre-line break-words">{n.body}</p>
            </div>
          </section>
        ))}

        {exam && detail && (
          <section aria-labelledby="exam-title" className="space-y-5 rounded-xl border bg-white p-4">
            <div>
              <h2 id="exam-title" className="text-lg font-semibold">{exam.exam}</h2>
              <p className="text-sm text-gray-600">{t.term(exam.term)} {exam.year}, {exam.className}</p>
            </div>
            <div className="flex items-center gap-5">
              <ScoreRing average={detail.average} level={detail.level} label={t.average} />
              <dl className="min-w-0 flex-1 space-y-3">
                <LevelFact label={t.level} level={detail.level} />
                {detail.position && <Fact label={t.positionInClass} value={t.of(detail.position.rank, detail.position.of)} />}
                {detail.overall && <Fact label={t.positionIn(detail.overall.gradeName)} value={t.of(detail.overall.rank, detail.overall.of)} />}
              </dl>
            </div>
            <LevelSummary t={t} levels={detail.lines.map((l) => l.level)} />
          </section>
        )}

        {exam && progress && <HowTheyAreDoing t={t} progress={progress} before={before} />}

        {exam && (
          <AverageTrend
            t={t} exams={exams} chosenId={exam.sessionId} nameOf={(e) => examName(t, e)}
            hrefFor={(e) => `${page}?exam=${e.sessionId}`}
          />
        )}

        {exam && detail && (
          <section aria-label={t.marks} className="overflow-hidden rounded-xl border bg-white">
            {showChange && <p className="px-4 py-3 text-sm text-gray-600">{t.barHint}</p>}
            <table className="w-full text-left">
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
                  <Fragment key={l.name}>
                    <tr className="border-t">
                      <td className="px-4 pt-3">{l.name}</td>
                      <td className="px-2 pt-3 text-right font-semibold tabular-nums">{marksText(l.score)}</td>
                      {showChange && <td className="px-2 pt-3 text-right"><ChangeMark t={t} diff={progress!.bySubject[l.name]} /></td>}
                      <td className="px-4 pt-3 text-right"><LevelChip level={l.level} /></td>
                    </tr>
                    <tr aria-hidden="true">
                      <td colSpan={showChange ? 4 : 3} className="px-4 pb-3 pt-1.5">
                        <MarkBar score={l.score} most={detail.outOf} level={l.level} earlier={earlierScore(progress, l)} />
                      </td>
                    </tr>
                  </Fragment>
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
                <Link href={`${page}/report?exam=${exam.sessionId}`} prefetch={false} className="flex h-12 items-center justify-center gap-2 rounded-lg bg-teal-700 font-medium text-white hover:bg-teal-800">
                  <FileText className="h-5 w-5" aria-hidden="true" /> {t.reportCard}
                </Link>
              </div>
            )}
          </section>
        )}

        {exam && exams.length > 1 && (
          <section aria-labelledby="progress-title" className="rounded-xl border bg-white p-4">
            <h2 id="progress-title" className="font-semibold">{t.allExams}</h2>
            <p className="mb-3 text-sm text-gray-600">{t.allExamsHint}</p>
            <ul className="space-y-1">
              {exams.map((e) => {
                const chosen = e.sessionId === exam.sessionId
                return (
                  <li key={e.sessionId}>
                    <Link
                      href={`${page}?exam=${e.sessionId}`} prefetch={false} aria-current={chosen ? 'true' : undefined}
                      className={`flex min-h-12 items-center gap-2 rounded-md p-2 text-sm ${chosen ? 'bg-teal-50 ring-1 ring-teal-700' : 'hover:bg-gray-100'}`}
                    >
                      <span className={`min-w-0 flex-1 ${chosen ? 'font-semibold' : ''}`}>{examName(t, e)}</span>
                      <span className="shrink-0 font-medium tabular-nums">{e.average.toFixed(1)}%</span>
                      <LevelChip level={e.level} />
                      <ChevronRight className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {national.map((n) => (
          <section key={n.exam + n.year} aria-label={`${n.exam} ${n.year}`} className="overflow-hidden rounded-xl border bg-white">
            <div className="space-y-5 p-4">
              <div>
                <h2 className="text-lg font-semibold">{n.exam} {n.year}</h2>
                <p className="text-sm text-gray-600">{n.title}</p>
                {n.assessmentNumber && <p className="text-sm text-gray-600">{t.assessmentNumber} {n.assessmentNumber}</p>}
              </div>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Fact label={t.totalPoints} value={t.of(n.totalPoints, n.maxTotal)} />
                <LevelFact label={t.overallLevel} level={n.level} />
              </dl>
              <LevelSummary t={t} levels={n.areas.map((a) => a.level)} />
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
                  <Fragment key={a.name}>
                    <tr className="border-t">
                      <td className="px-4 pt-3">{a.name}</td>
                      <td className="px-2 pt-3 text-right font-semibold tabular-nums">{a.points}</td>
                      <td className="px-4 pt-3 text-right"><LevelChip level={a.level} /></td>
                    </tr>
                    <tr aria-hidden="true">
                      <td colSpan={3} className="px-4 pb-3 pt-1.5"><MarkBar score={a.points} most={n.maxPoints} level={a.level} /></td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </section>
        ))}

        {(exam || national.length > 0) && (
          <section className="text-sm text-gray-600">
            <h2 className="font-medium text-gray-800">{t.levelsMean}</h2>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {Object.entries(t.levels).map(([code, text]) => <li key={code} className="flex items-center gap-2"><LevelChip level={code} /> {text}</li>)}
            </ul>
          </section>
        )}

        <footer className="border-t pt-4 text-sm text-gray-600">
          <p>{t.questions}{school.phone ? <> {t.on} <a className="font-medium text-teal-800 underline" href={`tel:${school.phone.replace(/[^\d+]/g, '')}`}>{school.phone}</a></> : ''}.</p>
          <p className="mt-1">{t.private}</p>
        </footer>

        <InstallResults token={link.token} learnerName={learner.name} lang={lang} />
      </main>
    </div>
  )
}

const GOOD = 'bg-emerald-100 text-emerald-900'
const CARE = 'bg-amber-100 text-amber-900'

/** A short reading of the marks, for a parent who will not study the table. */
function HowTheyAreDoing({ t, progress, before }: { t: ParentText; progress: Progress; before: ParentExam | null }) {
  const { average } = progress
  const size = average === null ? '' : marksText(Math.abs(average))
  const since = before ? examName(t, before) : ''
  const scores = (list: Progress['strongest']) => list.map((s) => `${s.name} (${marksText(s.score)})`).join(', ')
  const lines: [string, string, LucideIcon, string][] = []
  if (progress.strongest.length > 0) lines.push([t.strongest, scores(progress.strongest), Star, GOOD])
  if (progress.improved) lines.push([t.improved, `${progress.improved.name} (+${marksText(progress.improved.diff)})`, TrendingUp, GOOD])
  if (progress.dropped) lines.push([t.dropped, `${progress.dropped.name} (-${marksText(Math.abs(progress.dropped.diff))})`, TrendingDown, CARE])
  if (progress.support.length > 0) lines.push([t.support, scores(progress.support), HeartHandshake, CARE])
  if (average === null && lines.length === 0 && !progress.allMeeting) return null
  return (
    <section aria-labelledby="doing-title" className="rounded-xl border bg-white p-4">
      <h2 id="doing-title" className="text-lg font-semibold">{t.progress}</h2>
      {average !== null && (
        <p className={`mt-2 flex items-center gap-3 rounded-lg p-3 font-medium ${average > 0 ? GOOD : average < 0 ? CARE : 'bg-gray-100'}`}>
          {average !== 0 && (average > 0 ? <TrendingUp className="h-7 w-7 shrink-0" aria-hidden="true" /> : <TrendingDown className="h-7 w-7 shrink-0" aria-hidden="true" />)}
          <span>{average > 0 ? t.averageUp(size, since) : average < 0 ? t.averageDown(size, since) : t.averageSame(since)}</span>
        </p>
      )}
      {progress.sharedSubjects !== null && <p className="mt-1 text-sm text-gray-600">{t.shared(progress.sharedSubjects)}</p>}
      {progress.allMeeting && <p className="mt-3 flex items-center gap-3"><IconBadge icon={Award} color={GOOD} /> {t.allMeeting}</p>}
      {lines.length > 0 && (
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          {lines.map(([label, value, icon, color]) => (
            <div key={label} className="flex items-center gap-3">
              <IconBadge icon={icon} color={color} />
              <div className="min-w-0">
                <dt className="text-sm text-gray-600">{label}</dt>
                <dd className="break-words font-semibold">{value}</dd>
              </div>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

function IconBadge({ icon: Icon, color }: { icon: LucideIcon; color: string }) {
  return (
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${color}`}>
      <Icon className="h-5 w-5" aria-hidden="true" />
    </span>
  )
}

/** The mark in the exam before, when the subject was sat in both. */
function earlierScore(progress: Progress | null, line: SubjectScore): number | undefined {
  const diff = progress?.bySubject[line.name]
  return diff === undefined ? undefined : line.score - diff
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

function LevelFact({ label, level }: { label: string; level: string }) {
  return (
    <div>
      <dt className="text-sm text-gray-600">{label}</dt>
      <dd className="mt-0.5"><LevelChip level={level} /></dd>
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
