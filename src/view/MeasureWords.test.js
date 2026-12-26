import { test } from 'node:test'
import assert from 'node:assert/strict'
import { axisDifferenceText, manhattanText } from './MeasureWords.js'

test('the Manhattan distance is the sum of the three differences, whichever way they go', () => {
  const [a, b] = [{ x: 10, y: -20, z: 100 }, { x: -20, y: 20.5, z: 0 }]
  assert.equal(axisDifferenceText(a, b), 'X 30 · Y 40.5 · Z 100')
  assert.equal(manhattanText(a, b), 'Manhattan 170.5 mm')
  assert.equal(manhattanText(b, a), 'Manhattan 170.5 mm')
})
