import test from 'node:test'
import assert from 'node:assert/strict'
import { carriedFrames, composePose } from './carriedFrames.js'

const at = (x, y, z) => ({ x, y, z })
const HALF = Math.SQRT1_2
const quarterAboutZ = { x: 0, y: 0, z: HALF, w: HALF }
const near = (a, b) => ['x', 'y', 'z'].forEach(k => assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${k}: ${a[k]} ≠ ${b[k]}`))

test('what hangs on the hand is told from the hand, however deep; the rest of the scene is not', () => {
  const carried = carriedFrames('hand', [
    { id: 'lens', parentId: 'camera', position: at(10, 0, 0) },   // listed before its parent
    { id: 'hand', parentId: 'base', position: at(0, 0, 200) },
    { id: 'camera', parentId: 'hand', position: at(0, 75, -110), rotation: quarterAboutZ },
    { id: 'elsewhere', parentId: 'base', position: at(1, 2, 3) },
  ])
  assert.deepEqual([...carried.keys()], ['camera', 'lens'])
  near(carried.get('camera').position, at(0, 75, -110))
  near(carried.get('lens').position, at(0, 85, -110))   // its +X is the hand's +Y
})

test('a frame whose place waits for a value is left out, with what hangs on it', () => {
  const carried = carriedFrames('hand', [
    { id: 'camera', parentId: 'hand', position: { x: 0, y: 0, z: { $variable: 'v' } } },
    { id: 'lens', parentId: 'camera', position: at(1, 0, 0) },
  ])
  assert.equal(carried.size, 0)
})

test('the hand turned: what it carries turns about it', () => {
  const drawn = composePose({ position: at(500, 0, 300), rotation: quarterAboutZ }, { position: at(0, 75, 0), rotation: { x: 0, y: 0, z: 0, w: 1 } })
  near(drawn.position, at(425, 0, 300))
})
