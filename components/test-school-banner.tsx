'use client'

import { usePathname } from 'next/navigation'
import { useSchool } from '@/lib/school-context'
import { isTestSchool } from '@/lib/test-school'

const NOT_SCHOOL_PAGES = ['/super-admin', '/requisition', '/select-school', '/setup-school', '/products-and-services', '/p/']

/** Shown on every page of SHULETECH ACADEMY so test work is never mistaken for a real school's. */
export function TestSchoolBanner() {
  const { currentSchool } = useSchool()
  const pathname = usePathname()
  if (!isTestSchool(currentSchool?.code) || NOT_SCHOOL_PAGES.some((p) => pathname?.startsWith(p))) return null
  return (
    <div role="status" className="bg-amber-400 px-4 py-1 text-center text-xs font-semibold text-amber-950 print:hidden">
      TEST SCHOOL: made-up learners and marks only
    </div>
  )
}
