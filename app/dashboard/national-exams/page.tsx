'use client'

import { useClass } from '@/lib/class-context'
import { useSchool } from '@/lib/school-context'
import { examForClassName } from '@/lib/national-exams'
import { NationalExamSheetView } from '@/components/national-exams/national-exam-sheet'

// KJSEA (Grade 9) / KPSEA (Grade 6) results for the class the teacher is in.
// Access is enforced server-side in app/actions/national-exams.ts.
export default function DashboardNationalExamsPage() {
  const { currentClass } = useClass()
  const { currentSchool } = useSchool()

  if (!currentClass || !currentSchool) return null

  const exam = examForClassName(currentClass.name)
  if (!exam) {
    return (
      <p className="p-6 text-muted-foreground">
        National exam results are entered for Grade 9 (KJSEA) and Grade 6 (KPSEA) classes only.
      </p>
    )
  }

  return (
    <NationalExamSheetView
      schoolId={currentSchool.id}
      classId={currentClass.id}
      exam={exam}
      loginHref={`/?school=${currentSchool.code}`}
    />
  )
}
