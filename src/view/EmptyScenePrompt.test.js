import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { EMPTY_SCENE_MOVES, emptyScenePromptVisible, emptySceneMoves } from './EmptyScenePrompt.js'
import { GLOSSARY } from './Glossary.js'

const base = { itemCount: 0, stageClaimed: false, contextActive: false, demoActive: false, docIntakeOpen: false, importing: false }

test('the card stands only on an empty scene with nothing else owning the start (Issue #482)', () => {
  assert.equal(emptyScenePromptVisible(base), true)
  assert.equal(emptyScenePromptVisible({ ...base, itemCount: 1 }), false, 'one object: the scene speaks for itself')
  assert.equal(emptyScenePromptVisible({ ...base, stageClaimed: true }), false, 'Home / gallery own the start')
  assert.equal(emptyScenePromptVisible({ ...base, contextActive: true }), false)
  assert.equal(emptyScenePromptVisible({ ...base, demoActive: true }), false)
  assert.equal(emptyScenePromptVisible({ ...base, docIntakeOpen: true }), false, 'the form is where the person is (#480)')
  assert.equal(emptyScenePromptVisible({ ...base, importing: true }), false, 'the shape being checked stands there (ADR-217)')
  assert.throws(() => emptyScenePromptVisible({ ...base, docIntakeOpen: undefined }), /must be declared/)
  assert.throws(() => emptyScenePromptVisible({ ...base, importing: undefined }), /must be declared/)
  assert.throws(() => emptyScenePromptVisible({ ...base, itemCount: undefined }), /must be a count/)
})

test('three first moves; the tour is not offered while it runs', () => {
  assert.deepEqual(emptySceneMoves({ tourActive: false }).map(m => m.id), ['add-box', 'layout', 'tour'])
  assert.deepEqual(emptySceneMoves({ tourActive: true }).map(m => m.id), ['add-box', 'layout'])
  const labels = emptySceneMoves({ tourActive: false }).map(m => m.label)
  assert.deepEqual(labels, ['Add a box', 'Start from a layout template', 'Take the quest tour'])
})

test('each move presses a callback some controller registers, and its words come from the glossary', () => {
  const controllers = ['src/controller/AppController.js', 'src/view/OutlinerBridge.js']
    .map(f => readFileSync(f, 'utf8')).join('\n')
  for (const m of EMPTY_SCENE_MOVES) {
    assert.match(controllers, new RegExp(`registerCallback\\(\\s*'${m.callback}'`), `${m.id}: nothing registers "${m.callback}"`)
    if (m.term) assert.ok(m.label().includes(GLOSSARY[m.term].label), `${m.id}: the label says the glossary's word`)
  }
})
