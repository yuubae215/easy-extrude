/** ADR-264 D7 — a hand is drawn finer than it is judged, and never as taking more room, whatever the values are. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toolParts } from '../domain/robotTool.js'
import { layoutForChecks } from '../context/LayoutReferences.js'
import { readFileSync } from 'node:fs'
import { repoPath } from '../census/sources.js'
import { DEFAULT_HAND_BY_KIND } from '../domain/robotHand.js'
import { handLook, wornPart } from './handLook.js'
import { BoxGeometry } from 'three'

const jaw = (/** @type {object} */ body, maxOpening = 124, length = 60) => ({ kind: 'parallelJaw', maxOpening, body, fingers: { length, thickness: 10, width: 20 } })
const sucks = (cupDiameter = 30, cupHeight = 25, length = 125, radius = 18) => ({ kind: 'suction', cupDiameter, cupHeight, body: { kind: 'cylinder', radius, length } })
const hands = [
  ...Object.values(DEFAULT_HAND_BY_KIND),
  ...[60, 124, 160].flatMap(o => [5, 30, 60, 210].map(l => jaw({ kind: 'box', size: [o + 10, 60, 90] }, o, l))),
  jaw({ kind: 'box', size: [40, 120, 15] }), jaw({ kind: 'cylinder', radius: 40, length: 90 }),
  ...[20, 85, 140].map(o => ({ ...jaw({ kind: 'box', size: [149, 75, 110] }, o, 50), look: 'links' })), { ...jaw({ kind: 'box', size: [149, 36, 120] }, 110, 60), look: 'links' },
  sucks(), sucks(8, 4, 20, 18), sucks(120, 60, 200, 10),
  ...[[180, 60, 106], [264, 184, 63], [40, 40, 10]].map(size => ({ ...sucks(20, 24), cups: { x: 3, y: 2, pitchX: 30, pitchY: 25 }, body: { kind: 'box', size } })),
]
const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 1e-6

test('whatever the size, every part keeps inside what is judged and reaches its ends and sides', () => {
  for (const hand of hands) {
    const tool = toolParts(hand, 0.15)
    for (const part of tool) {
      const look = handLook(part, tool), says = `${part.part} ${JSON.stringify(hand)}`
      assert.ok(look, says)
      const p = look.attributes.position
      const round = part.shape === 'cylinder', half = round ? [part.size[0], part.size[0], part.size[1] / 2] : part.size.map(v => v / 2)
      for (let i = 0; i < p.count; i++) {
        const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
        assert.ok(Math.abs(z) < half[2] + 1e-6 && (round ? Math.hypot(x, y) < half[0] + 1e-6 : Math.abs(x) < half[0] + 1e-6 && Math.abs(y) < half[1] + 1e-6), `${says} [${x}, ${y}, ${z}]`)
      }
      look.computeBoundingBox()
      const { min, max } = look.boundingBox
      for (const [i, axis] of /** @type {const} */ (['x', 'y', 'z']).entries()) assert.ok(near(max[axis], half[i]) && near(min[axis], -half[i]), `${says} ${axis} ${min[axis]} ${max[axis]}`)
    }
  }
})

test('the pad of each finger is on the face that holds, down to the tip', () => {
  const tool = toolParts(hands[3], 0.15)
  for (const part of tool.filter(p => p.part === 'finger')) {
    const p = handLook(part, tool).attributes.position, inward = -Math.sign(part.center[0]) * part.size[0] / 2
    const held = Array.from({ length: p.count }, (_, i) => i).filter(i => near(p.getX(i), inward)).map(i => p.getZ(i))
    assert.ok(Math.max(...held) > part.size[2] / 2 - 0.003, 'the last rib ends within 3 mm of the tip')
  }
})

test('every face looks outward, and there are shades but no colour', () => {
  const tool = [...toolParts(hands[3], 0.15), ...toolParts(hands.find(h => h.look), 0.15)], cups = toolParts(sucks(), 0.15)
  for (const [part, all] of [...tool.map(p => [p, tool]), ...cups.map(p => [p, cups])]) {
    const g = handLook(part, all), p = g.attributes.position, c = g.attributes.color
    let volume = 0
    for (let i = 0; i < p.count; i += 3) {
      const [a, b, d] = [0, 1, 2].map(k => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)])
      volume += (a[0] * (b[1] * d[2] - b[2] * d[1]) + a[1] * (b[2] * d[0] - b[0] * d[2]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6
      assert.ok(c.getX(i) === c.getY(i) && c.getY(i) === c.getZ(i))
    }
    assert.ok(volume > 0, `${part.part} ${volume}`)
  }
})

test('as a hand on links closes, its housing stays and its bars go with the fingers', () => {
  const hand = { ...jaw({ kind: 'box', size: [149, 36, 131] }, 110, 43), look: 'links', swing: { link: 55, travel: 39.2 } }
  const boxOf = (/** @type {number} */ opening) => { const tool = toolParts({ ...hand, opening }, 0.174), g = handLook(tool[0], tool); g.computeBoundingBox(); return { box: g.boundingBox, tool } }
  const open = boxOf(110), closed = boxOf(20), { in: come, out } = closed.tool[0].swung
  assert.equal(open.tool[0].swung, undefined)
  assert.ok(near(come, 0.045) && out > 0.038)
  assert.ok(near(closed.box.min.z, open.box.min.z) && near(closed.box.max.z - open.box.max.z, out), 'the lower pins go as far out as the tips')
  assert.ok(open.box.max.x > 0.074 && closed.box.max.x < 0.05, 'and the elbows come in, as far as the housing')
})

test('a hand whose shape nobody told stays a line', () => {
  const rod = toolParts(null, 0.15)
  assert.equal(handLook(rod[0], rod), null)
  assert.equal(wornPart(new BoxGeometry(), null).length, 1)
})

test('over a hand stands the shape that is judged, faint, with its edges, and it throws no shadow', () => {
  const judged = new BoxGeometry(0.01, 0.02, 0.06), look = new BoxGeometry(0.01, 0.01, 0.06)
  const [seen, over, edges] = wornPart(judged, look)
  assert.deepEqual([seen.geometry, over.geometry], [look, judged])
  assert.deepEqual([seen.material.opacity, over.material.opacity, over.userData.judged], [1, 0.1, true])
  assert.equal(edges.geometry.attributes.position.count, 24, 'the twelve edges of the box')
})

test('the sample hand is judged with the rail its fingers run on, however far apart they stand (D8)', () => {
  const doc = JSON.parse(readFileSync(repoPath('examples/cell_together_context.json'), 'utf8'))
  for (const opening of [60, 124, 160]) {
    doc.decisions[0].nominals.v_opening = opening
    const [body, ...fingers] = toolParts(layoutForChecks(doc).entities.find(e => e.hand).hand, 0.15)
    for (const f of fingers) assert.ok(near(Math.abs(f.center[0]), body.size[0] / 2), `${opening}: the middle of each finger is at the end of the rail`)
  }
})
