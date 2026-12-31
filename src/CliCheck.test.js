import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const PALLET = 'examples/layout_palletizing.json'
const CELL = 'examples/cell_robotics_context.json'
const run = (...args) => {
  const r = spawnSync(process.execPath, ['cli/index.js', 'check', ...args], { cwd: ROOT, encoding: 'utf8' })
  return { code: r.status, out: r.stdout, err: r.stderr }
}
const answer = (r) => JSON.parse(r.out)

test('one robot and one part of a layout: both questions, as JSON, exit 0', () => {
  const r = run(PALLET, '--target', 'box_1', '--pre-grasp', '100', '--json')
  assert.equal(r.code, 0, r.err)
  const a = answer(r)
  assert.equal(a.status, 'pass')
  assert.deepEqual(a.results.map(x => [x.kind, x.status, x.from]), [['robot_reach', 'pass', 'layout'], ['collision_free', 'pass', 'layout']])
  assert.ok(a.results[1].detail.ok < a.results[1].detail.reached)
})

test('--move changes the answer and leaves the file alone; a miss is exit 2', () => {
  const before = readFileSync(join(ROOT, PALLET), 'utf8')
  const r = run(PALLET, '--target', 'box_1', '--move', 'box_1=0,5000,0', '--json')
  assert.equal(r.code, 2)
  assert.deepEqual(answer(r).results.map(x => x.status), ['fail', 'blocked'])
  assert.equal(readFileSync(join(ROOT, PALLET), 'utf8'), before)
})

test('the checks of a file: recorded numbers are said to be recorded', () => {
  const r = run(CELL)
  assert.equal(r.code, 2)
  assert.equal(r.out.match(/not measured from the layout/g).length, 3)
})

test('nothing fails but something is blocked: exit 3', () => {
  const doc = JSON.parse(readFileSync(join(ROOT, CELL), 'utf8'))
  doc.specification.layout.entities.find(e => e.robotRole === 'base').robotModel = undefined
  doc.acceptance = [{ ref: 'a', mode: 'static', predicate: { kind: 'robot_reach', robot: 'robot_base', target: 'workpiece' } }]
  const file = join(mkdtempSync(join(tmpdir(), 'ee-check-')), 'cell.json')
  writeFileSync(file, JSON.stringify(doc))
  const r = run(file)
  assert.equal(r.code, 3, r.err)
  assert.match(r.out, /needs:/)
})

test('what cannot be judged says why, exit 1', () => {
  for (const [args, why] of [
    [[PALLET], /holds no checks/],
    [[PALLET, '--target', 'nobody'], /nobody/],
    [[PALLET, '--target', 'box_1', '--move', 'box_1=5'], /--move needs/],
    [[PALLET, '--target', 'box_1', '--pre-grasp', 'far'], /number of mm/],
    [[PALLET, '--clearance', '5'], /go with --target/],
    [[PALLET, '--people-clearance', '5'], /go with --target/],
    [[PALLET, '--grip-depth', '30'], /go with --target/],
    [[PALLET, '--target', 'box_1', '--put-at', 'nowhere'], /place "nowhere" is not an entity/],
    [['no/such/file.json'], /cannot read/],
  ]) {
    const r = run(...args)
    assert.equal(r.code, 1, args.join(' '))
    assert.match(r.err, why)
    assert.equal(r.out, '')
  }
})

test('a line people walk on is part of the answer, and --move moves the line (ADR-197 D11)', () => {
  const layout = JSON.parse(readFileSync(join(ROOT, PALLET), 'utf8'))
  const { x, y } = layout.entities.find(e => e.ref === 'box_1').position
  layout.entities.push({ ref: 'aisle', type: 'AnnotatedLine', name: 'aisle', placeType: 'Route', traffic: { kind: 'people', width: 800 },
    vertices: [{ x: x - 2000, y: y + 9000 }, { x: x + 2000, y: y + 9000 }] })
  const file = join(mkdtempSync(join(tmpdir(), 'ee-check-')), 'cell.json')
  writeFileSync(file, JSON.stringify(layout))
  const far = run(file, '--target', 'box_1')
  assert.equal(far.code, 0, far.err)
  assert.match(far.out, /no pose of the arm reaches “aisle”, where people walk/)
  const over = answer(run(file, '--target', 'box_1', '--people-clearance', '50', '--move', 'aisle=0,-9000,0', '--json'))
  assert.equal(over.status, 'fail')
  assert.ok(over.results[1].violations.some(v => v.by === 'aisle'))
})

