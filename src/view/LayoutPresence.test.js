import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { layoutCountOf, layoutWords, noLayoutNoteVisible } from './LayoutPresence.js'
import { compileContext } from '../context/ContextCompiler.js'
import { TEMPLATE_CATALOG } from '../context/TemplateCatalog.js'

test('each example template states how many things it puts in 3D (ADR-194 D3)', () => {
  const counts = {}
  for (const t of TEMPLATE_CATALOG.filter(t => t.source.kind === 'example')) {
    const doc = JSON.parse(readFileSync(new URL(`../../examples/${t.source.file}`, import.meta.url), 'utf8'))
    counts[t.id] = layoutCountOf(compileContext(doc))
  }
  // The numbers yuki saw on a phone (2026-12-20): Simple shows nothing, by design.
  assert.equal(counts.cell_simple, 0)
  assert.equal(counts.cell_conflict, 1)
  assert.equal(counts.cell_region, 2)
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
  assert.equal(noLayoutNoteVisible({ docLayoutCount: 0, itemCount: 0 }), true)
  assert.equal(noLayoutNoteVisible({ docLayoutCount: 0, itemCount: 1 }), false)   // a box added by hand
  assert.equal(noLayoutNoteVisible({ docLayoutCount: 1, itemCount: 0 }), false)   // its zone was deleted — another fact
  assert.equal(noLayoutNoteVisible({ docLayoutCount: null, itemCount: 0 }), false) // no file: the empty-scene prompt speaks
})
