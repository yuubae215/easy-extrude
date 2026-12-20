/**
 * GlossaryCensus.test.js — 画面に出る文字列に、退役させた内部用語と実装の言葉が
 * 何個残っているかを機械に数えさせる (#481 · 原則 #31 · ADR-161 と同じ母集団)
 *
 * ## この検査が答える問い
 *
 * 設計の語彙 (場 = the floor・鍵・receipt・criteria line・context document …) は
 * ADR の中では正確だが、初見の利用者には意味が伝わらない。対訳は
 * `src/view/Glossary.js` が正本で、各行の `retired` が「もう画面に出さない言い方」。
 * この検査は `src/**` の UI に出うる文字列から、その言い方と実装の言葉
 * (ADR 番号) を数え、0 であるべきところに正当な非ゼロを**理由つきで宣言**させる。
 *
 * ## 母集団はどこから来るか (place-list を書かない)
 *
 *   - `collectSources()` の全ファイルを `census/uiText.js` の `userFacingSource` に
 *     通す — コメント・`throw` の引数・`why:` の値は構文で落ちる (UiLanguageCensus と同じ)。
 *   - 残った行に `GLOSSARY[*].retired` と `IMPLEMENTATION_WORDS` を当てる。
 *
 * ## この証拠が構造的に見逃すもの (宣言)
 *
 *   - 退役パターンは**句**で書く (識別子に当たらないよう空白や記号を含める)。
 *     句の言い換え (同じ意味の別の言い方) は当たらない — 対訳表に行を足すのが正攻法。
 *   - 文書の検証メッセージ (`NOT_SCREEN_TEXT` の validator 群) は数えない。それらが
 *     画面に届く唯一の経路はトーストで、そこは `toastReason()` を通る (下の test が問う)。
 *
 * @see src/view/Glossary.js
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collectSources, readFileSync, relPath, repoPath } from './census/sources.js'
import { assertCoversPopulation, assertDeclarationsExist } from './census/partition.js'
import { userFacingSource, JAPANESE } from './census/uiText.js'
import { GLOSSARY, TERM, TERM_ICON, glossary, explainTerm, termIcon } from './view/Glossary.js'
import { ICON } from './components/Header/HeaderIcons.js'
import { DEVELOPER_SCRIPT } from './view/ToastReason.js'

/** 用語ではないが、画面に出してはいけない実装の言葉。 */
const IMPLEMENTATION_WORDS = [
  { re: /\bADR-\d+/, what: 'ADR 番号 — 設計記録の索引で、利用者が取れる行動ではない' },
]

/**
 * ADR 番号を値に持つが画面に描かれない鍵。描く経路が無いことは下の test が問う
 * (`.adr` / `.movesWith` を読む UI が現れたら、この宣言は嘘になる)。
 */
const NOT_SCREEN_KEYS = [
  { key: 'adr',       why: 'HeaderEntrances の入口が拠る ADR の索引 (開発者向けの出典)。描く経路は無い' },
  { key: 'movesWith', why: 'DeclarationOwnership の「この行を動かす決定」。census が読む宣言で、描く経路は無い' },
]

/**
 * 退役語・ADR 番号が残ってよいファイルと理由。**画面に描く文言の除外はここに書けない** —
 * 書いた瞬間に対訳表 (#481) を改訂する話になる。
 */
