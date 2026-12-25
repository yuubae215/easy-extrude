import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { layoutCountOf, layoutWords, noLayoutNote, noLayoutNoteVisible } from './LayoutPresence.js'
import { TOOLBAR } from './ToolbarPresence.js'
import { FLOOR_STANCE } from './FloorSheet.js'
import { compileContext } from '../context/ContextCompiler.js'
import { TEMPLATE_CATALOG } from '../context/TemplateCatalog.js'

test('each example template states how many things it puts in 3D (ADR-194 D3)', () => {
  const counts = {}
  for (const t of TEMPLATE_CATALOG.filter(t => t.source.kind === 'example')) {
    const doc = JSON.parse(readFileSync(new URL(`../../examples/${t.source.file}`, import.meta.url), 'utf8'))
    counts[t.id] = layoutCountOf(compileContext(doc))
  }
  // The numbers yuki saw on a phone (2026-12-20): Simple showed
  // nothing then; since ADR-206 it has a workpiece, and its camera waits for a value.
  assert.equal(counts.cell_simple, 1)
  assert.equal(counts.cell_conflict, 7)
  assert.equal(counts.cell_region, 8)
  assert.equal(counts.cell_robotics, 8)
})

test('the words for zero, one and many', () => {
  assert.equal(layoutWords(0), 'No 3D layout — requirements only')
  assert.equal(layoutWords(1), '3D: 1 thing to show')
  assert.equal(layoutWords(8), '3D: 8 things to show')
  assert.throws(() => layoutWords(undefined))
  assert.equal(layoutCountOf(null), 0)
})

test('the note stands only for a loaded file with no layout and an empty scene', () => {
  const closed = { docIntakeOpen: false, floor: FLOOR_STANCE.HALF }
  assert.equal(noLayoutNoteVisible({ docLayoutCount: 0, itemCount: 0, ...closed }), true)
  assert.equal(noLayoutNoteVisible({ docLayoutCount: 0, itemCount: 1, ...closed }), false)   // a box added by hand
  assert.equal(noLayoutNoteVisible({ docLayoutCount: 1, itemCount: 0, ...closed }), false)   // its zone was deleted — another fact
  assert.equal(noLayoutNoteVisible({ docLayoutCount: null, itemCount: 0, ...closed }), false) // no file: the empty-scene prompt speaks
  // The Document intake drawer covers the view: the note does not show through it.
  assert.equal(noLayoutNoteVisible({ docLayoutCount: 0, itemCount: 0, ...closed, docIntakeOpen: true }), false)
  // A large requirements panel leaves no room for it; every other stance does.
  for (const floor of Object.values(FLOOR_STANCE)) {
    assert.equal(noLayoutNoteVisible({ docLayoutCount: 0, itemCount: 0, ...closed, floor }), floor !== FLOOR_STANCE.LARGE)
  }
  assert.throws(() => noLayoutNoteVisible({ docLayoutCount: 0, itemCount: 0, floor: FLOOR_STANCE.HALF }))
  assert.throws(() => noLayoutNoteVisible({ docLayoutCount: 0, itemCount: 0, docIntakeOpen: false }))
})

test('the note points at + Add only where + Add is drawn (PR #519 review)', () => {
  // Every presence has words — an unknown one throws (原則 #31: the kinds are enumerated).
  for (const p of Object.values(TOOLBAR)) assert.match(noLayoutNote(p).detail, /\+ Add/)
  // On a phone with the panel open the Add row has yielded (ADR-194 D1): say how to get it back.
  assert.match(noLayoutNote(TOOLBAR.YIELDED).detail, /Close the requirements panel to get \+ Add back/)
  assert.doesNotMatch(noLayoutNote(TOOLBAR.STANDING).detail, /Close the requirements panel/)
  assert.throws(() => noLayoutNote('floating'))
})
