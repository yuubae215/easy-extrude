/**
 * A pose typed into the N panel is a committed operation (CODE_CONTRACTS
 * "N-Panel Typed Pose Lands on the CommandStack").
 *
 * Before: the three numeric-entry handlers wrote the pose straight into the
 * entity and recorded nothing — Ctrl+Z skipped the edit, and everything that
 * re-reads on a landing (the throughput estimates, ADR-178 S3a) needed its
 * own re-read call beside each handler.
 *
 * Population (not a hand list): every `uiView.on…(` registration in
 * AppController whose callback WRITES A POSE — assigns a frame translation,
 * sets a frame rotation, or applies a preview translation. Each such handler
 * must hand the edit to `_recordTypedEdit`, the one place that splits the
 * record by what the entity is (document-declared → doc edit, otherwise →
 * command; ADR-129 D1). A new pose-writing N-panel handler enters the
 * population the day it is written.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./AppController.js', import.meta.url), 'utf8')

const poseWrite = /\.translation\[[^\]]+\]\s*=|\.rotation\.setFromEuler\(|applyPreview(?:Translation|Rotation)\(/

/** Body of the arrow callback registered at `start` (brace-matched). */
function callbackBody(text, start) {
  const open = text.indexOf('{', text.indexOf('=>', start))
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return text.slice(open, i + 1)
  }
  throw new Error(`unbalanced callback at ${start}`)
}

/** Body of a method, found by its declaration. */
function methodBody(name) {
  const at = source.indexOf(`\n  ${name}(`), end = source.indexOf('\n  }\n', at)
  if (at === -1) throw new Error(`no method ${name}`)
  return source.slice(at, end)
}

function poseWritingHandlers() {
  const out = []
  for (const m of source.matchAll(/uiView\.(on\w+)\(\s*\(/g)) {
    let body = callbackBody(source, m.index)
    // A move and the bringing along of what stood on the thing share one writer: it is read with its callers.
    if (body.includes('_moveTogether(')) body += methodBody('_moveTogether')
    if (poseWrite.test(body)) out.push({ name: m[1], body })
  }
  return out
}

test('the population is not empty (the census sees the handlers it is about)', () => {
  const names = poseWritingHandlers().map(h => h.name).sort()
  // Today: frame position, frame rotation, entity location, body rotation. More is fine; fewer means the pattern stopped matching.
  assert.ok(names.length >= 4, `expected ≥ 4 pose-writing N-panel handlers, saw ${names.join(', ')}`)
})

test('every pose-writing N-panel handler records the edit through _recordTypedEdit', () => {
  const missing = poseWritingHandlers().filter(h => !h.body.includes('_recordTypedEdit('))
  assert.deepEqual(missing.map(h => h.name), [])
})

test('the handlers no longer carry their own estimate re-read (the landing does it)', () => {
  const own = poseWritingHandlers().filter(h => h.body.includes('refreshRobots('))
  assert.deepEqual(own.map(h => h.name), [])
})
