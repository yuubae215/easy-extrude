/** ADR-264 — which of the two is drawn, the look or the box, and that the box is what is pressed either way. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { BODY_LOOKS } from '../domain/bodyLooks.js'
import { repoPath } from '../census/sources.js'
import { bringLook, lookNow, WornLook } from './bodyLook.js'

const file = async (name) => { const b = readFileSync(repoPath(`public/looks/${name}.glb`)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }
const cornersOf = ({ x, y, z }, at = new THREE.Vector3(), turn = new THREE.Quaternion()) =>
  [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
    .map(([a, b, c]) => new THREE.Vector3(a * x / 2, b * y / 2, c * z / 2).applyQuaternion(turn).add(at))
const { bench, tray } = BODY_LOOKS
await bringLook('bench', file)
await bringLook('tray', file)

/** A box as `MeshView` holds it, without the screen that one needs. */
function body() {
  const material = new THREE.MeshStandardMaterial(), box = new THREE.Mesh(new THREE.BufferGeometry(), material)
  return { box, material, look: new WornLook(box, material) }
}

test('a box wears its look at once, goes where it goes, and is itself again at another size', () => {
  const { box, material, look } = body()
  look.set('bench')
  assert.equal(look.drawn, null, 'there is no box yet')
  look.sync(cornersOf(bench.size), null)
  assert.equal(look.drawn, 'bench')
  assert.ok(box.material !== material && box.material.transparent && box.material.opacity > 0 && box.material.opacity < 0.3, 'the box that is judged stays, faint')
  assert.equal(box.children[0].material, material, 'hover, selection and violation light the look')
  assert.equal(material.vertexColors, true)

  const at = new THREE.Vector3(700, -50, 170), turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)
  look.sync(cornersOf(bench.size, at, turn), null)
  box.updateMatrixWorld()
  const [worn] = box.children, got = new THREE.Box3().setFromObject(worn), want = new THREE.Box3().setFromPoints(cornersOf(bench.size, at, turn))
  assert.ok(got.min.distanceTo(want.min) < 0.2 && got.max.distanceTo(want.max) < 0.2, JSON.stringify([got, want]))

  look.sync(cornersOf({ ...bench.size, x: bench.size.x + 10 }), null)
  assert.equal(look.drawn, null)
  assert.deepEqual([box.material === material, material.vertexColors, box.castShadow, box.children.length], [true, false, true, 0])
  look.sync(cornersOf(bench.size), null)
  assert.equal(look.drawn, 'bench')
  look.set(null)
  assert.equal(look.drawn, null)
})

test('the look itself is never pressed', () => {
  const { box, look } = body()
  look.set('bench')
  look.sync(cornersOf(bench.size), null)
  box.updateMatrixWorld()
  assert.deepEqual(new THREE.Raycaster(new THREE.Vector3(1000, 0, 330), new THREE.Vector3(-1, 0, 0)).intersectObject(box.children[0]), [])
})

test('a tray wears its look only with that cavity; the shape outlives the one who wore it', () => {
  const { box, look } = body()
  let gone = false
  lookNow('tray').addEventListener('dispose', () => { gone = true })
  look.set('tray')
  look.sync(cornersOf(tray.size), null)
  assert.equal(look.drawn, null, 'a full box of the size is no tray')
  look.sync(cornersOf(tray.size), tray.inner)
  assert.equal(look.drawn, 'tray')
  look.dispose()
  assert.deepEqual([box.children.length, gone], [0, false])
})

test('a look that does not come leaves the box, and is asked for again', async () => {
  const warn = console.warn, said = []
  console.warn = (...a) => said.push(a.join(' '))
  try { await bringLook('guide', async () => { throw new Error('offline') }) } finally { console.warn = warn }
  assert.match(said.join(), /"guide" did not come.*offline/)
  assert.equal(lookNow('guide'), null)
  await bringLook('guide', file)
  assert.ok(lookNow('guide'))
})
