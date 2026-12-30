import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { downloadBaseName, fileTimestamp, MAX_BASE_LENGTH } from './DownloadName.js'

test('downloadBaseName: どの言語の名前も残し、ファイルシステムが拒む記号だけを替える (#496, PR #516)', () => {
  // 名前を付けて保存したら、その名前で見分けられる — 日本語の名前が代わりの名前に化けない。
  assert.equal(downloadBaseName('セル配置案', 'context'), 'セル配置案')
  assert.equal(
    downloadBaseName('Robot cell, multi-party requirements — conflict & negotiation', 'context'),
    'Robot cell, multi-party requirements — conflict & negotiation',
  )
  assert.equal(downloadBaseName('café 第2案', 'context'), 'café 第2案')
  // 拒まれる記号と制御文字だけを、連なりごと 1 つの `_` に。
  assert.equal(downloadBaseName('配置/案:A*?"<>|B', 'context'), '配置_案_A_B')
  assert.equal(downloadBaseName('a\u0000\u001fb', 'context'), 'a_b')
  // 端の空白・点・`_` は落とす (Windows は末尾の点と空白を自分で消す)。
  assert.equal(downloadBaseName('  .案. ', 'context'), '案')
  assert.equal(downloadBaseName('//', 'context'), 'context')
  assert.equal(downloadBaseName(null, 'context'), 'context')
  // 長さは文字で数え、サロゲート対を割らない。
  assert.equal(Array.from(downloadBaseName('x'.repeat(200), 'c')).length, MAX_BASE_LENGTH)
  const emoji = downloadBaseName('😀'.repeat(100), 'c')
  assert.equal(Array.from(emoji).length, MAX_BASE_LENGTH)
  assert.ok(!/[\uD800-\uDBFF]$/.test(emoji))
})

// 書く瞬間に問う場所 (#19 Q3): ファイルをブラウザへ渡すのは BrowserDownload だけ。
// 別の場所で `a.download = …` を書くと、拒まれる記号を替えない 2 つ目の経路になる。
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

test('the time in a file name is the clock of the person who saves (Issue 610)', () => {
  const [before, at] = [process.env.TZ, new Date('2026-12-30T13:27:41Z')]
  try {
    process.env.TZ = 'Asia/Tokyo'
    assert.equal(fileTimestamp(at), '2026-12-30T22-27-41')
  } finally {
    if (before === undefined) delete process.env.TZ; else process.env.TZ = before
  }
})
