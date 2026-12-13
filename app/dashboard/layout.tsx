'use client'

import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useClass } from '@/lib/class-context'
import { useSchool } from '@/lib/school-context'
import { logoutTeacher, logoutAdmin } from '@/app/actions/auth'
import { getMyClassAccess, type MyClassAccess } from '@/app/actions/access'
import { getSchoolContact } from '@/app/actions/school-details'
import { LogOut, Users, BookOpen, ClipboardList, FileText, ChevronDown, Shield, Clock, AlertTriangle, TrendingUp, CalendarClock, Award } from 'lucide-react'
import { examForClassName } from '@/lib/national-exams'
import { createClient } from '@/lib/supabase/client'
import { SchoolLockedScreen } from '@/components/school-locked-screen'

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [sessionDropdown, setSessionDropdown] = useState(false)
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [isAdminBypassMode, setIsAdminBypassMode] = useState(false)
  const [adminBypassSchool, setAdminBypassSchool] = useState<string | null>(null)
  const [upcomingDeadline, setUpcomingDeadline] = useState<{
    exam_type: string;
    term: string;
    year: number;
    deadline: Date;
    timeRemaining: string;
  } | null>(null)
  const [schoolLockCheck, setSchoolLockCheck] = useState<{ isLocked: boolean; name: string; logo_url: string | null; primary_color: string | null } | null>(null)
  const router = useRouter()
  const pathname = usePathname()
  const { currentClass, currentSession, setCurrentClass, setCurrentSession, setIsAdminBypass } = useClass()
  const { currentSchool, setCurrentSchool } = useSchool()

  // A cached currentSchool can be stale (locked after it was last fetched), so
  // re-verify is_active fresh on every visit instead of trusting localStorage -
  // this is the actual marks-entry gate, so a stale "unlocked" reading here would
  // let a locked school keep working exactly where it matters most.
  useEffect(() => {
    if (!currentSchool?.id) return
    let cancelled = false
    const supabase = createClient()
    supabase
      .from('schools')
      .select('is_active, name, logo_url, primary_color')
      .eq('id', currentSchool.id)
      .single()
      .then(({ data }: { data: { is_active: boolean; name: string; logo_url: string | null; primary_color: string | null } | null }) => {
        if (cancelled || !data) return
        setSchoolLockCheck({ isLocked: data.is_active === false, name: data.name, logo_url: data.logo_url, primary_color: data.primary_color })
      })
    return () => { cancelled = true }
  }, [currentSchool?.id])

  // Contact details printed on reports are only given to a logged-in browser.
  useEffect(() => {
    if (!isAuthenticated || !currentSchool) return
    let cancelled = false
    getSchoolContact(currentSchool.id)
      .then((contact) => {
        if (cancelled || !contact) return
        const same = currentSchool.email === contact.email && currentSchool.phone === contact.phone && currentSchool.address === contact.address
        if (!same) setCurrentSchool({ ...currentSchool, ...contact })
      })
      .catch((err) => console.error('[dashboard] school contact details:', err))
    return () => { cancelled = true }
  }, [isAuthenticated, currentSchool?.id])

  const handleLogout = async () => {
    try {
      if (isAdmin) {
        await logoutAdmin()
      } else {
        await logoutTeacher()
      }
    } catch (err) {
      console.error('[v0] Logout error:', err)
    } finally {
      const schoolCode = currentSchool?.code
      setCurrentClass(null)
      setCurrentSession(null)
      if (schoolCode) {
        router.push(`/?school=${schoolCode}`)
      } else {
        router.back()
      }
    }
  }

  const handleChangeClass = () => {
    // Implement class change logic here
  }

  useEffect(() => {
    if (isAuthenticated !== null) return

    // SECURITY: who may open this class is decided on the server from the
    // signed login cookies. Browser flags (?adminBypass=true, the stored
    // "admin bypass" flag, teacher_session in localStorage) used to grant
    // access here and could be set by anyone; they are ignored now.
    const checkAuth = async () => {
      if (!currentClass) {
        router.push('/')
        return
      }

      let access: MyClassAccess
      try {
        access = await getMyClassAccess(currentClass.id)
      } catch (err) {
        console.error('[dashboard] access check failed:', err)
        access = { allowed: false, role: null, allSubjects: false, subjectIds: [], schoolActive: true, actor: null }
      }

      if (!access.allowed) {
        localStorage.removeItem('success_academy_admin_bypass')
        setIsAdminBypass(false)
        const className = encodeURIComponent(currentClass.name)
        router.push(`/auth/teacher?classId=${currentClass.id}&className=${className}`)
        return
      }

      setIsAdmin(false)
      if (access.role === 'admin') {
        // The school admin opened this class from the Admin Portal.
        setIsAdminBypass(true)
        setIsAdminBypassMode(true)
        setAdminBypassSchool(localStorage.getItem('admin_bypass_school'))
      } else {
        setIsAdminBypass(false)
        setIsAdminBypassMode(false)
      }
      setIsAuthenticated(true)
    }
    checkAuth()
  }, [currentClass, router])

  // Fetch upcoming deadlines for teachers
  useEffect(() => {
    if (!currentClass || isAdmin) return

    const fetchDeadlines = async () => {
      const supabase = createClient()
      const { data: sessions } = await supabase
        .from('sessions')
        .select('*, exam_types(name)')
        .eq('class_id', currentClass.id)
        .not('deadline_datetime', 'is', null)
        .not('exam_type_id', 'is', null)
        .eq('is_locked', false)
        .order('deadline_datetime', { ascending: true })
        .limit(1)

      if (sessions && sessions.length > 0) {
        const session = sessions[0]
        const deadline = new Date(session.deadline_datetime)
        const now = new Date()
        
        if (deadline > now) {
          const diffMs = deadline.getTime() - now.getTime()
          const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
          const diffHours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60))
          const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60))
          
          let timeRemaining = ''
          if (diffDays > 0) {
            timeRemaining = `${diffDays}d ${diffHours}h`
          } else if (diffHours > 0) {
            timeRemaining = `${diffHours}h ${diffMins}m`
          } else {
            timeRemaining = `${diffMins}m`
          }

          setUpcomingDeadline({
            exam_type: session.exam_types?.name || 'Exam',
            term: session.term,
            year: session.year,
            deadline,
            timeRemaining
          })
        }
      }
    }

    fetchDeadlines()
    // Update countdown every minute
    const interval = setInterval(fetchDeadlines, 60000)
    return () => clearInterval(interval)
  }, [currentClass, isAdmin])

  if (isAuthenticated === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground">Verifying access...</div>
      </div>
    )
  }

  // A lock always wins, even mid-session - this is the actual marks-entry surface,
  // so it's the one place this absolutely cannot be bypassed by a stale cache.
  if (schoolLockCheck?.isLocked) {
    return <SchoolLockedScreen school={schoolLockCheck} variant="public" />
  }

  // If admin is accessing but no class is set, show class selection for admin
  if (!currentClass && !isAdmin) {
    router.push('/')
    return null
  }

  if (!isAuthenticated) {
    return null
  }

  const navItems = [
    { href: '/dashboard/learners', label: 'Learners', icon: Users },
    { href: '/dashboard/subjects', label: 'Subjects', icon: BookOpen },
    { href: '/dashboard/marks', label: 'Marks', icon: ClipboardList },
    { href: '/dashboard/marklist', label: 'Marklist', icon: FileText },
    { href: '/dashboard/my-subject', label: 'My Subject', icon: TrendingUp },
    ...(currentSchool?.feature_timetabling ? [{ href: '/dashboard/my-timetable', label: 'My Timetable', icon: CalendarClock }] : []),
    // Grade 9 (KJSEA) and Grade 6 (KPSEA) classes only
    ...(currentClass && examForClassName(currentClass.name) ? [{ href: '/dashboard/national-exams', label: `${examForClassName(currentClass.name)} Results`, icon: Award }] : []),
    // Admin tab - only visible to admins
    ...(isAdmin ? [{ href: '/dashboard/admin', label: 'Admin', icon: Shield }] : []),
  ]

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Deadline Notice Banner for Teachers */}
      {upcomingDeadline && !isAdmin && (
        <div className="bg-gradient-to-r from-amber-500 to-orange-500 text-white px-4 py-2 sticky top-0 z-50">
          <div className="flex items-center justify-center gap-3 text-sm">
            <AlertTriangle className="w-4 h-4" />
            <span className="font-medium">
              Marks Entry Deadline: {upcomingDeadline.exam_type} ({upcomingDeadline.term} {upcomingDeadline.year})
            </span>
            <span className="bg-white/20 px-2 py-0.5 rounded-full flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {upcomingDeadline.timeRemaining} remaining
            </span>
            <span className="text-xs opacity-80">
              Due: {upcomingDeadline.deadline.toLocaleDateString()} {upcomingDeadline.deadline.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
        </div>
      )}
      
      {/* Horizontal Header */}
      <header className="bg-card border-b border-border sticky top-0 z-40">
        <div className="px-6 py-4">
          {/* Title Row */}
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-4">
              {/* School Logo */}
              {currentSchool && (
                <img 
                  src={currentSchool.logo_url || ''}
                  alt={`${currentSchool.name} logo`}
                  className="w-12 h-12 object-contain"
                  onError={(e) => {
                    const target = e.currentTarget as HTMLImageElement
                    // If logo_url from Blob fails to load, hide it
                    if (currentSchool.logo_url) {
                      target.style.display = 'none'
                    }
                    // Don't try fallback paths - only use uploaded logo or hide
                  }}
                />
              )}
              <div>
                <h1 className="text-2xl font-bold text-foreground">{currentSchool?.name || 'School'}</h1>
                <p className="text-sm text-muted-foreground">{currentClass.name}</p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              {/* For Admins ONLY: Admin Portal Button - Strict condition */}
              {isAdmin === true && isAuthenticated === true && currentSchool && (
                <button
                  onClick={() => window.location.href = `/admin-portal?school=${currentSchool.code}`}
                  className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-amber-600 hover:bg-amber-50 rounded-lg transition-all"
                >
                  <Shield className="w-4 h-4" />
                  Admin Portal
                </button>
              )}

              {/* For Admin Bypass Mode: Back to Admin Portal button + Logout */}
              {isAdminBypassMode && isAuthenticated === true && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      const school = adminBypassSchool || currentSchool?.code
                      if (school) {
                        router.push(`/admin-portal?school=${school}`)
                      } else {
                        router.push('/admin-portal')
                      }
                    }}
                    className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-amber-600 border border-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 rounded-lg transition-all"
                  >
                    <Shield className="w-4 h-4" />
                    Back to Admin Portal
                  </button>
                  <button
                    onClick={() => {
                      localStorage.removeItem('success_academy_admin_bypass')
                      localStorage.removeItem('admin_bypass_school')
                      setIsAdminBypassMode(false)
                      const school = adminBypassSchool || currentSchool?.code
                      router.push(school ? `/?school=${school}` : '/')
                    }}
                    className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-all"
                  >
                    <LogOut className="w-4 h-4" />
                    Logout
                  </button>
                </div>
              )}

              {/* For Teachers ONLY: Session Dropdown and Logout - Strict condition */}
              {isAdmin === false && isAdminBypassMode === false && isAuthenticated === true && (
                <>
                  {/* Session Dropdown */}
                  <div className="relative">
                    <button
                      onClick={() => setSessionDropdown(!sessionDropdown)}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-all text-sm font-medium"
                    >
                      <span className="text-xs">
                        {currentSession?.exam_types?.name} • {currentSession?.term}
                      </span>
                      <ChevronDown className="w-4 h-4" />
                    </button>

                    {sessionDropdown && (
                      <div className="absolute right-0 mt-2 w-48 bg-card rounded-lg shadow-lg border border-border z-50">
                        <div className="p-3 border-b border-border">
                          <p className="text-xs font-semibold text-muted-foreground uppercase">Current Session</p>
                        </div>
                        <button
                          onClick={() => {
                            setCurrentSession(null)
                            setCurrentClass(null)
                            // Redirect to school's landing page with school code
                            router.push(`/?school=${currentSchool?.code}`)
                          }}
                          className="w-full text-left px-4 py-2 text-sm text-foreground hover:bg-muted transition-all"
                        >
                          Change Session
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Logout */}
                  <button
                    onClick={handleLogout}
                    className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 rounded-lg transition-all"
                  >
                    <LogOut className="w-4 h-4" />
                    Logout
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Horizontal Navigation - Mobile Responsive */}
          <nav className="flex items-center gap-1 border-t border-border pt-4 -mx-6 px-6 overflow-x-auto scrollbar-hide">
            <div className="flex items-center gap-1 min-w-max pb-1">
              {navItems.map((item) => {
                const Icon = item.icon
                const isActive = pathname === item.href
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-lg transition-all text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : 'text-foreground hover:bg-gray-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="hidden sm:inline">{item.label}</span>
                    <span className="sm:hidden">{item.label.split(' ')[0]}</span>
                  </Link>
                )
              })}
            </div>
          </nav>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 px-6 py-8 overflow-auto">
        {children}
      </main>
    </div>
  )
}
