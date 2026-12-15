import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { iconMarkup } from './view/IconMarkup.js'

// Issue #497 — an inline `{{ __html: … }}` is a new object every render, and
// React 19 rewrites innerHTML by object identity: a button that re-renders on
// its own press lost its <svg> mid-click. An icon goes through `iconMarkup()`;
// markup built at run time is hoisted to a module constant or memoized by its
// owner (useMemo) — never an inline object. This counts the inline ones (expected: 0).

function jsxFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return jsxFiles(p)
    return /\.jsx?$/.test(name) && !/\.test\./.test(name) ? [p] : []
  })
}

test('no component builds an inline { __html } object', () => {
  const offenders = []
  for (const file of jsxFiles(new URL('./components', import.meta.url).pathname)) {
    const src = readFileSync(file, 'utf8')
    src.split('\n').forEach((line, i) => {
      if (/dangerouslySetInnerHTML=\{\{/.test(line)) offenders.push(`${file}:${i + 1}`)
    })
  }
  assert.deepEqual(offenders, [],
    'an icon: iconMarkup(html) (one object per fixed string). Markup built at run time: hoist it to a module ' +
    'constant, or useMemo(() => ({ __html }), [html]) in its owner — iconMarkup keeps its entries for the page\'s life')
})

test('iconMarkup returns one frozen object per string', () => {
  const a = iconMarkup('<svg id="a"/>')
  assert.equal(iconMarkup('<svg id="a"/>'), a)
  assert.notEqual(iconMarkup('<svg id="b"/>'), a)
  assert.equal(a.__html, '<svg id="a"/>')
  assert.ok(Object.isFrozen(a))
})
