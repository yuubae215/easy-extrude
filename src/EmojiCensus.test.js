import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { collectSources, stripComments, relPath } from './census/sources.js'

// A sign on the screen is drawn (`components/Chrome/Mark.jsx`, `HeaderIcons.js`,
// the Outliner's `RowMark`), never an emoji: the device draws those, in its own
// style and colour, so one screen mixed a coloured key with grey line icons
// (Issue #480). The rule stood in SCREEN_DESIGN for the Outliner only, where
// nobody writing another panel read it. This asks it of every source file.
//
// What it cannot see: a character without the Emoji property (✓ ✕ ▾ ⚑) is still
// typed; those take the text's colour on every device.

/** Digits, # and * have the property too; they are text. */
const emojiIn = line => (line.match(/\p{Emoji}/gu) ?? []).filter(c => !/[0-9#*]/.test(c))

test('no emoji in the sources — a sign is drawn with <Mark>', () => {
  assert.deepEqual(emojiIn('🔑 ⚠ ▶ ✓ 1'), ['🔑', '⚠', '▶'], 'the question itself still finds them')
  const files = collectSources()
  assert.ok(files.length > 100, `only ${files.length} files were read`)
  const found = files.flatMap(abs => stripComments(readFileSync(abs, 'utf8'))
    .flatMap((line, i) => emojiIn(line).map(c => `${relPath(abs)}:${i + 1} ${c}`)))
  assert.deepEqual(found, [], 'use <Mark name="…" /> (add a drawing to MARK if none fits)')
})
