// Who may enter which KJSEA/KPSEA results for a class. Pure, so it can be tested.
//
// Same login rules as marks entry (lib/server/access.ts getClassAccess):
//  * school admin and the CLASS teacher: every learning area, and the
//    assessment numbers
//  * a subject teacher (own PIN, or a class login that belongs to them in a
//    PIN school): only the learning areas of the subjects they are assigned
//    in that class (lib/national-exams.ts learningAreasForSubject)
//  * class-password login in a school WITHOUT teacher PINs: the class
//    password is the only teacher login there, so it counts as the class
//    teacher (same as marks entry in those schools)

export interface NationalExamAccessInput {
  role: 'admin' | 'class' | 'teacher'
  pinManaged: boolean
  isClassTeacher: boolean
}

/** 'all' = every learning area + assessment numbers; 'own' = own subjects' areas only. */
export function nationalExamScope({ role, pinManaged, isClassTeacher }: NationalExamAccessInput): 'all' | 'own' {
  if (role === 'admin' || isClassTeacher) return 'all'
  if (role === 'class' && !pinManaged) return 'all'
  return 'own'
}
