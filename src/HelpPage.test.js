/**
 * The help on GitHub says what the help in the app says (ADR-252): `docs/HELP.md` and
 * `docs/help/` are made from it, so a row, a drawing or an icon changed in the app alone fails here.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, repoPath } from './census/sources.js'
import { helpPage, helpPageOnDisk } from '../scripts/gen-help.mjs'

const made = await helpPage(), onDisk = helpPageOnDisk()

test('docs/HELP.md and its pictures are made from the help of the app', () => {
  const differ = [...new Set([...made.keys(), ...onDisk.keys()])].filter(path => made.get(path) !== onDisk.get(path))
  assert.deepEqual(differ, [], 'the help has changed — run `pnpm gen:help`')
})

test('the page and the README point at rows and pictures that exist', () => {
  const page = onDisk.get('docs/HELP.md'), readme = readFileSync(repoPath('README.md'), 'utf8')
  const anchors = new Set([...page.matchAll(/^#+ (.+)$/gm)].map(m => m[1].toLowerCase().replace(/[^\w\- ]/g, '').replace(/ /g, '-')))
  const asked = [...page.matchAll(/\]\(#([^)]+)\)/g), ...readme.matchAll(/docs\/HELP\.md#([\w-]+)/g)].map(m => m[1])
  assert.ok(asked.length > 40)
  assert.deepEqual(asked.filter(a => !anchors.has(a)), [])
  const pictures = [...[...page.matchAll(/src="(help\/[^"]+)"/g)].map(m => `docs/${m[1]}`), ...[...readme.matchAll(/src="(docs\/help\/[^"]+)"/g)].map(m => m[1])]
  assert.deepEqual(pictures.filter(p => !onDisk.has(p)), [])
})
