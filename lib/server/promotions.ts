import { createClient } from '@/lib/supabase/server'
import { classPromotions, type ClassPromotion, type PromotionLearner } from '@/lib/promotion'

type Supabase = Awaited<ReturnType<typeof createClient>>
const PAGE = 1000

async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    const got = (data || []) as T[]
    rows.push(...got)
    if (got.length < PAGE) return rows
  }
}

/**
 * Every class of the school with the learners who have no class yet for the
 * year after `year`, and whether the class itself has been promoted.
 * Throws when the database cannot be read: callers must not guess.
 */
export async function loadClassPromotions(supabase: Supabase, schoolId: string, year: number): Promise<{ classes: ClassPromotion[]; placed: number }> {
  const [classes, batches] = await Promise.all([
    supabase.from('classes').select('id, name').eq('school_id', schoolId).order('display_order'),
    supabase.from('promotion_batches').select('id').eq('school_id', schoolId).eq('kind', 'promotion').eq('academic_year', year).is('undone_at', null),
  ])
  if (classes.error || batches.error) throw new Error(classes.error?.message || batches.error?.message)
  const classIds = (classes.data || []).map((c) => c.id as string)
  const batchIds = (batches.data || []).map((b) => b.id as string)

  const [learners, moves] = await Promise.all([
    classIds.length === 0 ? [] : allRows<PromotionLearner>((from, to) => supabase
      .from('learners').select('id, name, admission_number, class_id, class_since_year')
      .in('class_id', classIds).eq('status', 'active').order('id').range(from, to)),
    batchIds.length === 0 ? [] : allRows<{ from_class_id: string | null }>((from, to) => supabase
      .from('learner_class_history').select('from_class_id')
      .in('batch_id', batchIds).eq('undone', false).order('id').range(from, to)),
  ])
  return classPromotions(
    (classes.data || []) as { id: string; name: string }[],
    learners,
    new Set(moves.flatMap((m) => (m.from_class_id ? [m.from_class_id] : []))),
    year,
  )
}