const NOT_SCREEN_TEXT = [
  { key: 'src/view/Glossary.js',
    why: '対訳表そのもの。`internal` 欄は内部名の記録で、画面には `label` / `explain` だけが出る' },
  { key: 'src/context/ContextValidator.js',
    why: '文書 (.ctx.json) の検証メッセージ — 文書の書き手向け。画面に届く経路はトーストだけで、toastReason() が ADR 番号を落とす。'
       + 'ただし openQuestions の `summary:` は Questions の行にそのまま出るので、その行は数える (screenKeys)',
    screenKeys: ['summary'] },
  { key: 'src/layout/LayoutValidator.js',
    why: 'レイアウト DSL の検証メッセージ — 文書の書き手向け。画面へはトースト (toastReason) 経由のみ' },
  { key: 'src/domain/arrangement.js',
    why: 'arrangement の検証メッセージ — 文書の書き手向け。画面へはトースト (toastReason) 経由のみ' },
  { key: 'src/domain/viewerFrame.js',
    why: 'viewer frame の検証メッセージ — 文書の書き手向け。画面へはトースト (toastReason) 経由のみ' },
  { key: 'src/domain/transfer.js',
    why: 'transfer の検証メッセージ (退役した欄の読み替え案内) — 文書の書き手向け' },
  { key: 'src/domain/graspFeature.js',
    why: 'graspFeature の検証メッセージ — 文書の書き手向け' },
  { key: 'src/domain/robotModel.js',
    why: 'ロボット型式の出典 (reachProvenance 等) — データの来歴の記録で、画面には描かない' },
  { key: 'src/context/SynonymQuotient.js',
    why: '入力の語彙と注釈 (gloss)。利用者の語を正規形へ写す辞書で、画面には出さない' },
  { key: 'src/context/FormProjection.js',
    why: '規則 id (`R12:unheard-criteria` 等) を答えの種へ写す表の鍵。画面の Questions 行は規則 id を描かない' },
  { key: 'src/service/BffClient.js',
    why: 'BffUnavailableError の message — 開発者向け。画面へは GraspController が平易な文に置き換えて出す' },
  { key: 'src/service/SceneService.js',
    why: 'console.warn の文 — 開発者向けのログで画面には出ない' },
  { key: 'src/controller/ContextDemoController.js',
    why: '物語デモの語り (narration) の "the floor outlet" は床の差し込み口 — 場の比喩ではない' },
  { key: 'src/context/ParametricAssets.js',
    why: '"The floor plate of the cell" はセル床の板 — 場の比喩ではない' },
]

/** 一行が鍵 `key:` の値だけでできているか (NOT_SCREEN_KEYS 用)。 */
const keyedBy = (text) => NOT_SCREEN_KEYS.find(k => new RegExp(`^\\s*${k.key}\\s*:`).test(text))

function retiredRules() {
  const rules = []
  for (const [term, row] of Object.entries(GLOSSARY)) {
    for (const re of row.retired) rules.push({ re, what: `"${row.internal}" → "${row.label}" (Glossary ${term})` })
  }
  return [...rules, ...IMPLEMENTATION_WORDS]
}

/**
 * 各語の画面の言い方の**履歴**。最後の要素が今の `label`、それより前は過去の言い方。
 *
 * 新しい言い方は画面の多くの箇所に文字列で写される (散文の中の言い方まで `glossary()`
 * 経由にはしない)。だから label を変えた日に古い写しが画面に残る。census がその写しを
 * 捕まえられるのは、古い言い方が `retired` に入っているときだけ — 下の test は、label を
 * 変えるならここに新しい言い方を足し、古い言い方を同じ行の `retired` に入れることを強いる
 * (#508 レビュー: 表が正本でも、写しは漂流する)。
 */
