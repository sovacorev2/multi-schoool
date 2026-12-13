'use client'

import { useRouter } from 'next/navigation'
import { ReportStareheStyle } from '@/components/report-starehe-style'
import type { ParentLink } from '@/lib/server/parent-links'
import type { ExamDetail, ParentExam, ReportExtras } from '@/lib/server/parent-results'

interface Props {
  link: Pick<ParentLink, 'learner' | 'school'>
  back: string
  exam: ParentExam
  detail: ExamDetail
  extras: ReportExtras
}

/** The school's own report card, with only what this parent may see. */
export function ParentReportCard({ link, back, exam, detail, extras }: Props) {
  const router = useRouter()
  const { learner, school } = link
  return (
    <ReportStareheStyle
      isOpen
      onClose={() => router.push(back)}
      reports={[{
        learner: { id: learner.id, name: learner.name, admission_number: learner.admissionNumber },
        marks: detail.marks,
        total: detail.total,
        average: detail.average,
        rank: detail.position?.rank ?? 0,
        overall_rank: detail.overall?.rank,
        total_in_grade: detail.overall?.of,
      }]}
      subjects={detail.subjects}
      // Saved as "Term 1"; the card's own type says number but it prints either.
      sessionInfo={{ year: exam.year, term: exam.term as unknown as number, exam_types: { name: exam.exam } }}
      className={exam.className}
      totalStudents={detail.position?.of ?? 0}
      termHistory={extras.termHistory as any}
      classTeacherName={extras.teacherName}
      subjectInitialsMap={extras.initials}
      parentCopy={{
        school: { id: school.id, name: school.name, code: school.code, tagline: school.tagline, logo_url: school.logoUrl, email: school.email, phone: school.phone },
        showPosition: !!detail.position,
        showOverall: !!detail.overall,
      }}
    />
  )
}
