import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mayEnterNationalExam } from '../lib/national-exam-access.ts'

test('school admin can always enter KJSEA/KPSEA', () => {
  for (const pinManaged of [true, false]) assert.equal(mayEnterNationalExam({ role: 'admin', pinManaged, isClassTeacher: false }), true)
})

test('PIN teacher: class teacher only, never a subject teacher', () => {
  for (const pinManaged of [true, false]) {
    assert.equal(mayEnterNationalExam({ role: 'teacher', pinManaged, isClassTeacher: true }), true)
    assert.equal(mayEnterNationalExam({ role: 'teacher', pinManaged, isClassTeacher: false }), false)
  }
})

test('PIN school: the shared class password alone is not enough', () => {
  assert.equal(mayEnterNationalExam({ role: 'class', pinManaged: true, isClassTeacher: false }), false)
  assert.equal(mayEnterNationalExam({ role: 'class', pinManaged: true, isClassTeacher: true }), true)
})

test('school without PINs: class password login counts as the class teacher (same as marks)', () => {
  assert.equal(mayEnterNationalExam({ role: 'class', pinManaged: false, isClassTeacher: false }), true)
})
