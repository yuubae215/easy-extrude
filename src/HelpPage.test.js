/**
 * The help on GitHub says what the help in the app says (ADR-252): `docs/HELP.md`, `docs/HELP.ja.md` and
 * `docs/help/` are made from it, so a row, a drawing or an icon changed in the app alone fails here.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, repoPath } from './census/sources.js'
import { anchor, helpPage, helpPageOnDisk } from '../scripts/gen-help.mjs'

const made = await helpPage(), onDisk = helpPageOnDisk()

test('docs/HELP.md and its pictures are made from the help of the app', () => {
  const differ = [...new Set([...made.keys(), ...onDisk.keys()])].filter(path => made.get(path) !== onDisk.get(path))
  assert.deepEqual(differ, [], 'the help has changed — run `pnpm gen:help`')
})

test('the pages and the README point at rows and pictures that exist', () => {
  const readme = readFileSync(repoPath('README.md'), 'utf8')
  for (const [file, inReadme] of [['docs/HELP.md', /docs\/HELP\.md#([\w-]+)/g], ['docs/HELP.ja.md', /docs\/HELP\.ja\.md#([^")]+)/g]]) {
    const page = onDisk.get(file), anchors = [...page.matchAll(/^#+ (.+)$/gm)].map(m => anchor(m[1]))
    assert.equal(new Set(anchors).size, anchors.length, `${file}: two headings with one name`)
    const asked = [...page.matchAll(/\]\(#([^)]+)\)/g), ...readme.matchAll(inReadme)].map(m => m[1])
    assert.ok(asked.length > 40)
    assert.deepEqual(asked.filter(a => !anchors.includes(a)), [], file)
    assert.deepEqual([...page.matchAll(/src="(help\/[^"]+)"/g)].map(m => `docs/${m[1]}`).filter(p => !onDisk.has(p)), [], file)
  }
  assert.ok(readme.includes('(docs/HELP.ja.md)'))
  assert.deepEqual([...readme.matchAll(/src="(docs\/help\/[^"]+)"/g)].map(m => m[1]).filter(p => !onDisk.has(p)), [])
})
