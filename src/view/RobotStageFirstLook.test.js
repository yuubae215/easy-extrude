/**
 * The first look of a new arm, and what happens when that look cannot be drawn
 * (ADR-150 D2/D3, ADR-164 D5, ADR-166 M4d3b).
 *
 * These claims were asked in the browser by holding or refusing the download of
 * the UR5e's meshes. Nothing is downloaded any more (ADR-261), so a browser can
 * neither stretch the wait nor break the look: the wait is one microtask long.
 * That is exactly what this lane can see — `sync()` returns INSIDE it — and a
 * look that cannot be built is a model whose URDF is broken.
 *
 * `URDFLoader` needs a DOM to parse its XML. `@xmldom/xmldom` reads it; the three
 * names it lacks are added here, for this file only.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import * as xmldom from '@xmldom/xmldom'
import { ROBOT_MODELS } from '../domain/robotModel.js'
import { repoPath } from '../census/sources.js'

const xml = new xmldom.DOMParser().parseFromString('<a/>', 'text/xml')
const childElements = { configurable: true, get() { return Array.from(this.childNodes ?? []).filter(n => n.nodeType === 1) } }
Object.defineProperty(Object.getPrototypeOf(xml), 'children', childElements)
const ElementProto = Object.getPrototypeOf(xml.documentElement)
Object.defineProperty(ElementProto, 'children', childElements)
/** The one form URDFLoader asks for: `child[link="NAME"]`. */
ElementProto.querySelector = function (selector) {
  const [, tag, attr, value] = /^(\w+)\[(\w+)="([^"]*)"\]$/.exec(selector)
  return Array.from(this.getElementsByTagName(tag)).find(n => n.getAttribute(attr) === value) ?? null
}
const noop = () => {}
const context2d = { createRadialGradient: () => ({ addColorStop: noop }), fillRect: noop }
Object.assign(globalThis, {
  DOMParser: xmldom.DOMParser, Document: xml.constructor, Element: xml.documentElement.constructor,
  document: { createElement: () => ({ getContext: () => context2d }) },   // the waiting light's texture
})
const { RobotStageSet } = await import('./RobotStageSet.js')

const text = (file) => readFileSync(repoPath(file), 'utf8')
const armOf = (model, over = {}) => ({
  id: model.id, label: model.label, urdfText: text(model.urdf), realisticUrdfText: text(model.realisticUrdf),
  jointNames: ['shoulder_pan_joint', 'shoulder_lift_joint', 'elbow_joint', 'wrist_1_joint', 'wrist_2_joint', 'wrist_3_joint'], ...over,
})
const landed = () => new Promise(resolve => setImmediate(resolve))

function stagesWith(arm) {
  const set = new RobotStageSet(new THREE.Scene())
  /** @type {any[]} */
  const events = []
  set.subscribe(e => events.push(e))
  set.sync([{ id: 'r', arm }])
  return { set, events }
}

for (const model of Object.values(ROBOT_MODELS)) {
  test(`${model.id}: a new arm stays hidden, with its light on, until its look lands — the skeleton is never shown`, async () => {
    const { set, events } = stagesWith(armOf(model))
    assert.deepEqual(set.shownStyles(), { r: null })
    assert.deepEqual(set.beacons(), { r: true })
    assert.deepEqual(set.shadows(), { r: false })
    assert.equal(set.loading, true)
    await landed()
    assert.deepEqual(set.shownStyles(), { r: 'realistic' })
    assert.equal(set.loading, false)
    assert.deepEqual(events.map(e => [e.type, e.loading]), [['loading', true], ['loading', false]])
    for (const t of [0, 1, 2]) set.tick(t)
    assert.deepEqual(set.beacons(), { r: false }, 'the light goes out once the arm is there')
    assert.deepEqual(set.shadows(), { r: true })
    set.dispose()
  })
}

test('a look that cannot be drawn leaves the arm shown as the skeleton, and the set says which arm', async (t) => {
  t.mock.method(console, 'error', noop)
  for (const broken of ['', '<not-a-robot/>']) {
    const { set, events } = stagesWith(armOf(ROBOT_MODELS.ur5e, { realisticUrdfText: broken }))
    await landed()
    assert.deepEqual(set.shownStyles(), { r: 'skeleton' })
    assert.equal(set.loading, false)
    assert.deepEqual(events.filter(e => e.type === 'adoptFailed').map(e => [e.id, e.style]), [['r', 'realistic']])
    for (const s of [0, 1, 2]) set.tick(s)
    assert.deepEqual(set.beacons(), { r: false }, 'the fallback is a first look too')
    set.dispose()
  }
})

test('two requests before the first lands: the last one wins', async () => {
  const { set } = stagesWith(armOf(ROBOT_MODELS.ur5e))
  await Promise.all([set.setRenderStyle('realistic'), set.setRenderStyle('skeleton')])
  await landed()
  assert.deepEqual(set.shownStyles(), { r: 'skeleton' })
  assert.equal(set.renderStyle, 'skeleton')
  set.dispose()
})

test('two arms own their geometry: taking one away leaves the other whole', async () => {
  const arm = armOf(ROBOT_MODELS.ur5e), set = new RobotStageSet(new THREE.Scene())
  set.sync([{ id: 'a', arm }, { id: 'b', arm }])
  await landed()
  const geometries = (id) => { const out = new Set(); set._stages.get(id).robot.traverse(o => { if (o.geometry) out.add(o.geometry) }); return out }
  const a = geometries('a'), b = geometries('b')
  assert.ok(a.size > 0)
  assert.ok([...a].every(g => !b.has(g)))
  let freed = 0
  for (const g of a) g.addEventListener('dispose', () => freed++)
  for (const g of b) g.addEventListener('dispose', () => assert.fail('the other arm lost its geometry'))
  set.sync([{ id: 'b', arm }])
  assert.equal(freed, a.size)
})