const LABEL_HISTORY = {
  [TERM.REQUIREMENTS_PANEL]: ['Requirements panel'],
  [TERM.RESOLVE_CONFLICTS]: ['Resolve conflicts'],
  [TERM.AWAITING_DECISION]: ['awaiting decision'],
  [TERM.RAISE]: ['raise'],
  [TERM.APPROVAL_RIGHT]: ['approval right'],
  [TERM.OWNED_VALUE]: ['owned value'],
  [TERM.DECIDE]: ['Decide'],
  [TERM.DECISION_RECORD]: ['decision record'],
  [TERM.CLOSE_UNDECIDED]: ['Close without deciding'],
  [TERM.WITHDRAW]: ['Withdraw'],
  [TERM.NO_OWNER]: ['no owner'],
  [TERM.CONFLICT]: ['conflicts'],
  [TERM.AGREED_CRITERIA]: ['agreed criteria'],
  [TERM.END_USER]: ['end user'],
  [TERM.COLLECT_CRITERIA]: ['Collect the criteria'],
  [TERM.REQUIREMENTS_FILE]: ['requirements file'],
  [TERM.UNDECIDED_RANGES]: ['Undecided ranges'],
  [TERM.ADJUST_RANGES]: ['Adjust ranges in 3D'],
  [TERM.ALLOWED_RANGE]: ['allowed range'],
  [TERM.WHY_TRAIL]: ['Why trail'],
  [TERM.TOP_REQUIREMENT]: ['top-level requirement'],
  [TERM.SERVER_VERSION]: ['server version'],
  [TERM.NOT_CHECKED]: ['not checked'],
  [TERM.LAYOUT_TEMPLATE]: ['layout template'],
  [TERM.REQUIREMENTS_TEMPLATE]: ['requirements template'],
  [TERM.GUIDED_STORY]: ['guided story'],
  [TERM.QUEST_TOUR]: ['quest tour'],
  [TERM.GUIDED_INTAKE]: ['guided intake'],
  [TERM.SCENE_JSON]: ['scene JSON'],
  [TERM.SERVER_SCENE]: ['scene on the server'],
  [TERM.PROPERTIES_PANEL]: ['Item', 'Properties'],
  [TERM.GRASP_RELATION]:   ['Grasp'], // the panel's section heading already said Grasp; the tab's lowercase 'grasp:' never shipped
  [TERM.FIRM]:     ['(must)', 'firm'],
  [TERM.FLEXIBLE]: ['(should)', 'flexible'],
  [TERM.TCP]: ['TCP'],
  [TERM.REACH_ENVELOPE]: ['reach envelope'],
  [TERM.PARALLEL_JAW]: ['parallel jaw'],
  [TERM.SUCTION]: ['suction'],
  [TERM.FRUSTUM]: ['frustum'],
  [TERM.CLEARANCE_BY_PHASE]: ['clearance by motion phase'],
}

// ─── 対訳表そのもの ─────────────────────────────────────────────────────────

test('対訳表: すべての語に画面の言い方と一行の説明がある', () => {
  for (const term of Object.values(TERM)) {
    const row = glossary(term)
    assert.ok(row.label.trim(), `${term}: label が空`)
    assert.ok(row.explain.trim(), `${term}: explain が空`)
    assert.ok(/[.!?]$/.test(row.explain), `${term}: explain は一文で終える — "${row.explain}"`)
    assert.ok(!JAPANESE.test(row.label + row.explain), `${term}: 画面の文言は英語 (ADR-161)`)
    assert.ok(Array.isArray(row.retired), `${term}: retired を宣言する (無いなら [] — 正当な 0 は宣言で)`)
  }
  assert.deepEqual(Object.keys(GLOSSARY).sort(), Object.values(TERM).sort(), 'TERM と GLOSSARY の行が一致しない')
})

test('対訳表: 画面の言い方と説明が、退役させた言い方そのものを含まない', () => {
  const rules = retiredRules()
  for (const [term, row] of Object.entries(GLOSSARY)) {
    for (const r of rules) {
      assert.ok(!r.re.test(row.label), `${term}: label "${row.label}" が退役語 ${r.re} に当たる`)
      assert.ok(!r.re.test(row.explain), `${term}: explain が退役語 ${r.re} に当たる`)
    }
  }
})

test('対訳表: label を変えたら、古い言い方は退役語に入っている (写しの漂流を census が捕まえる)', () => {
  const problems = []
  for (const [term, row] of Object.entries(GLOSSARY)) {
    const history = LABEL_HISTORY[term]
    if (!history) { problems.push(`${term}: LABEL_HISTORY に行が無い`); continue }
    const current = history.at(-1)
    if (current !== row.label) {
      problems.push(`${term}: label が "${current}" → "${row.label}" に変わった。LABEL_HISTORY の末尾に "${row.label}" を足し、`
        + `"${current}" に当たる句を GLOSSARY[${term}].retired に入れる`)
    }
    for (const old of history.slice(0, -1)) {
      if (!row.retired.some(re => re.test(old))) problems.push(`${term}: 過去の言い方 "${old}" が retired に当たらない — 画面に残る古い写しを census が数えない`)
    }
  }
  assert.deepEqual(problems, [], '\n' + problems.join('\n'))
  assertCoversPopulation({
    what: '画面の言い方の履歴',
    population: Object.keys(GLOSSARY),
    declared: Object.keys(LABEL_HISTORY),
    excluded: [],
    howDerived: 'GLOSSARY の全行',
    onNew: 'LABEL_HISTORY に [label] の行を足す',
  })
})

