import { findLink, noteOpened, phoneIsKnown } from '@/lib/server/parent-links'
import { examDetail, nationalResults, releasedExams } from '@/lib/server/parent-results'
import { MAX_WRONG_TRIES } from '@/lib/parent-portal'
import { ParentMessage } from '@/components/parent/parent-message'
import { PhoneCheck } from '@/components/parent/phone-check'
import { ParentResults } from '@/components/parent/parent-results'

export const dynamic = 'force-dynamic'

interface Props {
  params: Promise<{ token: string }>
  searchParams: Promise<{ exam?: string | string[] }>
}

export default async function ParentPage({ params, searchParams }: Props) {
  const { token } = await params
  const found = await findLink(token)
  if (!found.ok) return <ParentMessage problem={found.problem} />
  const { link } = found
  if (!(await phoneIsKnown(token))) {
    return link.wrongTries >= MAX_WRONG_TRIES ? <ParentMessage problem="blocked" /> : <PhoneCheck token={token} />
  }

  const [exams, national] = await Promise.all([releasedExams(link), nationalResults(link), noteOpened(link)])
  const wanted = (await searchParams).exam
  const exam = exams.find((e) => e.sessionId === wanted) ?? exams[0] ?? null
  const detail = exam ? await examDetail(link, exam) : null
  return <ParentResults link={link} exams={exams} exam={exam} detail={detail} national={national} />
}
