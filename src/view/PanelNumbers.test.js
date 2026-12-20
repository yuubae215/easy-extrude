import { test } from 'node:test'
import assert from 'node:assert/strict'
import { panelNumber } from './PanelNumbers.js'

test('panelNumber: 3 桁まで・末尾の 0 を落とす・-0 を出さない (#496)', () => {
  assert.equal(panelNumber(250), '250')
  assert.equal(panelNumber(12.5), '12.5')
  assert.equal(panelNumber(0.1 + 0.2), '0.3')
  assert.equal(panelNumber(1.23456), '1.235')
  assert.equal(panelNumber(-0.0001), '0')
  assert.equal(panelNumber(-3.25), '-3.25')
})