test('語のアイコン: 宣言された語にだけ付き、実在し、1 つのアイコンは 1 つの語だけを表す (PR #510 レビュー)', () => {
  // The icon belongs to the word, so "same thing, same glyph" is decided here once.
  // The converse is asked too: a glyph that stood for two words would make the
  // icon say nothing about which one it is.
  const problems = []
  const byIcon = new Map()
  for (const [term, icon] of Object.entries(TERM_ICON)) {
    if (!GLOSSARY[term]) problems.push(`${term}: GLOSSARY に無い語にアイコンがある`)
    if (!ICON[icon]) problems.push(`${term}: "${icon}" が HeaderIcons の ICON に無い`)
    if (byIcon.has(icon)) problems.push(`"${icon}" が ${byIcon.get(icon)} と ${term} の 2 語を表している`)
    byIcon.set(icon, term)
  }
  assert.deepEqual(problems, [], '\n' + problems.join('\n'))
  assert.throws(() => termIcon(TERM.TCP), /アイコンが無い/)
  assert.throws(() => termIcon('no-such-term'), /未宣言の語/)
})

test('対訳表: 未宣言の語は throw する (原則 #31)', () => {
  assert.throws(() => glossary('the-floor'), /未宣言の語/)
  assert.match(explainTerm(TERM.REQUIREMENTS_PANEL), /^Requirements panel — /)
})

// ─── コード: src/** の UI に出うる文字列 ───────────────────────────────────

test('src/** の UI に出うる文字列に、退役した内部用語と ADR 番号が無い', () => {
  const rules = retiredRules()
  const found = new Map()
  for (const abs of collectSources()) {
    const lines = userFacingSource(readFileSync(abs, 'utf8')).split('\n')
    const hits = []
    lines.forEach((raw, i) => {
      const text = raw.trim()
      for (const r of rules) {
        if (!r.re.test(text)) continue
        if (r.re === IMPLEMENTATION_WORDS[0].re && keyedBy(text)) continue
        hits.push(`    ${i + 1}: ${text.slice(0, 140)}\n        ↳ ${r.what}`)
        break
      }
    })
    if (hits.length) found.set(relPath(abs), hits)
  }
  // A declared file is excused except for its screenKeys lines (`summary:` of an
  // OpenQuestion is drawn verbatim). Only the line that opens the key is read —
  // a continuation line of a multi-line value is a declared blind spot.
  const excused = (file, hit) => {
    const entry = NOT_SCREEN_TEXT.find(e => e.key === file)
    if (!entry) return false
    return !(entry.screenKeys ?? []).some(k => new RegExp(`^\\s*\\d+: ${k}\\s*:`).test(hit))
  }
  const undeclared = [...found]
    .map(([f, hits]) => [f, hits.filter(h => !excused(f, h.trimStart()))])
    .filter(([, hits]) => hits.length > 0)
  assert.deepEqual(undeclared.map(([f]) => f), [],
    '\n[対訳 #481] 画面に出うる文字列に退役した用語・実装の言葉がある:\n'
    + undeclared.map(([f, h]) => `  ${f}\n${h.slice(0, 6).join('\n')}`).join('\n')
    + '\n\n  → src/view/Glossary.js の label の言い方に置き換える。ADR 番号は画面から外す\n'
    + '    (開発者向けなら throw の引数・why:・コメントへ)。画面に出ない文なら NOT_SCREEN_TEXT に理由つきで宣言する。\n')

  const declared = new Set(NOT_SCREEN_TEXT.map(e => e.key))
  assertCoversPopulation({
    what: '対訳 (退役語・ADR 番号が残るファイル)',
    population: [...found.keys()],
    declared: [],
    excluded: NOT_SCREEN_TEXT,
    howDerived: 'collectSources() の各ファイルを userFacingSource に通し、GLOSSARY の retired と ADR 番号に当たるもの',
    onNew: '画面の文言なら Glossary の言い方へ置き換え、画面に出ないなら NOT_SCREEN_TEXT に理由つきで宣言する',
  })
})

