// Who may enter KJSEA/KPSEA results for a class. Pure, so it can be tested.
//
// Same limits as marks entry (lib/server/access.ts getClassAccess):
//  * school admin: yes
//  * PIN teacher: only the CLASS teacher of that class (not subject teachers)
//  * class-password login: in a school that uses teacher PINs
//    (feature_pin_management), only when that login belongs to the class
//    teacher; the shared class password alone is not enough. In a school
//    without PINs the class password is the only teacher login, so it counts
//    as the class teacher (same as marks entry there).

export interface NationalExamAccessInput {
  role: 'admin' | 'class' | 'teacher'
  pinManaged: boolean
  isClassTeacher: boolean
}

export function mayEnterNationalExam({ role, pinManaged, isClassTeacher }: NationalExamAccessInput): boolean {
  if (role === 'admin') return true
  if (role === 'teacher') return isClassTeacher
  return pinManaged ? isClassTeacher : true
}
