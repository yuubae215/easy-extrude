/**
 * Folding a step into the one on top (Issue #477 決定 Q6): a move and the claim
 * accepted on it come back with ONE undo, and the fold never reaches past a
 * step that landed in between.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CommandStack } from './CommandStack.js'

const cmd = (label, log) => ({ label, execute() { log.push(`do ${label}`) }, undo() { log.push(`undo ${label}`) } })

test('supersedeTop replaces the top entry: one undo takes back the folded step', () => {
  const log = []
  const s = new CommandStack()
  const move = cmd('Move', log)
  s.push(move)
  assert.equal(s.isTop(move), true)
  const folded = cmd('Move + claim', log)
  assert.equal(s.supersedeTop(move, folded), true)
  assert.equal(s.depth, 1)
  s.undo()
  assert.deepEqual(log, ['undo Move + claim'])
  assert.equal(s.canUndo, false)
})

test('supersedeTop refuses when another step landed on top — nothing changes', () => {
  const log = []
  const s = new CommandStack()
  const move = cmd('Move', log)
  s.push(move)
  s.push(cmd('Rename', log))
  assert.equal(s.isTop(move), false)
  assert.equal(s.supersedeTop(move, cmd('Move + claim', log)), false)
  assert.equal(s.depth, 2)
  s.undo()
  assert.deepEqual(log, ['undo Rename'])
})

test('supersedeTop on an empty stack refuses (0 is a state — 原則 #31)', () => {
  const s = new CommandStack()
  assert.equal(s.supersedeTop({}, cmd('x', [])), false)
  assert.equal(s.depth, 0)
})

test('a landing carries the command, so readers ask what it did by type, not by label (PR #507 review)', () => {
  const stack = new CommandStack()
  const seen = []
  stack.setLandingListener(l => seen.push(l))
  const entity = { kind: 'added' }
  const c = { label: 'Add "Box"', addedEntity: entity, execute() {}, undo() {} }
  stack.push(c)
  stack.undo()
  stack.redo()
  assert.deepEqual(seen.map(l => l.phase), ['push', 'undo', 'redo'])
  for (const l of seen) {
    assert.equal(l.command, c)
    assert.equal(l.label, 'Add "Box"')
  }
  assert.equal(seen[0].command.addedEntity, entity)
})

test('work at stake: a step, or something imported that has no step — until the next boundary (#499)', () => {
  const s = new CommandStack()
  assert.equal(s.hasWorkAtStake, false)
  s.push(cmd('Add', []))
  assert.equal(s.hasWorkAtStake, true)
  s.undo()
  assert.equal(s.hasWorkAtStake, false)

  s.noteUnrecordedWork()
  assert.equal(s.canUndo, false)
  assert.equal(s.hasWorkAtStake, true)
  s.push(cmd('Add', []))
  s.undo()
  assert.equal(s.hasWorkAtStake, true, 'undoing the edits made after an import does not take the import away')
  s.clear()
  assert.equal(s.hasWorkAtStake, false)
})

test('what is saved is not at stake; a step after it, or undoing past it, is (Issue 610)', () => {
  const s = new CommandStack()
  s.push(cmd('Add', []))
  s.noteUnrecordedWork()
  s.noteSaved()
  assert.equal(s.hasWorkAtStake, false)
  assert.equal(s.canUndo, true)
  s.push(cmd('Move', []))
  assert.equal(s.hasWorkAtStake, true)
  s.undo()
  assert.equal(s.hasWorkAtStake, false, 'back at what the file holds')
  s.undo()
  assert.equal(s.hasWorkAtStake, true, 'the file holds a step that is gone here')
  s.clear()
  assert.equal(s.hasWorkAtStake, false)
})
