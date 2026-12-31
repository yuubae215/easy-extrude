/** The answers against distances worked out by hand, and against the contract. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import Ajv2020 from 'ajv/dist/2020.js'
import { load } from '../index.js'

const require = createRequire(import.meta.url)
const contract = path => JSON.parse(readFileSync(require.resolve(`@easy-extrude/proof-contract/${path}`), 'utf8'))
const ajv = new Ajv2020({ strict: true, strictRequired: false, formats: { uri: true } })
const isAnswer = ajv.compile(contract('schema/answer.schema.json')), isQuestion = ajv.compile(contract('schema/pose-is-clear-question.schema.json')), isGapQuestion = ajv.compile(contract('schema/gap-between-question.schema.json'))
const answer = await load()
const example = contract('examples/pose-is-clear-question.json')

const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 }, S = Math.SQRT1_2
const box = (name, size, at, more = {}) => ({ name, shape: { kind: 'box', size: { x: size[0], y: size[1], z: size[2] } }, position: { x: at[0], y: at[1], z: at[2] }, rotation: UPRIGHT, ...more })
const rod = (name, radius, length, at, rotation = UPRIGHT) => ({ name, shape: { kind: 'cylinder', radius, length }, position: { x: at[0], y: at[1], z: at[2] }, rotation })
async function ask(moving, standing, mayTouch = []) {
  const question = { ...example, moving, standing, mayTouch }
  assert.ok(isQuestion(question), JSON.stringify(isQuestion.errors))
  const said = answer(question)
  assert.ok(isAnswer(said), JSON.stringify(isAnswer.errors))
  return said
}
/** The contract's turn of a cylinder that Rapier is to stand in `q`: its own quarter turn about X taken off again. */
const turnedBack = q => ({ x: S * (q.x - q.w), y: S * (q.y - q.z), z: S * (q.z + q.y), w: S * (q.w + q.x) })
const near = (value, wanted) => assert.ok(Math.abs(value - wanted) < 0.01, `${value} is not ${wanted}`)

test('the example of the contract: the finger is 30 mm over the tray, and the part it holds is not told', async () => {
  const { status, numbers } = await ask(example.moving, example.standing, example.mayTouch)
  assert.equal(status, 'pass')
  assert.deepEqual(numbers.map(n => n.between), [{ moving: 'finger', standing: 'tray' }])
  near(numbers[0].value, 30)
})

test('a cylinder stands along its own Z, and turns with its rotation', async () => {
  const floor = box('floor', [1000, 1000, 10], [0, 0, -5], { keepAway: 0 })
  near((await ask([rod('link', 50, 400, [0, 0, 300])], [floor])).numbers[0].value, 100)
  near((await ask([rod('link', 50, 400, [0, 0, 300], { x: 0, y: S, z: 0, w: S })], [floor])).numbers[0].value, 250)
})

test('two corners are measured straight across, in a turned frame too', async () => {
  const at = [130, 140, 0]
  near((await ask([box('a', [100, 100, 100], at)], [box('b', [100, 100, 100], [0, 0, 0], { keepAway: 0 })])).numbers[0].value, 50)
  near((await ask([box('a', [100, 100, 100], [0, 200, 0], { rotation: { x: 0, y: 0, z: Math.sin(Math.PI / 8), w: Math.cos(Math.PI / 8) } })], [box('b', [100, 100, 100], [0, 0, 0], { keepAway: 0 })])).numbers[0].value, 150 - 50 * Math.SQRT2)
})

test('as near as was asked is too near, and one in the other is below 0', async () => {
  const tray = keepAway => box('tray', [100, 100, 10], [0, 0, -5], { keepAway })
  assert.equal((await ask([box('finger', [10, 10, 10], [0, 0, 9])], [tray(5)])).status, 'fail')
  assert.equal((await ask([box('finger', [10, 10, 10], [0, 0, 11])], [tray(5)])).status, 'pass')
  const inside = await ask([box('finger', [10, 10, 10], [0, 0, 2])], [tray(5)])
  assert.equal(inside.status, 'fail')
  near(inside.numbers[0].value, -3)
})

