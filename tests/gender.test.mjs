import test from 'node:test'
import assert from 'node:assert/strict'
import { genderNote, matchesGender } from '../lib/gender.ts'

test('the filter reads both ways gender is saved', () => {
  for (const girl of ['F', 'Female', 'female ', 'FEMALE']) assert.ok(matchesGender(girl, 'F') && !matchesGender(girl, 'M'), girl)
  for (const boy of ['M', 'Male', 'male']) assert.ok(matchesGender(boy, 'M') && !matchesGender(boy, 'F'), boy)
})

test('no gender saved: only under All', () => {
  for (const none of [null, undefined, '', 'x']) assert.deepEqual([matchesGender(none, 'all'), matchesGender(none, 'F'), matchesGender(none, 'M')], [true, false, false])
})

test('headings', () => assert.deepEqual(['all', 'F', 'M'].map(genderNote), ['', 'Girls only', 'Boys only']))
