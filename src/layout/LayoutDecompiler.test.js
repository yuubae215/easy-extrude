/**
 * LayoutDecompiler.test.js — scene⇄DSL round-trip contract (ADR-055).
 *
 * Run with:  node --test src/layout/LayoutDecompiler.test.js
 *
 * Mutual up to a normal form:
 *   • Scene fixpoint (the meaningful law):
 *       compileLayout(decompileLayout(compileLayout(dsl)).dsl) ≡ compileLayout(dsl)
 *   • DSL normal form: decompile emits strategy:'manual' + explicit positions.
 *   • Additive Solid `rotation` lets a rotated Solid survive the round-trip.
 *   • Unconvertible scene entities (MeasureLine/ImportedMesh/Profile) are reported,
 *     never silently dropped (PHILOSOPHY #11).
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { compileLayout } from './LayoutCompiler.js'
import { decompileLayout } from './LayoutDecompiler.js'
import { validateLayoutDsl } from './LayoutValidator.js'

const here = dirname(fileURLToPath(import.meta.url))
const factoryLayout = JSON.parse(
  readFileSync(join(here, '../../examples/factory_layout.json'), 'utf8'),
)

test('scene fixpoint: compileLayout∘decompileLayout∘compileLayout ≡ compileLayout (factory)', () => {
  const scene1 = compileLayout(factoryLayout)
  const { dsl } = decompileLayout(scene1)
  const scene2 = compileLayout(dsl)
  assert.deepEqual(scene2, scene1)
})

test('decompiled DSL passes the Layout validator', () => {
  const scene = compileLayout(factoryLayout)
  const { dsl } = decompileLayout(scene)
  const result = validateLayoutDsl(dsl)
  assert.equal(result.valid, true, result.errors.join('\n'))
})

test('normal form: strategy is manual and every entity has an explicit position-bearing shape', () => {
  const scene = compileLayout(factoryLayout)
  const { dsl } = decompileLayout(scene)
  assert.equal(dsl.strategy, 'manual')
  assert.equal(dsl.version, 'layout/1.2')
  for (const e of dsl.entities) {
    if (e.type === 'Solid' || e.type === 'AnnotatedPoint') {
      assert.ok(e.position, `${e.ref} should carry an explicit position`)
    }
  }
})

test('auto-Origin CFs are folded away; user frames reappear under their Solid', () => {
  const scene = compileLayout(factoryLayout)
  const { dsl } = decompileLayout(scene)

  // No CoordinateFrame entity is emitted for the auto-generated Origins — the
  // only ones that survive are the standalone, world-parented robot TF chain
  // (robot_base / flange / tcp, ADR-084 §2, ADR-275), never a folded Solid-child frame.
  const cfEntities = dsl.entities.filter(e => e.type === 'CoordinateFrame')
  assert.deepEqual(cfEntities.map(e => e.ref).sort(), ['robot_base', 'robot_base_flange', 'robot_tcp'])
  assert.equal(cfEntities.find(e => e.ref === 'robot_base').robotRole, 'base')
  assert.equal(cfEntities.find(e => e.ref === 'robot_tcp').robotRole, 'tcp')

  const workbench = dsl.entities.find(e => e.ref === 'workbench')
  assert.deepEqual(workbench.dimensions, { x: 500, y: 300, z: 800 })
  assert.deepEqual(workbench.position, { x: 2800, y: 0, z: 400 })
  assert.equal(workbench.frames.length, 1)
  assert.equal(workbench.frames[0].ref, 'workbench_top')
  assert.deepEqual(workbench.frames[0].translation, { x: 0, y: 0, z: 400 })
})

test('standalone world CF (robot_base / tcp) round-trips via position + rotation (ADR-084 §2)', () => {
  // 45° about +Z, to prove orientation survives the round-trip.
  const s = Math.sin(Math.PI / 8), c = Math.cos(Math.PI / 8)
  const dsl0 = {
    version: 'layout/1.0',
    strategy: 'manual',
    entities: [
      { ref: 'box', type: 'Solid', name: 'Box',
        dimensions: { x: 100, y: 100, z: 100 }, position: { x: 0, y: 0, z: 50 } },
      { ref: 'robot_base', type: 'CoordinateFrame', name: 'robot_base',
        position: { x: -2, y: 2, z: 0 } },
      { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp',
        position: { x: -2, y: 2, z: 500 }, rotation: { x: 0, y: 0, z: s, w: c } },
    ],
  }

  const scene1 = compileLayout(dsl0)
  // The two standalone CFs are world-parented in the scene (parentId null).
  const sceneCFs = scene1.objects.filter(o => o.type === 'CoordinateFrame' && o.parentId === null)
  assert.equal(sceneCFs.length, 2)

  const { dsl } = decompileLayout(scene1)
  const base = dsl.entities.find(e => e.ref === 'robot_base')
  const tcp  = dsl.entities.find(e => e.ref === 'tcp')
  assert.deepEqual(base.position, { x: -2, y: 2, z: 0 })
  assert.equal(base.rotation, undefined)               // identity rotation is omitted (normal form)
  assert.deepEqual(tcp.position, { x: -2, y: 2, z: 500 })
  assert.ok(Math.abs(tcp.rotation.z - s) < 1e-9 && Math.abs(tcp.rotation.w - c) < 1e-9)

  // Schema-clean output (no parentRef / translation / declaredBy leakage).
  assert.equal(validateLayoutDsl(dsl).valid, true, validateLayoutDsl(dsl).errors.join('\n'))

  // Scene fixpoint law (ADR-055).
  assert.deepEqual(compileLayout(dsl), scene1)
})

test('TF-tree CF: tcp as a child of robot_base round-trips via parentRef + local pose (ADR-084 §2 revised)', () => {
  // 45° about +Z as tcp's LOCAL orientation, to prove the local pose survives.
  const s = Math.sin(Math.PI / 8), c = Math.cos(Math.PI / 8)
  const dsl0 = {
    version: 'layout/1.0',
    strategy: 'manual',
    entities: [
      { ref: 'box', type: 'Solid', name: 'Box',
        dimensions: { x: 100, y: 100, z: 100 }, position: { x: 0, y: 0, z: 50 } },
      { ref: 'robot_base', type: 'CoordinateFrame', name: 'robot_base',
        position: { x: -2, y: 2, z: 0 } },
      // tcp is a TF child of robot_base — its position/rotation are LOCAL offsets.
      { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', parentRef: 'robot_base',
        position: { x: 0, y: 0, z: 1 }, rotation: { x: 0, y: 0, z: s, w: c } },
    ],
  }

  const scene1 = compileLayout(dsl0)
  const baseObj = scene1.objects.find(o => o.name === 'robot_base')
  const tcpObj  = scene1.objects.find(o => o.name === 'tcp')
  // robot_base is world-parented; tcp is parented to robot_base (the TF tree).
  assert.equal(baseObj.parentId, null)
  assert.equal(tcpObj.parentId, baseObj.id)
  // The child's stored translation is LOCAL (not the composed world pose).
  assert.deepEqual(tcpObj.translation, { x: 0, y: 0, z: 1 })

  const { dsl } = decompileLayout(scene1)
  const tcp = dsl.entities.find(e => e.ref === 'tcp')
  assert.equal(tcp.parentRef, 'robot_base')            // the parent link survives
  assert.deepEqual(tcp.position, { x: 0, y: 0, z: 1 }) // local offset, unchanged
  assert.ok(Math.abs(tcp.rotation.z - s) < 1e-9 && Math.abs(tcp.rotation.w - c) < 1e-9)

  // Schema-clean + valid (parentRef references an existing entity ref).
  assert.equal(validateLayoutDsl(dsl).valid, true, validateLayoutDsl(dsl).errors.join('\n'))

  // Scene fixpoint law (ADR-055): the parented tree is a fixpoint too.
  assert.deepEqual(compileLayout(dsl), scene1)
})

test('robotRole round-trips, so N robots survive Scene ⇄ DSL (ADR-090)', () => {
  // Two robots whose base frames are NOT distinguishable by name alone — the case
  // the pre-ADR-090 name identity could not express. If the role were dropped in
  // either direction, the second robot would come back as an ordinary frame.
  const dsl0 = {
    version: 'layout/1.0',
    strategy: 'manual',
    entities: [
      { ref: 'box', type: 'Solid', name: 'Box',
        dimensions: { x: 100, y: 100, z: 100 }, position: { x: 0, y: 0, z: 50 } },
      { ref: 'rb1', type: 'CoordinateFrame', name: 'robot_base', robotRole: 'base',
        position: { x: -2, y: 2, z: 0 } },
      { ref: 'tcp1', type: 'CoordinateFrame', name: 'tcp', parentRef: 'rb1', robotRole: 'tcp',
        position: { x: 0, y: 0, z: 1 } },
      { ref: 'rb2', type: 'CoordinateFrame', name: 'robot_base_2', robotRole: 'base',
        position: { x: -2, y: 0, z: 0 } },
      { ref: 'tcp2', type: 'CoordinateFrame', name: 'tcp_2', parentRef: 'rb2', robotRole: 'tcp',
        position: { x: 0, y: 0, z: 1 } },
    ],
  }

  const scene1 = compileLayout(dsl0)
  assert.deepEqual(
    scene1.objects.filter(o => o.robotRole).map(o => [o.name, o.robotRole]),
    [['robot_base', 'base'], ['tcp', 'tcp'], ['robot_base_2', 'base'], ['tcp_2', 'tcp']],
  )

  const { dsl } = decompileLayout(scene1)
  assert.deepEqual(
    dsl.entities.filter(e => e.robotRole).map(e => e.robotRole),
    ['base', 'tcp', 'base', 'tcp'],
  )
  assert.equal(validateLayoutDsl(dsl).valid, true, validateLayoutDsl(dsl).errors.join('\n'))
  // Fixpoint (ADR-055): the roles are carried, not re-derived from names.
  assert.deepEqual(compileLayout(dsl), scene1)
})

test('an ordinary frame emits no robotRole key (roles are declared, never defaulted)', () => {
  const dsl0 = {
    version: 'layout/1.0',
    strategy: 'manual',
    entities: [
      { ref: 'cf', type: 'CoordinateFrame', name: 'station', position: { x: 1, y: 0, z: 0 } },
    ],
  }
  const { dsl } = decompileLayout(compileLayout(dsl0))
  const cf = dsl.entities.find(e => e.ref === 'cf')
  assert.ok(!('robotRole' in cf))
})

test('validator rejects a parentRef that names no entity, a self-parent, or a body on a robot', () => {
  const base = { version: 'layout/1.0', strategy: 'manual', entities: [
    { ref: 'robot_base', type: 'CoordinateFrame', name: 'robot_base', position: { x: 0, y: 0, z: 0 } },
  ] }
  const dangling = { ...base, entities: [ ...base.entities,
    { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', parentRef: 'nope', position: { x: 0, y: 0, z: 0 } } ] }
  assert.equal(validateLayoutDsl(dangling).valid, false)

  const self = { ...base, entities: [ ...base.entities,
    { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', parentRef: 'tcp', position: { x: 0, y: 0, z: 0 } } ] }
  assert.equal(validateLayoutDsl(self).valid, false)

  const onSolid = { version: 'layout/1.0', strategy: 'manual', entities: [
    { ref: 'robot_base', type: 'CoordinateFrame', name: 'robot_base', robotRole: 'base', position: { x: 0, y: 0, z: 0 } },
    { ref: 'box', type: 'Solid', name: 'Box', parentRef: 'robot_base',
      dimensions: { x: 100, y: 100, z: 100 }, position: { x: 0, y: 0, z: 0 } } ] }
  assert.equal(validateLayoutDsl(onSolid).valid, false)
})

test('constraints recover entity / origin / frame ref namespaces', () => {
  const scene = compileLayout(factoryLayout)
  const { dsl } = decompileLayout(scene)
  assert.equal(dsl.constraints.length, 2)
  // The three `above` relations the template once had are unclaimed relations
  // now (ADR-168 S2-2), and come back as such.
  assert.deepEqual(dsl.unclaimedRelations.map(u => [u.subject, u.of, u.cell]), [
    ['base_plate', 'workbench', 'touching:+z'],
    ['container_a', 'workbench', 'touching:+z'],
    ['container_b', 'workbench', 'touching:+z'],
  ])

  // entity→origin namespace
  const power = dsl.constraints.find(c => c.source === 'floor_outlet')
  assert.equal(power.target, 'workbench_origin')
  assert.equal(power.semanticType, 'connects')

  // frame→frame namespace (fixed/fastened)
  const bolt = dsl.constraints.find(c => c.source === 'robot_base')
  assert.equal(bolt.target, 'robot_mount')
  assert.equal(bolt.jointType, 'fixed')
  assert.equal(bolt.semanticType, 'fastened')
})

test('additive rotation: a rotated Solid survives the round-trip', () => {
  // 90° about +Z
  const rot = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }
  const dsl0 = {
    version: 'layout/1.0',
    strategy: 'manual',
    entities: [
      {
        ref: 'box', type: 'Solid', name: 'Box',
        dimensions: { x: 100, y: 200, z: 300 },
        position: { x: 10, y: 20, z: 30 },
        rotation: rot,
      },
    ],
    constraints: [],
  }
  const scene1 = compileLayout(dsl0)
  assert.deepEqual(scene1.objects[0].orientation, rot)

  const { dsl } = decompileLayout(scene1)
  const box = dsl.entities.find(e => e.ref === 'box')
  assert.deepEqual(box.rotation, rot, 'rotation should be recovered into the DSL')

  const scene2 = compileLayout(dsl)
  assert.deepEqual(scene2, scene1, 'scene fixpoint holds for a rotated Solid')
})

test('identity orientation is normalised away (no rotation field)', () => {
  const scene = compileLayout(factoryLayout)
  const { dsl } = decompileLayout(scene)
  for (const e of dsl.entities.filter(e => e.type === 'Solid')) {
    assert.equal('rotation' in e, false, `${e.ref} should omit identity rotation`)
  }
})

test('unconvertible scene entities are reported, never silently dropped', () => {
  const scene = compileLayout(factoryLayout)
  // Inject entities the Layout DSL cannot express.
  scene.objects.push({ type: 'MeasureLine', id: 'ml_1', name: 'span', p1: { x: 0, y: 0, z: 0 }, p2: { x: 1, y: 0, z: 0 } })
  scene.objects.push({ type: 'ImportedMesh', id: 'im_1', name: 'cad', positions: '', normals: null, indices: null, offset: { x: 0, y: 0, z: 0 } })

  const { dsl, warnings } = decompileLayout(scene)
  assert.equal(warnings.length, 2)
  assert.ok(warnings.some(w => w.id === 'ml_1' && w.type === 'MeasureLine'))
  assert.ok(warnings.some(w => w.id === 'im_1' && w.type === 'ImportedMesh'))
  // The convertible remainder still round-trips.
  assert.equal(dsl.entities.some(e => e.ref === 'workbench'), true)
})

test('decompileLayout throws on a non-object scene', () => {
  assert.throws(() => decompileLayout(null), /non-null object/)
})

test('the tool mount declaration round-trips — a saved mount is not re-read as a legacy tcp (ADR-151)', () => {
  // The mount is the parent: the flange (ADR-275). An ADR-151 file says it with `mountedOn` under
  // the base; read as the older base-relative shape, the scene-entry upgrade would reset the user's
  // mount to the default — silently losing it on every save.
  const dsl0 = {
    version: 'layout/1.0',
    strategy: 'manual',
    entities: [
      { ref: 'box', type: 'Solid', name: 'Box',
        dimensions: { x: 100, y: 100, z: 100 }, position: { x: 0, y: 0, z: 50 } },
      { ref: 'rb', type: 'CoordinateFrame', name: 'robot_base', robotRole: 'base',
        position: { x: -2000, y: 2000, z: 0 } },
      { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', parentRef: 'rb', robotRole: 'tcp',
        mountedOn: 'flange', position: { x: 0, y: 0, z: 180 } },
      { ref: 'cf', type: 'CoordinateFrame', name: 'station', position: { x: 1, y: 0, z: 0 } },
    ],
  }
  const scene1 = compileLayout(dsl0)
  assert.deepEqual(
    scene1.objects.filter(o => o.type === 'CoordinateFrame' && o.name !== 'Origin')
      .map(o => [o.name, scene1.objects.find(p => p.id === o.parentId)?.name ?? null, o.mountedOn ?? null]),
    [['robot_base', null, null], ['Flange', 'robot_base', null], ['tcp', 'Flange', null], ['station', null, null]],
  )
  const { dsl } = decompileLayout(scene1)
  const flange = dsl.entities.find(e => e.robotRole === 'flange'), tcp = dsl.entities.find(e => e.ref === 'tcp')
  assert.deepEqual([tcp.parentRef, tcp.position], [flange.ref, { x: 0, y: 0, z: 180 }])
  // Where the flange is follows from the arm: the file says no place for it.
  assert.ok(!('position' in flange))
  assert.ok(dsl.entities.every(e => !('mountedOn' in e)))
  assert.equal(validateLayoutDsl(dsl).valid, true, validateLayoutDsl(dsl).errors.join('\n'))
  assert.deepEqual(compileLayout(dsl), scene1)
})

test('the tcp hand round-trips Layout DSL → scene → DSL, and an undeclared hand stays absent (ADR-152 D3)', () => {
  const hand = {
    kind: 'parallelJaw', maxOpening: 60, fingerClearance: 10,
    body: { kind: 'cylinder', radius: 32, length: 78 },
    fingers: { length: 72, thickness: 12, width: 21 },
  }
  const dsl0 = {
    version: 'layout/1.0',
    strategy: 'manual',
    entities: [
      { ref: 'rb', type: 'CoordinateFrame', name: 'robot_base', robotRole: 'base', position: { x: 0, y: 0, z: 0 } },
      { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', parentRef: 'rb', robotRole: 'tcp',
        mountedOn: 'flange', position: { x: 0, y: 0, z: 150 }, hand },
      { ref: 'tcp2', type: 'CoordinateFrame', name: 'tcp2', parentRef: 'rb', robotRole: 'tcp',
        mountedOn: 'flange', position: { x: 0, y: 0, z: 150 } },
    ],
  }
  assert.equal(validateLayoutDsl(dsl0).valid, true, validateLayoutDsl(dsl0).errors.join('\n'))
  const scene1 = compileLayout(dsl0)
  const { dsl } = decompileLayout(scene1)
  assert.deepEqual(dsl.entities.find(e => e.ref === 'tcp').hand, hand)
  assert.ok(!('hand' in dsl.entities.find(e => e.ref === 'tcp2')), 'undeclared is not filled in with a default')
  assert.deepEqual(compileLayout(dsl), scene1)
})

// ── A tray is one body: outer + inner survive the round trip (ADR-155 D2) ───────

const TRAY_DSL = {
  version: 'layout/1.0',
  meta: { name: 'tray' },
  strategy: 'manual',
  entities: [
    {
      ref: 'bin', type: 'Solid', name: 'bin',
      dimensions: { x: 200, y: 150, z: 150 }, innerDimensions: { x: 184, y: 134, z: 140 },
      position: { x: 0, y: 0, z: 75 },
    },
    { ref: 'box', type: 'Solid', name: 'box', dimensions: { x: 10, y: 10, z: 10 }, position: { x: 500, y: 0, z: 5 } },
  ],
  constraints: [],
}

test('the name of a look rides compile → scene → decompile, also one this version does not have (ADR-264)', () => {
  const withLook = look => ({ ...TRAY_DSL, entities: [{ ...TRAY_DSL.entities[0], look }, TRAY_DSL.entities[1]] })
  const scene = compileLayout(withLook('from_a_newer_version'))
  assert.equal('look' in scene.objects.find(o => o.name === 'box'), false)
  const { dsl } = decompileLayout(scene)
  assert.equal(dsl.entities.find(e => e.ref === 'bin').look, 'from_a_newer_version')
  assert.equal(validateLayoutDsl(withLook(3)).valid, false)
})

test('innerDimensions rides compile → scene → decompile, and a solid body gets no key (原則 #31)', () => {
  const scene = compileLayout(TRAY_DSL)
  assert.deepEqual(scene.objects.find(o => o.name === 'bin').innerDimensions, { x: 184, y: 134, z: 140 })
  assert.equal('innerDimensions' in scene.objects.find(o => o.name === 'box'), false)
  const { dsl: back } = decompileLayout(scene)
  assert.deepEqual(back.entities.find(e => e.ref === 'bin').innerDimensions, { x: 184, y: 134, z: 140 })
  assert.equal('innerDimensions' in back.entities.find(e => e.ref === 'box'), false)
})

test('the validator refuses a cavity that does not fit, and a tray with W < D (ADR-155 D4)', () => {
  const withBin = bin => ({ ...TRAY_DSL, entities: [{ ...TRAY_DSL.entities[0], ...bin }] })
  assert.equal(validateLayoutDsl(TRAY_DSL).valid, true)
  const tooBig = validateLayoutDsl(withBin({ innerDimensions: { x: 200, y: 134, z: 140 } }))
  assert.equal(tooBig.valid, false)
  assert.match(tooBig.errors.join('\n'), /inner W/)
  const turned = validateLayoutDsl(withBin({ dimensions: { x: 150, y: 200, z: 150 }, innerDimensions: { x: 134, y: 184, z: 140 } }))
  assert.equal(turned.valid, false)
  assert.match(turned.errors.join('\n'), /W ≥ D/)
  // A plain Solid with W < D is fine — the normal form is a TRAY rule.
  const plain = validateLayoutDsl({ ...TRAY_DSL, entities: [TRAY_DSL.entities[1], { ...TRAY_DSL.entities[1], ref: 'tall', dimensions: { x: 10, y: 50, z: 10 } }] })
  assert.equal(plain.valid, true)
})
