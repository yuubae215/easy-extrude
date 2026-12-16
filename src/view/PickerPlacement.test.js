import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickerPlacement, TOUCH_ROW_MIN } from './PickerPlacement.js'

test('narrow: a full-width bottom sheet with finger-sized rows (#498)', () => {
  const p = pickerPlacement({ narrow: true, width: 220, maxHeight: 420 })
  assert.equal(p.sheet, true)
  assert.equal(p.box.left, '0')
  assert.equal(p.box.right, '0')
  assert.equal(p.box.bottom, '0')
  assert.equal(p.box.width, undefined, 'the sheet takes the window width, not the floating width')
  assert.ok(p.row.minHeight >= TOUCH_ROW_MIN)
})

test('wide: the floating window left of the panel keeps its size', () => {
  const p = pickerPlacement({ narrow: false, width: 220, maxHeight: 420 })
  assert.equal(p.sheet, false)
  assert.equal(p.box.width, '220px')
  assert.equal(p.box.right, '200px')
  assert.equal(p.box.maxHeight, '420px')
})
