/** ADR-263 — the door for an AI: what it is told is what the bar shows, and nothing it does decides. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openCell } from '../mcp/cell.js'
import { armFromUrdf } from './context/ArmPreconditions.js'
import { manyTrialSession } from './context/ManyTrialSession.js'
import { validateContext } from './context/ContextValidator.js'
import { writeBox } from './context/DrawnRange.js'
import { sensingCheckFor } from './context/SensingCheckOffers.js'
import { equipmentFile } from './context/Equipment.js'
import { supplyWords } from './view/SupplyWords.js'
import { robotModelById } from './domain/robotModel.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const CELL = 'cell_together_context.json'
const source = () => JSON.parse(readFileSync(join(ROOT, 'examples', CELL), 'utf8'))
const BETTER = { v_opening: 128, v_lift: 136 }

function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'ee-mcp-'))
  copyFileSync(join(ROOT, 'examples', CELL), join(dir, CELL))
  return dir
}

/** The server as a client starts it, spoken to in the protocol's own lines. */
async function connected(t, dir) {
  const server = spawn(process.execPath, [join(ROOT, 'mcp/index.js'), '--dir', dir], { stdio: ['pipe', 'pipe', 'inherit'] })
  t.after(() => server.kill())
  const waiting = new Map()
  createInterface({ input: server.stdout }).on('line', line => { const m = JSON.parse(line); waiting.get(m.id)?.(m) })
  const say = (m) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)
  let id = 0
  const ask = (method, params) => new Promise(done => { waiting.set(++id, done); say({ id, method, params }) })
  const hello = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
  say({ method: 'notifications/initialized' })
  return {
    hello: hello.result,
    tools: async () => (await ask('tools/list', {})).result.tools,
    call: async (name, args) => {
      const { result } = await ask('tools/call', { name, arguments: args })
      const { text } = result.content[0]
      return result.isError ? { error: text } : JSON.parse(text)
    },
  }
}

test('an AI reads a cell, finds what does, and leaves it in a copy where nothing is decided', async (t) => {
  const dir = folder(), before = readFileSync(join(dir, CELL), 'utf8')
  const { hello, tools, call } = await connected(t, dir)
  assert.match(hello.instructions, /the person decides/)
  assert.deepEqual((await tools()).map(x => [x.name, x.annotations.readOnlyHint]), [['list_cells', true], ['read_cell', true], ['try_values', true], ['find_values', true], ['try_equipment', true], ['keep_values', false]])

  assert.deepEqual((await call('list_cells', {})).files, [CELL])
  const cell = await call('read_cell', { file: CELL })
  assert.equal(cell.now.says, '5 of 11 say yes')
  assert.deepEqual(cell.values.find(v => v.ref === 'v_opening'), { ref: 'v_opening', means: 'Between the open fingers', unit: 'mm', from: 60, to: 160, step: 0.5, decided: 124, startsAt: 124 })
  assert.match(cell.notMeasured.join(), /Mass of the part: 0.8 kg/)

  const found = await call('find_values', { file: CELL })
  assert.equal(found.says, 'All 11 say yes')
  assert.deepEqual(Object.fromEntries(found.changes.map(c => [c.ref, c.to])), BETTER)
  assert.equal(found.answers.find(a => a.ref === 'r_cycle_time').provisional, true)

  assert.match(found.partsInTray, /^1 of 4 parts can be taken now/, 'every answer is yes, and that is not all there is to say')

  const kept = await call('keep_values', { file: CELL, sets: [{ values: BETTER, note: 'fewest changes' }, { values: { v_opening: 130 }, note: 'one change, one no' }] })
  assert.deepEqual(kept.kept.map(k => [k.name, k.says, k.notYes.length]), [['A', 'All 11 say yes', 0], ['B', '10 of 11 say yes', 1]])
  assert.equal(readFileSync(join(dir, CELL), 'utf8'), before, 'the file itself is not touched')
  const { valueSets, ...rest } = JSON.parse(readFileSync(kept.wrote, 'utf8'))
  assert.deepEqual(rest, source(), 'the copy differs in the sets alone')
  assert.deepEqual(valueSets.map(s => [s.ref, s.note, s.by]), [['set_1', 'AI: fewest changes', undefined], ['set_2', 'AI: one change, one no', undefined]])
  assert.deepEqual(validateContext({ ...rest, valueSets }).errors, [])

  // A copy of a copy takes the next name: nothing that is there is written over.
  const again = await call('keep_values', { file: 'cell_together_context.ai-1.json', sets: [{ values: { v_opening: 126 }, note: 'between' }] })
  assert.match(again.wrote, /cell_together_context\.ai-2\.json$/)
  assert.equal(again.kept[0].name, 'C')
})

