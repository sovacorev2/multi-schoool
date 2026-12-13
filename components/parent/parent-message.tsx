import type { LinkProblem } from '@/lib/parent-portal'
import { PARENT_TEXT, type Language } from '@/lib/parent-text'
import { LanguageButton } from '@/components/parent/language-button'

/** Why nothing can be shown. Never says whose page it is. */
export function ParentMessage({ problem, lang }: { problem: LinkProblem | 'blocked'; lang: Language }) {
  const text = PARENT_TEXT[lang][problem]
  return (
    <main lang={lang} className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold text-gray-900">{text.title}</h1>
      <p className="text-gray-700">{text.body}</p>
      <LanguageButton lang={lang} />
    </main>
  )
}
