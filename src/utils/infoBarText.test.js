import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getInfoText, RUNNING } from './infoBarText.js'

const NONE = { grab: false, rotate: false, edit: false, duplicate: false, delete: false, stack: false, snap: false, pivot: false }
const ALL  = Object.fromEntries(Object.keys(NONE).map(k => [k, true]))
const keys = (now, mode = 'object', sub = null) => getInfoText(mode, sub, now).map(([key]) => key)

test('nothing selected: no key that needs a selection (#612)', () => {
  const shown = keys({ running: null, selected: false, can: NONE })
  for (const key of ['G', 'R', 'Tab', 'X', 'Shift+D']) assert.ok(!shown.includes(key), key)
  assert.ok(shown.includes('Click') && shown.includes('Shift+A'))
})

test('something selected: the keys its kind can answer', () => {
  assert.deepEqual(keys({ running: null, selected: true, can: ALL }).slice(0, 5), ['G', 'R', 'Tab', 'Shift+D', 'X'])
  const frame = keys({ running: null, selected: true, can: { ...NONE, rotate: true } })
  assert.ok(frame.includes('R') && !frame.includes('G'))
})

test('a running operation shows its own keys and a way out, in either mode', () => {
  for (const running of Object.values(RUNNING)) {
    for (const mode of ['object', 'edit']) {
      const shown = keys({ running, selected: true, can: ALL }, mode, '3d')
      assert.ok(shown.includes('Esc') || shown.includes('Release'), `${running} names no way out`)
      assert.ok(!shown.includes('G'), `${running} offers an idle key`)
    }
  }
  assert.throws(() => keys({ running: 'nope', selected: true, can: ALL }), /undeclared/)
})

test('a grab shows digits only once an axis is chosen, and only what the thing can do', () => {
  assert.ok(!keys({ running: RUNNING.GRAB, selected: true, can: ALL }).includes('0-9'))
  assert.ok(keys({ running: RUNNING.GRAB_ALONG, selected: true, can: ALL }).includes('0-9'))
  const plain = keys({ running: RUNNING.GRAB, selected: true, can: NONE })
  for (const key of ['S', 'Alt', 'V']) assert.ok(!plain.includes(key), key)
})