test('README の「What it\'s for」も画面と同じ言葉で書く (#479 の初見の入口 — #508 レビュー)', () => {
  // README は src/** の外だが、初見の利用者が最初に読む説明で、画面と語が割れると
  // 目的が伝わらない。数えるのは利用者向けの節だけ (開発手順の節は pnpm 等を正当に含む)。
  const readme = readFileSync(repoPath('README.md'), 'utf8')
  const start = readme.indexOf("## What it's for")
  assert.ok(start >= 0, "README に「## What it's for」節が無い — 節の名前が変わったならここを追う")
  const end = readme.indexOf('\n## ', start + 1)
  const section = readme.slice(start, end === -1 ? undefined : end)
  const hits = section.split('\n').flatMap((line, i) =>
    retiredRules().filter(r => r.re.test(line)).map(r => `  ${i + 1}: ${line.trim()}\n      ↳ ${r.what}`))
  assert.deepEqual(hits, [], '\n[対訳 #481] README の利用者向けの節に退役した言い方がある:\n' + hits.join('\n'))
})

test('NOT_SCREEN_KEYS の鍵は実在する (直したのに宣言が残らない)', () => {
  const all = collectSources().map(abs => userFacingSource(readFileSync(abs, 'utf8'))).join('\n')
  assertDeclarationsExist({
    what: 'ADR 番号を持つ画面外の鍵',
    declarations: NOT_SCREEN_KEYS,
    exists: key => new RegExp(`^\\s*${key}\\s*:\\s*'ADR-\\d+`, 'm').test(all),
    onStale: 'その鍵に ADR 番号の値がもう無い — NOT_SCREEN_KEYS から行を消す',
  })
})

