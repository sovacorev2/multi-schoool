'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { LANGUAGE_COOKIE, PARENT_TEXT, type Language } from '@/lib/parent-text'

/** Shows the other language's name; the choice is kept on this phone. */
export function LanguageButton({ lang }: { lang: Language }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const other: Language = lang === 'en' ? 'sw' : 'en'
  return (
    <button
      type="button" lang={other} disabled={pending}
      onClick={() => {
        document.cookie = `${LANGUAGE_COOKIE}=${other}; path=/p; max-age=31536000; samesite=lax`
        start(() => router.refresh())
      }}
      className="h-11 shrink-0 rounded-lg border border-gray-400 bg-white px-3 text-sm font-medium text-gray-900 hover:bg-gray-100 disabled:opacity-60"
    >
      {PARENT_TEXT[lang].switchTo}
    </button>
  )
}
