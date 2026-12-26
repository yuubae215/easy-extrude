import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FLOOR_SIZE, FLOOR_STANCE, floorSizeOrThrow, steppedSize, toggledSize, floorStance, floorShowsContents,
  SHEET, sheetInFront, sheetIsBehind, sizeOnRelease } from './FloorSheet.js'

const { FOLDED, HALF, LARGE } = FLOOR_SIZE

const state = ({ active = true, floorSize = HALF, demoTab = null, properties = false, list = false,
  intake = null, behind = false } = {}) => ({
  context: { active, floorSize }, demo: { inspectorTab: demoTab },
  docIntake: intake && { tab: 'intake', focus: null }, docIntakeSheet: { size: intake ?? HALF, behind },
  nPanelVisible: properties, outlinerDrawerOpen: list,
})

test('▾ / ▴ step one size and stop at the ends; a tap folds or opens to half', () => {
  assert.deepEqual([FOLDED, HALF, LARGE].map(s => steppedSize(s, 1)),  [HALF, LARGE, LARGE])
  assert.deepEqual([FOLDED, HALF, LARGE].map(s => steppedSize(s, -1)), [FOLDED, FOLDED, HALF])
  assert.deepEqual([FOLDED, HALF, LARGE].map(toggledSize), [HALF, FOLDED, FOLDED])
})

test('an undeclared size throws instead of reading as a default (原則 #31)', () => {
  assert.throws(() => floorSizeOrThrow('tall'), /undeclared/)
  assert.throws(() => floorSizeOrThrow(undefined), /undeclared/)
  assert.throws(() => floorStance(state({ floorSize: 'tall' }), true), /undeclared/)
})

test('on a narrow layout an open drawer folds the panel, and closing it gives the picked size back', () => {
  for (const floorSize of Object.values(FLOOR_SIZE)) {
    // Twice: a fold that wrote the size would lose it on the first round.
    for (let round = 0; round < 2; round++) {
      assert.equal(floorStance(state({ floorSize, properties: true }), true), FLOOR_STANCE.FOLDED)
      assert.equal(floorStance(state({ floorSize, list: true }), true), FLOOR_STANCE.FOLDED)
      assert.equal(floorStance(state({ floorSize }), true), floorSize)
    }
  }
})

test('a wide layout has one height, whatever size was picked or panel is docked', () => {
  for (const floorSize of Object.values(FLOOR_SIZE)) {
    assert.equal(floorStance(state({ floorSize, properties: true }), false), FLOOR_STANCE.HALF)
  }
})

test('nothing open → closed; the tutorial Inspector stands at half', () => {
  assert.equal(floorStance(state({ active: false }), true), FLOOR_STANCE.CLOSED)
  assert.equal(floorStance(state({ active: false, demoTab: 'matrix', properties: true }), true), FLOOR_STANCE.HALF)
})

test('only half and large show the contents — folded, the Add / Grab row is back', () => {
  assert.deepEqual(Object.values(FLOOR_STANCE).filter(floorShowsContents).sort(), [HALF, LARGE].sort())
})

test('on a phone the sheet in front decides the height, and closing it gives the other one back (ADR-202)', () => {
  const both = { floorSize: LARGE, intake: FOLDED }
  assert.equal(sheetInFront(state(both)), SHEET.INTAKE)
  assert.equal(floorStance(state(both), true), FOLDED)
  assert.equal(sheetInFront(state({ ...both, behind: true })), SHEET.REQUIREMENTS)
  assert.equal(floorStance(state({ ...both, behind: true }), true), LARGE)
  // One closes: the other is in front, whatever `behind` was left at.
  assert.equal(floorStance(state({ floorSize: LARGE }), true), LARGE)
  assert.equal(sheetInFront(state({ ...both, active: false, behind: true })), SHEET.INTAKE)
  assert.equal(sheetInFront(state({ active: false })), null)
  // A drawer folds either of them.
  for (const behind of [true, false]) {
    assert.equal(floorStance(state({ floorSize: LARGE, intake: LARGE, behind, properties: true }), true), FOLDED)
  }
})