test('NOT_SCREEN_KEYS の鍵は UI が読まない (宣言が嘘になっていない)', () => {
  const readers = []
  for (const abs of collectSources()) {
    const rel = relPath(abs)
    if (!/^src\/(components|view|controller)\//.test(rel)) continue
    const code = userFacingSource(readFileSync(abs, 'utf8'))
    for (const k of NOT_SCREEN_KEYS) {
      if (new RegExp(`\\.${k.key}\\b`).test(code)) readers.push(`${rel} reads .${k.key}`)
    }
  }
  assert.deepEqual(readers, [], 'ADR 番号を持つ鍵を UI が読んでいる — 画面に出るなら NOT_SCREEN_KEYS から外し、値を平易な文にする')
})

// ─── 説明は hover だけに置かない (原則 #13 — #508 レビュー) ─────────────────

/**
 * 対訳表の説明を `title` に載せているが、同じファイルに `<TermHint` (タップで開く ⓘ) を
 * 持たなくてよいファイルと理由。title だけの説明はタッチ端末で読めない。
 */
const TITLE_ONLY_EXPLANATIONS = [
  { key: 'src/components/Chrome/DiscoveryCounters.jsx',
    why: '発見カウンタの凡例 (≈ ⚑ ◇) の title はマウス用。ボタンを押すと要求パネルが開くので ⓘ を中に置けない — '
       + 'タッチではそのパネルに印刷された凡例 (CounterLegend、ⓘ 付き) を読む。下のテストが問う' },
  { key: 'src/components/Header/HeaderMenus.jsx',
    why: 'メニューの hint はラベルの下の 2 行目に常に描いている。title は同じ文の重ね (マウス用)' },
  { key: 'src/components/Chrome/TermHint.jsx',
    why: 'ⓘ そのもの。title はマウス用で、タップで同じ文を開く' },
]

test('対訳表の説明を title だけで出さない — 同じファイルにタップで開く ⓘ (TermHint) がある', () => {
  const titleOnly = []
  const population = []
  for (const abs of collectSources()) {
    const rel = relPath(abs)
    const code = userFacingSource(readFileSync(abs, 'utf8'))
    if (!/title=\{[^}]*(?:explainTerm\(|\.explain\b|\bc\.hint\b|\bhint \?\?)/.test(code)) continue
    population.push(rel)
    if (!code.includes('<TermHint')) titleOnly.push(rel)
  }
  const declared = new Set(TITLE_ONLY_EXPLANATIONS.map(e => e.key))
  assert.deepEqual(titleOnly.filter(f => !declared.has(f)), [],
    '\n[対訳 #481] 説明が title だけにある (タッチでは読めない) — <TermHint term={TERM.X} /> を隣に置く')
  assertCoversPopulation({
    what: '説明を title に載せるファイル',
    population,
    declared: population.filter(f => !declared.has(f)),
    excluded: TITLE_ONLY_EXPLANATIONS,
    howDerived: 'collectSources() のうち、title に glossary の説明を載せるファイル',
    onNew: '<TermHint> を隣に置くか、title だけでよい理由を TITLE_ONLY_EXPLANATIONS に宣言する',
  })
})

test('発見カウンタの凡例はタップで開くパネルに印刷されている — ボタンと同じ表から (#481)', () => {
  // The counters' button cannot hold an ⓘ (tapping it opens the requirements
  // panel), so the exception above stands only while that panel prints the
  // legend. Both legends read one table (view/DiscoveryLegend.js) — §1.1.
  const counters = readFileSync(repoPath('src/components/Chrome/DiscoveryCounters.jsx'), 'utf8')
  const legend   = readFileSync(repoPath('src/components/Context/CounterLegend.jsx'), 'utf8')
  const floor    = readFileSync(repoPath('src/components/Context/ContextLayer.jsx'), 'utf8')
  assert.match(counters, /DISCOVERY_LEGEND/, 'DiscoveryCounters は凡例を DiscoveryLegend.js から読む')
  assert.match(counters, /onContextNegotiate/, 'カウンタを押すと要求パネルが開く (凡例の読み手はそこ)')
  assert.match(legend, /DISCOVERY_LEGEND\.map/, 'CounterLegend は同じ表を描く')
  assert.match(legend, /<TermHint term=\{row\.term\}/, '各記号の説明はタップで開く')
  assert.match(floor, /<CounterLegend \/>/, '要求パネル (ContextLayer) が凡例を載せる')
  assert.doesNotMatch(legend, /context\.discovery|context\.checksSummary|discoverySummary\(|checksSummary\(/,
    '凡例は数を読まない (ADR-105 — パネルは数えない)')
})

// ─── トースト: 例外の文をそのまま画面に出さない ─────────────────────────────

test('showToast は例外の message を直接出さない — toastReason() を通す (#481)', () => {
  const direct = []
  for (const abs of collectSources()) {
    const code = userFacingSource(readFileSync(abs, 'utf8'))
    code.split('\n').forEach((line, i) => {
      if (/showToast\(/.test(line) && /\b(?:err|e|error)\.message\b/.test(line)) direct.push(`${relPath(abs)}:${i + 1}: ${line.trim()}`)
    })
  }
  assert.deepEqual(direct, [],
    '\n[対訳 #481] トーストが例外の message をそのまま出している:\n  ' + direct.join('\n  ')
    + '\n  → toastReason(err) を通す。throw の文は開発者向け (日本語・ADR 番号を含みうる) で、画面の文ではない。\n')
})

test('toastReason の「開発者の文字」は UiLanguageCensus の日本語と同じ範囲 (導出の一致)', () => {
  // Same ranges, written as escapes so the runtime file carries no Japanese.
  // Probe each range's edges and the code points just outside them.
  const probes = [0x2fff, 0x3000, 0x30ff, 0x3100, 0x33ff, 0x3400, 0x9fff, 0xa000, 0xfeff, 0xff00, 0xffef, 0xfff0, 0x41]
  for (const cp of probes) {
    const ch = String.fromCodePoint(cp)
    assert.equal(DEVELOPER_SCRIPT.test(ch), JAPANESE.test(ch), `U+${cp.toString(16)}`)
  }
})