test('of a cell with a drawn box, only what lies in the box is proposed (ADR-270)', async (t) => {
  const dir = folder(), box = { x: [-60, 60], y: [-70, 70], height: [300, 330] }
  writeFileSync(join(dir, CELL), JSON.stringify(writeBox(source(), 'tray', box)))
  const { call } = await connected(t, dir)
  const sides = (await call('read_cell', { file: CELL })).values.filter(v => /^v_(tray|bench)_/.test(v.ref)).map(v => [v.ref, v.from, v.to])
  assert.deepEqual(sides.sort(), [['v_bench_height', 300, 330], ['v_tray_x', -60, 60], ['v_tray_y', -70, 70]])
  const found = await call('find_values', { file: CELL })
  assert.equal(found.says, 'All 11 say yes')
  for (const { ref, to } of found.changes) { const side = sides.find(s => s[0] === ref); if (side) assert.ok(to >= side[1] && to <= side[2], `${ref} ${to}`) }
  assert.match((await call('try_values', { file: CELL, values: { v_bench_height: 380 } })).error ?? '', /300.*330/)
})

test('what cannot be done is said, and writes nothing', async (t) => {
  const dir = folder(), outside = folder()
  writeFileSync(join(dir, 'layout.json'), '{"entities": []}')
  symlinkSync(join(outside, CELL), join(dir, 'link.json'))
  mkdirSync(join(dir, '.hidden'))
  copyFileSync(join(dir, CELL), join(dir, '.hidden', CELL))
  const { call } = await connected(t, dir)
  assert.deepEqual((await call('list_cells', {})).files, [CELL])
  const files = readdirSync(dir)
  for (const [tool, args, why] of [
    ['try_values', { file: join(outside, CELL), values: {} }, /There is no/],
    ['try_values', { file: 'link.json', values: {} }, /There is no/],
    ['try_values', { file: '../../etc/passwd', values: {} }, /There is no/],
    ['try_values', { file: 'layout.json', values: {} }, /not a requirements file/],
    ['try_values', { file: CELL, values: { v_nobody: 1 } }, /not a value of this cell/],
    ['try_values', { file: CELL, values: { v_opening: 9999 } }, /60 to 160 mm/],
    ['find_values', { file: CELL, fixed: ['v_nobody'] }, /not a value of this cell/],
    ['keep_values', { file: CELL, sets: [{ values: BETTER, note: ' ' }] }, /note/],
    ['keep_values', { file: CELL, sets: [{ values: BETTER, note: 'a' }, { values: BETTER, note: 'b' }] }, /kept already/],
  ]) assert.match((await call(tool, args)).error ?? 'no error', why, `${tool} ${JSON.stringify(args)}`)
  assert.deepEqual(readdirSync(dir), files)
})

test('every hand of the list is tried from close up, and the one that does is left in a copy of its own', async (t) => {
  const dir = folder(), before = readFileSync(join(dir, CELL), 'utf8')
  // The person's own hand, as the app exports the list: it is tried with the built-in ones.
  const mine = { kind: 'hand', model: 'Our gripper', rev: 1, on: '2027-01-02', basis: 'measured', from: 'us', values: { position: { z: 200 }, hand: { kind: 'parallelJaw', maxOpening: 50 } } }
  writeFileSync(join(dir, 'list.json'), JSON.stringify(equipmentFile([mine, { kind: 'hand' }])))
  const { call } = await connected(t, dir)
  assert.deepEqual((await call('list_cells', {})).files, [CELL], 'a list is no cell')

  const all = await call('try_equipment', { file: CELL, kind: 'hand' })
  assert.deepEqual(all.askedInThisOrder, ['part and hand', 'camera', 'arm', 'surroundings'])
  assert.deepEqual(all.reached.map(h => h.hand), ['Robotiq 2F-140', 'OnRobot RG2', 'Robotiq 2F-85'])
  assert.deepEqual([all.reached[0].says, all.reached[0].stopsAt, all.reached[0].because.map(b => b.ref)], ['10 of 11 say yes', 'arm', ['a_can_carry']])
  const why = (model) => all.stopsCloseUp.find(h => h.hand === model).because[0]
  assert.match(why('Our gripper').why, /the hand opens to 50 mm/)
  assert.equal(why('Convum SGS PJG80').answer, 'cannot tell', 'a cup is not a no: the check asks a depth for fingers')
  assert.deepEqual(all.notRead, ['list.json: 1 rows cannot be read'])

  const equipment = { hand: 'robotiq 2f-140' }
  const found = await call('find_values', { file: CELL, equipment })
  assert.equal(found.says, 'All 11 say yes')
  assert.deepEqual(found.changes.map(c => [c.ref, c.to]), [['v_lift', 136]])
  assert.equal(found.answers.find(a => a.ref === 'r_fingers_stay_stiff').formulaOfTheDeviceBefore, true)

  const kept = await call('keep_values', { file: CELL, equipment, sets: [{ values: { v_lift: 136 }, note: 'only the lift changes' }] })
  assert.deepEqual(kept.took, [{ hand: 'Robotiq 2F-140', version: 3, sets: { v_hand_length: 220.9, v_opening: 140 }, formulaOfTheDeviceBefore: ['r_fingers_stay_stiff'] }])
  const copy = JSON.parse(readFileSync(kept.wrote, 'utf8'))
  assert.equal(copy.valueSets[0].note, 'AI: Robotiq 2F-140: only the lift changes')
  assert.deepEqual((await openCell(copy)).answer(copy.valueSets[0].values).answers.map(a => [a.ref, a.answer]), found.answers.map(a => [a.ref, a.answer]), 'the copy answers what the trial did')
  assert.equal(readFileSync(join(dir, CELL), 'utf8'), before)

  const files = readdirSync(dir)
  for (const [tool, args, why] of [
    ['try_values', { file: CELL, values: {}, equipment: { hand: 'nobody' } }, /no hand "nobody". It has .*Our gripper/],
    ['try_values', { file: CELL, values: { v_opening: 120 }, equipment }, /v_opening is 140 mm with Robotiq 2F-140/],
    ['try_values', { file: CELL, values: {}, equipment, on: { hand: 'bench' } }, /"bench" is no hand of this cell. There is tcp/],
    ['try_values', { file: CELL, values: {}, equipment: { arm: 'x' } }, /arm/],
  ]) assert.match((await call(tool, args)).error ?? 'no error', why)
  assert.deepEqual(readdirSync(dir), files)
})

