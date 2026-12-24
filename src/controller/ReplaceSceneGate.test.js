/**
 * ReplaceSceneGate.test.js — every way of picking a template asks before it
 * destroys the user's work (ADR-134, #499).
 *
 * The behaviour of each entrance on the real screen is `e2e/replace-scene.spec.js`.
 * Here: the gate itself, and that no entrance is written without it — the defect
 * was not a wrong question but an entrance where nobody asked.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { confirmReplaceScene } from './ReplaceSceneGate.js'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

function fakeCtrl(hasWorkAtStake) {
  const asked = []
  return { asked, _commandStack: { hasWorkAtStake }, _uiView: { showConfirmDialog: (message, callback) => asked.push({ message, callback }) } }
}

test('nothing to lose: replaces at once, asks nothing', () => {
  const ctrl = fakeCtrl(false)
  let n = 0
  confirmReplaceScene(ctrl, 'Cell', () => n++)
  assert.equal(n, 1)
  assert.equal(ctrl.asked.length, 0)
})

test('an edit at stake: waits for the answer; Cancel keeps the scene', () => {
  const ctrl = fakeCtrl(true)
  let n = 0
  confirmReplaceScene(ctrl, 'Cell', () => n++)
  assert.equal(n, 0)
  assert.match(ctrl.asked[0].message, /"Cell".*Undo cannot/)
  ctrl.asked[0].callback(false)
  assert.equal(n, 0)
  ctrl.asked[0].callback(true)
  assert.equal(n, 1)
})

/** The callbacks the two galleries fire when something in them is picked, read from the screens. */
function pickCallbacks(rel) {
  return [...read(rel).matchAll(/callbacks\.(on(?:Select|Fork|Start)\w+)/g)].map(m => m[1])
}

test('every pick in both galleries reaches the gate', () => {
  const galleries = {
    '../components/Context/TemplateGallery.jsx': './ContextController.js',
    '../components/Home/HomeScreen.jsx':         './AppController.js',
  }
  for (const [screen, controller] of Object.entries(galleries)) {
    const picks = pickCallbacks(screen)
    assert.equal(picks.length, 2, `${screen}: the picks are ${picks.join(', ')} — update this count with the new one's gate`)
    const src = read(controller)
    for (const cb of picks) {
      const method = src.match(new RegExp(`registerCallback\\('${cb}',[^\\n]*this\\.(\\w+)\\(`))?.[1]
      assert.ok(method, `${cb} is not registered in ${controller}`)
      const body = src.match(new RegExp(`\\n  ${method}\\([^)]*\\) \\{\\n([\\s\\S]*?)\\n  \\}\\n`))?.[1]
      assert.ok(body, `${method} not found in ${controller}`)
      assert.match(body, /confirmReplaceScene\(/, `${method} (${cb}) replaces the scene without asking (ADR-134)`)
    }
  }
})

test('importing a requirements file reaches the gate too', () => {
  const body = read('./ContextController.js').match(/\n  importContextFile\(\) \{\n([\s\S]*?)\n  \}\n/)?.[1]
  assert.ok(body)
  assert.match(body, /confirmReplaceScene\(/)
})