test('--grip-depth and --put-at ask one hold for both places, in words (ADR-214)', () => {
  const at = (x, y, z) => ({ x, y, z })
  const layout = { version: 'layout/1.1', strategy: 'manual', entities: [
    { ref: 'base', type: 'CoordinateFrame', name: 'base', robotRole: 'base', robotModel: 'ur5e', position: at(0, 0, 400) },
    { ref: 'tcp', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', mountedOn: 'flange', parentRef: 'base', position: at(0, 0, 200),
      hand: { kind: 'parallelJaw', maxOpening: 100, fingerClearance: 10, body: { kind: 'cylinder', radius: 40, length: 90 }, fingers: { length: 110, thickness: 10, width: 20 } } },
    { ref: 'part', type: 'Solid', name: 'part', position: at(620, 0, 380), dimensions: at(120, 80, 60) },
    { ref: 'belt', type: 'Solid', name: 'belt', position: at(620, 600, 150), dimensions: at(400, 300, 300) },
    { ref: 'spot', type: 'CoordinateFrame', name: 'spot', parentRef: 'belt', position: at(0, 0, 150), putPlace: {} },
  ] }
  const file = join(mkdtempSync(join(tmpdir(), 'ee-check-')), 'cell.json')
  writeFileSync(file, JSON.stringify(layout))
  const r = run(file, '--target', 'part', '--grip-depth', '30', '--put-at', 'spot')
  assert.equal(r.code, 0, r.err + r.out)
  assert.match(r.out, /PASS +can_grip\n +works in \d+ of 96 ways to hold it/)
  assert.match(r.out, /PASS +can_place\n +\d+ of the \d+ ways that pick it up also put it down/)
  assert.match(r.out, /this answer leaves out: .*the way there/)
  const noDepth = run(file, '--target', 'part', '--put-at', 'spot')
  assert.equal(noDepth.code, 3)
  assert.match(noDepth.out, /needs: how deep the fingers must hold/)
  assert.equal(answer(run(file, '--target', 'part', '--grip-depth', '30', '--put-at', 'spot', '--move', 'belt=0,2000,0', '--json')).status, 'fail')
})

test('a file that shows more than its layout holds: "touches nothing" is not said over it (ADR-243)', () => {
  const doc = JSON.parse(readFileSync(join(ROOT, CELL), 'utf8'))
  const part = doc.specification.layout.entities.find(e => e.ref === 'workpiece').position
  const dir = mkdtempSync(join(tmpdir(), 'ee-check-'))
  const ask = (objects) => {
    const file = join(dir, 'cell.ctx.json')
    writeFileSync(file, JSON.stringify({ ...doc, ...(objects ? { onScreen: { version: '1.5', objects, links: [] } } : {}) }))
    return answer(run(file, '--target', 'workpiece', '--json')).results.find(r => r.kind === 'collision_free')
  }
  assert.equal(ask(null).status, 'pass')
  const box = ask([{ type: 'Solid', id: 'b', name: 'Post' }])
  assert.deepEqual([box.status, box.needs], ['blocked', ['"Post" is only on the screen — add it to the requirements so the arm is checked against it']])
  const shape = (offset) => {
    const f = new Float32Array([-400, -400, -400, 400, 400, 400, 0, 0, 0])
    return [{ type: 'ImportedMesh', id: 'm', name: 'Frame', positions: Buffer.from(f.buffer).toString('base64'), normals: null, indices: null, offset }]
  }
  assert.deepEqual([ask(shape({ x: part.x + 90000, y: 0, z: 0 })).status, ask(shape(part)).status], ['pass', 'blocked'])
})

test('a name the app does not know is said beside the answer, which stays as it was', () => {
  const doc = JSON.parse(readFileSync(join(ROOT, CELL), 'utf8'))
  doc.requirements[0].wieght = 2
  const file = join(mkdtempSync(join(tmpdir(), 'ee-check-')), 'cell.json')
  writeFileSync(file, JSON.stringify(doc))
  const said = run(file, '--json'), plain = run(CELL, '--json')
  assert.match(said.err, /does not know: requirements\.\S+\.wieght/)
  assert.equal(plain.err, '')
  assert.deepEqual(answer(said).results, answer(plain).results)
})
