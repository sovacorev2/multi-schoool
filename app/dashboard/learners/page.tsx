'use client'

import React from "react"
import { useEffect, useState, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { genderCode, genderLabel, genderNote, matchesGender, type GenderChoice } from '@/lib/gender'
import { GenderFilter } from '@/components/gender-filter'
import { getActivityLogs } from '@/app/actions/activity'
import { useClass } from '@/lib/class-context'
import { useSchool } from '@/lib/school-context'
import { addLearners, updateLearner, deleteLearner, moveLearners } from '@/app/actions/learners'
import { cacheInvalidatePrefix } from '@/lib/query-cache'
import { Plus, Trash2, Edit2, X, Save, ArrowUpCircle, CheckSquare, Square, Upload, Download, Phone } from 'lucide-react'
import { PhoneImport } from '@/components/phone-import'
import { Button } from '@/components/ui/button'

interface Class {
  id: string
  name: string
  code: string
  display_order: number
  school_id: string
}

interface Learner {
  id: string
  class_id: string
  name: string
  admission_number: string | null
  gender: string | null
  parent_phone: string | null
  birth_cert_number: string | null
  created_at: string
}

interface RecentPromotion {
  learner_id: string
  promoted_at: string
}

export default function LearnersPage() {
  const { currentClass } = useClass()
  const { currentSchool } = useSchool()
  const [learners, setLearners] = useState<Learner[]>([])
  const [genderChoice, setGenderChoice] = useState<GenderChoice>('all')
  const shownLearners = learners.filter((l) => matchesGender(l.gender, genderChoice))
  const [name, setName] = useState('')
  const [assessmentNumber, setAssessmentNumber] = useState('')
  const [selectedGender, setSelectedGender] = useState('')
  const [parentPhone, setParentPhone] = useState('')
  const [showPhoneImport, setShowPhoneImport] = useState(false)
  const [birthCertNumber, setBirthCertNumber] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null)
  
  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editAssessmentNumber, setEditAssessmentNumber] = useState('')
  const [editGender, setEditGender] = useState('')
  const [editParentPhone, setEditParentPhone] = useState('')
  const [editBirthCertNumber, setEditBirthCertNumber] = useState('')
  const [isUpdating, setIsUpdating] = useState(false)
  
  // Promotion state
  const [showPromotionMode, setShowPromotionMode] = useState(false)
  const [selectedLearners, setSelectedLearners] = useState<string[]>([])
  const [allClasses, setAllClasses] = useState<Class[]>([])
  const [targetClassId, setTargetClassId] = useState('')
  const [isPromoting, setIsPromoting] = useState(false)
  const [promotedLearnersInTarget, setPromotedLearnersInTarget] = useState<Set<string>>(new Set())
  const [previouslyPromotedLearners, setPreviouslyPromotedLearners] = useState<Set<string>>(new Set())
  const [recentPromotions, setRecentPromotions] = useState<Map<string, string>>(new Map())
  
  // CSV Import state
  const [showImportModal, setShowImportModal] = useState(false)
  const [csvFile, setCsvFile] = useState<File | null>(null)
  const [isImporting, setIsImporting] = useState(false)
  const [importMessage, setImportMessage] = useState<{ type: 'success' | 'error' | 'info', text: string } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const supabase = createClient()

  useEffect(() => {
    fetchData()
    fetchAllClasses()
  }, [currentClass?.id])

  // Check for duplicates in real-time as user types
  useEffect(() => {
    if (!name.trim()) {
      setDuplicateWarning(null)
      return
    }

    // Check local learners list for duplicates
    const duplicates = learners.filter(l =>
      l.name.toLowerCase() === name.trim().toLowerCase() ||
      (assessmentNumber.trim() && l.admission_number === assessmentNumber.trim())
    )

    if (duplicates.length > 0) {
      const duplicateInfo = duplicates
        .map(d => `${d.name}${d.admission_number ? ` (${d.admission_number})` : ''}`)
        .join(', ')
      setDuplicateWarning(`Existing learner found: ${duplicateInfo}`)
    } else {
      setDuplicateWarning(null)
    }
  }, [name, assessmentNumber, learners])

  async function fetchData() {
    if (!currentClass) {
      return
    }

    try {
      const { data: learnersData, error: learnersError } = await supabase
        .from('learners')
        .select('id, name, class_id, admission_number, gender, parent_phone, birth_cert_number')
        .eq('class_id', currentClass.id)
        .eq('status', 'active')
        .order('name', { ascending: true })

      if (learnersError) {
        console.error('Error fetching learners:', learnersError)
      }

      if (learnersData) setLearners(learnersData)

      // Fetch recent promotions (within 15 days) - get from activity logs
      const recentPromotionLogs = currentSchool?.id
        ? await getActivityLogs(currentSchool.id, { action: 'promote_students', sinceDays: 15, viaClassId: currentClass.id, limit: 200 })
        : []
      
      if (recentPromotionLogs && recentPromotionLogs.length > 0) {
        const recentPromoMap = new Map<string, string>()
        recentPromotionLogs.forEach(log => {
          // Parse promotion details to extract learner names/count
          // Details format: "Promoted 3 students from Grade 1 to Grade 2"
          const matches = log.details?.match(/Promoted (\d+) students/)
          if (matches && log.created_at) {
            // For now, mark the promotion date so we can show badges
            // We'll need a way to track individual learner promotions
            const promotionDate = log.created_at
            // Store as a marker - we'll update this when we have the actual learner tracking
            recentPromoMap.set(`promotion-${log.created_at}`, promotionDate)
          }
        })
        setRecentPromotions(recentPromoMap)
      }

      // Fetch learners who were promoted from this class to see promotion history
      // These are learners whose class_id is NOT the current class but who previously had this class_id
      // We'll fetch all activity logs for promotions from this class
      const promotionLogs = currentSchool?.id
        ? await getActivityLogs(currentSchool.id, { action: 'promote_students', viaClassId: currentClass.id, detailsContains: `from ${currentClass.name}`, limit: 100 })
        : []
      
      if (promotionLogs && promotionLogs.length > 0) {
        // Extract learner counts from promotion records to show they've been promoted
        setPreviouslyPromotedLearners(new Set())
      }
    } catch (error) {
      console.error('Error fetching data:', error)
    } finally {
      setIsLoading(false)
    }
  }

  async function fetchAllClasses() {
    if (!currentSchool?.id) return
    
    try {
      const { data, error } = await supabase
        .from('classes_public')
        .select('id, name, school_id, display_order')
        .eq('school_id', currentSchool.id)
        .order('display_order', { ascending: true })
      
      if (error) throw error
      if (data) setAllClasses(data)
    } catch (error) {
      console.error('Error fetching classes:', error)
    }
  }

  async function fetchPromotedLearnersInTarget(classId: string) {
    try {
      // Fetch learners already in target class - these are the ones already promoted
      const { data } = await supabase
        .from('learners')
        .select('id')
        .eq('class_id', classId)
        .eq('status', 'active')
      
      if (data) {
        setPromotedLearnersInTarget(new Set(data.map(l => l.id)))
      }
    } catch (error) {
      console.error('Error fetching promoted learners:', error)
    }
  }

  function handleTargetClassChange(classId: string) {
    setTargetClassId(classId)
    fetchPromotedLearnersInTarget(classId)
  }

  function isRecentlyPromoted(learnerId: string): boolean {
    // Check if learner was promoted within the last 15 days
    if (!learnerId) return false
    
    // If the learner has a recent promotion record, return true
    for (const [key, value] of recentPromotions.entries()) {
      if (key.includes(learnerId)) {
        return true
      }
    }
    
    // Alternative: check if created_at or last modification was recent
    // For now, we'll rely on the activity_logs data
    return false
  }

  async function handlePromoteStudents() {
    if (selectedLearners.length === 0 || !targetClassId) {
      alert('Please select students and a target class')
      return
    }

    const targetClass = allClasses.find(c => c.id === targetClassId)
    if (!targetClass) return

    const confirmed = confirm(
      `Are you sure you want to promote ${selectedLearners.length} student(s) to ${targetClass.name}?\n\n` +
      `Note: Their previous exam results will be preserved and accessible through historical sessions.`
    )
    if (!confirmed) return

    setIsPromoting(true)
    try {
      if (!currentClass) return
      const result = await moveLearners(currentClass.id, selectedLearners, targetClassId)
      if (!result.success) {
        alert(result.error || 'Failed to promote students. Please try again.')
        return
      }

      cacheInvalidatePrefix('learners:')
      // Track recently promoted learners (the move is logged on the server)
      const now = new Date().toISOString()

      // Update recent promotions state to show badges for 15 days
      const updatedRecentPromotions = new Map(recentPromotions)
      selectedLearners.forEach(learnerId => {
        updatedRecentPromotions.set(learnerId, now)
      })
      setRecentPromotions(updatedRecentPromotions)

      // Remove promoted students from current list
      setLearners(learners.filter(l => !selectedLearners.includes(l.id)))
      setSelectedLearners([])
      setTargetClassId('')
      setShowPromotionMode(false)
      alert(`Successfully promoted ${selectedLearners.length} student(s) to ${targetClass.name}`)
    } catch (error) {
      console.error('Error promoting students:', error)
      alert('Failed to promote students. Please try again.')
    } finally {
      setIsPromoting(false)
    }
  }

  function toggleSelectLearner(learnerId: string) {
    setSelectedLearners(prev => 
      prev.includes(learnerId) 
        ? prev.filter(id => id !== learnerId)
        : [...prev, learnerId]
    )
  }

  function toggleSelectAll() {
    if (selectedLearners.length === shownLearners.length) {
      setSelectedLearners([])
    } else {
      setSelectedLearners(shownLearners.map(l => l.id))
    }
  }

  async function handleAddLearner(e: React.FormEvent) {
    e.preventDefault()
    
    if (!name.trim() || !currentClass) {
      alert("Please enter a learner name and select a class")
      return
    }

    setIsSubmitting(true)
    try {
      // Check for duplicates - same name + admission number in same class
      const { data: existingLearners, error: checkError } = await supabase
        .from('learners')
        .select('id, name, admission_number')
        .eq('class_id', currentClass.id)
        .eq('status', 'active')
        .or(`name.ilike.${name.trim()},admission_number.eq.${assessmentNumber.trim() || null}`)

      if (checkError) {
        console.error('[v0] Error checking duplicates:', checkError)
      }

      // Check for exact or near-duplicate matches
      if (existingLearners && existingLearners.length > 0) {
        const duplicates = existingLearners.filter(existing => 
          existing.name.toLowerCase() === name.trim().toLowerCase() ||
          (assessmentNumber.trim() && existing.admission_number === assessmentNumber.trim())
        )

        if (duplicates.length > 0) {
          const duplicateInfo = duplicates
            .map(d => `${d.name}${d.admission_number ? ` (${d.admission_number})` : ''}`)
            .join(', ')
          
          const userConfirmed = confirm(
            `⚠️ DUPLICATE LEARNER DETECTED\n\n` +
            `A learner with similar information already exists:\n${duplicateInfo}\n\n` +
            `Are you sure you want to register this learner again?\n` +
            `(This is usually not recommended)`
          )

          if (!userConfirmed) {
            setIsSubmitting(false)
            return
          }
        }
      }

      const result = await addLearners(currentClass.id, [{
        name: name.trim(),
        admission_number: assessmentNumber.trim() || null,
        gender: selectedGender || null,
        parent_phone: parentPhone.trim() || null,
        birth_cert_number: birthCertNumber.trim() || null,
      }])
      if (!result.success) {
        alert(`Error adding learner: ${result.error}`)
        return
      }
      // The other pages keep the class list for 5 minutes; make them reload it
      cacheInvalidatePrefix('learners:')
      const data = result.learners
      
      if (data) {
        setLearners([...learners, data[0]])
        setName('')
        setAssessmentNumber('')
        setSelectedGender('')
        setParentPhone('')
        setBirthCertNumber('')
        alert('Learner registered successfully!')
      }
    } catch (error) {
      console.error('Error adding learner:', error)
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleDeleteLearner(learnerId: string) {
    const name = learners.find((l) => l.id === learnerId)?.name || 'this learner'
    if (!confirm(
      `Delete ${name} completely from the system?\n\n` +
      `This removes the learner, all their marks and any KJSEA/KPSEA results (they will no longer appear on the results sheet or slip).\n\n` +
      `This cannot be undone. If the learner has only moved to another stream, transfer them instead of deleting.`
    )) return

    try {
      const result = await deleteLearner(learnerId)
      if (!result.success) {
        alert(result.error || 'Could not delete the learner')
        return
      }
      cacheInvalidatePrefix('learners:')
      setLearners(learners.filter((l) => l.id !== learnerId))
    } catch (error) {
      console.error('Error deleting learner:', error)
    }
  }

  function startEdit(learner: Learner) {
    setEditingId(learner.id)
    setEditName(learner.name)
    setEditAssessmentNumber(learner.admission_number || '')
    setEditGender(genderCode(learner.gender) || '')
    setEditParentPhone(learner.parent_phone || '')
    setEditBirthCertNumber(learner.birth_cert_number || '')
  }

  function cancelEdit() {
    setEditingId(null)
    setEditName('')
    setEditAssessmentNumber('')
    setEditGender('')
    setEditParentPhone('')
    setEditBirthCertNumber('')
  }

  async function handleUpdateLearner(learnerId: string) {
    if (!editName.trim()) return

    setIsUpdating(true)
    try {
      const result = await updateLearner(learnerId, {
        name: editName.trim(),
        admission_number: editAssessmentNumber.trim() || null,
        gender: editGender || null,
        parent_phone: editParentPhone.trim() || null,
        birth_cert_number: editBirthCertNumber.trim() || null,
      })
      if (!result.success) {
        alert(result.error || 'Could not update the learner')
        return
      }
      cacheInvalidatePrefix('learners:')

      setLearners(learners.map(l => 
        l.id === learnerId 
          ? { ...l, name: editName.trim(), admission_number: editAssessmentNumber.trim() || null, gender: editGender || null, parent_phone: editParentPhone.trim() || null, birth_cert_number: editBirthCertNumber.trim() || null }
          : l
      ))
      cancelEdit()
    } catch (error) {
      console.error('Error updating learner:', error)
    } finally {
      setIsUpdating(false)
    }
  }

  // Export CSV template for new schools
  const exportCSVTemplate = () => {
    try {
      const headers = ['Name', 'Gender', 'Assessment Number', 'Birth Certificate Number', 'Parent Phone']
      const exampleRow = ['JOHN SMITH', 'M', 'A001000001', '123456789', '0712345678']
      
      // Create CSV content
      const csvContent = [
        headers.join(','),
        exampleRow.join(','),
        ',,,,' // Empty row for users to fill
      ].join('\n')

      // Create blob and download
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      
      link.setAttribute('href', url)
      link.setAttribute('download', `learners_template_${currentClass?.name?.replace(/\s+/g, '_')}.csv`)
      link.style.visibility = 'hidden'
      
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } catch (error) {
      console.error('[v0] CSV template export error:', error)
      alert('Failed to export CSV template. Please try again.')
    }
  }

  // Export existing learners as CSV
  const exportLearners = () => {
    try {
      const headers = ['Name', 'Gender', 'Assessment Number', 'Birth Certificate Number', 'Parent Phone']
      
      // Build CSV rows from current learners
      const rows = shownLearners.map(l => [
        l.name || '',
        genderLabel(l.gender),
        l.admission_number || '',
        l.birth_cert_number || '',
        l.parent_phone || ''
      ])
      
      // Create CSV content
      const csvContent = [
        headers.join(','),
        ...rows.map(row => row.map(cell => `"${cell}"`).join(',')) // Quote each cell for safety
      ].join('\n')

      // Create blob and download
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      
      link.setAttribute('href', url)
      link.setAttribute('download', `learners_${currentClass?.name?.replace(/\s+/g, '_')}${genderChoice === 'all' ? '' : `_${genderNote(genderChoice).replace(' ', '_')}`}_${new Date().toISOString().split('T')[0]}.csv`)
      link.style.visibility = 'hidden'
      
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } catch (error) {
      console.error('[v0] CSV learners export error:', error)
      alert('Failed to export learners. Please try again.')
    }
  }

  // Helper: Normalize header string - remove quotes, spaces, dashes, underscores
  const normalizeHeader = (header: string): string => {
    return header
      .toLowerCase()
      .replace(/^["'`]+|["'`]+$/g, '') // Remove leading/trailing quotes
      .replace(/[\s_\-.,;:]/g, '') // Remove spaces, dashes, underscores, punctuation
      .trim()
  }

  // Helper: Find column index with flexible matching
  const findColumnIndex = (headers: string[], ...variations: string[]): number => {
    for (const variation of variations) {
      const normalized = normalizeHeader(variation)
      const index = headers.findIndex(h => normalizeHeader(h) === normalized)
      if (index !== -1) {
        return index
      }
    }
    return -1
  }

  // Helper: Normalize and validate gender
  const normalizeGender = (value: string | null): string | null => {
    if (!value) return null
    const normalized = value.trim().toUpperCase()
    // Accept variations: M, Male, F, Female, etc.
    if (normalized === 'M' || normalized === 'MALE') return 'M'
    if (normalized === 'F' || normalized === 'FEMALE') return 'F'
    return null // Invalid gender will be skipped
  }

  const handleImportCSV = async () => {
    if (!csvFile) {
      setImportMessage({ type: 'error', text: 'Please select a CSV file' })
      return
    }

    setIsImporting(true)
    setImportMessage(null)

    try {
      const text = await csvFile.text()
      const lines = text.trim().split('\n')
      
      if (lines.length < 2) {
        setImportMessage({ type: 'error', text: 'CSV file must have headers and at least one learner' })
        setIsImporting(false)
        return
      }

      // Parse CSV header - look for simple columns
      const rawHeaders = lines[0].split(',')
      const headers = rawHeaders.map(h => h.trim())
      
      // Find columns by checking for specific keywords
      let nameIndex = -1
      let genderIndex = -1
      let assessmentIndex = -1
      let birthCertIndex = -1
      let parentPhoneIndex = -1
      
      headers.forEach((header, idx) => {
        const norm = normalizeHeader(header)
        if (norm === 'name' || norm === 'fullname' || norm === 'studentname') nameIndex = idx
        if (norm === 'gender' || norm === 'sex') genderIndex = idx
        if (norm.includes('assess')) assessmentIndex = idx
        if (norm.includes('birthcert')) birthCertIndex = idx
        if (norm.includes('phone') || norm.includes('contact')) parentPhoneIndex = idx
      })
      
      // Validate we have a name column
      if (nameIndex === -1) {
        setImportMessage({ type: 'error', text: 'CSV must have a "Name" column. Expected columns: Name, Gender, Assessment Number, Birth Certificate Number, Parent Phone' })
        setIsImporting(false)
        return
      }

      const learnersToAdd = []
      const learnersToUpdate: any[] = []
      let skipped = 0
      let updated = 0
      let errors: string[] = []

      // Parse CSV rows
      for (let i = 1; i < lines.length; i++) {
        const values = lines[i].split(',').map(v => v.trim().replace(/^"|"$/g, '')) // Remove CSV quotes
        
        if (values.length < 1 || !values[0]) continue

        const learnerName = values[nameIndex]
        if (!learnerName) {
          errors.push(`Row ${i + 1}: No name provided`)
          skipped++
          continue
        }

        // Extract fields
        const genderRaw = genderIndex !== -1 ? values[genderIndex] : null
        const assessmentNum = assessmentIndex !== -1 ? values[assessmentIndex] : null
        const birthCert = birthCertIndex !== -1 ? values[birthCertIndex] : null
        const parentPhone = parentPhoneIndex !== -1 ? values[parentPhoneIndex] : null

        // Normalize and validate gender
        const gender = normalizeGender(genderRaw)
        if (genderRaw && !gender) {
          errors.push(`Row ${i + 1}: Invalid gender "${genderRaw}" (use M/Male or F/Female)`)
          skipped++
          continue
        }

        // Check if learner already exists by name match
        const existingLearner = learners.find(l => 
          l.name.toLowerCase() === learnerName.toLowerCase()
        )

        if (existingLearner) {
          // Update existing learner with missing data
          const updateData: any = { id: existingLearner.id }
          let hasUpdates = false

          // Only update fields that are empty or missing
          if (assessmentNum && !existingLearner.admission_number) {
            updateData.admission_number = assessmentNum
            hasUpdates = true
          }
          if (gender && !existingLearner.gender) {
            updateData.gender = gender
            hasUpdates = true
          }
          if (birthCert && !existingLearner.birth_cert_number) {
            updateData.birth_cert_number = birthCert
            hasUpdates = true
          }
          if (parentPhone && !existingLearner.parent_phone) {
            updateData.parent_phone = parentPhone
            hasUpdates = true
          }

          if (hasUpdates) {
            learnersToUpdate.push(updateData)
            updated++
          } else {
            skipped++
          }
        } else {
          // New learner - add to insert list
          learnersToAdd.push({
            name: learnerName,
            admission_number: assessmentNum || null,
            gender: gender || null,
            birth_cert_number: birthCert || null,
            parent_phone: parentPhone || null,
            class_id: currentClass?.id,
            school_id: currentSchool?.id,
          })
        }
      }

      if (learnersToAdd.length === 0 && learnersToUpdate.length === 0) {
        const errorText = errors.length > 0 ? errors.slice(0, 3).join('\n') : `No new learners to add or update (${skipped} already complete)`
        setImportMessage({ type: 'info', text: errorText })
        setIsImporting(false)
        return
      }

      let newCount = 0
      let updateCount = 0

      // Insert new learners
      if (learnersToAdd.length > 0) {
        const addResult = await addLearners(currentClass!.id, learnersToAdd)
        const newData = addResult.learners
        if (!addResult.success) {
          setImportMessage({ type: 'error', text: `Insert failed: ${addResult.error}. Check gender values are M/F and other fields are valid.` })
          setIsImporting(false)
          return
        }
        if (newData) {
          newCount = newData.length
          setLearners([...learners.filter(l => !learnersToAdd.some(la => la.name === l.name)), ...newData])
        }
      }

      // Update existing learners with missing data
      if (learnersToUpdate.length > 0) {
        for (const updateData of learnersToUpdate) {
          const { id: updateId, ...updateFields } = updateData
          const updateResult = await updateLearner(updateId, updateFields)
          if (updateResult.success) {
            updateCount++
            // Update local state
            setLearners(prev => prev.map(l => l.id === updateData.id ? { ...l, ...updateData } : l))
          }
        }
      }

      cacheInvalidatePrefix('learners:')

      let message = `Successfully imported: ${newCount} new learner(s)`
      if (updateCount > 0) message += `, ${updateCount} updated with missing data`
      if (skipped > 0) message += ` (${skipped} already complete)`
      if (errors.length > 0) message += ` - ${errors.length} rows had errors`
      setImportMessage({ type: 'success', text: message })
      setCsvFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      setTimeout(() => {
        setShowImportModal(false)
        setImportMessage(null)
      }, 3000)
    } catch (error) {
      console.error('[v0] CSV import error:', error)
      setImportMessage({ type: 'error', text: `Import error: ${error instanceof Error ? error.message : 'Unknown error'}` })
    } finally {
      setIsImporting(false)
    }
  }

  if (isLoading) {
    return <div className="text-center py-12">Loading...</div>
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground dark:text-foreground">Manage Learners</h1>
          <p className="text-muted-foreground dark:text-muted-foreground mt-1">Add, edit, and manage learners for {currentClass?.name}</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button
            onClick={learners.length > 0 ? exportLearners : exportCSVTemplate}
            variant="outline"
            className="flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            {learners.length > 0 ? 'Export Learners' : 'Export Template'}
          </Button>
          <Button
            onClick={() => setShowImportModal(true)}
            variant="outline"
            className="flex items-center gap-2"
          >
            <Upload className="w-4 h-4" />
            Import CSV
          </Button>
          {learners.length > 0 && (
            <Button onClick={() => setShowPhoneImport(true)} variant="outline" className="flex items-center gap-2">
              <Phone className="w-4 h-4" />
              Parent Phones
            </Button>
          )}
          <Button
            onClick={() => {
              setShowPromotionMode(!showPromotionMode)
              setSelectedLearners([])
              setTargetClassId('')
            }}
            variant={showPromotionMode ? "destructive" : "outline"}
            className="flex items-center gap-2"
          >
            {showPromotionMode ? (
              <>
                <X className="w-4 h-4" />
                Cancel Promotion
              </>
            ) : (
              <>
                <ArrowUpCircle className="w-4 h-4" />
                Promote Students
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Promotion Panel */}
      {showPromotionMode && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
          <h3 className="font-semibold text-amber-800 mb-3 flex items-center gap-2">
            <ArrowUpCircle className="w-5 h-5" />
            Promote Students to Next Class
          </h3>
          <p className="text-sm text-amber-700 mb-4">
            Select students below and choose the target class. Historical exam data will be preserved.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <select
              value={targetClassId}
              onChange={(e) => handleTargetClassChange(e.target.value)}
              className="flex-1 px-3 py-2 border border-amber-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              <option value="">Select target class...</option>
              {allClasses
                .filter(c => c.id !== currentClass?.id)
                .map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))
              }
            </select>
            <Button
              onClick={handlePromoteStudents}
              disabled={selectedLearners.length === 0 || !targetClassId || isPromoting}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              {isPromoting ? 'Promoting...' : `Promote ${selectedLearners.length} Selected`}
            </Button>
          </div>
          {selectedLearners.length > 0 && (
            <p className="text-sm text-amber-600 mt-2">
              {selectedLearners.length} student(s) selected for promotion
            </p>
          )}
          {targetClassId && promotedLearnersInTarget.size > 0 && (
            <div className="mt-3 p-3 bg-amber-100 border border-amber-300 rounded text-sm text-amber-800">
              <strong>⚠️ Already Promoted:</strong> {promotedLearnersInTarget.size} student(s) are already in the target class and will be skipped.
            </div>
          )}
        </div>
      )}

      {currentClass && (
        <PhoneImport
          classId={currentClass.id}
          className={currentClass.name}
          learners={learners}
          open={showPhoneImport}
          onClose={() => setShowPhoneImport(false)}
          onSaved={(phones) => {
            setLearners((prev) => prev.map((l) => (phones[l.id] ? { ...l, parent_phone: phones[l.id] } : l)))
            cacheInvalidatePrefix('learners:')
          }}
        />
      )}

      {/* CSV Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-card dark:bg-card rounded-lg shadow-lg max-w-md w-full p-6 border border-border dark:border-border">
            <h2 className="text-xl font-bold text-foreground dark:text-foreground mb-4">Import Learners from CSV</h2>
            
            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Select CSV File
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv"
                onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                className="w-full px-3 py-2 border border-border dark:border-border rounded-lg bg-input dark:bg-input text-foreground dark:text-foreground focus:outline-none focus:ring-2 focus:ring-primary dark:focus:ring-accent"
              />
              <p className="text-xs text-gray-500 mt-2">
                <strong>Required Column:</strong> Name (or "Full Name")<br/>
                <strong>Optional Columns:</strong> Gender (M/F), Assessment Number, Birth Certificate Number, Parent Phone<br/>
                <strong>Smart Updates:</strong> If learner with same name exists, missing fields are filled. A name spelt differently is added as a new learner.<br/>
                <strong>Only adding phone numbers?</strong> Use the Parent Phones button instead.<br/>
                Extra columns are ignored automatically.
              </p>
            </div>

            {importMessage && (
              <div className={`mb-4 p-3 rounded-lg text-sm ${
                importMessage.type === 'success' ? 'bg-green-50 text-green-800 border border-green-200' :
                importMessage.type === 'error' ? 'bg-red-50 text-red-800 border border-red-200' :
                'bg-blue-50 text-blue-800 border border-blue-200'
              }`}>
                {importMessage.text}
              </div>
            )}

            <div className="flex gap-3">
              <Button
                onClick={() => {
                  setShowImportModal(false)
                  setCsvFile(null)
                  setImportMessage(null)
                  if (fileInputRef.current) fileInputRef.current.value = ''
                }}
                variant="outline"
                className="flex-1"
              >
                Cancel
              </Button>
              <Button
                onClick={handleImportCSV}
                disabled={!csvFile || isImporting}
                className="flex-1"
              >
                {isImporting ? 'Importing...' : 'Import'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Add Learner Form */}
      <div className="bg-card dark:bg-card rounded-lg shadow-sm border border-border dark:border-border p-8">
        <h2 className="text-xl font-bold text-foreground dark:text-foreground mb-6">Register New Learner</h2>
        
        {/* Duplicate Warning Alert */}
        {duplicateWarning && (
          <div className="mb-6 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-600 rounded-lg flex items-start gap-3">
            <div className="flex-shrink-0">
              <svg className="h-5 w-5 text-amber-600 dark:text-amber-400" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
              </svg>
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-medium text-amber-800 dark:text-amber-300">⚠️ Duplicate Learner Detected</h3>
              <p className="text-sm text-amber-700 dark:text-amber-400 mt-1">{duplicateWarning}</p>
              <p className="text-xs text-amber-600 dark:text-amber-500 mt-2">This learner appears to already be registered in this class. Please verify before registering again.</p>
            </div>
          </div>
        )}
        
        <form onSubmit={handleAddLearner} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Full Name */}
            <div>
              <label className="block text-sm font-medium text-foreground dark:text-foreground mb-2">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter full name"
                className="w-full px-4 py-3 border border-border dark:border-border rounded-lg bg-input dark:bg-input text-foreground dark:text-foreground placeholder-muted-foreground dark:placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary dark:focus:ring-accent focus:border-transparent"
                required
              />
            </div>

            {/* Assessment Number */}
            <div>
              <label className="block text-sm font-medium text-foreground dark:text-foreground mb-2">Assessment Number (Optional)</label>
              <input
                type="text"
                value={assessmentNumber}
                onChange={(e) => setAssessmentNumber(e.target.value)}
                placeholder="Optional"
                className="w-full px-4 py-3 border border-border dark:border-border rounded-lg bg-input dark:bg-input text-foreground dark:text-foreground placeholder-muted-foreground dark:placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary dark:focus:ring-accent focus:border-transparent"
              />
            </div>

            {/* Gender */}
            <div>
              <label className="block text-sm font-medium text-foreground dark:text-foreground mb-2">Gender</label>
              <select
                value={selectedGender}
                onChange={(e) => setSelectedGender(e.target.value)}
                className="w-full px-4 py-3 border border-border dark:border-border rounded-lg bg-input dark:bg-input text-foreground dark:text-foreground focus:outline-none focus:ring-2 focus:ring-primary dark:focus:ring-accent focus:border-transparent"
              >
                <option value="">Select gender</option>
                <option value="M">Male</option>
                <option value="F">Female</option>
              </select>
            </div>

            {/* Parent Phone */}
            <div>
              <label className="block text-sm font-medium text-foreground dark:text-foreground mb-2">Parent Phone (Optional)</label>
              <input
                type="tel"
                value={parentPhone}
                onChange={(e) => setParentPhone(e.target.value)}
                placeholder="e.g. 0712345678"
                className="w-full px-4 py-3 border border-border dark:border-border rounded-lg bg-input dark:bg-input text-foreground dark:text-foreground placeholder-muted-foreground dark:placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary dark:focus:ring-accent focus:border-transparent"
              />
            </div>

            {/* Birth Certificate Number */}
            <div>
              <label className="block text-sm font-medium text-foreground dark:text-foreground mb-2">Birth Certificate Number (Optional)</label>
              <input
                type="text"
                value={birthCertNumber}
                onChange={(e) => setBirthCertNumber(e.target.value)}
                placeholder="e.g. 123456789"
                className="w-full px-4 py-3 border border-border dark:border-border rounded-lg bg-input dark:bg-input text-foreground dark:text-foreground placeholder-muted-foreground dark:placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary dark:focus:ring-accent focus:border-transparent"
              />
            </div>

            {/* Add Button */}
            <div className="flex items-end">
              <button
                type="submit"
                disabled={isSubmitting || !name.trim()}
                className="w-full px-6 py-3 bg-primary hover:bg-primary/90 dark:bg-primary dark:hover:bg-primary/90 text-white font-medium rounded-lg transition-colors disabled:bg-muted dark:disabled:bg-muted disabled:text-muted-foreground"
              >
                <Plus className="w-5 h-5 inline-block mr-2" />
                Add Learner
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Learners Table */}
      <div className="bg-card dark:bg-card rounded-lg shadow-sm border border-border dark:border-border overflow-hidden">
        <div className="px-8 py-6 border-b border-border dark:border-border">
          <h2 className="text-xl font-bold text-foreground dark:text-foreground">
            Registered Learners ({learners.length})
          </h2>
          {learners.length > 0 && (
            <div className="mt-3">
              {/* Nobody may stay selected for moving while out of sight. */}
              <GenderFilter learners={learners} value={genderChoice} onChange={(g) => { setGenderChoice(g); setSelectedLearners([]) }} />
            </div>
          )}
        </div>

        {learners.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground dark:text-muted-foreground">
            No learners registered yet. Add your first learner above.
          </div>
        ) : shownLearners.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground">No {genderChoice === 'F' ? 'girls' : 'boys'} in this list.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-muted dark:bg-muted border-b border-border dark:border-border">
                <tr>
                  {showPromotionMode && (
                    <th className="px-4 py-4 text-center">
                      <button
                        onClick={toggleSelectAll}
                        className="p-1 hover:bg-muted dark:hover:bg-muted rounded"
                        title={selectedLearners.length === shownLearners.length ? "Deselect all" : "Select all"}
                      >
                        {selectedLearners.length === shownLearners.length ? (
                          <CheckSquare className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <Square className="w-5 h-5 text-muted-foreground dark:text-muted-foreground" />
                        )}
                      </button>
                    </th>
                  )}
                  <th className="px-6 py-4 text-left text-sm font-semibold text-foreground dark:text-foreground">#</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-foreground dark:text-foreground">Assessment No.</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-foreground dark:text-foreground">Student Name</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-foreground dark:text-foreground">Gender</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-foreground dark:text-foreground">Parent Phone</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-foreground dark:text-foreground">Birth Cert #</th>
                  <th className="px-6 py-4 text-center text-sm font-semibold text-foreground dark:text-foreground">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shownLearners.map((learner, index) => {
                  const isAlreadyPromoted = promotedLearnersInTarget.has(learner.id)
                  return (
                  <tr key={learner.id} className={`border-b border-border dark:border-border hover:bg-muted dark:hover:bg-muted transition-colors ${isAlreadyPromoted ? 'bg-red-50 dark:bg-red-900/20' : selectedLearners.includes(learner.id) ? 'bg-amber-50 dark:bg-amber-900/20' : ''}`}>
                    {showPromotionMode && (
                      <td className="px-4 py-4 text-center">
                        {isAlreadyPromoted ? (
                          <div title="Already promoted to target class" className="p-1">
                            <span className="text-red-600 font-bold">✓</span>
                          </div>
                        ) : (
                          <button
                            onClick={() => toggleSelectLearner(learner.id)}
                            className="p-1 hover:bg-gray-200 rounded"
                          >
                            {selectedLearners.includes(learner.id) ? (
                              <CheckSquare className="w-5 h-5 text-amber-600" />
                            ) : (
                              <Square className="w-5 h-5 text-gray-400" />
                            )}
                          </button>
                        )}
                      </td>
                    )}
                    <td className="px-6 py-4 text-sm text-foreground dark:text-foreground">{index + 1}</td>
                    {editingId === learner.id ? (
                      <>
                        <td className="px-6 py-4">
                          <input
                            type="text"
                            value={editAssessmentNumber}
                            onChange={(e) => setEditAssessmentNumber(e.target.value)}
                            className="w-full px-2 py-1 border border-border dark:border-border rounded text-sm bg-input dark:bg-input text-foreground dark:text-foreground"
                            placeholder="Assessment No."
                          />
                        </td>
                        <td className="px-6 py-4">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="w-full px-2 py-1 border border-border dark:border-border rounded text-sm bg-input dark:bg-input text-foreground dark:text-foreground"
                            placeholder="Name"
                            required
                          />
                        </td>
                        <td className="px-6 py-4">
                          <select
                            value={editGender}
                            onChange={(e) => setEditGender(e.target.value)}
                            className="w-full px-2 py-1 border border-border dark:border-border rounded text-sm bg-input dark:bg-input text-foreground dark:text-foreground"
                          >
                            <option value="">Select</option>
                            <option value="M">Male</option>
                            <option value="F">Female</option>
                          </select>
                        </td>
                        <td className="px-6 py-4">
                          <input
                            type="tel"
                            value={editParentPhone}
                            onChange={(e) => setEditParentPhone(e.target.value)}
                            className="w-full px-2 py-1 border border-border dark:border-border rounded text-sm bg-input dark:bg-input text-foreground dark:text-foreground"
                            placeholder="0712345678"
                          />
                        </td>
                        <td className="px-6 py-4">
                          <input
                            type="text"
                            value={editBirthCertNumber}
                            onChange={(e) => setEditBirthCertNumber(e.target.value)}
                            className="w-full px-2 py-1 border border-border dark:border-border rounded text-sm bg-input dark:bg-input text-foreground dark:text-foreground"
                            placeholder="123456789"
                          />
                        </td>
                        <td className="px-6 py-4 text-center">
                          <div className="flex justify-center gap-1">
                            <button
                              onClick={() => handleUpdateLearner(learner.id)}
                              disabled={isUpdating || !editName.trim()}
                              className="inline-flex p-2 text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20 rounded-lg transition-colors disabled:opacity-50"
                              title="Save"
                            >
                              <Save className="w-5 h-5" />
                            </button>
                            <button
                              onClick={cancelEdit}
                              className="inline-flex p-2 text-muted-foreground dark:text-muted-foreground hover:bg-muted dark:hover:bg-muted rounded-lg transition-colors"
                              title="Cancel"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-6 py-4 text-sm text-muted-foreground dark:text-muted-foreground">{learner.admission_number || '-'}</td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-foreground dark:text-foreground">{learner.name}</span>
                            {recentPromotions.has(learner.id) && (
                              <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-400 animate-pulse" title="Recently promoted within the last 15 days">
                                ✓ Promoted
                              </span>
                            )}
                            {previouslyPromotedLearners.has(learner.id) && !recentPromotions.has(learner.id) && (
                              <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-400" title="This learner was promoted in a previous cycle">
                                Previously Promoted
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-sm text-muted-foreground dark:text-muted-foreground">{genderLabel(learner.gender) || '-'}</td>
                        <td className="px-6 py-4 text-sm text-muted-foreground dark:text-muted-foreground">{learner.parent_phone || '-'}</td>
                        <td className="px-6 py-4 text-sm text-muted-foreground dark:text-muted-foreground">{learner.birth_cert_number || '-'}</td>
                        <td className="px-6 py-4 text-center">
                          <div className="flex justify-center gap-1">
                            <button
                              onClick={() => startEdit(learner)}
                              className="inline-flex p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors"
                              title="Edit learner"
                            >
                              <Edit2 className="w-5 h-5" />
                            </button>
                            <button
                              onClick={() => handleDeleteLearner(learner.id)}
                              className="inline-flex p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                              title="Delete learner"
                            >
                              <Trash2 className="w-5 h-5" />
                            </button>
                          </div>
                        </td>
                      </>
                    )}
                  </tr>
                )})}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