test('the nearest is told first, and every pair that is too near with it, once by its names', async () => {
  const { status, numbers } = await ask([box('hand', [10, 10, 10], [0, 0, 5])], [
    box('wall', [10, 10, 10], [12, 0, 5], { keepAway: 0 }), box('aisle', [10, 10, 10], [0, 60, 5], { keepAway: 100 }), box('aisle', [10, 10, 10], [0, 90, 5], { keepAway: 100 }), box('shelf', [10, 10, 10], [0, 0, 50], { keepAway: 0 })])
  assert.equal(status, 'fail')
  assert.deepEqual(numbers.map(n => [n.between.standing, Math.round(n.value)]), [['wall', 2], ['aisle', 50]])
})

test('with nothing around it is clear', async () => {
  const { status, numbers } = await ask([box('hand', [10, 10, 10], [0, 0, 5])], [])
  assert.deepEqual([status, numbers], ['pass', []])
})

const thing = (name, ...solids) => ({ name, solids: solids.map(({ name: _, ...solid }) => solid) })
function askGap(one, other, needed) {
  const question = { ...contract('examples/gap-between-question.json'), one, other, needed }
  assert.ok(isGapQuestion(question), JSON.stringify(isGapQuestion.errors))
  const said = answer(question)
  assert.ok(isAnswer(said), JSON.stringify(isAnswer.errors))
  return { status: said.status, gap: said.numbers[0].value }
}

test('the gap between two boxes, and just as much as was asked for is enough', () => {
  const a = thing('a', box('', [100, 100, 100], [0, 0, 0])), b = thing('b', box('', [100, 100, 100], [335.1, 0, 0]))
  assert.deepEqual(askGap(a, b, 235.1), { status: 'pass', gap: 235.1 })
  assert.deepEqual(askGap(b, a, 235.2), { status: 'fail', gap: 235.1 })
})

test('the gap to a turned box is measured from its corner', () => {
  const turned = { rotation: { x: 0, y: 0, z: Math.sin(Math.PI / 8), w: Math.cos(Math.PI / 8) } }
  near(askGap(thing('a', box('', [100, 100, 100], [0, 0, 0])), thing('b', box('', [100, 100, 100], [300, 0, 0], turned)), 1).gap, 250 - 50 * Math.SQRT2)
})

test('a tray is its walls and its floor: a part in it is as far as the nearest of them', () => {
  const tray = thing('tray', box('', [300, 200, 10], [0, 0, 5]), box('', [10, 200, 60], [-145, 0, 40]), box('', [10, 200, 60], [145, 0, 40]))
  assert.deepEqual(askGap(thing('part', box('', [40, 40, 40], [100, 0, 60])), tray, 10), { status: 'pass', gap: 20 })
  assert.deepEqual(askGap(thing('part', box('', [40, 40, 40], [100, 0, 30])), tray, 10), { status: 'fail', gap: 0 })
})

test('one in the other is below 0', () => {
  const { status, gap } = askGap(thing('a', box('', [100, 100, 100], [0, 0, 0])), thing('b', box('', [100, 100, 100], [90, 0, 0])), 5)
  assert.equal(status, 'fail')
  near(gap, -10)
})

test('another question or another version is not answered', async () => {
  for (const other of [{ ...example, contractVersion: 1 }, { ...example, question: 'is_cheap' }, { ...example, question: 'toString' }, null]) {
    const said = answer(other)
    assert.equal(said.status, 'blocked')
    assert.ok(isAnswer(said), JSON.stringify(isAnswer.errors))
  }
})

test('it says the version of its package, and imports nothing but Rapier', () => {
  const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  const { version, name, dependencies } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.ok(source.includes(`id: '${name}', version: '${version}'`))
  assert.deepEqual([...source.matchAll(/\bfrom\s+'([^']+)'|\bimport\(\s*'([^']+)'/g)].map(m => m[1] ?? m[2]), ['@dimforge/rapier3d-compat'])
  assert.deepEqual(Object.keys(dependencies), ['@dimforge/rapier3d-compat'])
})

test('two that graze where Rapier gives no distance are told as touching, not thrown out', async () => {
  // A piece of the UR5e's forearm against a wall, as `PoseEvidence.test.js` came upon it.
  const sleeve = rod('sleeve', 48, 85, [414.49657374575427, -84.08312731005152, 420.1269784103609], turnedBack({ x: 0.4927312906199948, y: -0.6130042045885988, z: -0.48137910749527896, w: 0.3869313573073428 }))
  const said = await ask([sleeve], [box('wall', [300, 30, 200], [620, -62, 400], { keepAway: 0 })])
  assert.equal(said.status, 'fail')
  assert.ok(Math.abs(said.numbers[0].value) < 0.3, `${said.numbers[0].value}`)
})
