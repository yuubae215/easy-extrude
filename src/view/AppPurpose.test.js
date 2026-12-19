import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { APP_PURPOSE } from './AppPurpose.js'

// The README's tagline is a copy of the Home screen's purpose sentence (#479,
// PR #507 review): one source, the other checked against it.
test('the README opens with the same purpose sentence the Home screen shows', () => {
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
  const tagline = readme.match(/^\*\*(.+)\*\*$/m)?.[1]
  assert.ok(tagline, 'README has no bold tagline line')
  const sentence = APP_PURPOSE.replace(/\.$/, '')
  assert.ok(tagline.startsWith(sentence),
    `README tagline must start with APP_PURPOSE.\n  README:      ${tagline}\n  APP_PURPOSE: ${APP_PURPOSE}`)
})

test('the Home screen renders the constant, not its own copy of the sentence', () => {
  const home = readFileSync(new URL('../components/Home/HomeScreen.jsx', import.meta.url), 'utf8')
  assert.match(home, /\{APP_PURPOSE\}/)
  assert.ok(!home.includes(APP_PURPOSE), 'HomeScreen.jsx holds a literal copy of the sentence')
})