test('exactly one of two open sheets is behind on a phone, and none on a wide layout (ADR-202)', () => {
  for (const behind of [true, false]) {
    const s = state({ intake: HALF, behind })
    const open = [SHEET.REQUIREMENTS, SHEET.INTAKE]
    assert.equal(open.filter(sheet => sheetIsBehind(s, sheet, true)).length, 1)
    assert.equal(open.filter(sheet => sheetIsBehind(s, sheet, false)).length, 0)
    assert.equal(floorStance(s, false), HALF)
    assert.equal(floorStance(state({ active: false, intake: LARGE, behind }), false), FLOOR_STANCE.CLOSED)
  }
})

test('the try bar is in front of both sheets, one height, on either layout; a drawer folds it on a phone (ADR-209)', () => {
  const bar = (s) => ({ ...s, context: { ...s.context, valueBar: {} } })
  const s = bar(state({ active: false, floorSize: LARGE, intake: LARGE, behind: false }))
  assert.equal(sheetInFront(s), SHEET.VALUE)
  // While a place is drawn on the part a phone gives it the screen (ADR-210); a desk has room for both.
  const drawing = { ...s, context: { ...s.context, lookDrawing: true } }
  assert.equal(floorStance(drawing, true), FLOOR_STANCE.FOLDED)
  assert.equal(floorStance(drawing, false), FLOOR_STANCE.HALF)
  assert.equal(sheetIsBehind(s, SHEET.INTAKE, true), true)
  assert.deepEqual([floorStance(s, true), floorStance(s, false)], [HALF, HALF])
  assert.equal(floorStance(bar(state({ active: false, properties: true })), true), FLOOR_STANCE.FOLDED)
})

test('a STEP file on its way in is in front of everything, on either layout (ADR-217)', () => {
  const s = { ...state({ floorSize: LARGE, intake: LARGE, behind: false }), stepImport: {} }
  const overBar = { ...s, context: { ...s.context, active: false, valueBar: {}, lookDrawing: true } }
  for (const each of [s, overBar]) {
    assert.equal(sheetInFront(each), SHEET.STEP)
    assert.deepEqual([floorStance(each, true), floorStance(each, false)], [HALF, HALF])
  }
  // The requirements panel shares its place on a wide layout too; Document intake stands elsewhere there.
  assert.deepEqual([true, false].map(narrow => sheetIsBehind(s, SHEET.REQUIREMENTS, narrow)), [true, true])
  assert.deepEqual([true, false].map(narrow => sheetIsBehind(s, SHEET.INTAKE, narrow)), [true, false])
  assert.equal(floorStance({ ...state({ properties: true }), stepImport: {} }, true), FLOOR_STANCE.FOLDED)
})

// ── Where a dragged sheet settles (ADR-200 D5) ──────────────────────────────

test('a sheet let go at rest settles at the nearest height; a flick goes to the next one', () => {
  const { FOLDED, HALF, LARGE } = FLOOR_SIZE
  const tops = { [FOLDED]: 131, [HALF]: 306, [LARGE]: 485 }
  const at = (px, speed = 0) => sizeOnRelease({ at: px, speed, tops })
  assert.deepEqual([131, 200, 240, 390, 420, 485].map(px => at(px)), [FOLDED, FOLDED, HALF, HALF, LARGE, LARGE])
  assert.equal(at(320, 1), LARGE)
  assert.equal(at(290, -1), FOLDED)
  assert.equal(at(470, -1), HALF, 'a flick goes one height, not all the way')
  assert.equal(at(485, 1), LARGE)
  assert.equal(at(131, -1), FOLDED)
  assert.equal(at(300, 0.1), HALF, 'a slow finger places the sheet')
})
