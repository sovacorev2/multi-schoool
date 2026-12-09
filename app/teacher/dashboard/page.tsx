'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { getTeacherAssignedClasses } from '@/app/actions/teacher-access'
import { logoutTeacher } from '@/app/actions/auth'
import { useClass } from '@/lib/class-context'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { LogOut, BookOpen, ArrowRight, AlertCircle, Sparkles, X } from 'lucide-react'
import { MyTimetablePanel } from '@/components/my-timetable-panel'

// Bump this whenever there's something new worth telling teachers about -
// changing it makes the banner reappear even for teachers who dismissed an
// earlier version, since the dismissal is stored per-version.
const WHATS_NEW_VERSION = '2026-08-13-deadlines-timetable'
const whatsNewDismissedKey = () => `teacher_whats_new_dismissed_${WHATS_NEW_VERSION}`

interface TeacherSession {
  teacherId: string
  name: string
  email: string
  schoolId: string
  schoolName?: string
  schoolCode?: string
  pin: string
}

interface AssignedClass {
  id: string
  name: string
  schoolId: string
  subjects: Array<{ id: string; code: string; name: string }>
  isClassTeacher: boolean
  allSubjects: string[]
}

export default function TeacherDashboard() {
  const router = useRouter()
  const { setCurrentClass, setIsAdminBypass } = useClass()
  const [session, setSession] = useState<TeacherSession | null>(null)
  const [assignedClasses, setAssignedClasses] = useState<AssignedClass[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [timetablingEnabled, setTimetablingEnabled] = useState(false)
  const [showWhatsNew, setShowWhatsNew] = useState(false)

  useEffect(() => {
    const loadSession = async () => {
      const sessionStr = localStorage.getItem('teacher_session')
      if (!sessionStr) {
        console.log('[v0] No teacher_session found, redirecting to login')
        router.push('/teacher-login-selection')
        return
      }
      
      try {
        const teacherSession = JSON.parse(sessionStr) as TeacherSession
        console.log('[v0] Loaded teacher session:', teacherSession.teacherId, teacherSession.name)
        setSession(teacherSession)
        
        const supabase = createClient()
        
        // Check if this school has PIN management / timetabling enabled
        const { data: schoolData } = await supabase
          .from('schools')
          .select('feature_pin_management, feature_timetabling')
          .eq('id', teacherSession.schoolId)
          .single()

        const hasPinManagement = schoolData?.feature_pin_management === true
        console.log('[v0] School PIN management enabled:', hasPinManagement)
        setTimetablingEnabled(schoolData?.feature_timetabling === true)

        if (typeof window !== 'undefined' && localStorage.getItem(whatsNewDismissedKey()) !== 'true') {
          setShowWhatsNew(true)
        }

        if (hasPinManagement) {
          // PIN-enabled school: Fetch assigned classes/subjects from database
          console.log('[v0] Fetching assigned classes for teacher:', teacherSession.teacherId)
          const result = await getTeacherAssignedClasses(teacherSession.teacherId)
          
          if (result.success) {
            console.log('[v0] Got assigned classes:', result.classes.length)
            setAssignedClasses(result.classes)
          } else if ('loginExpired' in result && result.loginExpired) {
            // No valid server login (expired, or from before logins were
            // signed): start a fresh login instead of showing an error.
            localStorage.removeItem('teacher_session')
            localStorage.removeItem('teacher_id')
            router.push(teacherSession.schoolCode ? `/?school=${teacherSession.schoolCode}` : '/teacher-login-selection')
            return
          } else {
            console.error('[v0] Failed to get assigned classes:', result.error)
            setError('Failed to load your assigned classes')
          }
        } else {
          // Non-PIN school: Show ALL classes in the school
          console.log('[v0] Non-PIN school - fetching all classes')
          const { data: allClasses, error: classError } = await supabase
            .from('classes_public')
            .select('id, name, school_id')
            .eq('school_id', teacherSession.schoolId)
            .order('name')
          
          if (!classError && allClasses) {
            const classes = allClasses.map(cls => ({
              id: cls.id,
              name: cls.name,
              schoolId: cls.school_id,
              subjects: [],
              isClassTeacher: true, // All teachers can edit all subjects in non-PIN schools
              allSubjects: [],
            }))
            console.log('[v0] Got all classes:', classes.length)
            setAssignedClasses(classes)
          } else {
            console.error('[v0] Failed to get classes:', classError)
            setError('Failed to load classes')
          }
        }
      } catch (err) {
        console.error('[v0] Failed to parse session:', err)
        setError('Session error')
        router.push('/teacher-login-selection')
        return
      } finally {
        setIsLoading(false)
      }
    }

    loadSession()
  }, [router])

  const handleLogout = () => {
    console.log('[v0] Teacher logging out')
    const schoolCode = session?.schoolCode
    localStorage.removeItem('teacher_session')
    localStorage.removeItem('teacher_pin')
    localStorage.removeItem('success_academy_admin_bypass')
    localStorage.removeItem('teacher_authenticated')
    localStorage.removeItem('teacher_id')
    localStorage.removeItem('class_id')
    // Also end the server-side (cookie) login, not just the browser copy.
    logoutTeacher().catch((err) => console.error('[logout] Failed to clear server login:', err))
    // Back to this specific school's own main portal, not the generic
    // cross-school picker (which lists every school's login options,
    // including unrelated test schools) - falls back to the picker only if
    // an older session (from before schoolCode was stored) doesn't have it.
    router.push(schoolCode ? `/?school=${schoolCode}` : '/teacher-login-selection')
  }

  const dismissWhatsNew = () => {
    setShowWhatsNew(false)
    if (typeof window !== 'undefined') localStorage.setItem(whatsNewDismissedKey(), 'true')
  }

  const handleAccessClass = async (classId: string, className: string, schoolId: string) => {
    try {
      console.log('[v0] Teacher accessing class:', classId, className)
      
      // CRITICAL: Clear any stale admin bypass flag from a previous admin session.
      // PIN teachers must NEVER be treated as admin, otherwise subject restrictions
      // are skipped and they see/edit all subjects.
      setIsAdminBypass(false)
      localStorage.removeItem('success_academy_admin_bypass')
      
      // Store the teacher info in localStorage
      localStorage.setItem('teacher_authenticated', 'true')
      localStorage.setItem('teacher_id', session?.teacherId || '')
      localStorage.setItem('class_id', classId)
      
      // Fetch full class data from database - classes_public (password
      // column excluded) since this value is never actually used below;
      // password-based teacher login is verified server-side separately.
      const supabase = createClient()
      const { data: classData, error: fetchError } = await supabase
        .from('classes_public')
        .select('id, name, code, teacher_name, school_id, created_at, display_order')
        .eq('id', classId)
        .single()

      if (fetchError || !classData) {
        console.error('[v0] Failed to fetch class:', fetchError)
        setError('Failed to load class details')
        return
      }

      // Set class in context (this bypasses password requirement for PIN-authenticated teachers)
      setCurrentClass({
        id: classData.id,
        name: classData.name,
        code: classData.code,
        teacher_name: classData.teacher_name,
        school_id: schoolId || classData.school_id,
        created_at: classData.created_at,
        display_order: classData.display_order
      })
      
      // Redirect to marks entry - layout will see currentClass is set and won't redirect
      router.push(`/dashboard/marks?class=${classId}`)
    } catch (error) {
      console.error('[v0] Error accessing class:', error)
      setError('Failed to access class. Please try again.')
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background dark:bg-background">
        <div className="text-center">
          <div className="w-8 h-8 border-4 border-primary dark:border-accent border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-muted-foreground dark:text-muted-foreground">Loading your dashboard...</p>
        </div>
      </div>
    )
  }

  if (!session) {
    return null
  }

  return (
    <div className="min-h-screen bg-background dark:bg-background">
      {/* Header */}
      <header className="bg-card dark:bg-card shadow-sm border-b border-border dark:border-border">
        <div className="max-w-7xl mx-auto px-4 py-6 flex justify-between items-center">
          <div>
            <h1 className="text-3xl font-bold text-foreground dark:text-foreground">Teacher Portal</h1>
            <p className="text-muted-foreground dark:text-muted-foreground mt-1">Welcome, {session.name}</p>
          </div>
          <Button
            onClick={handleLogout}
            variant="outline"
            className="flex items-center gap-2 text-red-600 dark:text-red-400 border-red-600 dark:border-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
          >
            <LogOut className="w-4 h-4" />
            Logout
          </Button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 py-12">
        {/* What's New */}
        {showWhatsNew && (
          <div className="mb-6 p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-600 rounded-lg flex items-start gap-3">
            <Sparkles className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-blue-900 dark:text-blue-200 font-medium mb-1">What&apos;s New</p>
              <ul className="text-blue-800 dark:text-blue-300 text-sm space-y-1 list-disc list-inside">
                <li>Extended deadlines now work correctly - if the admin has granted you more time on a subject, you can enter marks for it right up to your own deadline, even after the class exam has otherwise closed.</li>
                {timetablingEnabled && <li>Your timetable is now available below - see your weekly schedule and print it.</li>}
              </ul>
            </div>
            <button
              onClick={dismissWhatsNew}
              className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-200 flex-shrink-0"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Error Display */}
        {error && (
          <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-600 rounded-lg flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-red-800 dark:text-red-300 font-medium">{error}</p>
            </div>
          </div>
        )}

        {/* Subject Restrictions Notice */}
        {assignedClasses.length > 0 && (
          <div className="mb-6 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-600 rounded-lg">
            <p className="text-amber-800 dark:text-amber-300 text-sm font-medium">
              Subject Restrictions Active: You can only edit and manage subjects you are assigned to teach.
            </p>
          </div>
        )}

        {/* Classes Section */}
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-foreground dark:text-foreground mb-6 flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-primary dark:text-accent" />
            Your Assigned Classes
          </h2>

          {assignedClasses.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {assignedClasses.map((cls: any) => (
                <Card key={cls.id} className="hover:shadow-lg transition-shadow cursor-pointer bg-card dark:bg-card border-border dark:border-border">
                  <CardHeader>
                    <CardTitle className="text-lg text-foreground dark:text-foreground">{cls.name}</CardTitle>
                    <CardDescription className="text-muted-foreground dark:text-muted-foreground">
                      {cls.isClassTeacher ? 'Class Teacher' : cls.subjects.length + ' subject' + (cls.subjects.length !== 1 ? 's' : '')}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="text-sm">
                        <p className="text-foreground dark:text-foreground font-medium mb-2">
                          {cls.isClassTeacher ? 'Teaching All Subjects' : 'Teaching:'}
                        </p>
                        <div className="space-y-1">
                          {cls.isClassTeacher ? (
                            <p className="text-muted-foreground dark:text-muted-foreground text-sm italic">All subjects in this class</p>
                          ) : (
                            cls.subjects.map((subject: any) => (
                              <p key={subject.id} className="text-foreground dark:text-foreground text-sm flex items-center gap-2">
                                <span className="w-1.5 h-1.5 bg-primary dark:bg-accent rounded-full"></span>
                                {subject.code || subject.name}
                              </p>
                            ))
                          )}
                        </div>
                      </div>
                      <Button
                        onClick={() => handleAccessClass(cls.id, cls.name, cls.schoolId)}
                        className="w-full bg-primary dark:bg-accent hover:bg-primary/90 dark:hover:bg-accent/90 text-white mt-4 flex items-center justify-between"
                      >
                        Start Marks Entry
                        <ArrowRight className="w-4 h-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <Card className="bg-card dark:bg-card border-border dark:border-border">
              <CardContent className="pt-6 text-center">
                <p className="text-muted-foreground dark:text-muted-foreground">
                  {isLoading ? 'Loading your classes...' : 'No classes assigned yet. Contact your school administrator.'}
                </p>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Timetable Section */}
        {timetablingEnabled && (
          <div className="mb-8">
            <MyTimetablePanel schoolId={session.schoolId} schoolName={session.schoolName || ''} teacherId={session.teacherId} />
          </div>
        )}

        {/* Info Box */}
        <Card className="bg-card dark:bg-card border-border dark:border-border">
          <CardHeader>
            <CardTitle className="text-foreground dark:text-foreground">Quick Tips</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground dark:text-foreground text-sm space-y-2">
            <p>✓ Click on a class card to start entering marks</p>
            <p>✓ Marks are automatically saved as you enter them</p>
            <p>✓ Use the Save button at the bottom to finalize your entries</p>
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
