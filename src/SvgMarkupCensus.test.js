import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { svgMarkup } from './view/SvgMarkup.js'

// Issue #497 — an inline `{{ __html: … }}` is a new object every render, and
// React 19 rewrites innerHTML by object identity: a button that re-renders on
// its own press lost its <svg> mid-click. Every component goes through
// `svgMarkup()` instead; this counts the ones that do not (expected: 0).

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
  assert.deepEqual(offenders, [], 'use svgMarkup(html) — the same object for the same string')
})

test('svgMarkup returns one frozen object per string', () => {
  const a = svgMarkup('<svg id="a"/>')
  assert.equal(svgMarkup('<svg id="a"/>'), a)
  assert.notEqual(svgMarkup('<svg id="b"/>'), a)
  assert.equal(a.__html, '<svg id="a"/>')
  assert.ok(Object.isFrozen(a))
})
