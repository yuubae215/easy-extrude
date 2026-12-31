import test from 'node:test'
import assert from 'node:assert/strict'
import { keyBelongsToField, takesTyping } from './TypingField.js'

const field = (tagName, type) => ({ tagName, type })

test('what is written into is told from what is only pressed', () => {
  for (const f of [field('INPUT', 'text'), field('INPUT', 'number'), field('INPUT', 'search'), field('TEXTAREA'), field('SELECT'), { tagName: 'DIV', isContentEditable: true }]) assert.equal(takesTyping(f), true, JSON.stringify(f))
  for (const f of [null, field('BODY'), field('BUTTON'), field('INPUT', 'checkbox'), field('INPUT', 'range')]) assert.equal(takesTyping(f), false, JSON.stringify(f))
})

test('every one-letter shortcut stays in the field; saving works from inside it', () => {
  const target = field('TEXTAREA')
  for (const key of ['m', 'x', 'g', 'r', 'n', 'f', 'Tab', 'Delete', '3']) {
    assert.equal(keyBelongsToField({ key, target }), true, key)
    assert.equal(keyBelongsToField({ key, target: field('BODY') }), false, key)
  }
  assert.equal(keyBelongsToField({ key: 'z', ctrlKey: true, target }), true)
  assert.equal(keyBelongsToField({ key: 's', ctrlKey: true, target }), false)
})
