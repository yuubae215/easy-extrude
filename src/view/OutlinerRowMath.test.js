import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { visibilityAffordance, menuAffordance, rowFacts, rowMark, ROW_MARKS, ROBOT_MARK, FLANGE_MARK, HAND_MARK, CAMERA_MARK, markOf, LINK_MARK, PLACE_MARKS, rowMetrics, outlinerRows, foldRows, revealRow } from './OutlinerRowMath.js'
import { PLACE_TYPES } from '../domain/PlaceTypeRegistry.js'

// ── The glyph is the state ───────────────────────────────────────────────────

test('a visible row reports an open eye, a hidden row a closed one', () => {
  assert.equal(visibilityAffordance({ visible: true }).eyeOpen, true)
  assert.equal(visibilityAffordance({ visible: false }).eyeOpen, false)
})

test('the eye title names the ACTION, not the current state', () => {
  assert.equal(visibilityAffordance({ visible: true }).eyeTitle,  'Hide')
  assert.equal(visibilityAffordance({ visible: false }).eyeTitle, 'Show')
})

// ── #11: a hidden row must announce itself WITHOUT hover ─────────────────────

test('a hidden row pins its eye on even when not hovered', () => {
  assert.equal(visibilityAffordance({ visible: false, hovered: false }).eyeOpacity, 1)
})

test('a visible row keeps the eye hover-revealed (chrome quiet at rest)', () => {
  assert.equal(visibilityAffordance({ visible: true, hovered: false }).eyeOpacity, 0)
  assert.equal(visibilityAffordance({ visible: true, hovered: true }).eyeOpacity, 1)
})

// ── Grey-out ─────────────────────────────────────────────────────────────────

test('hidden rows dim their content, visible rows do not', () => {
  assert.ok(visibilityAffordance({ visible: false }).contentOpacity < 1)
  assert.equal(visibilityAffordance({ visible: true }).contentOpacity, 1)
})

test('hidden state rides three independent channels (glyph, colour, slant)', () => {
  const hid = visibilityAffordance({ visible: false })
  const vis = visibilityAffordance({ visible: true })
  assert.notEqual(hid.eyeOpen,   vis.eyeOpen)
  assert.notEqual(hid.nameColor, vis.nameColor)
  assert.notEqual(hid.nameStyle, vis.nameStyle)
  assert.equal(hid.nameStyle, 'italic')
  assert.equal(vis.nameStyle, 'normal')
})

// ── Active beats hidden on the name colour ───────────────────────────────────

test('the active row keeps its selection colour while hidden', () => {
  const activeVisible = visibilityAffordance({ visible: true,  active: true })
  const activeHidden  = visibilityAffordance({ visible: false, active: true })
  assert.equal(activeHidden.nameColor, activeVisible.nameColor)
  // ...but the other two channels still report hidden.
  assert.equal(activeHidden.eyeOpen, false)
  assert.equal(activeHidden.nameStyle, 'italic')
})

// ── Totality ─────────────────────────────────────────────────────────────────

test('defaults to a visible, unhovered, inactive row', () => {
  assert.deepEqual(visibilityAffordance(), visibilityAffordance({
    visible: true, hovered: false, active: false,
  }))
})

