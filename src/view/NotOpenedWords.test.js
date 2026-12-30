import test from 'node:test'
import assert from 'node:assert/strict'
import { notOpenedWords } from './NotOpenedWords.js'
import { CONTEXT_DSL_VERSION } from '../context/ContextDslSchema.js'

test('a file that is not opened says what to do next, not which rule it broke', () => {
  assert.match(notOpenedWords({ hello: 1 }, new Error('x')), /not a project.*\.ctx\.json.*Import a model/)
  assert.match(notOpenedWords({ version: 'context/99.0' }, new Error('x')), /newer version.*Reload/)
  const doc = { version: CONTEXT_DSL_VERSION }
  assert.equal(notOpenedWords(doc, Object.assign(new Error('all'), { errors: ['"a" has no owner (ADR-046)', 'b'] })),
    'The project was not opened: 2 things in the file do not fit together. The first is: "a" has no owner. Correct it in the file, or open an earlier save.')
  assert.match(notOpenedWords(doc, new Error('no disk')), /not opened: no disk/)
})
