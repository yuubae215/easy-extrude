import { test } from 'node:test'
import assert from 'node:assert/strict'
import { panelNumber, lengthText, sizeChangeNote } from './PanelNumbers.js'

test('panelNumber: 3 桁まで・末尾の 0 を落とす・-0 を出さない (#496)', () => {
  assert.equal(panelNumber(250), '250')
  assert.equal(panelNumber(12.5), '12.5')
  assert.equal(panelNumber(0.1 + 0.2), '0.3')
  assert.equal(panelNumber(1.23456), '1.235')
  assert.equal(panelNumber(-0.0001), '0')
  assert.equal(panelNumber(-3.25), '-3.25')
})

test('lengthText: 数と単位を一緒に言う — world の 100 は 100 mm で、100 m ではない (#555)', () => {
  assert.equal(lengthText(100), '100 mm')
  assert.equal(lengthText(0.5), '0.5 mm')
  assert.equal(lengthText(Math.hypot(100, 100)), '141.421 mm')
  assert.equal(lengthText(0), '0 mm')
})

test('大きさの変え方は端末の入力の言葉で言う — タッチでキーの名前を出さない (原則 #13 / PR #515 レビュー)', () => {
  assert.match(sizeChangeNote(true), /\(Tab\).*\(E\)/)
  assert.doesNotMatch(sizeChangeNote(false), /\bTab\b|\(E\)/)
  assert.match(sizeChangeNote(false), /^Type a size.*tap Edit, then Face/)
})
