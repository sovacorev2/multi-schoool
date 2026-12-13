import type { Viewport } from 'next'
import { redirect } from 'next/navigation'
import { findLink, phoneIsKnown } from '@/lib/server/parent-links'
import { examDetail, releasedExams, reportExtras } from '@/lib/server/parent-results'
import { parentLanguage } from '@/lib/server/parent-language'
import { linkPath } from '@/lib/parent-portal'
import { ParentMessage } from '@/components/parent/parent-message'
import { ParentReportCard } from '@/components/parent/parent-report-card'

export const dynamic = 'force-dynamic'

// As wide as the printed card, so a phone shows the whole page and zooms in.
export const viewport: Viewport = { width: 860, initialScale: undefined, maximumScale: 5, userScalable: true }

interface Props {
  params: Promise<{ token: string }>
  searchParams: Promise<{ exam?: string | string[] }>
}

export default async function ParentReportPage({ params, searchParams }: Props) {
  const { token } = await params
  const found = await findLink(token)
  if (!found.ok) return <ParentMessage problem={found.problem} lang={await parentLanguage()} />
  const { link } = found
  if (!link.school.reportCards || !(await phoneIsKnown(token))) redirect(linkPath(token))

  const wanted = (await searchParams).exam
  const exam = (await releasedExams(link)).find((e) => e.sessionId === wanted)
  const detail = exam && (await examDetail(link, exam))
  if (!exam || !detail) redirect(linkPath(token))
  return <ParentReportCard link={{ learner: link.learner, school: link.school }} back={`${linkPath(token)}?exam=${exam.sessionId}`} exam={exam} detail={detail} extras={await reportExtras(link, exam)} />
}
