'use client'

import { useState, type ReactNode } from 'react'
import { BookOpen } from 'lucide-react'
import { InstallAppButton } from '@/components/install-app'

export interface LoginSchool {
  name: string
  short_name?: string | null
  logo_url?: string | null
  tagline?: string | null
  primary_color?: string | null
}

interface Props {
  school: LoginSchool
  subtitle?: string
  children: ReactNode
}

/** Page frame for the teacher login screens: waves, school logo and name, motto. */
export function SchoolLoginShell({ school, subtitle = 'Exam Marks Entry System', children }: Props) {
  const [logoFailed, setLogoFailed] = useState(false)
  const initials = (school.short_name || school.name).substring(0, 2).toUpperCase()

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-gradient-to-b from-white to-sky-50 text-[#06306b]">
      <Waves />
      <main className="relative z-10 mx-auto flex w-full max-w-lg flex-1 flex-col px-5 pb-24 pt-6 sm:pt-10">
        <header className="flex flex-col items-center text-center">
          {school.logo_url && !logoFailed ? (
            <img
              src={school.logo_url}
              alt={`${school.name} logo`}
              className="h-28 w-28 object-contain sm:h-32 sm:w-32"
              onError={() => setLogoFailed(true)}
            />
          ) : (
            <div
              className="flex h-24 w-24 items-center justify-center rounded-full text-3xl font-bold text-white"
              style={{ backgroundColor: school.primary_color || '#0b63ce' }}
            >
              {initials}
            </div>
          )}
          <h1 className="mt-4 text-balance text-2xl font-extrabold uppercase leading-tight tracking-wide sm:text-3xl">
            {school.name}
          </h1>
          <div className="mt-3 flex w-full max-w-xs items-center gap-4" aria-hidden="true">
            <span className="h-px flex-1 bg-[#06306b]/30" />
            <BookOpen className="h-7 w-7" />
            <span className="h-px flex-1 bg-[#06306b]/30" />
          </div>
          <p className="mt-1 text-lg text-slate-600">{subtitle}</p>
        </header>
        <div className="mt-6">{children}</div>
        <div className="mt-6 flex justify-center">
          <InstallAppButton className="flex items-center gap-2 rounded-xl border border-[#0b63ce]/40 bg-white px-5 py-2.5 text-sm font-semibold text-[#0b63ce] hover:bg-sky-50" />
        </div>
        <p className="mt-8 flex items-center justify-center gap-3 text-center text-sm italic text-slate-600">
          <span className="h-px w-8 bg-slate-300" aria-hidden="true" />
          {school.tagline?.trim() || 'Together for a brighter future'}
          <span className="h-px w-8 bg-slate-300" aria-hidden="true" />
        </p>
      </main>
    </div>
  )
}

function Waves() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <svg className="absolute left-0 top-0 h-24 w-2/5 sm:h-40" viewBox="0 0 320 180" preserveAspectRatio="none">
        <path d="M0 0H320C230 25 190 95 110 135C70 160 30 175 0 180Z" fill="#e3f1fe" />
        <path d="M0 0H300C215 20 170 80 100 112C60 130 25 135 0 134Z" fill="#8fcbfd" />
        <path d="M0 0H265C190 15 150 55 90 76C55 88 25 92 0 90Z" fill="#0c4a94" />
      </svg>
      <svg className="absolute right-0 top-0 h-20 w-2/5 sm:h-32" viewBox="0 0 320 120" preserveAspectRatio="none">
        <path d="M0 0H320V110C250 112 200 85 140 50C95 22 45 8 0 0Z" fill="#d6ebfe" />
        <path d="M130 0H320V62C260 55 190 35 130 0Z" fill="#0a3a78" />
      </svg>
      <svg className="absolute bottom-0 left-0 h-20 w-full" viewBox="0 0 1024 120" preserveAspectRatio="none">
        <path d="M0 10C180 20 300 90 500 95C720 100 860 30 1024 0V120H0Z" fill="#e0f1fe" />
        <path d="M0 55C170 60 300 110 520 112C740 112 880 75 1024 50V120H0Z" fill="#bfe2fd" />
      </svg>
    </div>
  )
}
