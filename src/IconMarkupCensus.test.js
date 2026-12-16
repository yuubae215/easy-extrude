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

// iconMarkup never frees an entry; that is safe only while its input is the
// closed set of fixed icons (PR #500 review). Every argument is a name, a member
// reference, or iconFor(…) — never a template literal or a `+` concatenation,
// which would grow the cache with each new string built at run time.
const CLOSED_ARG = /^(?:[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*|iconFor\([^`+()]*\))$/

function iconMarkupArgs(src) {
  const args = []
  let at = 0
  while ((at = src.indexOf('iconMarkup(', at)) !== -1) {
    let depth = 1, i = at + 'iconMarkup('.length
    const start = i
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === '(') depth++
      else if (src[i] === ')') depth--
    }
    args.push({ arg: src.slice(start, i - 1).trim(), line: src.slice(0, at).split('\n').length })
    at = i
  }
  return args
}

test('iconMarkup is called only with a fixed icon, never a string built at run time', () => {
  const offenders = []
  let calls = 0
  for (const file of jsxFiles(new URL('.', import.meta.url).pathname)) {
    if (file.endsWith('IconMarkup.js')) continue
    for (const { arg, line } of iconMarkupArgs(readFileSync(file, 'utf8'))) {
      calls++
      if (!CLOSED_ARG.test(arg)) offenders.push(`${file}:${line} iconMarkup(${arg})`)
    }
  }
  assert.ok(calls > 0, 'the census found no call — its scan is broken (原則 #31)')
  assert.deepEqual(offenders, [],
    'iconMarkup keeps its entries for the page\'s life: pass a fixed icon (a name, a member, iconFor(…)). ' +
    'Markup built at run time: hoist it to a module constant, or useMemo(() => ({ __html }), [html]) in its owner')
})

test('the closed-argument check refuses strings built at run time', () => {
  for (const ok of ['icon', 'svg', 'ICONS.add', "iconFor(icon)", "iconFor('more')"]) assert.ok(CLOSED_ARG.test(ok), ok)
  for (const bad of ['`<svg fill="${c}"/>`', "'<svg>' + body", 'make(svg)', "iconFor('a' + b)"]) assert.ok(!CLOSED_ARG.test(bad), bad)
})

test('iconMarkup returns one frozen object per string', () => {
  const a = iconMarkup('<svg id="a"/>')
  assert.equal(iconMarkup('<svg id="a"/>'), a)
  assert.notEqual(iconMarkup('<svg id="b"/>'), a)
  assert.equal(a.__html, '<svg id="a"/>')
  assert.ok(Object.isFrozen(a))
})
