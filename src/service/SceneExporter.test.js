/** The exported scene file keeps what a frame declares: a robot opened from it is the same robot (ADR-220 D11). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import { exportScene } from './SceneExporter.js'
import { serializeScene } from './SceneSerializer.js'

test('both files that keep a scene say the same about a robot, its hand and a camera', () => {
  const base = Object.assign(new CoordinateFrame('base', 'Robot', null, null), { robotRole: 'base', robotModel: 'ur5e', transfers: [{ from: 'a', to: 'b' }] })
  const tcp = Object.assign(new CoordinateFrame('tcp', 'tcp', 'base', null), { robotRole: 'tcp', mountedOn: 'flange', hand: { kind: 'suction' } })
  const camera = Object.assign(new CoordinateFrame('camera', 'camera', null, null), { camera: { fovHalfAngles: { x: 0.5, y: 0.4 } }, declaredBy: 'integrator' })
  const scene = { objects: new Map([base, tcp, camera].map(f => [f.id, f])), links: new Map(), getObject: () => null }
  const declared = ({ objects }) => objects.map(({ id, declaredBy, robotRole, frameRole, mountedOn, hand, robotModel, transfers, camera }) =>
    ({ id, declaredBy, robotRole, frameRole, mountedOn, hand, robotModel, transfers, camera }))
  const out = declared(exportScene(/** @type {any} */ (scene), () => null))
  assert.deepEqual(out, declared(serializeScene(/** @type {any} */ (scene))))
  assert.deepEqual([out[0].robotRole, out[0].robotModel, out[1].mountedOn, out[2].camera.fovHalfAngles.x], ['base', 'ur5e', 'flange', 0.5])
})
