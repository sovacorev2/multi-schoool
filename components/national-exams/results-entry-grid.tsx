'use client'

import { useCallback } from 'react'
import type { SheetLearner } from '@/app/actions/national-exams'
import {
  NATIONAL_EXAMS,
  levelForPoints,
  summarizeLearner,
  type NationalExamCode,
} from '@/lib/national-exams'
import { LevelBadge } from './level-badge'

export interface CellEdit {
  learnerId: string
  areaCode: string
  raw: string
}

interface Props {
  exam: NationalExamCode
  learners: SheetLearner[]
  /** raw text being typed, keyed "learnerId|areaCode" */
  drafts: Record<string, string>
  /** validation messages, keyed "learnerId|areaCode" */
  errors: Record<string, string>
  readOnly: boolean
  /** learning areas this login may edit; other columns are read-only */
  editableAreas: string[]
  /** may set assessment numbers */
  canEditNumbers: boolean
  onCellsChange: (edits: CellEdit[]) => void
  onCellBlur: (learnerId: string, areaCode: string) => void
  onAssessmentNumberChange: (learnerId: string, value: string) => void
  /** remove a deleted learner's leftover results (class teacher / admin) */
  onRemoveDeleted?: (learner: SheetLearner) => void
}

export function ResultsEntryGrid({
  exam,
  learners,
  drafts,
  errors,
  readOnly,
  editableAreas,
  canEditNumbers,
  onCellsChange,
  onCellBlur,
  onAssessmentNumberChange,
  onRemoveDeleted,
}: Props) {
  const def = NATIONAL_EXAMS[exam]
  const areas = def.learningAreas
  const editableRows = learners.filter((l) => l.editable)
  const editable = new Set(editableAreas)

  const focusCell = (row: number, col: number) => {
    const el = document.querySelector<HTMLInputElement>(`input[data-ne-row="${row}"][data-ne-col="${col}"]`)
    el?.focus()
    el?.select()
  }

  // Pasting a block copied from Excel/Sheets fills cells across and down
  // from the cell pasted into. A single value pastes normally.
  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLInputElement>, rowIndex: number, colIndex: number) => {
      const text = e.clipboardData.getData('text')
      if (!/[\t\n]/.test(text.trim())) return
      e.preventDefault()
      const lines = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n')
      const edits: CellEdit[] = []
      lines.forEach((line, r) => {
        const learner = editableRows[rowIndex + r]
        if (!learner) return
        line.split('\t').forEach((value, c) => {
          const area = areas[colIndex + c]
          if (area && editable.has(area.code)) edits.push({ learnerId: learner.id, areaCode: area.code, raw: value })
        })
      })
      onCellsChange(edits)
    },
    [areas, editableRows, editable, onCellsChange]
  )

  if (learners.length === 0) {
    return <p className="p-6 text-center text-muted-foreground">No learners in this class yet. Add learners first.</p>
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/60">
          <tr>
            <th className="sticky left-0 z-10 bg-muted px-2 py-2 text-left font-semibold">#</th>
            <th className="sticky left-8 z-10 min-w-[180px] bg-muted px-2 py-2 text-left font-semibold">Learner</th>
            <th className="px-2 py-2 text-left font-semibold">Assessment No.</th>
            {areas.map((a) => (
              <th key={a.code} className={`px-1 py-2 text-center font-semibold ${editable.has(a.code) ? '' : 'opacity-60'}`} title={editable.has(a.code) ? a.name : `${a.name} (entered by its subject teacher, the class teacher or the admin)`}>
                <div className="leading-tight">{a.code}</div>
                <div className="text-[10px] font-normal text-muted-foreground">{a.name}</div>
              </th>
            ))}
            <th className="px-2 py-2 text-center font-semibold">Total</th>
            <th className="px-2 py-2 text-center font-semibold">Mean</th>
            <th className="px-2 py-2 text-center font-semibold">Level</th>
          </tr>
        </thead>
        <tbody>
          {learners.map((learner, i) => {
            const rowIndex = editableRows.indexOf(learner)
            const summary = summarizeLearner(exam, learner.points)
            const disabled = readOnly || !learner.editable
            return (
              <tr key={learner.id} className={`border-t border-border ${learner.inClass ? '' : 'bg-muted/40'}`}>
                <td className="sticky left-0 bg-background px-2 py-1 text-muted-foreground">{i + 1}</td>
                <td className="sticky left-8 bg-background px-2 py-1">
                  <div className="font-medium">{learner.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {learner.admissionNumber ? `Adm ${learner.admissionNumber}` : ''}
                    {!learner.inClass && (learner.editable ? ' No longer in this class' : ' Learner record deleted')}
                  </div>
                  {!learner.editable && learner.id.startsWith('candidate:') && onRemoveDeleted && !readOnly && (
                    <button
                      type="button"
                      onClick={() => onRemoveDeleted(learner)}
                      className="mt-0.5 rounded border border-red-200 px-2 py-0.5 text-xs text-red-600 hover:bg-red-50"
                    >
                      Remove from results
                    </button>
                  )}
                </td>
                <td className="px-2 py-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={40}
                    disabled={disabled || !canEditNumbers}
                    defaultValue={learner.assessmentNumber ?? ''}
                    onBlur={(e) => {
                      if ((e.target.value.trim() || null) !== (learner.assessmentNumber ?? null)) {
                        onAssessmentNumberChange(learner.id, e.target.value)
                      }
                    }}
                    className="w-28 rounded border border-input bg-background px-2 py-1 text-sm disabled:opacity-60"
                    aria-label={`Assessment number for ${learner.name}`}
                  />
                </td>
                {areas.map((area, colIndex) => {
                  const key = `${learner.id}|${area.code}`
                  const saved = learner.points[area.code]
                  const value = drafts[key] ?? (saved !== undefined ? String(saved) : '')
                  const error = errors[key]
                  return (
                    <td key={area.code} className="px-1 py-1 text-center align-top">
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={3}
                        disabled={disabled || !editable.has(area.code)}
                        value={value}
                        data-ne-row={rowIndex}
                        data-ne-col={colIndex}
                        onChange={(e) => onCellsChange([{ learnerId: learner.id, areaCode: area.code, raw: e.target.value }])}
                        onBlur={() => onCellBlur(learner.id, area.code)}
                        onPaste={(e) => handlePaste(e, rowIndex, colIndex)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'ArrowDown') {
                            e.preventDefault()
                            focusCell(rowIndex + 1, colIndex)
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault()
                            focusCell(rowIndex - 1, colIndex)
                          }
                        }}
                        title={error || area.name}
                        aria-label={`${area.name} for ${learner.name}`}
                        aria-invalid={!!error}
                        className={`w-12 rounded border px-1 py-1 text-center text-sm disabled:opacity-60 ${
                          error ? 'border-red-500 bg-red-50 dark:bg-red-900/20' : 'border-input bg-background'
                        }`}
                      />
                      <div className="mt-0.5 h-4">
                        {error ? (
                          <span className="text-[10px] text-red-600">invalid</span>
                        ) : (
                          saved !== undefined && <LevelBadge level={levelForPoints(exam, saved)} />
                        )}
                      </div>
                    </td>
                  )
                })}
                <td className="px-2 py-1 text-center font-semibold">
                  {summary.areasEntered > 0 ? `${summary.totalPoints}/${summary.maxTotal}` : '-'}
                </td>
                <td className="px-2 py-1 text-center">{summary.meanPoints ?? '-'}</td>
                <td className="px-2 py-1 text-center">
                  <LevelBadge level={summary.overallLevel} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
