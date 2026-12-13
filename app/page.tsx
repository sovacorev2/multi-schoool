'use client'

import { useState, useEffect, useRef, Suspense, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { ensureExamSession } from '@/app/actions/marks'
import { sortClassesByLevel } from '@/lib/class-sort-utils'
import { useClass } from '@/lib/class-context'
import { useSchool } from '@/lib/school-context'
import { isNetworkError, getFallbackData, cacheFallbackData } from '@/lib/fallback-data'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { SchoolLoginShell } from '@/components/school-login-shell'
import { AlertCircle, ArrowRight, Calendar, ChevronDown, ClipboardList, FileText, GraduationCap, Lock, ShieldCheck, Users } from 'lucide-react'
import type { Class, ExamType } from '@/lib/types'
import { SchoolLockedScreen } from '@/components/school-locked-screen'

const CURRENT_YEAR = new Date().getFullYear()
const TERMS = ['Term 1', 'Term 2', 'Term 3']
const YEARS = Array.from({ length: 6 }, (_, i) => String(CURRENT_YEAR + 1 - i))
const FIELD = 'h-11 rounded-xl border-sky-200 bg-sky-50 text-slate-800'

// Helper to sort classes: PP1, PP2, then Grade 1, 2, 3... with streams alphabetically

function HomePageContent() {
  const [classes, setClasses] = useState<Class[]>([])
  const [examTypes, setExamTypes] = useState<ExamType[]>([])
  
  const [selectedClass, setSelectedClass] = useState('')
  const [selectedBaseClass, setSelectedBaseClass] = useState('')
  const [selectedStream, setSelectedStream] = useState('')
  const [selectedYear, setSelectedYear] = useState(CURRENT_YEAR.toString())
  const [selectedTerm, setSelectedTerm] = useState('Term 1')
  const [selectedExamType, setSelectedExamType] = useState('')
  
  // Group classes by base class (e.g., "Grade 5" groups "Grade 5 A", "Grade 5 B")
  const getClassGroups = () => {
    const groups: { [key: string]: Class[] } = {}
    const standalone: Class[] = []
    
    sortClassesByLevel(classes).forEach(cls => {
      // Check if this class has a stream suffix (e.g., "Grade 5 RED", "PP1 East")
      const match = cls.name.match(/^(PP\s*\d+|Grade\s+\d+|Form\s+\d+|PLAYGROUP)\s+(.+)$/i)
      if (match) {
        const baseClass = match[1].replace(/\s+/g, ' ').trim() // Normalize spacing
        if (!groups[baseClass]) groups[baseClass] = []
        groups[baseClass].push(cls)
      } else {
        standalone.push(cls)
      }
    })
    
    // Sort standalone classes too
    standalone.sort((a, b) => {
      const aIndex = sortClassesByLevel([a]).findIndex(c => c.id === a.id)
      const bIndex = sortClassesByLevel([b]).findIndex(c => c.id === b.id)
      return aIndex - bIndex
    })
    
    return { groups, standalone }
  }
  
  const { groups: classGroups, standalone: standaloneClasses } = getClassGroups()
  const hasStreams = Object.keys(classGroups).length > 0
  
  // Get streams for selected base class
  const availableStreams = selectedBaseClass ? (classGroups[selectedBaseClass] || []) : []
  
  // Update selectedClass when base class or stream changes
  useEffect(() => {
    if (hasStreams && selectedBaseClass) {
      // Handle standalone classes (prefixed with standalone_)
      if (selectedBaseClass.startsWith('standalone_')) {
        const classId = selectedBaseClass.replace('standalone_', '')
        setSelectedClass(classId)
        setSelectedStream('')
      } else if (availableStreams.length > 0) {
        if (selectedStream) {
          const found = availableStreams.find(c => c.id === selectedStream)
          if (found) setSelectedClass(found.id)
        } else if (availableStreams.length === 1) {
          // Auto-select if only one stream
          setSelectedClass(availableStreams[0].id)
          setSelectedStream(availableStreams[0].id)
        }
      }
    }
  }, [selectedBaseClass, selectedStream, availableStreams, hasStreams])
  
  const [isLoading, setIsLoading] = useState(false)
  const [showClassLogin, setShowClassLogin] = useState(false)
  const [isFetchingData, setIsFetchingData] = useState(true)
  const [error, setError] = useState('')
  const [isUsingFallback, setIsUsingFallback] = useState(false)
  const [lockedSchoolInfo, setLockedSchoolInfo] = useState<{ name: string; logo_url: string | null; primary_color: string | null; tagline: string | null } | null>(null)
  
  const router = useRouter()
  const searchParams = useSearchParams()
  const { setCurrentClass, logout: logoutClass } = useClass()
  const { currentSchool, setCurrentSchool, clearSchool } = useSchool()
  // Tracks the last school code actually re-verified against the database in
  // this page load. A cached currentSchool's is_active field can't be
  // trusted to detect staleness - it only reflects reality if the realtime
  // subscription happened to be connected at the exact moment a lock took
  // effect (lib/school-context.tsx). A closed-then-reopened tab, or a lock
  // applied from a different device, leaves it stale at "active" forever.
  // So every distinct code gets exactly one fresh check per mount instead.
  const lastVerifiedCodeRef = useRef<string | null>(null)

  // Check for school code in URL - REQUIRED to access any school
  useEffect(() => {
    const schoolCode = searchParams.get('school')

    // No school code in URL - check if we have a stored school
    if (!schoolCode) {
      if (currentSchool?.code) {
        // Redirect to current school's page
        router.push(`/?school=${currentSchool.code}`)
      }
      // If no school at all, stay on page (will show error or prompt)
      return
    }

    // Already freshly verified this exact code this page load - skip. This
    // guards against an infinite loop (setCurrentSchool below creates a new
    // object reference every time, and currentSchool is a dependency here),
    // not against re-verifying a genuinely different or newly-locked school.
    if (lastVerifiedCodeRef.current === schoolCode) {
      return
    }

    // Load school from URL parameter (different school, or same code not yet
    // freshly verified this page load).
    async function loadSchoolFromCode() {
      lastVerifiedCodeRef.current = schoolCode
      // Clear existing data first
      setClasses([])
      setExamTypes([])
      setLockedSchoolInfo(null)

      const supabase = createClient()
      // Note: no longer filtering by is_active here - a locked school must still
      // be found so we can show a "Payment Required" screen instead of a blank
      // page. Access itself is gated below by checking school.is_active.
      const { data: school } = await supabase
        .from('schools')
        .select('id, name, short_name, code, tagline, email, phone, address, logo_url, primary_color, is_active, feature_report_cards, feature_whatsapp_reports, feature_bulk_sms, feature_certificates, feature_pin_management, feature_timetabling, feature_exam_hub, subscription_plan, subscription_expires_at, enable_pin_login, pin_login_enabled_at')
        .eq('code', schoolCode)
        .single()

      if (school && school.is_active) {
        // Clear class context completely when switching schools
        logoutClass()
        setCurrentSchool(school)
      } else if (school && !school.is_active) {
        setLockedSchoolInfo({ name: school.name, logo_url: school.logo_url, primary_color: school.primary_color, tagline: school.tagline })
      }
      // If school not found at all, stay on page and show error
    }
    loadSchoolFromCode()
  }, [searchParams, currentSchool, setCurrentSchool, clearSchool, logoutClass, router])

  useEffect(() => {
    async function fetchData() {
      // School code in URL is REQUIRED
      const schoolCode = searchParams.get('school')
      if (!schoolCode || !currentSchool) return
      
      // Ensure URL school code matches current school
      if (currentSchool.code !== schoolCode) {
        // School is being switched, don't fetch yet
        return
      }

      try {
        const supabase = createClient()
        
        // Filter data by school_id
        const [classesRes, examTypesRes] = await Promise.all([
          supabase.from('classes_public').select('id, name, school_id, display_order').eq('school_id', currentSchool.id).order('display_order'),
          supabase.from('exam_types').select('id, name, display_order, school_id').eq('school_id', currentSchool.id).order('name'),
        ])

        if (classesRes.error) {
          console.error('[v0] Classes fetch error:', classesRes.error)
        }
        if (examTypesRes.error) {
          console.error('[v0] Exam types fetch error:', examTypesRes.error)
        }

        if (classesRes.data) {
          setClasses(sortClassesByLevel(classesRes.data))
          cacheFallbackData('classes', classesRes.data)
        }
        if (examTypesRes.data) {
          setExamTypes(examTypesRes.data)
          cacheFallbackData('exam_types', examTypesRes.data)
        }

        // If both are empty, try fallback
        if (!classesRes.data || classesRes.data.length === 0) {
          console.log('[v0] No data from database, using fallback')
          setClasses(getFallbackData<Class>('classes'))
          setExamTypes(getFallbackData<ExamType>('exam_types'))
          setIsUsingFallback(true)
        }
      } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : 'Unknown error'
        
        if (isNetworkError(err)) {
          // Network error - use fallback data
          console.log('[v0] Network error, using fallback data:', errorMessage)
          setClasses(getFallbackData<Class>('classes'))
          setExamTypes(getFallbackData<ExamType>('exam_types'))
          setIsUsingFallback(true)
        } else if (errorMessage.includes('environment variables')) {
          setError('Database connection not configured. Please contact the administrator.')
        } else {
          setError('Failed to load data. Using offline data.')
          setClasses(getFallbackData<Class>('classes'))
          setExamTypes(getFallbackData<ExamType>('exam_types'))
          setIsUsingFallback(true)
        }
        console.error('[v0] Fetch error:', err)
      } finally {
        setIsFetchingData(false)
      }
    }

    fetchData()
  }, [currentSchool, searchParams])

  const handleLogin = async () => {
    setError('')
    if (!selectedClass || !selectedExamType || !selectedTerm) {
      setError('Please select class, term, and exam type')
      return
    }

    setIsLoading(true)

    try {
      const supabase = createClient()
      const selectedClassObj = classes.find((c) => c.id === selectedClass)

      if (!selectedClassObj) {
        setError('Invalid class selected')
        setIsLoading(false)
        return
      }

      // Auto-create session if it doesn't exist
      try {
        // Find or create it on the server (validated, rate limited, logged).
        const ensured = await ensureExamSession(selectedClass, selectedExamType, selectedTerm, parseInt(selectedYear))
        if (!ensured.success) {
          console.error('[home] Could not prepare the exam session:', ensured.error)
          // Don't fail login
        }
      } catch (sessionError) {
        console.error('[v0] Session creation error (non-fatal):', sessionError)
        // Continue with login even if session creation fails
      }

      // Set class in context - Teachers do NOT use sessions
      // Sessions are admin-only concepts used in the admin portal
      setCurrentClass(selectedClassObj)
      // DO NOT set currentSession for teachers

      // Always require password authentication - no bypass via cookies
      const className = encodeURIComponent(selectedClassObj.name)
      router.push(`/auth/teacher?classId=${selectedClass}&className=${className}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
      console.error('[v0] Login error:', err)
    } finally {
      setIsLoading(false)
    }
  }

  if (lockedSchoolInfo) {
    return <SchoolLockedScreen school={lockedSchoolInfo} variant="public" />
  }

  // Don't render if no school selected
  if (!currentSchool) {
    return null
  }

  const pinSchool = !!currentSchool.feature_pin_management
  // Without PINs the class form is the only way in, so it is always open.
  const formOpen = !pinSchool || showClassLogin

  return (
    <SchoolLoginShell school={currentSchool}>
      {pinSchool && (
        <div className="mb-7">
          <button
            type="button"
            onClick={() => router.push(`/teacher-pin-login?school=${currentSchool.code}`)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl bg-gradient-to-b from-[#0a78ea] to-[#0556b8] px-6 py-5 text-white shadow-lg shadow-blue-300/60 transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b63ce]"
          >
            <ShieldCheck className="h-9 w-9 shrink-0" aria-hidden="true" />
            <span className="text-xl font-bold sm:text-2xl">Teacher PIN Login</span>
            <ArrowRight className="h-7 w-7 shrink-0" aria-hidden="true" />
          </button>
          <p className="mt-3 flex items-center justify-center gap-2 text-sm italic text-slate-600">
            <Lock className="h-4 w-4" aria-hidden="true" />
            Secure &bull; Fast &bull; Teacher Access
          </p>
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-sky-200 bg-white/80 shadow-sm">
        {pinSchool ? (
          <button
            type="button"
            onClick={() => setShowClassLogin((open) => !open)}
            aria-expanded={formOpen}
            aria-controls="class-login"
            className="flex w-full items-center gap-4 bg-sky-50 px-5 py-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0b63ce]"
          >
            <Users className="h-8 w-8 shrink-0" aria-hidden="true" />
            <span className="flex-1">
              <span className="block text-lg font-bold">Alternative Login</span>
              <span className="block text-sm text-slate-600">Log in with your class password</span>
            </span>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-100">
              <ChevronDown className={`h-5 w-5 transition-transform ${formOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </span>
          </button>
        ) : (
          <div className="flex items-center gap-4 bg-sky-50 px-5 py-4">
            <Users className="h-8 w-8 shrink-0" aria-hidden="true" />
            <h2 className="text-lg font-bold">Choose your class and exam</h2>
          </div>
        )}

        {formOpen && (
        <div id="class-login" className="space-y-5 border-t border-sky-100 p-5">
        {error && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-600 text-red-700 dark:text-red-400 px-4 py-3 rounded-lg text-sm">
            {error}
          </div>
        )}

        {isUsingFallback && !error && (
          <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-600 text-amber-800 dark:text-amber-400 px-4 py-3 rounded-lg text-sm flex items-start gap-2">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <span>Using offline data - Database connection temporarily unavailable</span>
          </div>
        )}

        {isFetchingData && !error ? (
          <div className="text-center py-8 text-muted-foreground dark:text-muted-foreground">Loading...</div>
        ) : !error ? (
          <>
            {/* Class Selection - with stream grouping if applicable */}
            {hasStreams ? (
              <div className={`grid gap-4 ${selectedBaseClass && !selectedBaseClass.startsWith('standalone_') ? 'grid-cols-2' : ''}`}>
                <div className="space-y-2">
                  <FieldLabel icon={GraduationCap}>Select Class *</FieldLabel>
                  <Select value={selectedBaseClass} onValueChange={(val) => {
                    setSelectedBaseClass(val)
                    setSelectedStream('')
                    setSelectedClass('')
                  }}>
                    <SelectTrigger className={FIELD}>
                      <SelectValue placeholder="-- Choose a class --" />
                    </SelectTrigger>
                    <SelectContent className="bg-card dark:bg-card border-border dark:border-border">
                      {/* Standalone classes first */}
                      {standaloneClasses.map((cls) => (
                        <SelectItem key={cls.id} value={`standalone_${cls.id}`}>
                          {cls.name}
                        </SelectItem>
                      ))}
                      {/* Then grouped base classes - sorted with PLAYGROUP/PP first */}
                      {Object.keys(classGroups)
                        .sort((a, b) => {
                          const aOrder = a.toUpperCase().includes('PLAYGROUP') ? 0 : a.toUpperCase().includes('PP1') ? 1 : a.toUpperCase().includes('PP2') ? 2 : 999
                          const bOrder = b.toUpperCase().includes('PLAYGROUP') ? 0 : b.toUpperCase().includes('PP1') ? 1 : b.toUpperCase().includes('PP2') ? 2 : 999
                          if (aOrder !== bOrder) return aOrder - bOrder
                          return a.localeCompare(b)
                        })
                        .map((baseClass) => (
                          <SelectItem key={baseClass} value={baseClass}>
                            {baseClass} ({classGroups[baseClass].length} streams)
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                
                {selectedBaseClass && !selectedBaseClass.startsWith('standalone_') && availableStreams.length > 0 && (
                  <div className="space-y-2">
                    <FieldLabel icon={Users}>Select Stream *</FieldLabel>
                    <Select value={selectedStream} onValueChange={(val) => {
                      setSelectedStream(val)
                      setSelectedClass(val)
                    }}>
                      <SelectTrigger className={FIELD}>
                        <SelectValue placeholder="-- Choose stream --" />
                      </SelectTrigger>
                      <SelectContent className="bg-card dark:bg-card border-border dark:border-border">
                        {availableStreams.map((cls) => {
                          const streamName = cls.name.replace(/^(PP\s*\d+|Grade\s+\d+|Form\s+\d+)\s+/i, '')
                          return (
                            <SelectItem key={cls.id} value={cls.id}>
                              {streamName}
                            </SelectItem>
                          )
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <FieldLabel icon={GraduationCap}>Select Class *</FieldLabel>
                <Select value={selectedClass} onValueChange={setSelectedClass}>
                  <SelectTrigger className={FIELD}>
                    <SelectValue placeholder="-- Choose a class --" />
                  </SelectTrigger>
                  <SelectContent className="bg-card dark:bg-card border-border dark:border-border">
                    {sortClassesByLevel(classes).map((cls) => (
                      <SelectItem key={cls.id} value={cls.id}>
                        {cls.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <FieldLabel icon={Calendar}>Year *</FieldLabel>
                <Select value={selectedYear} onValueChange={setSelectedYear}>
                  <SelectTrigger className={FIELD}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card dark:bg-card border-border dark:border-border">
                    {YEARS.map((year) => (
                      <SelectItem key={year} value={year}>{year}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <FieldLabel icon={ClipboardList}>Term *</FieldLabel>
                <Select value={selectedTerm} onValueChange={setSelectedTerm}>
                  <SelectTrigger className={FIELD}>
                    <SelectValue placeholder="Select term" />
                  </SelectTrigger>
                  <SelectContent className="bg-card dark:bg-card border-border dark:border-border">
                    {TERMS.map((term) => (
                      <SelectItem key={term} value={term}>
                        {term}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <FieldLabel icon={FileText}>Exam Type *</FieldLabel>
              <Select value={selectedExamType} onValueChange={setSelectedExamType}>
                <SelectTrigger className={FIELD}>
                  <SelectValue placeholder="-- Choose exam type --" />
                </SelectTrigger>
                <SelectContent className="bg-card dark:bg-card border-border dark:border-border">
                  {examTypes.map((type) => (
                    <SelectItem key={type.id} value={type.id}>
                      {type.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              onClick={handleLogin}
              disabled={isLoading || !selectedClass || !selectedExamType}
              className="h-12 w-full rounded-xl bg-[#0b63ce] text-base font-semibold text-white hover:bg-[#0953ad]"
            >
              <ArrowRight className="mr-2 h-5 w-5" aria-hidden="true" />
              {isLoading ? 'Please wait...' : 'Continue'}
            </Button>
          </>
        ) : null}
        </div>
        )}
      </section>
    </SchoolLoginShell>
  )
}

function FieldLabel({ icon: Icon, children }: { icon: typeof Users; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm font-medium text-slate-700">
      <Icon className="h-4 w-4 text-[#06306b]" aria-hidden="true" />
      {children}
    </p>
  )
}

export default function HomePage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-background dark:bg-background flex items-center justify-center">
        <div className="text-center">
          <div className="w-8 h-8 border-4 border-primary dark:border-accent border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-muted-foreground dark:text-muted-foreground">Loading...</p>
        </div>
      </div>
    }>
      <HomePageContent />
    </Suspense>
  )
}
