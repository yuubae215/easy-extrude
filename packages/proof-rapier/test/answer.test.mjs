/** The answers against distances worked out by hand, and against the contract. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import Ajv2020 from 'ajv/dist/2020.js'
import { answer } from '../index.js'

const require = createRequire(import.meta.url)
const contract = path => JSON.parse(readFileSync(require.resolve(`@easy-extrude/proof-contract/${path}`), 'utf8'))
const ajv = new Ajv2020({ strict: true, strictRequired: false, formats: { uri: true } })
const isAnswer = ajv.compile(contract('schema/answer.schema.json')), isQuestion = ajv.compile(contract('schema/pose-is-clear-question.schema.json'))
const example = contract('examples/pose-is-clear-question.json')

const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 }, S = Math.SQRT1_2
const box = (name, size, at, more = {}) => ({ name, shape: { kind: 'box', size: { x: size[0], y: size[1], z: size[2] } }, position: { x: at[0], y: at[1], z: at[2] }, rotation: UPRIGHT, ...more })
const rod = (name, radius, length, at, rotation = UPRIGHT) => ({ name, shape: { kind: 'cylinder', radius, length }, position: { x: at[0], y: at[1], z: at[2] }, rotation })
async function ask(moving, standing, mayTouch = []) {
  const question = { ...example, moving, standing, mayTouch }
  assert.ok(isQuestion(question), JSON.stringify(isQuestion.errors))
  const said = await answer(question)
  assert.ok(isAnswer(said), JSON.stringify(isAnswer.errors))
  return said
}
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

test('another question or another version is not answered', async () => {
  for (const other of [{ ...example, contractVersion: 2 }, { ...example, question: 'is_cheap' }, null]) {
    const said = await answer(other)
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
