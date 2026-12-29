/** ADR-235: a box on a floor that leans. The angles are worked out by hand. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RESTS, restsOn } from './restsOn.js'

const FLAT = { x: 0, y: 0, z: 0, w: 1 }, DEG = Math.PI / 180
const down = (degrees, toward = 0) => ({ x: Math.sin(degrees * DEG) * Math.cos(toward * DEG), y: Math.sin(degrees * DEG) * Math.sin(toward * DEG), z: -Math.cos(degrees * DEG) })
const at = (x, y = 0, high = 60) => ({ position: { x, y, z: high / 2 }, rotation: FLAT })
const ask = (degrees, { friction = 0.3, size = { x: 120, y: 80, z: 60 }, lies = [at(0, 0, size.z)], middle = { x: 0, y: 0, z: 0 }, toward = 0 } = {}) => restsOn({ lies, size, middle, room: { x: 400, y: 300 }, down: down(degrees, toward), friction })
const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`)

test('it slides once the slope is steeper than the friction, whichever way it leans', () => {
  // atan 0.3 = 16.70°
  for (const toward of [0, 45, 90, 200]) assert.deepEqual([16.6, 16.8].map(d => ask(d, { toward })[0].is), [RESTS.STAYS, RESTS.SLIDES])
  const [told] = ask(20)
  near(told.needs, Math.tan(20 * DEG)); near(told.slope, 20); assert.equal(told.has, 0.3)
})

test('a tall one falls over once its weight pulls beside its foot: half its width over half its height', () => {
  const tall = { friction: 0.8, size: { x: 40, y: 80, z: 160 } }   // atan(20 / 80) = 14.04°
  assert.deepEqual([14, 14.1].map(d => ask(d, tall)[0].is), [RESTS.STAYS, RESTS.TOPPLES])
  near(ask(20, tall)[0].needs, Math.atan(0.25) / DEG, 1e-4)
  assert.equal(ask(20, { ...tall, toward: 90 })[0].is, RESTS.STAYS, 'over its long side it stands')
  assert.equal(ask(14, { ...tall, middle: { x: 5, y: 0, z: 0 } })[0].is, RESTS.TOPPLES, 'its middle of mass nearer to that edge')
})

test('where both would happen: a slippery floor lets it go before it falls', () => {
  const tall = { size: { x: 40, y: 80, z: 160 } }
  assert.equal(ask(30, { ...tall, friction: 0.2 })[0].is, RESTS.SLIDES)
  assert.equal(ask(30, { ...tall, friction: 0.3 })[0].is, RESTS.TOPPLES)
})

test('a wall holds it, and it holds the next; along the wall it can still slide', () => {
  const row = [at(0), at(140), at(19.5)]   // the last two touch: 200 is the wall, 140 + 60; 19.5 + 60 is 0.5 short of the next one's 80
  assert.deepEqual(ask(30, { lies: row.slice(1) }).map(r => r.is), [RESTS.STAYS, RESTS.STAYS])
  assert.deepEqual(ask(30, { lies: [at(0), at(140)] }).map(r => r.is), [RESTS.SLIDES, RESTS.STAYS])
  // Mostly along the wall: 30° of slope, a fifth of it into the wall.
  assert.equal(ask(30, { lies: [at(140)], toward: 80 })[0].is, RESTS.SLIDES)
  assert.equal(ask(30, { lies: [at(140, 110)], toward: 80 })[0].is, RESTS.STAYS, 'in the corner')
})

test('level, nothing moves; leaning on an edge, it is not told', () => {
  assert.equal(ask(0)[0].is, RESTS.STAYS)
  assert.deepEqual(ask(5, { lies: [{ position: { x: 0, y: 0, z: 60 }, rotation: { x: Math.sin(0.2), y: 0, z: 0, w: Math.cos(0.2) } }] }), [null])
})
