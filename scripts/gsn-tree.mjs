/**
 * gsn-tree.mjs — ADR の木の運用 (ADR-187) が使う、`.gsn` の素朴な読みと 3 つの純粋な表
 *
 * `gsn_tool.py` が文法の正本で、ここは check-gsn-debt.mjs が数えるのに要る分だけを読む
 * (goal の state・labels・summary、子のつながり、solution の artifacts)。
 *
 * 置く表は 3 つ — どれも種ごとの表で、宣言の無い種は throw する (原則 #31):
 *
 * 1. `TOP_STATE_BY_STATUS` — ADR の Status と未決の枝の数から、木の最上位の state を導く
 *    (D1)。state は手で書く欄だったので、書き換える機会が来ないまま 7 割が古かった。
 * 2. `OPEN_BRANCH_LABELS` — 「未決の枝」の種 (D1 の入力)。
 * 3. `CI_SCOPES` — 証拠のテストを CI が走らせる範囲 (D2)。テストのファイルを指す solution は
 *    この表のどれかに入っていなければならない。CI が毎回走らせるので、手で付ける刻印は要らない。
 *
 * @see docs/adr/ADR-187-an-adr-tree-reads-its-state-and-its-evidence-from-what-runs.md
 */

import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

import { summaryText } from './gsn-summary.mjs'

const KINDS = /^(goal|strategy|solution|context|assumption|justification)\s+(\S+)/

/**
 * @typedef {{kind: string, ident: string, line: number, indent: number, summary: string,
 *            state: string, labels: string[], artifacts: string[], children: GsnNode[],
 *            parent: GsnNode|null}} GsnNode
 */

/**
 * `.gsn` の本文を節の列にする (字下げで親子をつなぐ)。
 * @param {string} text
 * @returns {GsnNode[]}
 */
export function parseGsn(text) {
  /** @type {GsnNode[]} */
  const nodes = []
  /** @type {GsnNode[]} */
  const stack = []
  let current = null
  let inArtifacts = false
  text.split('\n').forEach((raw, i) => {
    if (!raw.trim()) return
    const indent = raw.length - raw.trimStart().length
    const line = raw.trim()
    const m = KINDS.exec(line)
    if (m) {
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop()
      const parent = stack[stack.length - 1] ?? null
      current = { kind: m[1], ident: m[2], line: i + 1, indent, summary: '', state: '',
        labels: [], artifacts: [], children: [], parent }
      if (parent) parent.children.push(current)
      stack.push(current)
      nodes.push(current)
      inArtifacts = false
      return
    }
    if (!current) return
    const s = summaryText(line)
    if (s !== null) { current.summary = s; inArtifacts = false; return }
    const st = /^state\s+(\S+)/.exec(line)
    if (st) { current.state = st[1]; inArtifacts = false; return }
    const lb = /^labels\s+(.*)$/.exec(line)
    if (lb) { current.labels = lb[1].split(',').map(x => x.trim()).filter(Boolean); inArtifacts = false; return }
    if (line === 'artifacts') { inArtifacts = true; return }
    const item = /^-\s+"?([^"]*)"?$/.exec(line)
    if (item && inArtifacts) { current.artifacts.push(item[1]); return }
    inArtifacts = false
  })
  return nodes
}

/** @param {string} path 絶対パス */
export function readGsn(path) {
  return parseGsn(readFileSync(path, 'utf8'))
}

/** 最上位の goal (木に 1 つ)。無ければ null。 */
export function topGoal(nodes) {
  return nodes.find(n => n.kind === 'goal' && n.parent === null) ?? null
}

// ── D1 — 最上位の state は ADR の Status と未決の枝から導く ───────────────────

/**
 * 未決の枝の種。goal がこのどれかを持てば、その木はまだ閉じていない。
 * `def-` だけは接頭辞 + 数字 (登録簿の行番号) で読む。
 */
export const OPEN_BRANCH_LABELS = Object.freeze({
  'def-NNN': '残し — 登録簿に行があり、満期で戻す',
  'owner-decision': '判断待ち — 残しにするか受け入れるかを当事者が決めていない',
  'owner-trial': '実利用待ち — 当事者が使ってみるまで決着しない',
  'support-exploring': '探索中 — 決着させる検査を名指ししたが走らせていない',
  'support-unexplored': '未探索 — 決着させる検査をまだ名指ししていない',
})

/** @param {string} label */
export function isOpenBranchLabel(label) {
  if (/^def-\d+$/.test(label)) return true
  return label !== 'def-NNN' && Object.hasOwn(OPEN_BRANCH_LABELS, label)
}

/** 未決の枝を持つ goal の個数。 */
export function countOpenBranches(nodes) {
  return nodes.filter(n => n.kind === 'goal' && n.labels.some(isOpenBranchLabel)).length
}

/**
 * Status の種 → 最上位の state。値は関数で、未決の枝の個数を受ける。
 * 各 state はちょうど 1 つの意味を持つ:
 *
 * | state         | 意味                                                  |
 * |---------------|-------------------------------------------------------|
 * | UnderReview   | 当事者が採択を審議している (Proposed / Draft)          |
 * | Approved      | 採択され、未決の枝が 0                                 |
 * | ToBeDeveloped | 採択されたが、未決の枝が残っている                     |
 * | ToBeReviewed  | 主張は後継へ移った — 読むなら後継を見る (Superseded)   |
 * | Disapproved   | 採択されなかった (Rejected)                             |
 *
 * Partially superseded は、残った部分が生きているので Accepted と同じに扱う。
 */
