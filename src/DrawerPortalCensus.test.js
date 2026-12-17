import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// Issue #498 — the N panel is a drawer that moves with `transform` and scrolls.
// A `position: fixed` element rendered inside it is placed against the drawer,
// not the window, and clipped by the drawer's scroll box: the IFC picker lost
// its left edge on a phone. Anything fixed that a drawer's child renders goes
// through createPortal (to <body>). The drawer's own shell (NPanel.jsx) is the
// one file allowed to be fixed in place.

const DRAWER_DIR = new URL('./components/NPanel', import.meta.url).pathname
const SHELL = 'NPanel.jsx'

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const p = join(dir, d.name)
    if (d.isDirectory()) return files(p)
    return /\.jsx?$/.test(d.name) && !/\.test\./.test(d.name) ? [p] : []
  })
}

test('a drawer child that draws something fixed portals it out of the drawer', () => {
  const all = files(DRAWER_DIR)
  assert.ok(all.length > 1, 'the census found no drawer files — its scan is broken (原則 #31)')
  const offenders = all
    .filter(f => !f.endsWith(`/${SHELL}`))
    .filter(f => {
      const src = readFileSync(f, 'utf8')
      return /position:\s*['"]fixed['"]/.test(src) && !/createPortal\(/.test(src)
    })
  assert.deepEqual(offenders, [],
    'a fixed element inside the transformed N panel is clipped by it: render it with createPortal(…, document.body) ' +
    '— the pickers use PickerSurface in NPanelGeneric.jsx, placed by view/PickerPlacement.js')
})
