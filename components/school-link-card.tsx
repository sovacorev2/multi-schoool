'use client'

import { useState } from 'react'
import { Copy, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { schoolLoginPath } from '@/lib/school-link'

/** The one link every teacher of the school uses, ready to copy. */
export function SchoolLinkCard({ school }: { school: { code: string; feature_pin_management?: boolean | null } }) {
  const [copied, setCopied] = useState(false)
  const link = `${window.location.origin}${schoolLoginPath(school)}`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      window.prompt('Copy this link:', link)
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Teacher login link</CardTitle>
        <CardDescription>Send this to a new teacher, or to one who has a new phone or lost the app. It contains no PIN or password.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <p className="min-w-0 flex-1 break-all rounded-md bg-gray-100 px-3 py-2 font-mono text-sm">{link}</p>
        <Button onClick={copy}>
          {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      </CardContent>
    </Card>
  )
}
