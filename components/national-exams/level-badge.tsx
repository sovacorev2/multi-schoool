import type { PerformanceLevel } from '@/lib/national-exams'

const COLORS: Record<string, string> = {
  EE: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
  ME: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
  AE: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  BE: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
}

export function LevelBadge({ level, showPoints = false }: { level: PerformanceLevel | null; showPoints?: boolean }) {
  if (!level) return <span className="text-muted-foreground">-</span>
  const color = COLORS[level.level.slice(0, 2)] ?? 'bg-muted text-foreground'
  return (
    <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold print:bg-transparent print:p-0 ${color}`}>
      {level.level}
      {showPoints ? ` (${level.points})` : ''}
    </span>
  )
}
