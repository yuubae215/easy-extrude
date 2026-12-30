import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { toolbarRow, TOOLBAR_SLOTS } from './ToolbarRow.js'
import { UIStateManager } from '../controller/UIStateManager.js'
import { ICONS } from './UIView.js'
import { Solid } from '../domain/Solid.js'
import { Profile } from '../domain/Profile.js'
import { ImportedMesh } from '../domain/ImportedMesh.js'
import { MeasureLine } from '../domain/MeasureLine.js'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import { AnnotatedRegion } from '../domain/AnnotatedRegion.js'
import { SpatialLink } from '../domain/SpatialLink.js'
import {
  S_FACE_EXTRUDE, S_GRAB_ACTIVE, S_ROTATE_ACTIVE, S_MEASURE_PLACING, S_FRAME_PLACEMENT, S_LOOK_AREA_DRAW, S_LINK_MODE, S_MOUNT_PICKING,
} from '../core/editorStates.js'

/**
 * The phone's operation row keeps six slots, and one place per role, in every
 * state (ADR-204). The states below are written out, so a new state that skips
 * `toolbarRow` is caught by the last test, which counts the
 * callers of `setMobileToolbar`.
 */
const of = (Type, name = 'thing') => Object.assign(Object.create(Type.prototype), { name })

function rowFor({ op = null, selected = null, mode = 'object', substate = null, tool = false, stackMode = true }) {
  let row = null
  new UIStateManager({
    _uiView: { setMobileToolbar: r => { row = r }, setUndoRedoEnabled() {} },
    _commandStack: { canUndo: false, canRedo: false },
    _retireStaleDeleteUndo() {},
    _scene: { selectionMode: mode, editSubstate: substate, activeId: 'a' },
    _placeToolCtrl: { hasTool: tool },
    _opState: { is: s => s === op },
    _grabHandler: { axis: null, stackMode, state: { faceSnapOff: false } },
    _rotateHandler: { axis: null, state: {} },
    _faceExtrudeHandler: { state: {} },
    _extrudePhase: {},
    _measureHandler: { filter: null, first: null, measured: null },
    _objSelected: selected !== null, _activeObj: selected,
    _sketch: {}, _editSelectMode: 'face',
  }).updateMobileToolbar()
  return row
}

const HOME = {
  'nothing selected': null, box: of(Solid), sketch: of(Profile), import: of(ImportedMesh),
  measure: Object.assign(of(MeasureLine), { measures: { kind: 'distance' } }), frame: of(CoordinateFrame), origin: of(CoordinateFrame, 'Origin'),
  zone: of(AnnotatedRegion), link: of(SpatialLink),
}
const STATES = {
  ...Object.fromEntries(Object.entries(HOME).map(([k, selected]) => [k, { selected }])),
  'grab a box':     { op: S_GRAB_ACTIVE, selected: of(Solid) },
  'grab a frame':   { op: S_GRAB_ACTIVE, selected: of(CoordinateFrame) },
  rotate:           { op: S_ROTATE_ACTIVE, selected: of(Solid) },
  'measure placing': { op: S_MEASURE_PLACING }, 'frame placing': { op: S_FRAME_PLACEMENT }, 'look area drawing': { op: S_LOOK_AREA_DRAW },
  'link target':    { op: S_LINK_MODE }, 'mount target': { op: S_MOUNT_PICKING },
  'pull a face':    { op: S_FACE_EXTRUDE, mode: 'edit', substate: '3d', selected: of(Solid) },
  'place tool':     { tool: true },
  'edit sketch':    { mode: 'edit', substate: '2d-sketch' }, 'edit extrude': { mode: 'edit', substate: '2d-extrude' },
  'edit 3D':        { mode: 'edit', substate: '3d' }, 'edit line': { mode: 'edit', substate: '1d' },
}
const FIRST = ['Add', '+ Frame', 'Back', 'Cancel']
const LAST  = ['Edit', 'Extrude', 'Confirm', 'Done']

test('every state has six slots, and a role never leaves its place', () => {
  const placeOf = new Map()
  for (const [name, state] of Object.entries(STATES)) {
    const row = rowFor(state)
    assert.equal(row?.length, TOOLBAR_SLOTS, name)
    row.forEach((b, i) => {
      if (b.spacer) return
      if (FIRST.includes(b.label)) assert.equal(i, 0, `${name}: ${b.label}`)
      if (LAST.includes(b.label)) assert.equal(i, TOOLBAR_SLOTS - 1, `${name}: ${b.label}`)
      assert.equal(placeOf.get(b.label) ?? i, i, `${name}: ${b.label} moved`)
      placeOf.set(b.label, i)
      assert.ok(b.icon, `${name}: ${b.label} has an icon`)
    })
  }
})

test('selecting another kind of thing moves nothing, and a locked button says why', () => {
  for (const [name, selected] of Object.entries(HOME)) {
    const row = rowFor({ selected })
    assert.deepEqual(row.slice(1).map(b => b.label), ['Grab', 'Rotate', 'Delete', 'Stack', 'Edit'], name)
    for (const b of row) if (b.disabled) assert.ok(b.reason, `${name}: ${b.label}`)
  }
})

test('one picture has one meaning', () => {
  const meaning = new Map()
  for (const state of [...Object.values(STATES), { selected: of(Solid), stackMode: false }]) {
    for (const b of rowFor(state)) {
      if (b.spacer) continue
      // Confirm and Done both finish what is running.
      const word = b.label === 'Done' ? 'Confirm' : b.label
      assert.equal(meaning.get(b.icon) ?? word, word)
      meaning.set(b.icon, word)
    }
  }
  assert.notEqual(ICONS.stack, ICONS.snap)
})

test('a fifth tool is refused, not squeezed in', () => {
  assert.throws(() => toolbarRow({ tools: [{}, {}, {}, {}, {}] }), /room for 4/)
})

test('the row is handed over in one place, through toolbarRow', () => {
  const root = new URL('../', import.meta.url)
  const calls = readdirSync(root, { recursive: true })
    .filter(f => /\.jsx?$/.test(f) && !f.endsWith('.test.js'))
    .flatMap(f => [...readFileSync(new URL(f, root), 'utf8').matchAll(/\.setMobileToolbar\((.*)/g)].map(m => `${f}: ${m[1]}`))
  assert.equal(calls.length, 1, calls.join('\n'))
  assert.match(calls[0], /UIStateManager\.js: toolbarRow\(/)
})
