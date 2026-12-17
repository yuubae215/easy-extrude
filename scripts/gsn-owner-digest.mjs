#!/usr/bin/env node
/**
 * gsn-owner-digest.mjs — 当事者を待っている枝の一覧を、固定の Issue 1 つに書き写す (ADR-187 D3)
 *
 * 毎朝の定期ジョブ (`.github/workflows/gsn-owner-digest.yml`) だけが走らせる。
 *
 * - **一覧の正本は木。** 中身の読みと描き方は `gsn_tool.py review --open --json` ただ 1 つで、
 *   ここは描いた Markdown を Issue の本文へ運び、前日との差分を判定するだけ (第二の描き手を作らない)。
 * - **本文は毎日書き換える** (Issue の本文の編集は通知を出さない)。
 * - **コメントは変化があった日だけ** — 新しい判断待ちが出た日と、満期を過ぎた待ちが出た日。
 *   当事者に通知が来るのは、当事者が動く理由ができた日だけにする (PR #502 当事者コメント)。
 * - 前日の状態は本文の末尾の HTML コメントに持つ (Issue の外に状態を置かない)。
 *
 * 使い方:
 *   node scripts/gsn-owner-digest.mjs --waits waits.json --previous prev.md --body body.md --comment comment.md
 *   (comment.md は変化が無い日は空になる)
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'

export const STATE_MARK = 'gsn-owner-digest-state'
const STATE_RE = new RegExp(`<!-- ${STATE_MARK}: (\\{.*\\}) -->`)

/** @typedef {{kind: string, file: string, ident: string, summary: string, due: string|null, overdue: boolean}} Wait */

/** @param {Wait} w */
export const waitKey = w => `${w.kind}:${w.file}:${w.ident}`

/**
 * 前日の本文から状態を読む。状態が無い (初回・手で消された) なら null。
 * @param {string} body
 * @returns {{open: string[], overdue: string[]}|null}
 */
export function parseState(body) {
  const m = STATE_RE.exec(body ?? '')
  if (!m) return null
  try {
    const s = JSON.parse(m[1])
    return { open: s.open ?? [], overdue: s.overdue ?? [] }
  } catch {
    return null
  }
}

/** @param {Wait[]} items */
export function stateOf(items) {
  return {
    open: items.map(waitKey).sort(),
    overdue: items.filter(w => w.overdue).map(waitKey).sort(),
  }
}

/**
 * 通知するに値する変化。初回 (前日の状態が無い) は Issue を開くこと自体が知らせなので、何も言わない。
 * @param {{open: string[], overdue: string[]}|null} prev
 * @param {Wait[]} items
 * @returns {{newDecisions: Wait[], newlyOverdue: Wait[]}}
 */
export function digestEvents(prev, items) {
  if (!prev) return { newDecisions: [], newlyOverdue: [] }
  const open = new Set(prev.open)
  const overdue = new Set(prev.overdue)
  return {
    newDecisions: items.filter(w => w.kind === 'owner-decision' && !open.has(waitKey(w))),
    newlyOverdue: items.filter(w => w.overdue && !overdue.has(waitKey(w))),
  }
}

/**
 * @param {string} markdown `gsn_tool.py review --open` が描いた一覧
 * @param {Wait[]} items
 * @param {string} today YYYY-MM-DD
 */
export function renderBody(markdown, items, today) {
  return [
    `> 毎朝 \`gsn-owner-digest\` workflow が書き換える (${today} 時点)。正本は \`docs/gsn/*.gsn\` — ` +
      'ここを編集しても次の朝に上書きされる。決めたこと・試した結果は木に書く (ADR-187 D3)。',
    '',
    markdown.trim(),
    '',
    `<!-- ${STATE_MARK}: ${JSON.stringify(stateOf(items))} -->`,
    '',
  ].join('\n')
}

/** @returns {string} コメント本文。変化が無ければ空文字 (コメントしない)。 */
export function renderComment({ newDecisions, newlyOverdue }) {
  if (newDecisions.length === 0 && newlyOverdue.length === 0) return ''
  const line = w => `- ${w.summary} — \`${w.file}\` (${w.ident})${w.due ? ` · 満期 ${w.due}` : ''}`
  const out = []
  if (newDecisions.length > 0) {
    out.push(`**新しい判断待ち ${newDecisions.length} 件**`, ...newDecisions.map(line), '')
  }
  if (newlyOverdue.length > 0) {
    out.push(
      `**満期を過ぎた待ち ${newlyOverdue.length} 件** — 決めるか試すかして木に書く。まだなら理由を書いて満期を延ばす`,
      ...newlyOverdue.map(line), '')
  }
  return out.join('\n')
}

function arg(name) {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const wanted = ['--waits', '--previous', '--body', '--comment']
  const missing = wanted.filter(n => !arg(n))
  if (missing.length > 0) {
    console.error(`gsn-owner-digest: ${missing.join(' ')} が無い`)
    process.exit(2)
  }
  const { markdown, items, today } = JSON.parse(readFileSync(arg('--waits'), 'utf8'))
  const previous = existsSync(arg('--previous')) ? readFileSync(arg('--previous'), 'utf8') : ''
  writeFileSync(arg('--body'), renderBody(markdown, items, today))
  const comment = renderComment(digestEvents(parseState(previous), items))
  writeFileSync(arg('--comment'), comment)
  console.error(`gsn-owner-digest: 待ち ${items.length} 件 · コメント ${comment ? 'あり' : 'なし'}`)
}
