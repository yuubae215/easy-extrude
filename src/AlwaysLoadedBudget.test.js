/**
 * AlwaysLoadedBudget.test.js — 毎回読み込まれる文書の字数に上限を置く (ADR-180)
 *
 * ## なぜ数えるのか
 *
 * `CLAUDE.md` と `.claude/rules/*.md` は、どのセッションでも作業の前に全文が読み込まれる。
 * 行を足すのは安く、削るのは誰の仕事でもないので、字数は単調に増える。ADR-180 の時点で
 * 28,245 字あり、半分以上は一般的な設計の常識の言い直しと、事例・経緯の列挙だった。
 * 「ここには既定では起きない振る舞いとリポジトリ固有の事実だけを置く」という散文は、
 * 行を足す瞬間には誰にも読み返されない (憲法 Q3)。だから足す瞬間に落ちる形にする。
 *
 * 母集団は手書きの一覧ではなく、読み込まれる場所から導く (原則 #31 — 新しい rules
 * ファイルを足せば、その日から数えられる)。HTML コメントは読み込み前に除かれるので数えない。
 *
 * ## この証拠が構造的に見逃すもの (宣言)
 *
 * 字数しか見ない。上限の内側で一般論が増えても、事例が戻ってきても落ちない — 中身の
 * 選別はレビューと ADR-180 の線引きの仕事。字数はトークン数の近似にすぎない。
 *
 * @see docs/adr/ADR-180-always-loaded-files-hold-only-what-claude-would-not-do-by-default.md
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { repoPath } from './census/sources.js'

/**
 * 上限 (字数、HTML コメントを除く)。ADR-180 の縮小直後は 11,393 字。
 * 上げるときは、足した行が「既定では起きない振る舞い」か「固有の事実」かを
 * commit メッセージで言うこと — 言えないなら、名指しした文書の側へ置く。
 */
const BUDGET_CHARS = 12_500

function alwaysLoadedFiles() {
  const files = ['CLAUDE.md', '.claude/CLAUDE.md'].filter(f => existsSync(repoPath(f)))
  const rulesDir = repoPath('.claude/rules')
  if (existsSync(rulesDir)) {
    for (const name of readdirSync(rulesDir).sort()) {
      if (name.endsWith('.md')) files.push(`.claude/rules/${name}`)
    }
  }
  return files
}

const loadedChars = file =>
  readFileSync(repoPath(file), 'utf8').replace(/<!--[\s\S]*?-->/g, '').length

test('the always-loaded population is derived, not listed — and is not empty', () => {
  const files = alwaysLoadedFiles()
  assert.ok(files.includes('CLAUDE.md'), 'CLAUDE.md is the project instance and is always loaded')
  assert.ok(files.some(f => f.startsWith('.claude/rules/')), '.claude/rules/ holds at least the kernel')
})

test(`the always-loaded files stay within ${BUDGET_CHARS} characters (ADR-180)`, () => {
  const sizes = alwaysLoadedFiles().map(f => [f, loadedChars(f)])
  const total = sizes.reduce((sum, [, n]) => sum + n, 0)
  assert.ok(total <= BUDGET_CHARS,
    `always-loaded files are ${total} characters, over the budget of ${BUDGET_CHARS}:\n` +
    sizes.map(([f, n]) => `  ${String(n).padStart(6)}  ${f}`).join('\n') + '\n' +
    'Keep only what Claude would not do by default and facts specific to this repository; move general\n' +
    'advice, examples and history to a document CLAUDE.md names (ADR-180).')
})
