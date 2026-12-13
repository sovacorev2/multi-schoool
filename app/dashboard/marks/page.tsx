"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { cacheInvalidate, cachedFetch, TTL } from "@/lib/query-cache";
import { SUBJECT_COLUMNS } from "@/lib/standard-subjects"
import { useClass } from "@/lib/class-context";
import { useSchool } from "@/lib/school-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ClipboardList, Plus, Save, AlertCircle, Lock, Unlock, Clock, Check, Loader2 } from "lucide-react";
import type { ExamType, Subject, Learner, Mark } from "@/lib/types";
import { parseMarkInput } from "@/lib/marks-entry";
import { MAX_PAPER_TOTAL, parsePaperTotal, parseRawMark } from "@/lib/raw-marks";
import { getStoredTeacherId } from "@/lib/teacher-permissions";
import { saveMarks, logMarksSubmitted, createExamSession, lockExpiredSessions } from "@/app/actions/marks";
import { getExamYears } from "@/app/actions/school-year";
import { yearOptions } from "@/lib/school-year";
import { matchesGender, type GenderChoice } from "@/lib/gender";
import { GenderFilter } from "@/components/gender-filter";
import { fetchClassRoster, activeOnly, rosterForSession, type RosterRow } from "@/lib/session-learners";



interface SessionWithExamType {
  id: string;
  class_id: string;
  exam_type_id: string;
  term: string;
  year: number;
  is_active: boolean;
  is_locked: boolean;
  deadline_datetime: string | null;
  locked_at: string | null;
  locked_by: string | null;
  created_at: string;
  exam_types?: ExamType | null;
}

const CURRENT_YEAR = new Date().getFullYear();
const TERMS = ["Term 1", "Term 2", "Term 3"];

// Helper to check if exam is editable
function isExamEditable(session: SessionWithExamType): { editable: boolean; reason: string } {
  const now = new Date();
  
  // Check if manually locked
  if (session.is_locked) {
    return { editable: false, reason: "Exam is locked by admin" };
  }
  
  // Check if deadline has passed
  if (session.deadline_datetime) {
    const deadline = new Date(session.deadline_datetime);
    if (deadline < now) {
      return { editable: false, reason: `Deadline has passed (${deadline.toLocaleString()})` };
    }
    
    // Check if deadline is approaching (within 1 hour)
    const timeUntilDeadline = deadline.getTime() - now.getTime();
    if (timeUntilDeadline > 0 && timeUntilDeadline < 3600000) {
      return { editable: true, reason: `Deadline approaching: ${deadline.toLocaleString()}` };
    }
  }
  
  return { editable: true, reason: "" };
}
  
// Auto-lock sessions whose deadline has passed. The browser only notices it;
// the server re-checks the deadlines and does the locking (and the audit log).
async function autoLockExpiredSessions(
  classId: string | undefined,
  sessions: SessionWithExamType[],
  setSessions: (sessions: SessionWithExamType[]) => void
) {
  if (!classId) return;
  const now = new Date();
  const anyExpired = sessions.some(
    (s) => s.deadline_datetime && !s.is_locked && new Date(s.deadline_datetime) < now
  );
  if (!anyExpired) return;

  const { lockedIds, lockedAt } = await lockExpiredSessions(classId);
  if (lockedIds.length === 0) return;
  const locked = new Set(lockedIds);
  setSessions(
    sessions.map((s) =>
      locked.has(s.id) ? { ...s, is_locked: true, locked_at: lockedAt, locked_by: "System - Deadline" } : s
    )
  );
}

