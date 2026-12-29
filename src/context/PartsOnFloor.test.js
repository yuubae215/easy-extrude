/** ADR-235, ADR-236, ADR-237: what the parts in the tray do by friction, and where that number may come from. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from './ArmPreconditions.js'
import { robotModelById } from '../domain/robotModel.js'
import { withArrangement } from './LyingPlaces.js'
import { questionsOf } from './ManyTrial.js'
import { validateContext } from './ContextValidator.js'
import { FOR_SUPPLY, machineNumbers, withNumber } from './MachineNumbers.js'
import { canLean, leanOf, LOW_SIDE, withLean } from './TrayLean.js'
import { whyNot } from './WhyNot.js'
import { planAt } from './SupplySurvey.js'
import { whyShort, whyWords } from '../view/WhyWords.js'
import { howWords, supplyWords } from '../view/SupplyWords.js'
import { pairRange, pairSays } from '../view/FrictionWords.js'
import { FRICTION_PAIRS, frictionFromSlope, frictionOf, pairById } from '../domain/frictionPairs.js'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const arm = armFromUrdf('ur5e', read(robotModelById('ur5e').urdf)), armOf = () => arm
const YES = { v_hand_length: 150, v_opening: 128, v_picture_distance: 460, v_robot_distance: 650, v_lift: 136, v_joint_speed: 100, v_joint_acceleration: 250, v_grip_force: 50 }
const finish = (steps) => { for (;;) { const s = steps.next(); if (s.done) return s.value } }
function cell(kind, degrees = 0, low = LOW_SIDE.LEFT, change = _ => {}) {
  const doc = JSON.parse(read('examples/cell_together_context.json')), all = doc.specification.layout.entities, k = all.findIndex(e => e.ref === 'tray')
  all[k] = { ...withLean(all[k], { degrees, low }), flowNode: withArrangement(all[k].flowNode, kind) }
  change(all[k], doc)
  return questionsOf(doc, { armOf })
}
const survey = (asking) => finish(asking.supply(YES)), why = (asking, i) => finish(whyNot(asking.supplyOf(YES), i))

test('in a tray that leans too far they slide, and nothing else is asked of them; the numbers are told', () => {
  const steep = cell('arranged', 20), told = survey(steep), one = why(steep, 0)
  assert.ok(told.places.every(p => p.how === 'slides' && p.seconds === null))
  assert.equal(howWords(told.places[0]), 'it does not stay there: it slides')
  assert.equal(whyWords(one).says, 'The tray leans 20°, and it slides. The friction is 0.3, and 0.37 would hold it: that is for up to 16.7°.')
  assert.match(supplyWords(told), /4: it does not stay there: it slides .* the tray leans 20\.0°/)
  assert.equal(planAt(steep.supplyOf(YES), 0).cycle.legs, undefined, 'the arm does not go for it')
  assert.ok(survey(cell('arranged', 15)).places.every(p => p.how !== 'slides'))
})

test('one that stands on its small side falls over', () => {
  const tall = cell('arranged', 14, LOW_SIDE.LEFT, (_, doc) => { const part = doc.specification.layout.entities.find(e => e.ref === 'part'); part.dimensions = { x: 25, y: 80, z: 120 }; part.position.z = 60 })
  assert.match(whyWords(why(tall, 0)).says, /^The tray leans 14°, and it falls over: lying so it stands up to 11\.8°\.$/)
})

test('level nothing is said of it; without the friction, and of a heap, it is said that it is not told', () => {
  assert.equal(survey(cell('arranged')).rests, null)
  assert.match(supplyWords(survey(cell('arranged', 20, LOW_SIDE.LEFT, tray => { delete tray.flowNode.friction }))), /whether they stay there is not told, for this is missing: the friction of the parts on “Tray”/)
  assert.match(supplyWords(survey(cell('bulk', 10))), /the tray leans 10\.0°, and whether a heap stays so is not worked out/)
})

test('hemmed in: nearer than is asked without touching, or no way in, is told apart; it stays a no', () => {
  const near = why(cell('scattered'), 0), shut = why(cell('scattered'), 1)
  assert.deepEqual([near.how, near.aside.best.is], ['touches', 'clears'])
  assert.match(whyWords(near).also[0], /^It would touch nothing in 2 ways, straight down: only the distance the check asks to keep is missing\.$/)
  assert.equal(Object.values(shut.aside.ways).reduce((a, b) => a + b) <= shut.alone, true)
  assert.match(whyWords(shut).also[0], /^It cannot push its way in: in 16 ways it comes down on top of another part, in 4 ways the part itself is moved, in 2 ways another part has nowhere to go\.$/)
  assert.match(whyWords(why(cell('bulk'), 0)).also[0], /^In a heap it is not worked out/)
  assert.match(whyWords(why(cell('scattered', 0, null, tray => { delete tray.flowNode.friction }), 0)).also[0], /is not told, for this is missing: the friction of the parts on “Tray”\.$/)
  assert.match(whyShort(near), /Enough to take out first/)
})

test('where only one lies in the way of a leaning hand it is pushed aside, and it is said how far', () => {
  const o = cell('scattered', 0, null, tray => { tray.flowNode.seed = 4 }).supplyOf({ ...YES, v_opening: 98 }), told = finish(whyNot(o, 0))
  assert.equal(told.aside.best.is, 'pushes')
  assert.match(whyWords(told).also.find(l => l.includes('push')) ?? '', /^Allowed to touch, it would push part 3 \d(\.\d)? mm aside in 4 ways, leaning (15|30)°, and the part stays where it is\.$/)
})

test('the lean is read and written as the map shows it, the lowest corner stays where it was', () => {
  const tray = { position: { x: 5, y: 6, z: 70 }, dimensions: { x: 420, y: 320, z: 140 } }
  for (const low of Object.values(LOW_SIDE)) assert.deepEqual(leanOf(withLean(tray, { degrees: 12.5, low }).rotation), { degrees: 12.5, low })
  const there = withLean(tray, { degrees: 20, low: LOW_SIDE.TOP })
  assert.ok(there.position.z > 70)
  assert.deepEqual(withLean(there, { degrees: 0, low: null }), tray)
  const turned = { ...tray, rotation: { x: 0, y: 0, z: Math.sin(0.3), w: Math.cos(0.3) } }, back = withLean(withLean(turned, { degrees: 9, low: LOW_SIDE.LEFT }), { degrees: 0, low: null })
  assert.ok(Math.abs(back.rotation.z - Math.sin(0.3)) < 1e-12)
  assert.equal(canLean({ ...tray, position: { x: 0, y: 0, z: { $variable: 'v' } } }, tray), false)
  assert.equal(canLean(tray, there), false, 'what it stands on leans')
})

test('a friction out of a table is the lowest of its row, keeps its row, and stays provisional until it is measured', () => {
  const doc = JSON.parse(read('examples/cell_together_context.json')), path = 'f_tray_friction.attrs.value.value', of = (d, p = path) => machineNumbers(d).find(n => n.path === p)
  assert.deepEqual([of(doc).isFriction, of(doc).pair, of(doc).of], [true, null, [FOR_SUPPLY]])
  assert.deepEqual(machineNumbers(doc).filter(n => n.isFriction).map(n => n.path.split('.')[0]), ['f_friction', 'f_tray_friction'], 'how much it differs is no friction')
  const steel = pairById('steel-steel'), taken = withNumber(doc, path, frictionOf(steel), false, steel.id)
  assert.deepEqual([of(taken).value, of(taken).pair, of(taken).provisional], [0.5, 'steel-steel', true])
  assert.equal(validateContext(taken).valid, true)
  assert.deepEqual([of(withNumber(taken, path, 0.4, false)).pair, of(withNumber(taken, path, 0.5, true)).pair], [null, null])
  assert.match(pairSays(steel), /^Usual for steel on steel: 0\.5 to 0\.8\. The lowest, 0\.5, is put in: not measured on your part\. From$/)
  assert.equal(pairRange(pairById('grip-rubber-any')), '0.2 or more')
  assert.equal(new Set(FRICTION_PAIRS.map(p => p.id)).size, FRICTION_PAIRS.length)
  assert.ok(FRICTION_PAIRS.every(p => p.from > 0 && (p.to === null || p.to >= p.from) && p.source.url.startsWith('https://')))
})

test('the slope at which it slides is a friction: its tangent', () => {
  assert.deepEqual([20, 0, -3, 90, NaN].map(frictionFromSlope), [0.364, null, null, null, null])
})
