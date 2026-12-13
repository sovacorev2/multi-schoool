'use client'

import { useEffect, useState } from 'react'
import { LANGUAGE_COOKIE, PARENT_TEXT, pickLanguage, type Language } from '@/lib/parent-text'

export default function ParentError({ reset }: { reset: () => void }) {
  const [lang, setLang] = useState<Language>('en')
  useEffect(() => {
    const chosen = document.cookie.split('; ').find((c) => c.startsWith(`${LANGUAGE_COOKIE}=`))?.split('=')[1]
    setLang(pickLanguage(chosen, navigator.language))
  }, [])
  const t = PARENT_TEXT[lang].failed
  return (
    <main lang={lang} className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6 text-center">
      <h1 className="text-xl font-semibold text-gray-900">{t.title}</h1>
      <p className="text-gray-700">{t.body}</p>
      <button type="button" onClick={() => reset()} className="mx-auto h-12 rounded-lg bg-teal-700 px-6 font-medium text-white hover:bg-teal-800">{t.button}</button>
    </main>
  )
}