export const TOP_STATE_BY_STATUS = Object.freeze({
  Proposed: () => 'UnderReview',
  Draft: () => 'UnderReview',
  Accepted: open => (open === 0 ? 'Approved' : 'ToBeDeveloped'),
  'Partially superseded': open => (open === 0 ? 'Approved' : 'ToBeDeveloped'),
  Superseded: () => 'ToBeReviewed',
  Deprecated: () => 'ToBeReviewed',
  Rejected: () => 'Disapproved',
})

/** Status の値 (注記つき) から種を取り出す。 */
export function statusKind(status) {
  const m = /^(Proposed|Draft|Accepted|Rejected|Deprecated|Partially superseded|Superseded)\b/.exec(status ?? '')
  return m ? m[1] : null
}

/**
 * @param {string} status ADR の Status 値 (adr-status.mjs が読んだもの)
 * @param {number} openBranches
 * @returns {string} 導いた state
 * @throws 種を宣言していない Status
 */
export function derivedTopState(status, openBranches) {
  const kind = statusKind(status)
  const rule = kind && TOP_STATE_BY_STATUS[kind]
  if (!rule) throw new Error(`TOP_STATE_BY_STATUS に無い Status: "${status}"`)
  return rule(openBranches)
}

// ── D2 — 証拠のテストは CI が走らせる範囲に入っている ─────────────────────────

/** テストのファイルに見える artifact。 */
export const TEST_FILE = /\.test\.[mc]?[jt]s$|\.spec\.[jt]s$|(^|\/)test_[^/]*\.py$/

/**
 * CI がテストを走らせる範囲。`declares` は範囲の宣言がその文字列で書かれている場所 (ずれたら
 * 落ちる — 表と実物が別の事実にならないように)、`ci` は ci.yml の `run:` 行。
 */
export const CI_SCOPES = Object.freeze([
  { id: 'src', match: /^src\/.+\.test\.js$/,
    declares: [['package.json', '"test": "node --test \\"src/**/*.test.js\\""']], ci: /^\s*run:\s*pnpm test\s*$/ },
  { id: 'stub', match: /^mocks\/.+\.test\.js$/,
    declares: [['package.json', 'mocks/**/*.test.js']], ci: /^\s*run:\s*pnpm test:stub\b/ },
  { id: 'screencast', match: /^tools\/screencast\/test\/[^/]+\.test\.mjs$/,
    declares: [['package.json', 'tools/screencast/test/*.test.mjs']], ci: /^\s*run:\s*pnpm test:screencast\b/ },
  { id: 'bff-contract', match: /^server\/test\/.+\.test\.js$/,
    declares: [['server/package.json', 'test/**/*.test.js'], ['package.json', 'easy-extrude-bff run test:contract']],
    ci: /^\s*run:\s*pnpm test:contract\b/ },
  { id: 'contract-package', match: /^packages\/grasp-contract\/test\/contract\.test\.mjs$/,
    declares: [['packages/grasp-contract/package.json', 'test/contract.test.mjs'], ['package.json', '@easy-extrude/grasp-contract run test:contract']],
    ci: /^\s*run:\s*pnpm test:contract\b/ },
  { id: 'proof-packages', match: /^packages\/proof-(contract|rapier)\/test\/[^/]+\.test\.mjs$/,
    declares: [['packages/proof-contract/package.json', 'test/*.test.mjs'], ['packages/proof-rapier/package.json', 'test/*.test.mjs'], ['package.json', '@easy-extrude/proof-*']],
    ci: /^\s*run:\s*pnpm test:contract\b/ },
  { id: 'gsn-debt', match: /^scripts\/(gsn-summary|gsn-tree|gsn-owner-digest)\.test\.mjs$/,
    declares: [['package.json', 'node --test scripts/gsn-summary.test.mjs scripts/gsn-tree.test.mjs scripts/gsn-owner-digest.test.mjs']],
    ci: /^\s*run:\s*pnpm test:gsn-debt\b/ },
  { id: 'core', match: /^core\/tests\/(.+\/)?test_[^/]+\.py$/,
    declares: [], ci: /^\s*run:\s*uv run pytest\s*$/ },
  { id: 'e2e', match: /^e2e\/.+\.spec\.js$/,
    declares: [['playwright.config.js', "testDir: './e2e'"]], ci: /^\s*run:\s*pnpm test:e2e\b/ },
])

/** @returns {string|null} artifact を走らせる範囲の id。テストでなければ 'not-a-test'。 */
export function ciScopeOf(artifact) {
  if (!TEST_FILE.test(artifact)) return 'not-a-test'
  return CI_SCOPES.find(s => s.match.test(artifact))?.id ?? null
}

/**
 * 表が実物と食い違っていないか (宣言の文字列が在り、ci.yml がその範囲を走らせる)。
 * @param {string} root
 * @returns {string[]} 食い違いの説明
 */
export function ciScopeDrift(root) {
  const out = []
  const ciPath = join(root, '.github', 'workflows', 'ci.yml')
  const ci = existsSync(ciPath) ? readFileSync(ciPath, 'utf8').split('\n') : []
  for (const scope of CI_SCOPES) {
    for (const [file, needle] of scope.declares) {
      const p = join(root, file)
      if (!existsSync(p) || !readFileSync(p, 'utf8').includes(needle)) {
        out.push(`${scope.id}: ${file} に \`${needle}\` が無い`)
      }
    }
    if (!ci.some(l => scope.ci.test(l))) out.push(`${scope.id}: ci.yml に ${scope.ci} の run 行が無い`)
  }
  return out
}
