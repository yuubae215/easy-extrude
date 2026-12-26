import { test } from 'node:test'
import assert from 'node:assert/strict'
import { questionParts, tryWords, yesWords } from './TrialBarWords.js'

const SCALE = { from: 0, to: 1000 }
const yes = (ranges, more = {}) => ({ ranges, asked: 1, notAsked: 0, answered: true, ...more })

test('the range in words: one, several, a single value, for all checks', () => {
  assert.equal(yesWords(yes([{ from: 172, to: 700 }]), SCALE, 'mm'), 'Green is “yes”: 172–700 mm.')
  assert.equal(yesWords(yes([{ from: 1, to: 2 }, { from: 5, to: 5 }], { asked: 2 }), SCALE, 'mm'), 'Green is “yes” for all: 1–2 mm, 5 mm.')
  assert.equal(yesWords(yes([{ from: 1, to: 2 }], { notAsked: 1 }), SCALE), 'Green is “yes”: 1–2 (the arm is asked only at the value shown).')
})

test('a question is cut at its names, also when both are the same', () => {
  assert.deepEqual(questionParts({ question: 'Can “a” see “b”?', about: [{ ref: 'a', name: 'a' }, { ref: 'p', name: 'b' }] }),
    [{ words: 'Can' }, { ref: 'a', name: 'a' }, { words: 'see' }, { ref: 'p', name: 'b' }, { words: '?' }])
  const same = { ref: 'x', name: 'x' }
  assert.equal(questionParts({ question: 'Can “x” see “x”?', about: [same, same] }).filter(p => p.ref).length, 2)
  assert.throws(() => questionParts({ question: 'Can it?', about: [same] }), /not in/)
})

test('nowhere is said; what cannot be told says nothing', () => {
  assert.equal(yesWords(yes([]), SCALE, 'mm'), 'No distance in 0–1000 mm gives “yes”.')
  assert.equal(yesWords(yes([], { answered: false }), SCALE, 'mm'), null)
})

test('the button names the variable only when there is more than one', () => {
  assert.equal(tryWords({ ref: 'v_a', unit: 'mm' }, false), 'Try a distance')
  assert.equal(tryWords({ ref: 'v_a', unit: 'deg' }, false), 'Try a value')
  assert.equal(tryWords({ ref: 'v_a', unit: 'mm' }, true), 'Try v_a')
})
