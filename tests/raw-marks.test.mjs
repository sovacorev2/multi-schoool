import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parsePaperTotal, parseRawMark } from '../lib/raw-marks.ts'

test('raw marks become whole percentages', () => {
  const pct = (raw, total) => parseRawMark(raw, total).value
  assert.equal(pct('30', 40), 75)
  assert.equal(pct('0', 40), 0)
  assert.equal(pct('40', 40), 100)
  assert.equal(pct('20', 30), 67)
  assert.equal(pct('12.5', 50), 25)
  // 29 out of 200 is 14.5: must not lose the half to floating point
  assert.equal(pct('29', 200), 15)
  assert.equal(pct('57', 200), 29)
})

test('marks above the total, below zero or not a number are refused, never changed', () => {
  for (const bad of ['41', '-1', 'abc', '1e9']) assert.equal(parseRawMark(bad, 40).kind, 'invalid', bad)
  assert.equal(parseRawMark('  ', 40).kind, 'empty')
})

test('every possible mark stays between 0 and 100', () => {
  for (let total = 1; total <= 500; total++) for (let m = 0; m <= total; m++) {
    const { value } = parseRawMark(String(m), total)
    assert.ok(Number.isInteger(value) && value >= 0 && value <= 100)
  }
})

test('a paper total is a whole number from 1 to 500', () => {
  assert.equal(parsePaperTotal(' 40 '), 40)
  for (const bad of ['', '0', '501', '40.5', '-4', '4e1', '1000']) assert.equal(parsePaperTotal(bad), null, bad)
})

test('app icons really are PNGs of the size they claim', async () => {
  const { readFileSync } = await import('node:fs')
  const { APP_ICONS } = await import('../lib/app-icons.ts')
  const manifest = JSON.parse(readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf8'))
  assert.deepEqual(manifest.icons, APP_ICONS)
  for (const icon of APP_ICONS) {
    const b = readFileSync(new URL(`../public${icon.src}`, import.meta.url))
    assert.equal(b.subarray(1, 4).toString(), 'PNG', icon.src)
    assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, icon.sizes, icon.src)
  }
})
