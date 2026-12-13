'use client'

export const dynamic = 'force-dynamic'

import { useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { SchoolLoginShell, type LoginSchool } from '@/components/school-login-shell'
import { createClient } from '@/lib/supabase/client'
import { teacherPinLogin } from '@/app/actions/auth'
import { ArrowLeft, Lock, Eye, EyeOff } from 'lucide-react'

export default function TeacherPINLogin() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const supabase = createClient()

  const [pin, setPin] = useState('')
  const [schoolCode, setSchoolCode] = useState<string | null>(null)
  const [schoolId, setSchoolId] = useState<string | null>(null)
  const [schoolName, setSchoolName] = useState<string | null>(null)
  const [school, setSchool] = useState<LoginSchool | null>(null)
  const [showPin, setShowPin] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [schoolLoading, setSchoolLoading] = useState(true)

  // Get school from URL parameter and fetch school details
  useEffect(() => {
    const school = searchParams.get('school')
    if (!school) {
      setError('No school specified. Please use the school selection page.')
      setSchoolLoading(false)
      return
    }

    setSchoolCode(school)
    fetchSchoolDetails(school)
  }, [searchParams])

  async function fetchSchoolDetails(code: string) {
    try {
      setSchoolLoading(true)
      // Get school ID and name from the school code
      const { data, error } = await supabase
        .from('schools')
        .select('id, name, code, short_name, logo_url, tagline, primary_color')
        .eq('code', code)
        .eq('feature_pin_management', true)
        .single()

      if (error || !data) {
        throw new Error('School not found or PIN login not enabled for this school.')
      }

      setSchoolId(data.id)
      setSchoolName(data.name)
      setSchool(data)
    } catch (err) {
      console.error('[v0] Error fetching school details:', err)
      setError(err instanceof Error ? err.message : 'Could not load school information. Please try again.')
    } finally {
      setSchoolLoading(false)
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setIsLoading(true)

    try {
      // Validate input
      if (!pin.trim() || pin.length !== 4) {
        throw new Error('Please enter your 4-digit PIN')
      }
      if (!schoolId) {
        throw new Error('School information not available. Please refresh and try again.')
      }

      // Verify PIN server-side - the browser never needs (and, once
      // teacher_accounts.pin is locked down at the database level, never
      // will have) SELECT access to the pin column to log a teacher in.
      const result = await teacherPinLogin(schoolId, pin)

      if (!result.success || !result.teacher) {
        throw new Error(result.error || 'Invalid PIN or teacher not found. Please check and try again.')
      }
      const teacher = result.teacher

      // Enrich assignments with class and subject details, matching the
      // shape the rest of the teacher dashboard already expects from
      // localStorage.
      const enrichedAssignments = (result.assignments || []).map(a => ({
        id: a.id,
        class_id: a.classId,
        subject_id: a.subjectId,
        classes: a.className ? { id: a.classId, name: a.className } : null,
        subjects: a.subjectId ? { id: a.subjectId, name: a.subjectName } : null,
      }))

      // Store session in localStorage
      const session = {
        teacherId: teacher.id,
        name: `${teacher.firstName} ${teacher.lastName}`,
        email: teacher.email,
        schoolId: schoolId,
        schoolName: schoolName,
        schoolCode: schoolCode,
        assignments: enrichedAssignments,
        loginTime: new Date().toISOString(),
      }

      localStorage.setItem('teacher_session', JSON.stringify(session))

      // CRITICAL: Clear any stale admin bypass flag so PIN teachers are never
      // treated as admin (which would skip subject restrictions).
      localStorage.removeItem('success_academy_admin_bypass')
      localStorage.removeItem('teacher_pin') // older versions stored the PIN here

      // Redirect to teacher dashboard
      router.push('/teacher/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed. Please try again.')
      console.error('[v0] Login error:', err)
    } finally {
      setIsLoading(false)
    }
  }

  if (schoolLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-sky-50">
        <div className="text-center">
          <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-4 border-[#0b63ce] border-t-transparent"></div>
          <p className="text-slate-600">Loading school information...</p>
        </div>
      </div>
    )
  }

  return (
    <SchoolLoginShell school={school ?? { name: 'ShuleTech' }} subtitle="Teacher PIN Login">
      <section className="rounded-2xl border border-sky-200 bg-white/80 p-5 shadow-sm">
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {!schoolId ? (
          <p className="py-6 text-center text-red-700">Unable to load school. Please go back and try again.</p>
        ) : (
          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label htmlFor="pin" className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700">
                <Lock className="h-4 w-4 text-[#06306b]" aria-hidden="true" />
                Your 4-digit PIN *
              </label>
              <div className="relative">
                <input
                  id="pin"
                  type={showPin ? 'text' : 'password'}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.slice(0, 4))}
                  placeholder="0000"
                  maxLength={4}
                  inputMode="numeric"
                  autoComplete="off"
                  className="h-14 w-full rounded-xl border border-sky-200 bg-sky-50 px-12 text-center font-mono text-2xl tracking-[0.5em] text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0b63ce]"
                  disabled={isLoading}
                />
                <button
                  type="button"
                  onClick={() => setShowPin(!showPin)}
                  aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center text-slate-600 hover:text-slate-900"
                >
                  {showPin ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>
            <Button type="submit" disabled={isLoading} className="h-12 w-full rounded-xl bg-[#0b63ce] text-base font-semibold text-white hover:bg-[#0953ad]">
              {isLoading ? 'Logging in...' : 'Log in'}
            </Button>
          </form>
        )}
        <p className="mt-4 text-center text-sm text-slate-600">Forgot your PIN? Ask your school administrator.</p>
      </section>
      <button
        type="button"
        onClick={() => router.push(searchParams.get('school') ? `/?school=${encodeURIComponent(searchParams.get('school') as string)}` : '/')}
        className="mx-auto mt-5 flex items-center gap-2 py-2 text-sm font-medium text-[#0b63ce] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back
      </button>
    </SchoolLoginShell>
  )
}