export default function MarksPage() {
  const { currentClass, currentSession: loggedInSession, isAdminBypass } = useClass();
  const { currentSchool } = useSchool();
  const [examTypes, setExamTypes] = useState<ExamType[]>([]);
  const [sessions, setSessions] = useState<SessionWithExamType[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [learners, setLearners] = useState<Learner[]>([]);
  const [genderChoice, setGenderChoice] = useState<GenderChoice>("all");
  // Everyone listed under the class (incl. completed); `learners` is the list for the selected exam.
  const [classRoster, setClassRoster] = useState<RosterRow[]>([]);
  const sessionsRef = useRef<SessionWithExamType[]>([]);
  sessionsRef.current = sessions;
  const [learnerSearch, setLearnerSearch] = useState("");
  const [marks, setMarks] = useState<Record<string, Record<string, number | null>>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [assignedSubjectIds, setAssignedSubjectIds] = useState<Set<string>>(new Set());
  const [pinManagementEnabled, setPinManagementEnabled] = useState(false);
  const [isClassTeacher, setIsClassTeacher] = useState(false);
  const [isLowerGradePointsEntry, setIsLowerGradePointsEntry] = useState(false);
  // subject_id -> ISO deadline string. Lets an admin grant one subject's teacher a
  // different deadline than the rest of the class (set via admin-portal Overview).
  const [subjectDeadlineOverrides, setSubjectDeadlineOverrides] = useState<Record<string, string>>({});
  const subjectDeadlineOverridesRef = useRef<Record<string, string>>({});
  subjectDeadlineOverridesRef.current = subjectDeadlineOverrides;

  // Autosave state
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  // Why the last save was refused (shown next to "Save failed")
  const [saveError, setSaveError] = useState<string | null>(null);
  const marksRef = useRef<Record<string, Record<string, number | null>>>({});
  // What the database holds, to go back to when a typed mark is out of range
  const savedMarksRef = useRef<Record<string, Record<string, number | null>>>({});
  // Out-of-range text still in a box, by "learnerId__subjectId". Never saved.
  const [invalidInputs, setInvalidInputs] = useState<Record<string, string>>({});
  // What each subject's paper is out of, when it is not 100. Marks typed under
  // it are turned into percentages at once; only the percentage is saved.
  const [paperTotals, setPaperTotals] = useState<Record<string, number>>({});
  // The marks typed in this visit, as typed, so they stay on screen and can be
  // worked out again if the total is corrected.
  const [rawInputs, setRawInputs] = useState<Record<string, string>>({});
  const pendingMarksRef = useRef<Map<string, { learnerId: string; subjectId: string }>>(new Map());
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Session selection
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [selectedYear, setSelectedYear] = useState<string>(CURRENT_YEAR.toString());
  // Years this login may create exams for, the school's current year first.
  const [examYears, setExamYears] = useState<number[]>([CURRENT_YEAR]);
  const [selectedTerm, setSelectedTerm] = useState<string>("");
  const [isCreateSessionOpen, setIsCreateSessionOpen] = useState(false);

  // New session form
  const [newSession, setNewSession] = useState({
    exam_type_id: "",
    term: "",
    year: CURRENT_YEAR.toString(),
  });

  useEffect(() => {
    if (!currentClass?.id) return;
    let cancelled = false;
    getExamYears(currentClass.id)
      .then((years) => {
        if (cancelled || !years) return;
        setExamYears(years);
        setNewSession((prev) => ({ ...prev, year: years[0].toString() }));
      })
      .catch((err) => console.error('[marks] school year:', err));
    return () => { cancelled = true };
  }, [currentClass?.id]);

  const fetchInitialData = useCallback(async () => {
    if (!currentClass || !currentSchool) return;

    const supabase = createClient();

    // Build session query - show all sessions for this class (like marklist does)
    let sessionsQuery = supabase
      .from("sessions")
      .select("*, exam_types(*)")
      .eq("class_id", currentClass.id)
      .order("year", { ascending: false })
      .order("term");

    const [examTypesData, sessionsRes, subjectsData, learnersData, schoolRes] = await Promise.all([
      cachedFetch(`exam_types:${currentSchool.id}`, () => supabase.from("exam_types").select("id, name, display_order").eq("school_id", currentSchool.id).order("display_order", { ascending: true }).then(r => r.data ?? []), TTL.STATIC),
      sessionsQuery,
      cachedFetch(`subjects:${currentClass.id}`, () => supabase.from("subjects").select(SUBJECT_COLUMNS).eq("class_id", currentClass.id).order("sort_order").order("name").then(r => r.data ?? []), TTL.STATIC),
      fetchClassRoster(supabase, currentClass.id),
      supabase.from("schools").select("feature_pin_management").eq("id", currentSchool.id).single()
    ]);
    const examTypesRes = { data: examTypesData }
    const subjectsRes = { data: subjectsData }
    const learnersRes = { data: learnersData }

    // Check if PIN management is enabled for this school - this is the ONLY gate
    // that should enable subject restrictions. A stored teacher ID alone is NOT
    // sufficient - the school must explicitly have feature_pin_management=true.
    const pinManagementFeatureEnabled = schoolRes.data?.feature_pin_management === true;

    // Resolve the teacher id from any known login storage format.
    const storedTeacherId = getStoredTeacherId();
    // A teacher is PIN-authenticated only if: they have a stored ID, the school has
    // PIN management enabled, AND they are not in admin bypass mode.
    const isPinAuthenticated = !!storedTeacherId && pinManagementFeatureEnabled && !isAdminBypass;

    // PIN management restrictions apply ONLY when the school has the feature enabled
    // AND a teacher is PIN-authenticated. Non-PIN schools always see all subjects.
    const pinManagementEnabled_ = pinManagementFeatureEnabled && isPinAuthenticated;
    setPinManagementEnabled(pinManagementEnabled_);

    // If PIN management should be enforced, fetch assigned subjects
    if (pinManagementEnabled_) {
      // Admin bypass: show all subjects
      if (isAdminBypass) {
        setIsClassTeacher(true);
        setAssignedSubjectIds(new Set());
      } else {
        // PIN teacher: fetch their specific subject assignments
        if (storedTeacherId) {
          const { data: assignments } = await supabase
            .from('teacher_assignments')
            .select('subject_id, class_id')
            .eq('user_id', storedTeacherId)
            .eq('class_id', currentClass.id);
          
          // A teacher is a "class teacher" for this class ONLY if they have an
          // assignment row with a NULL subject_id (whole-class assignment).
          const isClassTeacherAssignment = assignments?.some(a => !a.subject_id) || false;
          setIsClassTeacher(isClassTeacherAssignment);
          
          // Restrict editing strictly to assigned subjects for this class.
          const assignedIds = new Set(assignments?.map(a => a.subject_id).filter(Boolean) || []);
          setAssignedSubjectIds(assignedIds);
        } else {
          setIsClassTeacher(false);
          setAssignedSubjectIds(new Set());
        }
      }
    } else {
      // Non-PIN school or admin: full access - treat as class teacher with no restrictions
      setIsClassTeacher(true);
      setAssignedSubjectIds(new Set());
    }

    // Filter to only show sessions with exam_type_id (actual exam sessions)
    let fetchedSessions = (sessionsRes.data || []).filter(s => s.exam_type_id !== null);
    
    // Auto-lock expired sessions on initial load
    if (fetchedSessions.length > 0) {
      await autoLockExpiredSessions(currentClass.id, fetchedSessions, (updatedSessions) => {
        fetchedSessions = updatedSessions;
      });
    }

    // Only show exam types available to this class. An empty/null allowed_class_ids
    // means the exam type is available to ALL classes.
    const visibleExamTypes = (examTypesRes.data || []).filter((et: any) => {
      const allowed = et.allowed_class_ids
      if (!allowed || !Array.isArray(allowed) || allowed.length === 0) return true
      return allowed.includes(currentClass.id)
    });
    setExamTypes(visibleExamTypes);
    setSessions(fetchedSessions);
    setSubjects(subjectsRes.data || []);
    setClassRoster((learnersRes.data || []) as RosterRow[]);
    setLearners(activeOnly((learnersRes.data || []) as RosterRow[]) as any);
    setIsLoading(false);

    // Detect if this is Kimwangarc and lower grades (PP1, PP2, 1-6)
    // For these classes, show points entry instead of marks
    const isKimwangarc = currentSchool?.code?.toLowerCase() === 'kimwangarc';
    const lowerGradePatterns = /^(PP1|PP2|Grade\s*1|Grade\s*2|Grade\s*3|Grade\s*4|Grade\s*5|Grade\s*6)$/i;
    const isLowerGrade = lowerGradePatterns.test(currentClass?.name || '');
    setIsLowerGradePointsEntry(isKimwangarc && isLowerGrade);
  }, [currentClass, currentSchool]);

  useEffect(() => {
    fetchInitialData();
  }, [fetchInitialData]);

  // Periodic check for expired deadlines (every 10 seconds)
  useEffect(() => {
    const checkDeadlines = async () => {
      if (sessions.length > 0) {
        await autoLockExpiredSessions(currentClass?.id, sessions, setSessions);
      }
    };

    const interval = setInterval(checkDeadlines, 10000);
    return () => clearInterval(interval);
  }, [sessions, currentClass?.id]);

  // Keep a ref of the latest marks so autosave timers avoid stale closures
  useEffect(() => {
    marksRef.current = marks;
  }, [marks]);

  // Reset the "saved" indicator back to idle after a short delay
  useEffect(() => {
    if (saveStatus === "saved") {
      const t = setTimeout(() => setSaveStatus("idle"), 2500);
      return () => clearTimeout(t);
    }
  }, [saveStatus]);

  // Clear any pending autosave timer when leaving the page
  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, []);

  useEffect(() => {
    async function fetchMarks() {
      setInvalidInputs({});
      setRawInputs({});
      setPaperTotals({});
      if (!selectedSessionId || !currentClass) {
        savedMarksRef.current = {};
        setMarks({});
        return;
      }

      const supabase = createClient();
      
      // Fetch marks
      const marksRes = await cachedFetch(
        `marks:${selectedSessionId}`,
        () => supabase.from("marks").select("id, session_id, learner_id, subject_id, score").eq("session_id", selectedSessionId).then(r => r.data ?? []),
        TTL.MARKS
      );

      const marksMap: Record<string, Record<string, number | null>> = {};
      (marksRes || []).forEach((mark: Mark) => {
        if (!marksMap[mark.learner_id]) {
          marksMap[mark.learner_id] = {};
        }
        marksMap[mark.learner_id][mark.subject_id] = mark.score;
      });

      savedMarksRef.current = marksMap;
      setMarks(marksMap);
      // The learners who belong to this exam: after a promotion, an old
      // exam still lists the learners who sat it, not the new intake.
      const examSession = sessionsRef.current.find((s) => s.id === selectedSessionId);
      setLearners((await rosterForSession(supabase, classRoster, (marksRes || []) as { learner_id: string }[], examSession?.year)) as any);
      setHasChanges(false);
      pendingMarksRef.current.clear();
      setSaveStatus("idle");
    }

    fetchMarks();
  }, [selectedSessionId, currentClass, currentSchool, classRoster]);

  useEffect(() => {
    async function fetchOverrides() {
      if (!selectedSessionId) {
        setSubjectDeadlineOverrides({});
        return;
      }
      const supabase = createClient();
      const { data, error } = await supabase
        .from("teacher_deadline_overrides")
        .select("subject_id, deadline_datetime")
        .eq("session_id", selectedSessionId);
      if (error) {
        console.error("[marks] Failed to load per-teacher deadline overrides:", error.message);
      }
      const map: Record<string, string> = {};
      (data || []).forEach((o: any) => { map[o.subject_id] = o.deadline_datetime; });
      setSubjectDeadlineOverrides(map);
    }
    fetchOverrides();
  }, [selectedSessionId]);

  const handleCreateSession = async () => {
    if (!currentClass || !currentSchool || !newSession.exam_type_id || !newSession.term || !newSession.year) return;

    const result = await createExamSession(
      currentClass.id,
      newSession.exam_type_id,
      newSession.term,
      parseInt(newSession.year)
    );
    if (!result.success || !result.session) {
      alert("Error creating session: " + (result.error || "This session already exists!"));
      return;
    }
    const data = result.session as SessionWithExamType;

    setSessions([data, ...sessions]);
    setSelectedSessionId(data.id);
    setIsCreateSessionOpen(false);
    setSelectedYear(data.year.toString());
    setSelectedTerm("");
    setNewSession({ exam_type_id: "", term: "", year: examYears[0].toString() });
  };

  const markMin = isLowerGradePointsEntry ? 1 : 0;
  const markMax = isLowerGradePointsEntry ? 4 : 100;
  const invalidCount = Object.keys(invalidInputs).length;

  const handleMarkChange = (learnerId: string, subjectId: string, value: string, total = paperTotals[subjectId] ?? 100) => {
    const key = `${learnerId}__${subjectId}`;
    const parsed = total === 100 ? parseMarkInput(value, markMin, markMax) : parseRawMark(value, total);
    setRawInputs((prev) => ({ ...prev, [key]: value }));

    if (parsed.kind === "invalid") {
      // Show what was typed in red and keep the saved mark. This also drops a
      // queued save of the digits typed so far (the 85 in "850").
      setInvalidInputs((prev) => ({ ...prev, [key]: value }));
      pendingMarksRef.current.delete(key);
      setMarks((prev) => ({
        ...prev,
        [learnerId]: {
          ...prev[learnerId],
          [subjectId]: savedMarksRef.current[learnerId]?.[subjectId] ?? null,
        },
      }));
      return;
    }

    setInvalidInputs((prev) => {
      if (!(key in prev)) return prev;
      const { [key]: _fixed, ...rest } = prev;
      return rest;
    });
    const numValue = parsed.kind === "empty" ? null : parsed.value;

    setMarks((prev) => ({
      ...prev,
      [learnerId]: {
        ...prev[learnerId],
        [subjectId]: numValue,
      },
    }));
    setHasChanges(true);

    // Track only the cell that changed so autosave writes the minimum to the DB
    pendingMarksRef.current.set(key, { learnerId, subjectId });

    // Debounced autosave: waits 1.5s after the last keystroke, then writes
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      autoSaveMarks();
    }, 1500);
  };

  // The teacher says what a subject's paper is out of.
  const changePaperTotal = (subjectId: string, total: number) => {
    const before = paperTotals[subjectId] ?? 100;
    if (total === before) return;
    const typed = Object.entries(rawInputs).filter(([key, value]) => key.endsWith(`__${subjectId}`) && value.trim() !== "");
    const name = subjects.find((s) => s.id === subjectId)?.name;
    const convert = typed.length > 0 && confirm(
      `You have already typed ${typed.length === 1 ? "1 mark" : `${typed.length} marks`} for ${name}, out of ${before}.\n\nOK: they are really out of ${total}, work them out again.\nCancel: leave them as they are. The new total is for the marks you type next.`
    );
    setPaperTotals((prev) => ({ ...prev, [subjectId]: total }));
    if (convert) {
      for (const [key, value] of typed) handleMarkChange(key.split("__")[0], subjectId, value, total);
    } else {
      // They are finished: show them as the percentages they were saved as.
      setRawInputs((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !key.endsWith(`__${subjectId}`))));
      setInvalidInputs((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !key.endsWith(`__${subjectId}`))));
    }
  };

  // Upsert ONLY the supplied changed cells (keeps Supabase Disk I/O low)
  const persistMarks = useCallback(
    async (entries: Array<{ learnerId: string; subjectId: string }>) => {
      if (!selectedSessionId || entries.length === 0) return true;
      const session = sessions.find((s) => s.id === selectedSessionId);
      if (!session) return false;

      const currentMarks = marksRef.current;
      
      // CRITICAL SECURITY: Filter entries to only those the teacher is authorized to edit
      const authorizedEntries = entries.filter(({ subjectId }) => {
        // Admin bypass: can edit all subjects
        if (isAdminBypass) return true;
        
        // PIN management enabled: check subject authorization
        if (pinManagementEnabled) {
          // Class teacher (no subject restriction) can edit all
          if (isClassTeacher) return true;
          
          // Subject teacher: only edit assigned subjects
          const isAssigned = assignedSubjectIds.has(subjectId);
          if (!isAssigned) {
            console.warn('[v0] SECURITY: Teacher attempted to edit unauthorized subject', subjectId);
          }
          return isAssigned;
        }
        
        // If PIN management not enabled, allow all (legacy mode)
        return true;
      });
      
      // If all entries were filtered out (unauthorized), return error
      if (authorizedEntries.length === 0 && entries.length > 0) {
        console.error('[v0] SECURITY: All mark entries were blocked due to authorization failure');
        return false;
      }

      // A cleared box is sent as null, which removes the saved mark
      const changes = authorizedEntries.map(({ learnerId, subjectId }) => ({
        learnerId,
        subjectId,
        score: currentMarks[learnerId]?.[subjectId] ?? null,
      }));

      const result = await saveMarks(selectedSessionId, changes);

      if (!result.success) {
        console.error("[marks] Error saving marks:", result.error);
        setSaveError(result.error || "Could not save marks");
        return false;
      }
      setSaveError(null);
      for (const { learnerId, subjectId, score } of changes) {
        savedMarksRef.current = {
          ...savedMarksRef.current,
          [learnerId]: { ...savedMarksRef.current[learnerId], [subjectId]: score },
        };
      }
      // Bust the marks cache for this session so the marklist sees fresh data
      cacheInvalidate(`marks:${selectedSessionId}`)
      return true;
    },
    [selectedSessionId, sessions, isAdminBypass, pinManagementEnabled, isClassTeacher, assignedSubjectIds]
  );

  // Autosave the queued changes (triggered by the debounce timer)
  const autoSaveMarks = useCallback(async () => {
    const session = sessions.find((s) => s.id === selectedSessionId);
    const hasLiveOverride = Object.values(subjectDeadlineOverridesRef.current).some((d) => new Date(d) >= new Date());
    if (!session || (!isExamEditable(session).editable && !hasLiveOverride)) return;

    const entries = Array.from(pendingMarksRef.current.values());
    if (entries.length === 0) return;

    // Clear the queue immediately so new edits during the save are not lost
    pendingMarksRef.current.clear();
    setSaveStatus("saving");

    const ok = await persistMarks(entries);
    if (ok) {
      setSaveStatus("saved");
      setHasChanges(false);
    } else {
      setSaveStatus("error");
      // Re-queue failed cells so the next edit/save retries them
      entries.forEach((e) =>
        pendingMarksRef.current.set(`${e.learnerId}__${e.subjectId}`, e)
      );
    }
  }, [selectedSessionId, sessions, persistMarks]);

  // Manual save (bottom button): flush pending changes + write one audit log entry
  const handleSaveMarks = async () => {
    if (!selectedSessionId || !currentClass) return;

    const selectedSession = sessions.find((s) => s.id === selectedSessionId);
    if (!selectedSession) return;

    const { editable, reason } = isExamEditable(selectedSession);
    const hasLiveOverride = Object.values(subjectDeadlineOverridesRef.current).some((d) => new Date(d) >= new Date());
    if (!editable && !hasLiveOverride) {
      alert(`Cannot save marks: ${reason}`);
      return;
    }

    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

    setIsSaving(true);
    setSaveStatus("saving");

    const entries = Array.from(pendingMarksRef.current.values());
    pendingMarksRef.current.clear();

    const ok = await persistMarks(entries);
    if (!ok) {
      setSaveStatus("error");
      entries.forEach((e) =>
        pendingMarksRef.current.set(`${e.learnerId}__${e.subjectId}`, e)
      );
      setIsSaving(false);
      return;
    }

    // Audit log only on manual save to avoid flooding activity_logs (extra I/O).
    // Written on the server with the teacher's name (never their PIN).
    await logMarksSubmitted(selectedSessionId);

    setIsSaving(false);
    setSaveStatus("saved");
    setHasChanges(false);
  };

  const selectedSession = sessions.find((s) => s.id === selectedSessionId);
  const editStatus = selectedSession ? isExamEditable(selectedSession) : { editable: true, reason: "" };
  // Granting a per-subject override is a deliberate, subject-specific admin
  // decision - it must bypass ANY lock on the session (an automatic deadline
  // lock, a manual "Lock Exam" click, whatever locked_by says), not just the
  // automatic one. This used to only bypass a lock whose locked_by was
  // exactly "System - Deadline", so the far more common case of an admin
  // manually locking the exam (locked_by = "Admin") silently defeated every
  // override that had been granted - the extension appeared to do nothing.
  const hasActiveOverride = Object.values(subjectDeadlineOverrides).some((d) => new Date(d) >= new Date());
  const anyEditable = editStatus.editable || hasActiveOverride;

  // A per-subject deadline override (set by the admin for this one teacher)
  // takes precedence over the class's own deadline and any lock.
  const canEditSubject = (subjectId: string) => {
    const override = subjectDeadlineOverrides[subjectId];
    const open = override ? new Date(override) >= new Date() : editStatus.editable;
    return open && (!pinManagementEnabled || isClassTeacher || assignedSubjectIds.has(subjectId));
  };

  // Get session status badge
  const getSessionStatus = (session: SessionWithExamType) => {
    if (session.is_locked) {
      return <Badge variant="destructive" className="ml-2"><Lock className="w-3 h-3 mr-1" />Locked</Badge>;
    }
    if (session.deadline_datetime && new Date(session.deadline_datetime) < new Date()) {
      return <Badge variant="secondary" className="ml-2"><Clock className="w-3 h-3 mr-1" />Past Deadline</Badge>;
    }
    if (session.deadline_datetime) {
      return <Badge variant="outline" className="ml-2"><Clock className="w-3 h-3 mr-1" />Due: {new Date(session.deadline_datetime).toLocaleDateString()}</Badge>;
    }
    return <Badge variant="default" className="ml-2 bg-primary"><Unlock className="w-3 h-3 mr-1" />Open</Badge>;
  };

  // Filter learners by search while preserving each learner's original roster
  // position (idx), so row numbers stay stable instead of renumbering to the
  // filtered list's position.
  const filteredLearners = learners
    .map((learner, idx) => ({ learner, idx }))
    .filter(({ learner }) =>
      matchesGender(learner.gender, genderChoice) && learner.name.toLowerCase().includes(learnerSearch.trim().toLowerCase())
    );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Marks Entry</h1>
          <p className="text-muted-foreground">
            Record exam marks for {currentClass?.name}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {selectedSession && anyEditable && (
            <AutosaveStatus status={saveStatus} error={saveError} />
          )}
        </div>
      </div>

      {/* Deadline Timer Notification */}
      {selectedSession && selectedSession.deadline_datetime && (
        <DeadlineTimer deadline={new Date(selectedSession.deadline_datetime)} sessionName={selectedSession.exam_types?.name || 'Exam'} />
      )}

      {/* Session Selection */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium">Select Exam Session</CardTitle>
        </CardHeader>
        <CardContent>
          {sessions.length === 0 ? (
            <div className="text-center py-6 space-y-4">
              <div className="text-muted-foreground">
                <ClipboardList className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p className="font-medium">No exam sessions yet</p>
                <p className="text-sm">Create a new exam session to start entering marks</p>
              </div>
              <Button onClick={() => setIsCreateSessionOpen(true)}>
                <Plus className="w-4 h-4 mr-2" />
                Create Exam Session
              </Button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-4">
              {/* Year Filter */}
              {yearOptions(sessions, selectedYear).length > 1 && (
                <div className="w-full sm:w-32">
                  <Select value={selectedYear} onValueChange={(value) => {
                    setSelectedYear(value);
                    setSelectedTerm("");
                    setSelectedSessionId("");
                  }}>
                    <SelectTrigger>
                      <SelectValue placeholder="Filter by year" />
                    </SelectTrigger>
                    <SelectContent>
                      {yearOptions(sessions, selectedYear)
                        .map((year) => (
                          <SelectItem key={year} value={year.toString()}>
                            {year}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {/* Term Filter */}
              {Array.from(new Set(sessions.filter(s => s.year.toString() === selectedYear).map(s => s.term))).length > 1 && (
                <div className="w-full sm:w-32">
                  <Select value={selectedTerm} onValueChange={(value) => {
                    setSelectedTerm(value);
                    setSelectedSessionId("");
                  }}>
                    <SelectTrigger>
                      <SelectValue placeholder="Filter by term" />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from(new Set(sessions.filter(s => s.year.toString() === selectedYear).map(s => s.term)))
                        .map((term) => (
                          <SelectItem key={term} value={term}>
                            {term}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="flex-1">
                <Select value={selectedSessionId} onValueChange={setSelectedSessionId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose an exam session" />
                  </SelectTrigger>
                  <SelectContent>
                    {sessions
                      .filter(session => 
                        session.year.toString() === selectedYear &&
                        (!selectedTerm || session.term === selectedTerm)
                      )
                      .map((session) => (
                        <SelectItem key={session.id} value={session.id}>
                          <span className="flex items-center">
                            {session.exam_types?.name} - {session.term} {session.year}
                            {session.is_locked && <Lock className="w-3 h-3 ml-2 text-destructive" />}
                          </span>
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <Button variant="outline" onClick={() => setIsCreateSessionOpen(true)}>
                <Plus className="w-4 h-4 mr-2" />
                New Session
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Lock/Deadline Warning */}
      {selectedSession && !anyEditable && (
        <Card className="border-destructive bg-destructive/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <Lock className="w-5 h-5 text-destructive" />
              <div>
                <p className="font-medium text-destructive">Marks Entry Closed</p>
                <p className="text-sm text-muted-foreground">
                  {editStatus.reason}
                  {selectedSession.deadline_datetime && (
                    <span className="block mt-1">
                      Deadline: {new Date(selectedSession.deadline_datetime).toLocaleString()}
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground mt-2">Contact the headteacher if you need an extension.</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* The class deadline/lock has closed the exam overall, but at least one subject
          still has an active per-teacher override, so entry for that subject remains open. */}
      {selectedSession && !editStatus.editable && anyEditable && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <Clock className="w-5 h-5 text-amber-600" />
              <div>
                <p className="font-medium text-amber-900">Marks entry closed for most subjects</p>
                <p className="text-sm text-amber-800">
                  The class deadline has passed, but a subject you teach has an extended deadline set by the admin. You can still enter marks for that subject below.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Deadline Warning (Approaching) */}
      {selectedSession && editStatus.editable && editStatus.reason.includes("⚠️") && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <Clock className="w-5 h-5 text-amber-600" />
              <div>
                <p className="font-medium text-amber-900">Deadline Approaching</p>
                <p className="text-sm text-amber-800">{editStatus.reason}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Marks Table */}
      {selectedSession && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="flex-1">
                <CardTitle className="text-base font-medium flex items-center gap-2">
                  <ClipboardList className="w-4 h-4" />
                  {selectedSession.exam_types?.name} - {selectedSession.term}{" "}
                  {selectedSession.year}
                </CardTitle>
                {isLowerGradePointsEntry && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Enter performance points (1-4): 4=EE, 3=ME, 2=AE, 1=BE
                  </p>
                )}
              </div>
              {getSessionStatus(selectedSession)}
            </div>
            {learners.length > 0 && (
              <div className="mt-3 space-y-3">
                <GenderFilter learners={learners} value={genderChoice} onChange={setGenderChoice} />
                <Input
                  type="text"
                  placeholder="Search learner by name..."
                  value={learnerSearch}
                  onChange={(e) => setLearnerSearch(e.target.value)}
                  className="max-w-xs"
                />
              </div>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {subjects.length === 0 ? (
              <div className="p-8 text-center">
                <AlertCircle className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
                <p className="text-muted-foreground">
                  No subjects configured. Please add subjects first.
                </p>
              </div>
            ) : learners.length === 0 ? (
              <div className="p-8 text-center">
                <AlertCircle className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
                <p className="text-muted-foreground">
                  No learners in this class. Please add learners first.
                </p>
              </div>
            ) : filteredLearners.length === 0 ? (
              <div className="p-8 text-center">
                <AlertCircle className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
                <p className="text-muted-foreground">
                  {genderChoice === "all" ? "No learners" : genderChoice === "F" ? "No girls" : "No boys"}
                  {learnerSearch.trim() ? <> match &quot;{learnerSearch}&quot;.</> : " in this class."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12 sticky left-0 bg-card">#</TableHead>
                      <TableHead className="min-w-[180px] sticky left-12 bg-card">
                        Learner Name
                      </TableHead>
                      {subjects.map((subject) => {
                        const isAssigned = assignedSubjectIds.has(subject.id);
                        // If PIN management is enabled: only show assigned subjects (or all if class teacher)
                        // If PIN management is disabled: show all subjects
                        let showColumn = true;
                        let columnOpacity = 'opacity-100';
                        
                        if (pinManagementEnabled) {
                          showColumn = isClassTeacher || isAssigned;
                          columnOpacity = (isClassTeacher || isAssigned) ? 'opacity-100' : 'opacity-40';
                        }
                        
                        return showColumn ? (
                          <TableHead
                            key={subject.id}
                            className={`min-w-[100px] text-center ${columnOpacity}`}
                            title={!isAssigned && pinManagementEnabled ? 'Not assigned to you' : ''}
                          >
                            {subject.name}
                            {!isLowerGradePointsEntry && (
                              <PaperTotalInput
                                subject={subject.name}
                                total={paperTotals[subject.id] ?? 100}
                                disabled={!canEditSubject(subject.id)}
                                onChange={(total) => changePaperTotal(subject.id, total)}
                              />
                            )}
                          </TableHead>
                        ) : null;
                      })}
                      <TableHead className="min-w-[80px] text-center">Total</TableHead>
                      <TableHead className="min-w-[80px] text-center">Avg</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredLearners.map(({ learner, idx }) => {
                      const learnerMarks = marks[learner.id] || {};
                      const totalMarks = Object.values(learnerMarks).reduce(
                        (sum, m) => sum + (m || 0),
                        0
                      );
                      const subjectsWithMarks = Object.values(learnerMarks).filter(
                        (m) => m !== null && m !== undefined
                      ).length;
                      const average =
                        subjectsWithMarks > 0
                          ? (totalMarks / subjectsWithMarks).toFixed(1)
                          : "-";

                      return (
                        <TableRow key={learner.id}>
                          <TableCell className="sticky left-0 bg-card text-muted-foreground">
                            {idx + 1}
                          </TableCell>
                          <TableCell className="sticky left-12 bg-card font-medium">
                            {learner.name}
                          </TableCell>
                          {subjects.map((subject) => {
                            const isAssigned = assignedSubjectIds.has(subject.id);
                            // For ShuleTech: only show cells for assigned subjects
                            // If PIN management is disabled: show all cells
                            let showCell = true;

                            // A per-subject deadline override (set by the admin for this
                            // one teacher) takes precedence over the class's own deadline
                            // AND over any lock on the session - see anyEditable above.
                            const overrideDeadline = subjectDeadlineOverrides[subject.id];
                            const canEdit = canEditSubject(subject.id);

                            if (pinManagementEnabled) showCell = isClassTeacher || isAssigned;

                            const cellKey = `${learner.id}__${subject.id}`;
                            const invalid = invalidInputs[cellKey] !== undefined;
                            const total = paperTotals[subject.id] ?? 100;
                            const saved = learnerMarks[subject.id] ?? null;
                            // Out of another total, the box holds the raw mark and the
                            // percentage goes under it.
                            const shown = invalidInputs[cellKey] ?? (total === 100 ? saved : rawInputs[cellKey]) ?? "";

                            return showCell ? (
                              <TableCell key={subject.id} className="p-1 opacity-100">
                                <Input
                                  type="number"
                                  min={markMin}
                                  max={total === 100 ? markMax : total}
                                  step={total === 100 ? undefined : "any"}
                                  aria-label={`${learner.name}, ${subject.name}${total === 100 ? "" : `, out of ${total}`}`}
                                  className={`w-full text-center h-9 ${invalid ? "border-red-500 text-red-600 ring-1 ring-red-500" : ""}`}
                                  aria-invalid={invalid}
                                  value={shown}
                                  onChange={(e) => {
                                    // Half-typed text such as "8e" reads as empty; it must not clear a mark
                                    if (e.target.validity.badInput) return;
                                    handleMarkChange(learner.id, subject.id, e.target.value);
                                  }}
                                  placeholder={isLowerGradePointsEntry ? "1-4" : "-"}
                                  disabled={!canEdit}
                                  title={!isAssigned && pinManagementEnabled ? 'Not assigned to you' : overrideDeadline ? `Your deadline for this subject: ${new Date(overrideDeadline).toLocaleString()}` : editStatus.editable ? 'Exam closed - cannot edit' : isLowerGradePointsEntry ? 'Enter performance points (1-4)' : ''}
                                />
                                {total !== 100 && (
                                  <p className="mt-0.5 text-center text-xs text-muted-foreground">{saved === null ? "-" : `${saved}%`}</p>
                                )}
                              </TableCell>
                            ) : null;
                          })}
                          <TableCell className="text-center font-medium">
                            {subjectsWithMarks > 0 ? totalMarks : "-"}
                          </TableCell>
                          <TableCell className="text-center font-medium">
                            {average}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {invalidCount > 0 && (
        <Alert variant="destructive" role="alert">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>{invalidCount === 1 ? "1 mark was not saved" : `${invalidCount} marks were not saved`}</AlertTitle>
          <AlertDescription>
            Marks must be from {markMin} to {Object.values(paperTotals).some((t) => t !== 100) ? "the total the paper is out of" : markMax}. Correct the boxes shown in red.
          </AlertDescription>
        </Alert>
      )}

      {/* Sticky bottom save bar - always reachable while scrolling through marks */}
      {selectedSession && anyEditable && subjects.length > 0 && learners.length > 0 && (
        <div className="sticky bottom-0 z-10 -mx-4 border-t border-border bg-card/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
          <div className="flex items-center justify-between gap-4">
            <AutosaveStatus status={saveStatus} error={saveError} />
            <Button onClick={handleSaveMarks} disabled={isSaving} size="lg">
              <Save className="w-4 h-4 mr-2" />
              {isSaving ? "Saving..." : "Save Marks"}
            </Button>
          </div>
        </div>
      )}

      {!selectedSession && !isLoading && (
        <Card>
          <CardContent className="p-8 text-center">
            <ClipboardList className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium text-foreground mb-2">
              No Session Selected
            </h3>
            <p className="text-muted-foreground mb-4">
              Select an exam session above or create a new one to start entering marks.
            </p>
            <Button onClick={() => setIsCreateSessionOpen(true)}>
              <Plus className="w-4 h-4 mr-2" />
              Create New Session
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Create Session Dialog */}
      <Dialog open={isCreateSessionOpen} onOpenChange={setIsCreateSessionOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create New Exam Session</DialogTitle>
            <DialogDescription>
              Set up a new exam session for marks entry
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Exam Type *</Label>
              <Select
                value={newSession.exam_type_id}
                onValueChange={(v) =>
                  setNewSession({ ...newSession, exam_type_id: v })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select exam type" />
                </SelectTrigger>
                <SelectContent>
                  {examTypes.map((et) => (
                    <SelectItem key={et.id} value={et.id}>
                      {et.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Term *</Label>
                <Select
                  value={newSession.term}
                  onValueChange={(v) => setNewSession({ ...newSession, term: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select term" />
                  </SelectTrigger>
                  <SelectContent>
                    {TERMS.map((term) => (
                      <SelectItem key={term} value={term}>
                        {term}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Year *</Label>
                <Select
                  value={newSession.year}
                  onValueChange={(v) => setNewSession({ ...newSession, year: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select year" />
                  </SelectTrigger>
                  <SelectContent>
                    {examYears.map((year) => (
                      <SelectItem key={year} value={year.toString()}>
                        {year}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsCreateSessionOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleCreateSession}
              disabled={!newSession.exam_type_id || !newSession.term || !newSession.year}
            >
              Create Session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Deadline Timer Component
function DeadlineTimer({ deadline, sessionName }: { deadline: Date; sessionName: string }) {
  const [timeLeft, setTimeLeft] = useState('')
  const [isOverdue, setIsOverdue] = useState(false)

  useEffect(() => {
    const updateTimer = () => {
      const now = new Date()
      const diff = deadline.getTime() - now.getTime()

      if (diff <= 0) {
        setIsOverdue(true)
        setTimeLeft('OVERDUE')
        return
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24))
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24)
      const minutes = Math.floor((diff / 1000 / 60) % 60)
      const seconds = Math.floor((diff / 1000) % 60)

      setIsOverdue(false)
      setTimeLeft(`${days}d ${hours}h ${minutes}m ${seconds}s`)
    }

    updateTimer()
    const interval = setInterval(updateTimer, 1000)
    return () => clearInterval(interval)
  }, [deadline])

  return (
    <Alert className={isOverdue ? 'border-red-500 bg-red-50' : 'border-orange-500 bg-orange-50'}>
      <Clock className={`w-4 h-4 ${isOverdue ? 'text-red-600' : 'text-orange-600'}`} />
      <AlertTitle className={isOverdue ? 'text-red-800' : 'text-orange-800'}>
        Marks Entry Deadline {isOverdue ? 'OVERDUE' : 'Countdown'}
      </AlertTitle>
      <AlertDescription className={isOverdue ? 'text-red-700' : 'text-orange-700'}>
        <div className="space-y-1">
          <div className="font-bold text-lg">{timeLeft}</div>
          <div className="text-sm">{sessionName} deadline: {deadline.toLocaleString()}</div>
        </div>
      </AlertDescription>
    </Alert>
  )
}

// Autosave Status Indicator Component
function AutosaveStatus({ status, error }: { status: "idle" | "saving" | "saved" | "error"; error?: string | null }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {status === "idle" && (
        <span className="text-muted-foreground">Ready to save</span>
      )}
      {status === "saving" && (
        <>
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          <span className="text-blue-600">Autosaving...</span>
        </>
      )}
      {status === "saved" && (
        <>
          <Check className="w-4 h-4 text-green-600" />
          <span className="text-green-600">Marks saved</span>
        </>
      )}
      {status === "error" && (
        <>
          <AlertCircle className="w-4 h-4 text-red-600" />
          <span className="text-red-600">{error ? `Save failed: ${error}` : "Save failed"}</span>
        </>
      )}
    </div>
  )
}

/** "Out of" box under a subject name. Takes effect on leaving the box, so a
 * half-typed total (the 5 in "50") is never used. */
function PaperTotalInput({ subject, total, disabled, onChange }: { subject: string; total: number; disabled: boolean; onChange: (total: number) => void }) {
  const [text, setText] = useState(String(total));
  useEffect(() => setText(String(total)), [total]);
  const finish = () => {
    const next = parsePaperTotal(text);
    if (next === null) setText(String(total));
    else onChange(next);
  };
  return (
    <label className="mt-1 flex items-center justify-center gap-1 pb-1 text-xs font-normal text-muted-foreground">
      Out of
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_PAPER_TOTAL}
        value={text}
        disabled={disabled}
        aria-label={`${subject} paper is out of`}
        onChange={(e) => setText(e.target.value)}
        onBlur={finish}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        className={`h-7 w-14 rounded border bg-background text-center text-sm ${total === 100 ? "border-border" : "border-primary font-semibold text-primary"}`}
      />
    </label>
  );
}
