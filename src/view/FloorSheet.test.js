import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FLOOR_SIZE, FLOOR_STANCE, floorSizeOrThrow, steppedSize, toggledSize, floorStance, floorShowsContents,
} from './FloorSheet.js'

const { FOLDED, HALF, LARGE } = FLOOR_SIZE

const state = ({ active = true, floorSize = HALF, demoTab = null, properties = false, list = false } = {}) => ({
  context: { active, floorSize }, demo: { inspectorTab: demoTab },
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
