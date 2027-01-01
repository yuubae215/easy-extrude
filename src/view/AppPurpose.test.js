import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { APP_NAME, APP_TAGLINE, APP_PURPOSE } from './AppPurpose.js'

// The README's "What it's for" opens with a copy of the Home screen's purpose
// sentence (#479, PR #507 review): one source, the other checked against it.
test('the README says what it is for with the same sentence the Home screen shows', () => {
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
  const opening = readme.match(/^## What it's for\n+(.+)$/m)?.[1]
  assert.ok(opening, 'README has no "What it\'s for" section')
  assert.equal(opening, APP_PURPOSE)
})

test('the Home screen renders the constant, not its own copy of the sentence', () => {
  const home = readFileSync(new URL('../components/Home/HomeScreen.jsx', import.meta.url), 'utf8')
  assert.match(home, /\{APP_PURPOSE\}/)
  assert.ok(!home.includes(APP_PURPOSE), 'HomeScreen.jsx holds a literal copy of the sentence')
})

test('the page title and the README open with the name and line the Home screen shows', () => {
  const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
  assert.equal(page.match(/<title>(.*)<\/title>/)?.[1], APP_NAME)
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
  const [, heading, line] = readme.match(/^# (.+)\n+(.+)$/m) ?? []
  assert.deepEqual([heading, line], [APP_NAME, APP_TAGLINE])
  const home = readFileSync(new URL('../components/Home/HomeScreen.jsx', import.meta.url), 'utf8')
  assert.match(home, /\{APP_NAME\}[\s\S]*\{APP_TAGLINE\}/)
})