test('the cameras are tried with the hand that was found, each with its own picture', async (t) => {
  const dir = folder()
  const at = (distance) => ({ kind: 'camera', model: `Ours to ${distance}`, rev: 1, on: '2027-01-02', basis: 'measured', from: 'us',
    values: { camera: { fovHalfAngles: { horizontal: 0.2, vertical: 0.168 }, resolution: { width: 2600, height: 2100 }, depthRange: { near: 100, far: distance } } } })
  writeFileSync(join(dir, 'list.json'), JSON.stringify(equipmentFile([at(900), at(480)])))
  const { call } = await connected(t, dir)
  const equipment = { hand: 'Robotiq 2F-140' }, values = { v_lift: 136 }
  const all = await call('try_equipment', { file: CELL, kind: 'camera', equipment, values })
  assert.deepEqual([all.askedInThisOrder[0], all.with], ['camera', 'Robotiq 2F-140'])
  assert.deepEqual(all.reached.map(c => [c.camera, c.says]), [['Ours to 900', 'All 11 say yes']])
  const stops = Object.fromEntries(all.stopsCloseUp.map(c => [c.camera, c]))
  assert.match(stops['RealSense D435'].because[0].why, /1\.466 px\/mm — needs at least 12/, 'the pixels of this camera, not those of the one before')
  assert.match(stops['Zivid 2+ M60'].because[0].why, /does not say how many pixels/)
  assert.deepEqual(stops['Basler a2A2440 + 16 mm lens'].wouldDo, { v_picture_distance: ['306 to 388 mm'] })
  assert.match(stops['Ours to 480'].wouldDo.v_picture_distance[0], /to 4\d\d(\.\d)? mm$/, 'nearer, it does')

  const both = { ...equipment, camera: 'Ours to 900' }
  const tried = await call('try_values', { file: CELL, equipment: both, values })
  const kept = await call('keep_values', { file: CELL, equipment: both, sets: [{ values, note: 'both' }] })
  const copy = JSON.parse(readFileSync(kept.wrote, 'utf8'))
  assert.equal(copy.valueSets[0].note, 'AI: Robotiq 2F-140 and Ours to 900: both')
  assert.deepEqual((await openCell(copy)).answer(copy.valueSets[0].values).answers.map(a => [a.ref, a.answer, a.why?.[0]]), tried.answers.map(a => [a.ref, a.answer, a.why?.[0]]))
})

