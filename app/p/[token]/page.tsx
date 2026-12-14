import type { Metadata } from 'next'
import { findLink, noteOpened, phoneIsKnown } from '@/lib/server/parent-links'
import { examDetail, examNotes, examProgress, nationalResults, releasedExams } from '@/lib/server/parent-results'
import { parentLanguage } from '@/lib/server/parent-language'
import { MAX_WRONG_TRIES, resultsAppName } from '@/lib/parent-portal'
import { ParentMessage } from '@/components/parent/parent-message'
import { PhoneCheck } from '@/components/parent/phone-check'
import { ParentResults } from '@/components/parent/parent-results'

export const dynamic = 'force-dynamic'

interface Props {
  params: Promise<{ token: string }>
  searchParams: Promise<{ exam?: string | string[] }>
}

/** The name an iPhone suggests for the icon. Only after the 4 digits, as it names the child. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params
  const found = (await phoneIsKnown(token)) ? await findLink(token) : null
  if (!found?.ok) return {}
  return { appleWebApp: { capable: true, title: resultsAppName(found.link.learner.name, await parentLanguage()) } }
}

export default async function ParentPage({ params, searchParams }: Props) {
  const { token } = await params
  const lang = await parentLanguage()
  const found = await findLink(token)
  if (!found.ok) return <ParentMessage problem={found.problem} lang={lang} />
  const { link } = found
  if (!(await phoneIsKnown(token))) {
    return link.wrongTries >= MAX_WRONG_TRIES ? <ParentMessage problem="blocked" lang={lang} /> : <PhoneCheck token={token} lang={lang} />
  }

  const [exams, national] = await Promise.all([releasedExams(link), nationalResults(link)])
  const wanted = (await searchParams).exam
  const exam = exams.find((e) => e.sessionId === wanted) ?? exams[0] ?? null
  const lastRelease = exams.reduce<string | null>((latest, e) => (!latest || new Date(e.releasedAt) > new Date(latest) ? e.releasedAt : latest), null)
  const [detail, notes] = await Promise.all([
    exam ? examDetail(link, exam) : null,
    exam ? examNotes(link, exam) : [],
    noteOpened(link, lastRelease),
  ])
  // Exams are newest first, so the one before this is the next in the list.
  const before = exam ? exams[exams.indexOf(exam) + 1] ?? null : null
  const progress = exam && detail ? await examProgress(link, exam, detail, before) : null
  return <ParentResults lang={lang} link={link} exams={exams} exam={exam} detail={detail} before={before} progress={progress} notes={notes} national={national} />
}
