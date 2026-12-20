import { test } from 'node:test'
import assert from 'node:assert/strict'
import { panelNumber, sizeChangeNote } from './PanelNumbers.js'

test('panelNumber: 3 桁まで・末尾の 0 を落とす・-0 を出さない (#496)', () => {
  assert.equal(panelNumber(250), '250')
  assert.equal(panelNumber(12.5), '12.5')
  assert.equal(panelNumber(0.1 + 0.2), '0.3')
  assert.equal(panelNumber(1.23456), '1.235')
  assert.equal(panelNumber(-0.0001), '0')
  assert.equal(panelNumber(-3.25), '-3.25')
})

test('大きさの変え方は端末の入力の言葉で言う — タッチでキーの名前を出さない (原則 #13 / PR #515 レビュー)', () => {
  assert.match(sizeChangeNote(true), /\(Tab\).*\(E\)/)
  assert.doesNotMatch(sizeChangeNote(false), /\bTab\b|\(E\)/)
  assert.match(sizeChangeNote(false), /tap Edit, then Face/)
})