test('every field is populated for all 8 input combinations', () => {
  for (const visible of [true, false]) {
    for (const hovered of [true, false]) {
      for (const active of [true, false]) {
        const a = visibilityAffordance({ visible, hovered, active })
        assert.equal(typeof a.hidden, 'boolean')
        assert.equal(typeof a.eyeOpen, 'boolean')
        assert.equal(typeof a.eyeOpacity, 'number')
        assert.match(a.eyeColor, /^#[0-9a-f]{6}$/i)
        assert.ok(a.eyeTitle.length > 0)
        assert.ok(a.contentOpacity > 0 && a.contentOpacity <= 1)
        assert.match(a.nameColor, /^#[0-9a-f]{6}$/i)
        assert.ok(a.nameStyle === 'italic' || a.nameStyle === 'normal')
      }
    }
  }
})

// ── Issue #495: no control that takes a press while it cannot be seen ────────

test('without hover the eye is always on — nothing could reveal it', () => {
  assert.equal(visibilityAffordance({ visible: true, canHover: false }).eyeOpacity, 1)
})

test('the menu button is there exactly while it can be seen, and not while picking', () => {
  assert.deepEqual(menuAffordance({}), { present: true, shown: false })
  assert.equal(menuAffordance({ hovered: true }).shown, true)
  assert.equal(menuAffordance({ focused: true }).shown, true)
  assert.equal(menuAffordance({ open: true }).shown, true)
  // Touch: on the selected row only. A tap makes the browser report hover; that brings nothing.
  assert.deepEqual(menuAffordance({ hovered: true, canHover: false }), { present: false, shown: false })
  assert.deepEqual(menuAffordance({ active: true, canHover: false }), { present: true, shown: true })
  assert.deepEqual(menuAffordance({ active: true, hovered: true, picking: true, canHover: false }), { present: false, shown: false })
})

test('every sign a row wears has its words', () => {
  const item = { type: 'frame', visible: false, isCamera: true, robotRole: 'tcp', linked: { asSource: true, asTarget: true } }
  const texts = rowFacts({ item, robot: false, linkedInside: true, hiddenInside: true }).map(f => f.text)
  assert.equal(texts[0], 'Hand')
  assert.equal(new Set(texts).size, 8)
  assert.deepEqual(rowFacts({ item: { type: 'cuboid', visible: true, linked: {} }, robot: false }).map(f => f.text), ['Box'])
  for (const { name } of PLACE_TYPES) {
    const [, badge] = rowFacts({ item: { type: 'annot-region', placeType: name, visible: true, linked: {} }, robot: false })
    assert.equal(badge.badge, name)
    assert.ok(badge.text)
  }
})

test('every row kind has a title and a mark no other kind has, colour aside', () => {
  const seen = new Map()
  const { Zone: _plate, ...places } = PLACE_MARKS   // Zone is the only region, so it keeps the region's plate
  for (const [type, m] of Object.entries({ ...ROW_MARKS, ...places, robot: ROBOT_MARK, flange: FLANGE_MARK, hand: HAND_MARK, camera: CAMERA_MARK, link: LINK_MARK })) {
    assert.ok(m.title, `${type} has no title`)
    assert.ok(m.paths?.length > 0 && !('glyph' in m), `${type} is drawn, never typed`)
    const shape = m.paths.join('|')
    assert.ok(!seen.has(shape), `${type} looks like ${seen.get(shape)}`)
    seen.set(shape, type)
  }
})

test('every row type AppController declares has a mark, and an undeclared one throws', () => {
  const src = readFileSync(new URL('../controller/AppController.js', import.meta.url), 'utf8')
  const start = src.indexOf('const type = obj instanceof ImportedMesh')
  const chain = src.slice(start, src.indexOf('outlinerView?.addObject', start))
  const types = [...chain.matchAll(/[?:]\s*'([a-z-]+)'/g)].map(m => m[1])
  assert.deepEqual([...types].sort(), Object.keys(ROW_MARKS).sort())
  assert.throws(() => rowMark('spline'), /undeclared/)
})

test('every declared place type has its own mark', () => {
  assert.deepEqual(Object.keys(PLACE_MARKS).sort(), PLACE_TYPES.map(p => p.name).sort())
  assert.equal(rowMark('annot-point', 'Hub'), PLACE_MARKS.Hub)
  assert.equal(rowMark('annot-point', null), ROW_MARKS['annot-point'])
})

test('a robot is one row, by the name the screen calls it, and what it carries is under it (ADR-274 D7)', () => {
  const f = (id, parentId = null) => ({ id, name: id, parentId })
  const items = [f('box'), f('b1'), f('b2'), f('t1', 'b1'), f('t2', 'b2')]
  const robots = [{ id: 'b1', label: 'UR5e', model: { id: 'ur5e' } }, { id: 'b2', label: 'Robot' }]
  assert.deepEqual(outlinerRows(items, robots).map(r => [r.item.name, r.depth, r.robot]), [
    ['box', 0, false],
    ['UR5e', 0, true], ['t1', 1, false],
    ['Robot', 0, true], ['t2', 1, false],
  ])
  // It acts on the robot, whose identity is the base frame, and a new name is written there.
  const { item } = outlinerRows(items, robots)[1]
  assert.deepEqual([item.id, item.frameName, item.model], ['b1', 'b1', 'UR5e'])
  assert.deepEqual(outlinerRows(items, []).map(r => [r.item.id, r.depth]), [['box', 0], ['b1', 0], ['t1', 1], ['b2', 0], ['t2', 1]])
})

test('a robot, its flange, a hand and a camera are drawn as what they are, not as a frame', () => {
  const mark = (item, robot = false) => markOf({ item: { type: 'frame', ...item }, robot })
  assert.equal(mark({ robotRole: 'base' }, true), ROBOT_MARK)
  assert.equal(mark({ robotRole: 'flange' }), FLANGE_MARK)
  assert.equal(mark({ robotRole: 'tcp' }), HAND_MARK)
  assert.equal(mark({ isCamera: true }), CAMERA_MARK)
  assert.equal(mark({}), ROW_MARKS.frame)
})

test('on touch the row and its eye are at least 44px', () => {
  const m = rowMetrics(false)
  assert.ok(m.minHeight >= 44 && m.eyeWidth >= 44 && m.eyeHeight >= 44)
})
// ── Folding (#495) ───────────────────────────────────────────────────────────
const treeOf = () => {
  const n = (id, type, parentId = null, linked = false) => ({ id, name: id, type, parentId, linked: { asSource: linked, asTarget: false } })
  const items = [n('zone', 'annot-region'), n('bench', 'cuboid'), n('o1', 'frame', 'bench'), n('top', 'frame', 'o1', true),
    n('box', 'cuboid'), n('o2', 'frame', 'box'), n('base', 'frame'), n('tcp', 'frame', 'base')]
  return outlinerRows(items, [{ id: 'base', label: 'UR5e' }])
}
const seen = rows => rows.map(r => r.key)

test('every row starts closed; a row that holds nothing has no triangle', () => {
  const rows = foldRows(treeOf(), {})
  assert.deepEqual(rows.map(r => [r.key, r.open]), [
    ['zone', null], ['bench', false], ['box', false], ['base', false],
  ])
  // A link inside a closed row is told by that row, and only by it.
  assert.deepEqual(rows.filter(r => r.linkedInside).map(r => r.key), ['bench'])
  // Opened one level, the row still closed is the one that tells it.
  assert.deepEqual(foldRows(treeOf(), { bench: true }).filter(r => r.linkedInside).map(r => r.key), ['o1'])
  assert.ok(foldRows(treeOf(), { bench: true, o1: true }).every(r => !r.linkedInside))
  assert.deepEqual(foldRows([], {}), [])
})

test('an opened row shows one level; picking a link target shows every row', () => {
  assert.deepEqual(seen(foldRows(treeOf(), { base: true })), ['zone', 'bench', 'box', 'base', 'tcp'])
  assert.equal(foldRows(treeOf(), { base: false }, true).length, treeOf().length)
})

test('a selection opens the way to its row, and only what is needed', () => {
  assert.deepEqual(revealRow(treeOf(), {}, 'top'), { bench: true, o1: true })
  const now = { base: false }
  assert.equal(revealRow(treeOf(), now, 'base'), now)
  assert.deepEqual(revealRow(treeOf(), now, 'tcp'), { base: true })
  assert.equal(revealRow(treeOf(), now, 'gone'), now)
  assert.equal(revealRow(treeOf(), now, null), now)
})

// ── What moves together is nested (#495) ─────────────────────────────────────
test('a thing sits under the frame it is fixed to; in two places or in a loop it stays a root', () => {
  const box = (id, poseFrom = []) => [
    { id, name: id, type: 'cuboid', parentId: null },
    { id: `${id}.o`, name: 'Origin', type: 'frame', parentId: id, linked: { asSource: poseFrom.length > 0, asTarget: false, poseFrom } },
  ]
  const tree = (items, robots) => outlinerRows(items, robots).map(r => `${'-'.repeat(r.depth)}${r.key}`)
  // The part comes first in the scene, and the bin's own frames stay above it.
  assert.deepEqual(tree([...box('part', ['bin.o']), ...box('bin'), { id: 'floor', name: 'floor', type: 'frame', parentId: 'bin.o' }]),
    ['bin', '-bin.o', '--floor', '--part', '---part.o'])
  // A robot is fixed through its base.
  const base = { id: 'base', name: 'base', type: 'frame', parentId: null, linked: { asSource: true, asTarget: false, poseFrom: ['bin.o'] } }
  assert.deepEqual(tree([...box('bin'), base], [{ id: 'base' }]), ['bin', '-bin.o', '--base'])

  assert.deepEqual(tree([...box('a'), ...box('b'), ...box('c', ['a.o', 'b.o'])]), ['a', '-a.o', 'b', '-b.o', 'c', '-c.o'])
  assert.deepEqual(tree([...box('a', ['b.o']), ...box('b', ['a.o']), ...box('c', ['a.o'])]), ['a', '-a.o', '--c', '---c.o', 'b', '-b.o'])
  assert.deepEqual(tree(box('a', ['gone'])), ['a', '-a.o'])
  assert.deepEqual(tree(box('a', ['a'])), ['a', '-a.o'])
})

test('a closed row says when a thing or a robot inside it is hidden; an undrawn frame does not count', () => {
  const n = (id, type, parentId, visible, poseFrom = []) => ({ id, name: id, type, parentId, visible, linked: { asSource: false, asTarget: false, poseFrom } })
  const scene = (part, base) => outlinerRows([
    n('bin', 'cuboid', null, true), n('o', 'frame', 'bin', false),
    n('part', 'cuboid', null, part), n('po', 'frame', 'part', false, ['o']),
    n('base', 'frame', null, base, ['o']),
  ], [{ id: 'base' }])
  const told = (rows, open = {}) => foldRows(rows, open).filter(r => r.hiddenInside).map(r => r.key)
  assert.deepEqual(told(scene(true, true)), [])
  assert.deepEqual(told(scene(false, true)), ['bin'])
  assert.deepEqual(told(scene(true, false)), ['bin'])
  assert.deepEqual(told(scene(false, true), { bin: true }), ['o'])
  assert.deepEqual(told(scene(false, true), { bin: true, o: true }), [], 'its own row says it')
})
