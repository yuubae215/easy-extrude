import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FLOOR_MODE, COACH_BY_FLOOR_MODE, COACH_TARGET, SPOTLIGHT, coachTermFor, coachCard,
  parseSeen, serializeSeen, coachToShow, screenRectOfNdc, placeCoachCard,
} from './TermCoach.js'
import { GLOSSARY, TERM } from './Glossary.js'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

test('every floor mode declares its coached word (or null) — no mode is undecided (#31)', () => {
  assert.deepEqual(Object.keys(COACH_BY_FLOOR_MODE).sort(), Object.values(FLOOR_MODE).sort())
  assert.throws(() => coachTermFor({ active: true, mode: 'sculpt' }), /undeclared floor mode/)
})

test('the coached word is the open feature\'s; a closed floor coaches nothing', () => {
  assert.equal(coachTermFor({ active: true, mode: FLOOR_MODE.NEGOTIATE }), TERM.REQUIREMENTS_PANEL)
  assert.equal(coachTermFor({ active: true, mode: FLOOR_MODE.AUTHOR }), TERM.ADJUST_RANGES)
  assert.equal(coachTermFor({ active: true, mode: FLOOR_MODE.GHOST }), TERM.UNDECIDED_RANGES)
  assert.equal(coachTermFor({ active: false, mode: null }), null)
  assert.equal(coachTermFor({ active: true, mode: null }), null)
})

test('every coached word has a glossary row and lights up a declared target', () => {
  for (const term of Object.values(COACH_BY_FLOOR_MODE).filter(Boolean)) {
    assert.ok(GLOSSARY[term], `${term} is not in the glossary`)
    const card = coachCard(term)
    assert.equal(card.label, GLOSSARY[term].label, 'the card\'s words are the glossary\'s')
    assert.equal(card.explain, GLOSSARY[term].explain)
    assert.ok(Object.values(SPOTLIGHT).includes(card.target), `${term} lights up "${card.target}"`)
  }
  assert.deepEqual(Object.keys(COACH_TARGET).sort(),
    [...new Set(Object.values(COACH_BY_FLOOR_MODE).filter(Boolean))].sort(),
    'a target for a word nothing coaches is dead; a coached word without one throws')
  assert.throws(() => coachCard(TERM.TCP), /lights up nothing/)
})

test('seen words round-trip; unreadable storage is an empty set, never a throw', () => {
  const seen = new Set([TERM.UNDECIDED_RANGES, TERM.REQUIREMENTS_PANEL])
  assert.deepEqual(parseSeen(serializeSeen(seen)), seen)
  assert.deepEqual(parseSeen(null), new Set())
  assert.deepEqual(parseSeen('{not json'), new Set())
  assert.deepEqual(parseSeen('{"a":1}'), new Set())
  assert.deepEqual(parseSeen('["x", 3, null]'), new Set(['x']))
})

test('the COACH slot holds one at a time: the gesture hint first, the word waits, a seen word never returns', () => {
  const term = TERM.REQUIREMENTS_PANEL
  assert.deepEqual(coachToShow({ term, seen: new Set(), gestureHintVisible: true }), { kind: 'gesture-hint' })
  assert.deepEqual(coachToShow({ term, seen: new Set(), gestureHintVisible: false }), { kind: 'term', term })
  assert.equal(coachToShow({ term, seen: new Set([term]), gestureHintVisible: false }), null)
  assert.equal(coachToShow({ term: null, seen: new Set(), gestureHintVisible: false }), null)
})

test('the lit rectangle is the projected points\' bounds, clipped to the canvas; nothing in front → null', () => {
  const canvas = { left: 0, top: 0, width: 200, height: 100 }
  // NDC (-1,-1)…(0,1) → x 0…100, y 100…0
  assert.deepEqual(screenRectOfNdc([{ x: -1, y: -1, z: 0.5 }, { x: 0, y: 1, z: 0.5 }], canvas),
    { left: 0, top: 0, width: 100, height: 100 })
  // Half off the right edge: clipped.
  assert.deepEqual(screenRectOfNdc([{ x: 0.5, y: 0, z: 0 }, { x: 2, y: 0.5, z: 0 }], canvas),
    { left: 150, top: 25, width: 50, height: 25 })
  assert.equal(screenRectOfNdc([{ x: 0, y: 0, z: 1.5 }], canvas), null, 'behind the camera')
  assert.equal(screenRectOfNdc([{ x: 3, y: 0, z: 0 }, { x: 4, y: 1, z: 0 }], canvas), null, 'off screen')
  assert.equal(screenRectOfNdc([], canvas), null)
})

test('the card goes beside the light on the side with room, inside the viewport', () => {
  const vp = { width: 400, height: 800 }
  const card = { width: 300, height: 200 }
  // A bottom strip (the panel): the card sits above it.
  const above = placeCoachCard({ left: 0, top: 600, width: 400, height: 200 }, vp, card)
  assert.equal(above.top, 600 - 12 - 200)
  assert.equal(above.left, 50)
  // Something near the top: the card sits below it.
  const below = placeCoachCard({ left: 100, top: 20, width: 100, height: 100 }, vp, card)
  assert.equal(below.top, 132)
  assert.ok(below.left >= 12 && below.left + card.width <= vp.width - 12)
  // Nothing lit: centred.
  assert.deepEqual(placeCoachCard(null, vp, card), { left: 50, top: 300 })
  // No side has room: centred, still inside.
  const full = placeCoachCard({ left: 0, top: 0, width: 400, height: 800 }, vp, card)
  assert.deepEqual(full, { left: 50, top: 300 })
})

test('the panel is only ever opened in a FLOOR_MODE member — a new mode fails here, not on the screen (PR #511 review)', () => {
  // The source files that open the panel (`contextStart(`) or set the controller's mode.
  const files = []
  const walk = (d) => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f); else if (/\.jsx?$/.test(n) && !/\.test\./.test(n)) files.push(f) } }
  walk('src')
  const written = new Set()
  let calls = 0
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(/\.contextStart\(\{([\s\S]*?)\n\s*\}\)/g)) {
      calls++
      const mode = m[1].match(/\bmode:\s*([^,\n]+)/)
      assert.ok(mode, `${f}: contextStart({...}) without a mode`)
      const member = mode[1].trim().match(/^FLOOR_MODE\.([A-Z_]+)$/)
      assert.ok(member, `${f}: contextStart mode is "${mode[1].trim()}" — write a FLOOR_MODE member (src/view/FloorMode.js), not a string`)
      assert.ok(member[1] in FLOOR_MODE, `${f}: FLOOR_MODE.${member[1]} does not exist`)
      written.add(FLOOR_MODE[member[1]])
    }
    // The controller's own mirror of the open mode (other classes' `_mode` is unrelated).
    if (!f.endsWith(join('controller', 'ContextController.js'))) continue
    for (const m of src.matchAll(/this\._mode = ([^\n;]+)/g)) {
      const v = m[1].trim()
      assert.ok(v === 'null' || /^FLOOR_MODE\.[A-Z_]+$/.test(v), `${f}: this._mode = ${v} — write a FLOOR_MODE member or null`)
    }
  }
  assert.ok(calls > 0, 'no contextStart call found — the scan has lost its population')
  assert.deepEqual([...written].sort(), Object.values(FLOOR_MODE).sort(), 'every declared mode is opened somewhere, and only declared modes are')
})