test('with the arm given, only the places a person allowed are moved; with it open, the arms are compared', async (t) => {
  const dir = folder(), doc = source()
  doc.specification.layout.entities.find(e => e.ref === 'conveyor').position.y = 820   // too far for a UR5e
  writeFileSync(join(dir, 'far.json'), JSON.stringify(doc))
  const { call } = await connected(t, dir)
  const equipment = { hand: 'Robotiq 2F-140' }, values = { v_lift: 136 }, file = 'far.json'
  assert.deepEqual((await call('read_cell', { file })).things.find(x => x.ref === 'tray'), { ref: 'tray', name: 'Tray', standsOn: ['bench'] })

  const arms = await call('try_equipment', { file, kind: 'arm', equipment, values })
  const says = Object.fromEntries(arms.reached.map(a => [a.arm, a]))
  assert.deepEqual([says.UR20.says, says.UR20.because.map(b => b.ref)], ['All 10 say yes, 1 cannot be told yet', ['a_joints_keep_up']])
  assert.match(says.UR5e.says, /^6 of 11/)

  const move = [{ things: ['conveyor'], y: [-300, 100] }]
  const found = await call('find_values', { file, equipment, values, move })
  assert.equal(found.says, 'All 11 say yes')
  assert.deepEqual(found.changes.map(c => c.ref), ['v_move_conveyor_y'], 'nothing else is moved')
  assert.ok(found.changes[0].to < -200 && found.changes[0].to >= -300)

  const sets = [{ values: { ...values, v_move_conveyor_y: found.changes[0].to }, note: 'the conveyor comes nearer' }]
  const kept = await call('keep_values', { file, equipment, move, sets }), copy = JSON.parse(readFileSync(kept.wrote, 'utf8'))
  assert.deepEqual([kept.places, kept.kept[0].says], [['v_move_conveyor_y'], 'All 11 say yes'])
  assert.deepEqual((await openCell(copy)).answer(copy.valueSets[0].values).answers.map(a => a.answer), found.answers.map(a => a.answer))

  for (const [args, why] of [
    [{ move: [{ things: ['robot_pedestal'], x: [-50, 50] }] }, /name both/],
    [{ move, free: ['v_nobody'] }, /not a value of this cell/],
    [{ free: ['v_lift'] }, /free goes with move/],
    [{ move, values: { v_move_conveyor_y: -301 } }, /-300 to 100 mm/],
  ]) assert.match((await call('find_values', { file, ...args })).error ?? 'no error', why)
})

test('a folder that is not there is said at the start', () => {
  const r = spawnSync(process.execPath, [join(ROOT, 'mcp/index.js'), '--dir', join(tmpdir(), 'ee-nowhere')], { encoding: 'utf8' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /ee-nowhere/)
  assert.equal(r.stdout, '')
})

test('the answers and the proposal are the ones the bar is given', async () => {
  const doc = source(), cell = await openCell(doc), replies = []
  const arm = armFromUrdf('ur5e', readFileSync(join(ROOT, robotModelById('ur5e').urdf), 'utf8'))
  const bar = manyTrialSession(r => replies.push(r))
  const { values } = cell.answer({})
  await bar({ kind: 'open', doc, arms: { ur5e: arm }, waiting: [], unseen: [] })
  await bar({ kind: 'try', run: 1, values, moved: null })
  const SAYS = { pass: 'yes', fail: 'no', blocked: 'cannot tell' }
  const shown = Object.fromEntries(replies.find(r => r.kind === 'answers').answers.map(([id, a]) => [id, SAYS[a.status]]))
  assert.deepEqual(Object.fromEntries(cell.answer({}).answers.map(a => [a.ref, a.answer])), shown)
  const supply = replies.find(r => r.kind === 'supply').supply
  assert.equal(cell.answer({}).partsInTray, supplyWords(supply))
  const found = await cell.find({}, { fixed: [], goOn: () => true }, async () => {})
  assert.deepEqual(found.values, replies.find(r => r.kind === 'proposal').proposal.values)
})

test('a check that an added function answers is answered at the first question', async () => {
  const doc = source(), like = doc.acceptance.find(c => c.predicate.kind === 'can_carry')
  const { predicate } = sensingCheckFor('gap_between', 'bench', like.predicate.target)
  doc.acceptance.push({ ...like, ref: 'c_room', predicate: { ...predicate, gap: 5 } })
  const room = (await openCell(doc)).answer({}).answers.find(a => a.ref === 'c_room')
  assert.ok(['yes', 'no'].includes(room.answer), JSON.stringify(room))
  assert.match(room.why[0], /mm between them, 5 mm needed|inside the other/)
})

test('a search that ran out of time does not say that there is none, and a cancelled one ends', async () => {
  const cell = await openCell(source())
  const stopped = await cell.find({}, { fixed: ['v_opening'], goOn: () => false }, async () => {})
  assert.match(stopped.found, /not in the time/)
  await assert.rejects(cell.find({}, { fixed: ['v_opening'], goOn: () => true }, async () => { throw new Error('cancelled') }), /cancelled/)
  const allFixed = await cell.find({}, { fixed: Object.keys(cell.answer({}).values), goOn: () => true }, async () => {})
  assert.match(allFixed.found, /no combination/)
})
