'use server'

import { createClient } from '@/lib/supabase/server'
import { getIdentity, isUuid, logActivity, superAdminActor } from '@/lib/server/access'
import { loadClassPromotions } from '@/lib/server/promotions'
import { alreadyPlaced, promotionYear } from '@/lib/school-year'
import type { ClassPromotion } from '@/lib/promotion'

// End-of-year promotion (admin portal > Promotions). School admin or super
// admin only. The move itself runs in the database function
// promote_learners (migration 028): all learners move or none do, and every
// move is recorded so the whole run can be undone.

async function adminActor(schoolId: string): Promise<string | null> {
  if (!isUuid(schoolId)) return null
  const id = await getIdentity()
  if (id.adminSchoolId === schoolId) return 'School admin'
  if (id.superAdmin) return superAdminActor(id)
  return null
}

export interface PromotionBatch {
  id: string
  academic_year: number
  kind: string
  created_at: string
  created_by: string | null
  moved_count: number
  completed_count: number
  undone_at: string | null
}

export async function getPromotionData(schoolId: string): Promise<
  { ok: true; year: number; alreadyPlaced: number; classes: ClassPromotion[]; batches: PromotionBatch[] } | { ok: false; error: string }
> {
  if (!(await adminActor(schoolId))) return { ok: false, error: 'Please log in as the school admin again.' }
  const supabase = await createClient()
  const year = promotionYear()
  let state: Awaited<ReturnType<typeof loadClassPromotions>>
  try {
    state = await loadClassPromotions(supabase, schoolId, year)
  } catch (err) {
    console.error('[getPromotionData]', err)
    return { ok: false, error: 'Could not load the classes. Please try again.' }
  }

  const { data: batches, error: bErr } = await supabase
    .from('promotion_batches')
    .select('id, academic_year, kind, created_at, created_by, moved_count, completed_count, undone_at')
    .eq('school_id', schoolId)
    .eq('kind', 'promotion')
    .order('created_at', { ascending: false })
    // One run per class is normal, so a school can have many.
    .limit(60)
  if (bErr) return { ok: false, error: 'Could not load the earlier promotions. Please try again.' }

  return { ok: true, year, alreadyPlaced: state.placed, classes: state.classes, batches: (batches || []) as PromotionBatch[] }
}

export interface PromotionMove {
  learnerId: string
  toClassId: string | null
  toStatus: 'active' | 'completed'
}

export async function runPromotion(
  schoolId: string,
  academicYear: number,
  moves: PromotionMove[],
): Promise<{ success: boolean; error?: string; moved?: number; completed?: number }> {
  const actor = await adminActor(schoolId)
  if (!actor) return { success: false, error: 'Please log in as the school admin again.' }
  const closingYear = promotionYear()
  if (academicYear !== closingYear) {
    return { success: false, error: `Learners can only be promoted at the end of ${closingYear} now. Refresh the page and try again.` }
  }
  if (!Array.isArray(moves) || moves.length === 0) return { success: false, error: 'No learners selected to move' }
  if (moves.length > 5000) return { success: false, error: 'Too many learners in one run' }
  for (const m of moves) {
    if (!m || !isUuid(m.learnerId)) return { success: false, error: 'Invalid learner' }
    if (m.toStatus === 'active' ? !isUuid(m.toClassId) : m.toStatus !== 'completed') return { success: false, error: 'Invalid destination' }
  }

  // Never move a learner up twice for the same year.
  const supabase = await createClient()
  for (let i = 0; i < moves.length; i += 150) {
    const { data: rows, error: checkError } = await supabase
      .from('learners')
      .select('id, class_since_year')
      .in('id', moves.slice(i, i + 150).map((m) => m.learnerId))
    if (checkError) return { success: false, error: 'Could not check the learners. Nothing was changed.' }
    if ((rows || []).some((l) => alreadyPlaced(l, academicYear))) {
      return { success: false, error: `Nothing was changed: some of these learners are already in their ${academicYear + 1} class. Refresh the page.` }
    }
  }

  const { data, error } = await supabase.rpc('promote_learners', {
    p_school_id: schoolId,
    p_academic_year: academicYear,
    p_moves: moves.map((m) => ({ learner_id: m.learnerId, to_class_id: m.toStatus === 'active' ? m.toClassId : null, to_status: m.toStatus })),
    p_actor: actor,
    p_kind: 'promotion',
  })
  if (error) {
    console.error('[runPromotion]', error.message)
    // Database messages here are our own validation texts (see migration 028).
    return { success: false, error: `Nothing was changed: ${error.message}` }
  }
  const r = data as { moved: number; completed: number }
  await logActivity({ schoolId, action: 'promotion_run', details: `End of ${academicYear} promotion: ${r.moved} moved up, ${r.completed} completed`, actor })
  return { success: true, moved: r.moved, completed: r.completed }
}

export async function undoPromotion(schoolId: string, batchId: string): Promise<{ success: boolean; error?: string; restored?: number; skipped?: number }> {
  const actor = await adminActor(schoolId)
  if (!actor) return { success: false, error: 'Please log in as the school admin again.' }
  if (!isUuid(batchId)) return { success: false, error: 'Promotion not found' }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('undo_promotion_batch', { p_school_id: schoolId, p_batch_id: batchId, p_actor: actor })
  if (error) return { success: false, error: error.message }
  const r = data as { restored: number; skipped: number }
  await logActivity({ schoolId, action: 'promotion_undone', details: `Undid promotion: ${r.restored} learners restored, ${r.skipped} skipped (changed since)`, actor })
  return { success: true, restored: r.restored, skipped: r.skipped }
}
