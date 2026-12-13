'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { getClassPasswordsForSchool } from '@/app/actions/auth'

/** Shown on the admin Overview while any class still has the old default
 * password. Loaded on its own so it never holds the page up. */
export function ClassPasswordWarning({ schoolId }: { schoolId: string }) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let current = true
    getClassPasswordsForSchool(schoolId)
      .then((status) => { if (current) setCount(Object.values(status).filter((s) => s === 'welcome').length) })
      .catch(() => undefined)
    return () => { current = false }
  }, [schoolId])
  if (count === 0) return null
  return (
    <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
      <AlertTriangle className="w-5 h-5 shrink-0" />
      <p>
        {count === 1 ? '1 class still uses' : `${count} classes still use`} the password &quot;welcome&quot;, which is easy to guess.{' '}
        <Link href="/admin-portal/access" className="font-medium underline">Set new passwords</Link>
      </p>
    </div>
  )
}
