import { cookies, headers } from 'next/headers'
import { LANGUAGE_COOKIE, pickLanguage, type Language } from '@/lib/parent-text'

/** The language for this phone. SERVER ONLY. */
export async function parentLanguage(): Promise<Language> {
  return pickLanguage((await cookies()).get(LANGUAGE_COOKIE)?.value, (await headers()).get('accept-language'))
}
