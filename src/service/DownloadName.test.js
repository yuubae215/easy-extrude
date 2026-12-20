import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { downloadBaseName, MAX_BASE_LENGTH } from './DownloadName.js'

test('downloadBaseName: 非 ASCII を畳み、ブラウザが名前を捨てない形にする (#496)', () => {
  assert.equal(
    downloadBaseName('Robot cell, multi-party requirements — conflict & negotiation-cluster scenario (ADR-049)', 'context'),
    'Robot_cell_multi-party_requirements_conflict_negotiation-cluster_scenario_ADR-04',
  )
  assert.equal(downloadBaseName('Cell A', 'context'), 'Cell_A')
  assert.equal(downloadBaseName('——', 'context'), 'context')
  assert.equal(downloadBaseName(null, 'context'), 'context')
  assert.ok(downloadBaseName('x'.repeat(200), 'c').length <= MAX_BASE_LENGTH)
})

// 書く瞬間に問う場所 (#19 Q3): ファイルをブラウザへ渡すのは BrowserDownload だけ。
// 別の場所で `a.download = …` を書くと、名前を畳まない 2 つ目の経路になる。
test('anchor の download を書くのは src/service/BrowserDownload.js だけ', () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const walk = (dir) => readdirSync(dir).flatMap(n => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : (/\.jsx?$/.test(n) && !/\.test\./.test(n) ? [p] : [])
  })
  const writers = walk(root)
    .filter(p => /\.download\s*=(?!=)/.test(readFileSync(p, 'utf8')))
    .map(p => relative(root, p))
  assert.deepEqual(writers, ['service/BrowserDownload.js'])
})
