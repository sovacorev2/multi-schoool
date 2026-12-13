// Supabase/PostgREST caps any query at 1000 rows by default unless you page
// through results with .range(). Any query that can plausibly return more than
// 1000 rows across a whole school (marks, learners) MUST use this instead of a
// plain .select() - otherwise it silently truncates and looks like "no data"
// for whatever didn't fit in the first page.
//
// CRITICAL: the query passed to buildQuery MUST end with a stable .order()
// (e.g. .order('id')). Without one, Postgres does not guarantee the same row
// order across the separate requests each .range() page makes, so rows can
// shift between pages and get returned on TWO pages at once - silent
// duplicates, not silent truncation. This is exactly what was happening to
// school-wide CBC point totals: a learner's marks fetched via an unordered
// multi-page query occasionally included the same mark row twice, inflating
// their total past the mathematically possible maximum. Verified directly
// against production data before this fix (7,672-row query, 1,507 duplicate
// rows, one specific learner's 9 marks became 12 in the fetched array).
//
// A page that fails is tried again. If it still fails this THROWS: returning
// the pages read so far would show wrong totals and positions with no warning.

const RETRY_DELAYS_MS = [300, 1000]

export async function fetchAllRows<T>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  pageSize = 1000,
  retryDelaysMs: readonly number[] = RETRY_DELAYS_MS
): Promise<T[]> {
  let all: T[] = []
  let from = 0
  while (true) {
    let { data, error } = await buildQuery(from, from + pageSize - 1)
    for (const delay of retryDelaysMs) {
      if (!error && data) break
      await new Promise(resolve => setTimeout(resolve, delay))
      ;({ data, error } = await buildQuery(from, from + pageSize - 1))
    }
    if (error || !data) {
      console.error(`[fetchAllRows] rows from ${from} could not be read:`, error)
      throw new Error('Some records could not be loaded', { cause: error })
    }
    all = all.concat(data)
    if (data.length < pageSize) break
    from += pageSize
  }
  return all
}
