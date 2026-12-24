import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TIP_GESTURE, tipFor, tipPlacement } from './TouchTip.js'

const facts = { title: 'Why it waits', text: 'Agree', clipped: false, disabled: false, pressable: true, ownHold: false }
const tap  = f => tipFor({ gesture: TIP_GESTURE.TAP,  ...facts, ...f })
const hold = f => tipFor({ gesture: TIP_GESTURE.HOLD, ...facts, ...f })

test('a tap reads only where it does nothing else', () => {
  assert.equal(tap({}), null, 'an enabled button does its own thing')
  assert.equal(tap({ disabled: true }), 'Why it waits')
  assert.equal(tap({ pressable: false }), 'Why it waits')
})

test('a hold reads a pressable control, unless a hold there already means something', () => {
  assert.equal(hold({}), 'Why it waits')
  assert.equal(hold({ ownHold: true }), null)
})

test('a title that repeats the visible words is not shown — unless they are cut off', () => {
  assert.equal(hold({ title: 'Agree' }), null)
  assert.equal(hold({ title: 'Agree', clipped: true }), 'Agree')
  assert.equal(hold({ title: '  ' }), null)
  assert.throws(() => tipFor({ ...facts, gesture: 'swipe' }), /undeclared gesture/)
})

test('the bubble sits above the element, below when there is no room, inside the screen', () => {
  const screen = { width: 375, height: 667 }
  const size = { width: 200, height: 40 }
  assert.deepEqual(tipPlacement({ left: 100, top: 300, bottom: 330, width: 100 }, size, screen), { left: 50, top: 252 })
  assert.equal(tipPlacement({ left: 100, top: 10, bottom: 40, width: 100 }, size, screen).top, 48)
  assert.equal(tipPlacement({ left: 360, top: 300, bottom: 330, width: 15 }, size, screen).left, 167)
  assert.equal(tipPlacement({ left: 0, top: 300, bottom: 330, width: 20 }, size, screen).left, 8)
})
