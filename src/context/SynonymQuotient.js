/**
 * SynonymQuotient — the synonym-quotient normalisation dictionary (ADR-052
 * Phase 4), generalising ADR-044 `why.keywords` from per-operation verbs to the
 * whole 5W1H vocabulary.
 *
 * Pure computation: input-immutable, no I/O, no THREE/DOM — loads under bare
 * `node --test` (PHILOSOPHY #3/#6).
 *
 * ADR-052 §2.2 defines *Mutual* as a **structural isomorphism on the quotient by
 * synonyms**: φ : NL → doc is a many-to-one homomorphism that folds a whole class
 * of surface synonyms ("move" / "配置" / "drag", or ">=" / "以上" / "minimum")
 * onto a single canonical key. This module IS that quotient map:
 *
 *   - `canonicalize(term)` projects any surface term onto its equivalence-class
 *     representative (the canonical key). This is φ restricted to the lexicon.
 *   - `localize(key, lang)` picks ONE representative surface form back out — never
 *     the full preimage, which φ⁻¹ provably cannot restore (synonym information is
 *     discarded; ADR-044 §φ⁻¹). Choosing one representative per class is exactly
 *     what "structural isomorphism on the quotient" permits.
 *
 * The narrator (`ProvenanceNarrative`) renders the recovered Why back to natural
 * language by `localize`-ing the canonical keys it walks — so the round-trip
 * NL → doc (NlIntake) ⟷ doc → NL (narrator) is mediated by this one dictionary,
 * and is faithful *up to synonym* (the contract ADR-052 promises, not more).
 *
 * @module context/SynonymQuotient
 */
import { cellById, bothAxesSaid } from '../domain/relationCells.js'

/**
 * The synonym-quotient table. Each entry is one equivalence class:
 *   - `key`  — the canonical, language-neutral representative (stable id)
 *   - `en` / `ja` — the chosen representative surface form per language
 *   - `cat`  — 5W1H category, for callers that group by role
 *   - `synonyms` — every surface term (any language) that folds onto this class
 *
 * English is canonical-leaning (matches doc field names); Japanese is additive.
 * The list is intentionally small and domain-scoped (the Why vocabulary of
 * ADR-046/049): comparison operators, the 5W1H node kinds, and the handful of
 * relation verbs the narrator needs. It is an extension point — adding a row
 * widens the quotient without touching either bridge.
 *
 * ## Which lookup reaches a category (`CATEGORY_SCOPE`, ADR-168)
 *
 * A surface term folds onto one key **within its lookup scope**, not across the
 * whole table. The 5W1H categories share the one category-free lookup
 * (`canonicalKey`) as they always did. A category whose words collide with
 * theirs is declared `scoped` and is reached only by `canonicalKeyIn(term, cat)`:
 * the spatial words of ADR-168 say `above` / `below` too, and folding them into
 * the shared lookup would silently change how the operators read — and every
 * `CanonicalForm` signature that hashes those keys.
 *
 * Inside one scope a term that two keys claim is a load-time error, not a
 * last-write-wins overwrite: a collision is caught in the dictionary, where it is
 * made, rather than downstream where it reads as a wrong answer.
 *
 * ## Words that are not one value (spatial)
 *
 * A word here is ONE axis value. Two other kinds of saying exist, and both are
 * rows of PHRASE_TABLE, laid onto the grid of cells (domain/relationCells.js):
 *
 * - a COMBINATION fixes two values at once — 載っている = `touching:+z`. It
 *   folds: nothing is chosen for the speaker.
 * - a CHOICE has two readings or more — 上 = `touching:+z` or `apart:above`;
 *   横・beside; on (which face?); 前・後ろ・左手・右手・in front of・behind・
 *   left of・right of (the speaker's front, or the partner's own?). It does not
 *   fold: the caller asks, offering exactly the readings the row names.
 *
 * Neither reaches canonicalKeyIn (→ null); phraseIn answers them. Until
 * 2026-10-25 a choice was only an ABSENT row, which cannot tell "decided to be
 * a choice" from "nobody thought of it" (原則 #31) — now it is declared.
 *
 * @type {ReadonlyArray<{key:string, en:string, ja:string, cat:string, synonyms:string[]}>}
 */
export const QUOTIENT_TABLE = Object.freeze([
  // ── Comparison operators (criterion.op ⇄ NL) ──────────────────────────────
  { key: 'at_least', en: 'at least', ja: '以上', cat: 'operator',
    synonyms: ['>=', '≥', '以上', 'min', 'minimum', 'no less than', 'not below', '下回らない'] },
  { key: 'at_most', en: 'at most', ja: '以下', cat: 'operator',
    synonyms: ['<=', '≤', '以下', 'max', 'maximum', 'no more than', 'not above', '超えない', '上回らない'] },
  { key: 'greater_than', en: 'greater than', ja: 'より大きい', cat: 'operator',
    synonyms: ['>', '超', 'over', 'above', 'exceeds', 'より大きい', '超える'] },
  { key: 'less_than', en: 'less than', ja: 'より小さい', cat: 'operator',
    synonyms: ['<', '未満', 'under', 'below', 'より小さい', '満たない'] },
  { key: 'equal_to', en: 'equal to', ja: 'に等しい', cat: 'operator',
    synonyms: ['==', '=', '等しい', 'equals', 'equal', 'exactly', 'ちょうど', 'に等しい'] },
  { key: 'within', en: 'within', ja: 'の範囲内', cat: 'operator',
    synonyms: ['in', 'between', 'range', 'interval', '範囲', '範囲内', '区間', 'の間'] },

  // ── 5W1H node kinds (ProvenanceTree node.kind ⇄ NL) ───────────────────────
  { key: 'intent', en: 'intent', ja: '目的', cat: 'why',
    synonyms: ['intent', 'goal', 'aim', 'objective', '目的', '意図', 'ねらい', 'ゴール'] },
  { key: 'requirement', en: 'requirement', ja: '要求', cat: 'why',
    synonyms: ['requirement', 'req', 'spec', 'requisite', '要求', '要件', '仕様'] },
  { key: 'kpi', en: 'KPI', ja: '評価指標', cat: 'why',
    synonyms: ['kpi', 'metric', 'measure', 'indicator', '評価指標', '指標', 'メトリクス'] },
  { key: 'criterion', en: 'criterion', ja: '判定基準', cat: 'why',
    synonyms: ['criterion', 'criteria', 'threshold', 'target', '判定基準', '基準', 'クライテリア', '目標値'] },
  { key: 'acceptance', en: 'acceptance', ja: '受入条件', cat: 'why',
    synonyms: ['acceptance', 'accept', 'pass condition', '受入条件', '受け入れ', '及第', '合格条件'] },
  { key: 'gap', en: 'gap', ja: '差分', cat: 'why',
    synonyms: ['gap', 'shortfall', 'deficit', '差分', '差', 'ギャップ', '未達'] },
  { key: 'decision', en: 'decision', ja: '決定', cat: 'how',
    synonyms: ['decision', 'agreement', 'resolution', '決定', '合意', '取り決め', '決め事'] },
  { key: 'obligation', en: 'obligation', ja: '責務', cat: 'how',
    synonyms: ['obligation', 'duty', 'responsibility', 'deliverable', '責務', '責任', '義務', '成果物'] },
  { key: 'constraint', en: 'constraint', ja: '制約', cat: 'how',
    synonyms: ['constraint', 'restriction', 'limit', '制約', '拘束', '制限'] },
  { key: 'conflict', en: 'conflict', ja: '衝突', cat: 'how',
    synonyms: ['conflict', 'clash', 'contention', '衝突', '競合', '矛盾'] },
  { key: 'entity', en: 'entity', ja: 'エンティティ', cat: 'what',
    synonyms: ['entity', 'object', 'element', 'エンティティ', '要素', '物体'] },
  { key: 'fact', en: 'fact', ja: '事実', cat: 'what',
    synonyms: ['fact', 'given', 'datum', 'measurement', '事実', '所与', '実測', '与件'] },
  { key: 'variable', en: 'variable', ja: '設計変数', cat: 'what',
    synonyms: ['variable', 'var', 'design variable', 'parameter', '設計変数', '変数', 'パラメータ', '共有変数'] },

  // ── Relation verbs (edge.relation / Decision verbs ⇄ NL) ──────────────────
  { key: 'place', en: 'place', ja: '配置する', cat: 'verb',
    synonyms: ['place', 'move', 'grab', 'drag', 'position', 'put', '配置', '移動', '置く', 'グラブ', '位置決め'] },
  { key: 'resolve', en: 'resolve', ja: '解消する', cat: 'verb',
    synonyms: ['resolve', 'settle', 'fix', 'solve', '解消', '解決', '調停', '収束'] },
  { key: 'relax', en: 'relax', ja: '緩和する', cat: 'verb',
    synonyms: ['relax', 'loosen', 'ease', 'soften', '緩和', '緩める', '見直す'] },
  { key: 'constrain', en: 'constrain', ja: '制約する', cat: 'verb',
    synonyms: ['constrain', 'restrict', 'bound', '制約する', '束縛', '拘束する'] },
  { key: 'depend_on', en: 'depends on', ja: 'に依存する', cat: 'verb',
    synonyms: ['depend', 'depends on', 'dependsOn', 'requires', 'needs', '依存', '依存する', '必要とする'] },

  // ── Place (ADR-170 — where a thing belongs, and the floor it stands on) ─────
  // A zone is a Region whose placeType is 'Zone' (domain/zone.js `isZone`); what
  // belongs to it is a declared `contains` link; its elevation is the Z of its
  // plate. Scoped (CATEGORY_SCOPE): "area" / "level" must not change how the
  // shared 5W1H lookup reads. Pinned to the code and to
  // docs/SPATIAL_RELATION_MODEL.md §6 by src/SpatialRelationModelDoc.test.js.
  { key: 'zone', en: 'zone', ja: 'ゾーン', cat: 'place',
    synonyms: ['zone', 'district', 'area', 'ゾーン', '地区', '区域', 'エリア'],
    gloss: { says: '性格を共有する区域 — placeType が Zone の Region。高さを 1 つ持つ', notSays: '何が属しているか (所属は宣言 — contains)・中の物の床 (床は所属から来る — ADR-170 D4)' },
    example: { ja: '組立エリアは 2F にある', term: 'エリア' } },
  { key: 'contains', en: 'belongs to', ja: '所属している', cat: 'place',
    synonyms: ['contains', 'belongs to', 'belongs', 'member of', '所属', '所属している', '所属する', '属する', '属している'],
    gloss: { says: '物がゾーンに属すると宣言されている — Zone —contains→ 物', notSays: '物がいまゾーンの中にあるか (外へ出しても所属は外れない)・足元が重なっているか (重なりは導出 — ADR-170 D1)' },
    example: { ja: 'ワークは組立エリアに所属している', term: '所属している' } },
  { key: 'elevation', en: 'elevation', ja: '床の高さ', cat: 'place',
    synonyms: ['elevation', 'floor level', 'level', '床の高さ', '床高', 'フロアの高さ', '階の高さ'],
    gloss: { says: 'ゾーンの板の Z — そのゾーンに属する物が立つ床の高さ (地下は負)', notSays: '物そのものの高さ・ゾーンの下に何があるか (ゾーンは下の面に貼り付かない — ADR-170 S1)' },
    example: { ja: '組立エリアの床の高さは 4000 mm', term: '床の高さ' } },
  // The floor is a THING's, the elevation is a ZONE's: the floor of a thing is
  // the elevation of the zones it belongs to, and nothing else (ADR-170 D4/S2 —
  // never its kind). No belonging, no floor.
  { key: 'floor', en: 'floor', ja: '床', cat: 'place',
    synonyms: ['floor', 'its floor', '床', '足元の床', '立つ床'],
    gloss: { says: '物が属するゾーンの高さ — 物はその高さより下へは (S で宣言しない限り) 行かない。所属が無ければ床も無い', notSays: '物がいま何に載っているか (それは支持 — 導出)・物の種類 (床は種類から来ない — ADR-170 S2)' },
    example: { ja: 'このワークの床は組立エリアの高さにある', term: '床' } },
  // Two derived/declared facts S3 needs (ADR-170 D1 / O2). `overlaps` is never
  // stored — the footprint at the zone's height shares area with the zone.
  // `owner` is ADR-104's word (who may change it), NOT `by` (who said it); a
  // zone's owner is declared or absent, never filled in from who drew it.
  { key: 'overlaps', en: 'overlaps', ja: '重なっている', cat: 'place',
    synonyms: ['overlaps', 'overlapping', 'overlap', '重なっている', '重なる', '重なり', 'かぶっている'],
    gloss: { says: '足元が地区と同じ高さで、面積をもって地区と重なっている — 物と地区、地区と地区のどちらにも言う (導出 — 保存しない)', notSays: '属しているか (所属は宣言 — contains)・辺だけ接している (面積 0 は重なりではない)' },
    example: { ja: '組立エリアは検査エリアと重なっている', term: '重なっている' } },
  // ja is 所有者 (ADR-104's word), not 持ち主: SPATIAL_RELATION_MODEL §3 already
  // uses 持ち主 for a frame's parent (`parentId`) — a derived name kept out of
  // this table, so it would not collide at load time, only in the reader's head.
  { key: 'owner', en: 'owner', ja: '所有者', cat: 'place',
    synonyms: ['owner', 'owned by', 'zone owner', '所有者', '所有している', '受け持ち'],
    gloss: { says: '地区を変えてよい人として宣言された actor、または「誰のものでもない」(none) の宣言 — 欄が無ければ未宣言', notSays: '誰が描いたか・誰が所属を主張したか (来歴 — 所有者へ推し量らない)・中の物の持ち主' },
    example: { ja: '組立エリアの持ち主は ann', term: '持ち主' } },

  // What passes along a Route (ADR-197 D11, `domain/traffic.js`). A Route says that
  // something moves here, not what: people and things are what the line must say.
  { key: 'traffic', en: 'what passes', ja: '通るもの', cat: 'place',
    synonyms: ['traffic', 'what passes', '通るもの', '何が通るか'],
    gloss: { says: 'その経路 (Route) を通るのが人か物かの宣言。欄が無ければ誰も言っていない', notSays: '人が通らないこと (未宣言を「人は通らない」と読まない)・どれだけ通るか' },
    example: { ja: 'この線を通るものは人だ', term: '通るもの' } },
  { key: 'people', en: 'people walk here', ja: '人が通る', cat: 'place',
    synonyms: ['people', 'people walk here', 'walkway', 'aisle', '人が通る', '人の通り道', '通路', '歩行通路', '人の動線'],
    gloss: { says: '人がここを歩く。線を中心に幅の分だけ、床から上の全部が人の場所', notSays: 'いま人が居るか・人が立って作業する場所 (面)' },
    example: { ja: 'この線は人が通る', term: '人が通る' } },
  { key: 'things', en: 'things pass here', ja: '物が通る', cat: 'place',
    synonyms: ['things', 'things pass here', '物が通る', '物の通り道', '物の動線'],
    gloss: { says: '物だけが通る経路 (コンベヤの線、搬送車の線)', notSays: 'その物の種類・コンベヤの箱そのもの (箱は当たる物として別に見る)' },
    example: { ja: 'コンベヤの線は物が通る', term: '物が通る' } },
  { key: 'width', en: 'route width', ja: '通路の幅', cat: 'place',
    synonyms: ['route width', 'aisle width', '通路の幅', '経路の幅', '通路幅'],
    gloss: { says: '経路の幅 (mm)。線を中心に左右へ半分ずつ', notSays: '人との離隔 (それは検査が問う距離)' },
    example: { ja: '通路の幅は 800 mm', term: '通路の幅' } },

  // ── Material flow (ADR-178 S2 — what a robot moves, from where to where) ────────────
  // A TRANSFER is one directed edge of the material flow: the robot picks at
  // its `from` end and puts at its `to` end. "pick" / "place" are NOT keys
  // here: they name what happens AT an end, and both words are already taken
  // (verb `place` = move an object; the grasp side's pickable / pick-sequence).
  // Scoped (CATEGORY_SCOPE): 置く must keep folding onto the verb `place` in the
  // shared lookup. 積み付け is deliberately absent — loading a roll cage is a
  // different task from palletizing (owner 2026-12-10). Pinned to the code and
  // to docs/SPATIAL_RELATION_MODEL.md §7 by src/SpatialRelationModelDoc.test.js.
  { key: 'transfer', en: 'transfer', ja: '搬送', cat: 'materialFlow',
    // "pick and place" / ピックプレース is the general word for this edge — owner
    // 2026-12-13 (DEF-089 closed): bulkPicking is ばら積みピッキング, so no task
    // name claims it (ADR-181, PR #475 review).
    synonyms: ['transfer', 'pick and place', 'pick-and-place', '搬送', '移載', 'ピックアンドプレース', 'ピックプレース'] },
  { key: 'from', en: 'from', ja: '取る所', cat: 'materialFlow',
    synonyms: ['from', 'pick from', 'pick location', 'source', '取る所', '取り出し元', 'ピック位置', '搬送元'] },
  { key: 'to', en: 'to', ja: '置く所', cat: 'materialFlow',
    synonyms: ['to', 'place to', 'place location', 'destination', '置く所', '置き場', 'プレース位置', '搬送先'] },
  { key: 'palletize', en: 'palletize', ja: 'パレタイズ', cat: 'materialFlow',
    synonyms: ['palletize', 'palletizing', 'palletise', 'パレタイズ', 'パレタイジング'] },
  { key: 'depalletize', en: 'depalletize', ja: 'デパレタイズ', cat: 'materialFlow',
    synonyms: ['depalletize', 'depalletizing', 'depalletise', 'デパレタイズ', 'デパレタイジング'] },
  // ADR-181 S3 — the other task NAMES the owner gave (2026-12-10). A name is
  // DERIVED from the transfer's two nodes (`src/domain/transferTask.js` — the
  // table of which node pair each name is); `task` still declares only the
  // two above until S4 retires it. "bin picking" stays out: the grasp side
  // names its scene layer so (ADR-078) — one word, one fact.
  { key: 'repalletize', en: 'repalletize', ja: 'リパレタイズ', cat: 'materialFlow',
    synonyms: ['repalletize', 'repalletizing', 'repalletise', 'リパレタイズ', 'リパレタイジング'] },
  { key: 'bulkPicking', en: 'bulk picking', ja: 'ばら積みピッキング', cat: 'materialFlow',
    synonyms: ['bulk picking', 'random picking', 'ばら積みピッキング', 'バラ積みピッキング'] },
  { key: 'cageCartLoading', en: 'cage-cart loading', ja: 'かご車への積み付け', cat: 'materialFlow',
    synonyms: ['cage-cart loading', 'cage cart loading', 'roll cage loading', 'かご車への積み付け', 'かご車積み付け', 'カゴ車積み付け'] },
  // ADR-181 S1 — a NODE of the material flow: the object a transfer picks from
  // or puts to (a vertex — the same word as Lynch's node, of a different graph:
  // the place type Hub is a vertex of the graph things move ALONG, where a
  // conveyor is a Route). Its kind, how things lie on it, and whether it moves
  // are three facts, three fields (`src/domain/flowNode.js`). Conveyor tracking
  // folds onto `moving` — a fact of the node, not a task (ADR-181 力学 2).
  { key: 'flowNode', en: 'node', ja: 'ノード', cat: 'materialFlow',
    synonyms: ['node', 'flow node', 'ノード', '物流ノード'] },
  { key: 'pallet', en: 'pallet', ja: 'パレット', cat: 'materialFlow',
    synonyms: ['pallet', 'パレット'] },
  { key: 'conveyor', en: 'conveyor', ja: 'コンベヤ', cat: 'materialFlow',
    synonyms: ['conveyor', 'conveyer', 'belt conveyor', 'コンベヤ', 'コンベア', 'ベルトコンベヤ'] },
  { key: 'container', en: 'container', ja: 'コンテナ', cat: 'materialFlow',
    synonyms: ['container', 'bin', 'tote', 'コンテナ', 'ビン', '通い箱', 'ばら箱'] },
  { key: 'cageCart', en: 'cage cart', ja: 'かご車', cat: 'materialFlow',
    synonyms: ['cage cart', 'roll cage', 'roll container', 'かご車', 'カゴ車', 'ロールボックスパレット'] },
  { key: 'fixture', en: 'fixture', ja: '治具', cat: 'materialFlow',
    synonyms: ['fixture', 'jig', 'tray', '治具', 'ジグ', 'トレイ', 'トレー'] },
  { key: 'machine', en: 'machine', ja: '加工機', cat: 'materialFlow',
    synonyms: ['machine', 'machine tool', '加工機', '工作機械'] },
  { key: 'stacked', en: 'stacked', ja: '段積み', cat: 'materialFlow',
    synonyms: ['stacked', 'in layers', '段積み', '積み付け済み', '積層'] },
  { key: 'scattered', en: 'scattered', ja: '平置きばら', cat: 'materialFlow',
    synonyms: ['scattered', 'loose in one layer', '平置きばら', '平置き', 'ばら置き'] },
  { key: 'bulk', en: 'bulk', ja: 'ばら積み', cat: 'materialFlow',
    synonyms: ['bulk', 'loose', 'random', 'ばら積み', 'バラ積み', 'ランダム'] },
  { key: 'arranged', en: 'arranged', ja: '整列', cat: 'materialFlow',
    synonyms: ['arranged', 'aligned', 'single file', 'in a row', '整列', '1列', '一列', '整列済み'] },
  { key: 'moving', en: 'moving', ja: '動いている', cat: 'materialFlow',
    synonyms: ['moving', 'tracking', 'conveyor tracking', '動いている', '流れている', 'トラッキング', 'コンベヤトラッキング'] },
  // ADR-181 S2 — what stands BETWEEN a transfer's two nodes, in order (D4).
  // Read as IPO: the from node is the input, the to node the output, and each
  // step a transformation between — inspect yields information (the item is
  // unchanged), process changes the item. 入荷検査 / 出荷検査 are not words of
  // their own: an entry check is an inspect before the first process.
  { key: 'steps', en: 'steps between', ja: '間の工程', cat: 'materialFlow',
    synonyms: ['steps', 'steps between', 'in-between steps', '間の工程', '途中の工程', '工程'] },
  { key: 'inspect', en: 'inspect', ja: '検査', cat: 'materialFlow',
    synonyms: ['inspect', 'inspection', 'check', '検査', '検品', '外観検査', '入荷検査', '出荷検査'] },
  { key: 'process', en: 'process', ja: '加工', cat: 'materialFlow',
    // Kinds of process (組付け, マーキング …) are DEF-088's: not folded here, so
    // adding them later moves no word's destination.
    synonyms: ['process', 'processing', '加工', '処理'] },

  // ── Check kinds (ADR-197 — what an acceptance check asks) ──────────────────
  // key === a predicate kind (`VALID_PREDICATE_KINDS`), pinned both ways by
  // src/context/CheckVocabulary.test.js. The words are how a person says what
  // they want to confirm about the cell (当事者 2026-12-21: 「人に当たらないか」
  // 「ほかの設備に当たらないか」「ワークに届く姿勢が取れるか」, 2026-12-22: 「見え
  // るか、掴めるか」) — so a check can be offered and named in those words, not
  // in the kind's. Scoped: 届く / 当たる must not change how the 5W1H lookup reads.
  // 「届く」and「届く姿勢が取れる」are one fact here (ADR-197 S2): some pose of the arm
  // puts the tool point on the part, from any direction. Reaching it in ONE GIVEN
  // orientation is another fact and has no word yet.
  { key: 'no_overlap', en: 'do not overlap', ja: '重ならない', cat: 'check',
    synonyms: ['no overlap', 'do not overlap', '重ならない', '重ならないか', '被らない'] },
  { key: 'reach_covers', en: 'inside the reach', ja: '届く範囲に入る', cat: 'check',
    synonyms: ['reach covers', 'inside the reach', 'within reach', '届く範囲に入る', '可動範囲に入る'] },
  { key: 'swept_volume', en: 'the path stays clear', ja: '通り道が空いている', cat: 'check',
    synonyms: ['swept volume', 'path clearance', 'the path stays clear', '通り道が空いている', '通過空間'] },
  { key: 'robot_reach', en: 'reaches', ja: '届く', cat: 'check',
    synonyms: ['robot reach', 'reaches', 'reachable', '届く', '届くか', '届く姿勢が取れる', '届く姿勢が取れるか', 'リーチ'] },
  { key: 'collision_free', en: 'does not hit', ja: '当たらない', cat: 'check',
    synonyms: ['collision free', 'collision-free', 'does not hit', 'no collision', '当たらない', '当たらないか',
      'ぶつからない', '干渉しない', '干渉'] },
  { key: 'camera_sees', en: 'can be seen', ja: '見える', cat: 'check',
    synonyms: ['camera sees', 'can be seen', 'visible', 'in view', '見える', '見えるか', '写る', '撮れる', '視野に入る'] },
  // ADR-208 — the part of a workpiece a camera recognises it by; what `camera_sees` may be asked about.
  { key: 'look_area', en: 'place to look at', ja: '見る場所', cat: 'what',
    synonyms: ['place to look at', 'look area', 'inspection area', '見る場所', '見る所', '写ればよい所', '検査箇所'] },
  { key: 'hand_fits', en: 'can be gripped', ja: '掴める', cat: 'check',
    synonyms: ['hand fits', 'can be gripped', 'can be picked', 'graspable', '掴める', '掴めるか', 'つかめる',
      '挟める', '吸える', '吸着できる', '把持できる'] },
  // ADR-214 — `hand_fits` asks the opening alone; these two ask one pose of the arm that also holds.
  { key: 'can_grip', en: 'can take hold of it there', ja: '掴む姿勢が取れる', cat: 'check',
    synonyms: ['can grip', 'can take hold of it there', 'grasp pose exists', '掴む姿勢が取れる', '掴む姿勢が取れるか', 'とる姿勢', '取る姿勢', '把持姿勢が取れる'] },
  { key: 'can_place', en: 'can put it down there', ja: '置ける', cat: 'check',
    synonyms: ['can place', 'can put it down there', 'can be put down', '置ける', '置けるか', '持ち替えずに置ける', 'おく姿勢', '置く姿勢', '置く姿勢が取れる'] },
  // ADR-226 — what a KPI counts, as a picture in the 3D view. Scoped: 解像度 of a document is not of a screen.
  { key: 'view_width', en: 'view width', ja: '写る幅', cat: 'kpiPicture',
    synonyms: ['view width', 'field width', 'width in view', '写る幅', '視野の幅', '視野幅'] },
  { key: 'pixels_per_mm', en: 'pixels per mm', ja: '1 mm あたりの画素数', cat: 'kpiPicture',
    synonyms: ['pixels per mm', 'pixels per millimetre', 'px/mm', 'resolution', '1 mm あたりの画素数', '1 mm の画素数', '解像度'] },
  { key: 'finger_bend', en: 'finger bending', ja: '指のたわみ', cat: 'kpiPicture',
    synonyms: ['finger bending', 'finger bend', 'finger deflection', '指のたわみ', '指の曲がり', '指先のたわみ'] },
  // ADR-222 — what neither end asks: the turn from the one to the other with the part in the hand.
  { key: 'can_carry', en: 'can carry it there', ja: '運べる', cat: 'check',
    synonyms: ['can carry', 'can carry it there', 'can be carried', '運べる', '運べるか', '当てずに運べる', '持って運べる'] },
  // ADR-228: what the poses do not ask: whether the fingers press hard enough for the way at its speed.
  { key: 'stays_held', en: 'stays in the hand', ja: '滑らない', cat: 'check',
    synonyms: ['stays held', 'stays in the hand', 'does not slip', '滑らない', '滑らないか', '落とさない', 'ずれない', '把持力が足りる'] },
  // ADR-255: what a speed of the hand does not say: whether each joint can turn, and speed up, as fast as that takes.
  { key: 'joints_keep_up', en: 'joints keep up', ja: '関節がついてくる', cat: 'check',
    synonyms: ['joints keep up', 'joint keeps up', 'within joint speed limits', 'no over-acceleration', '関節がついてくる', '関節が追いつく', '関節の限界を超えない', '過加速度で止まらない', '過加速度', '過速度', '速すぎない'] },
  // ADR-262: how much room there is between two things that stand still. An arm that comes near is `collision_free`.
  { key: 'gap_between', en: 'room between them', ja: 'すき間がある', cat: 'check',
    synonyms: ['gap between', 'gap', 'room between', 'room between them', 'すき間がある', 'すき間', '隙間', '間を空ける', '空きがある'] },
  // ADR-259: what stands behind an answer, and what a second one says about it. Scoped: 「同じ」 and 「根拠」 are everyday words elsewhere.
  { key: 'evidence', en: 'evidence', ja: '根拠', cat: 'proof',
    synonyms: ['evidence', 'proof', '根拠', '証拠', '裏付け'] },
  { key: 'agrees', en: 'agrees', ja: '同じ答え', cat: 'proof',
    synonyms: ['agrees', 'says the same', '同じ答え', '一致', '一致する'] },
  { key: 'disagrees', en: 'disagrees', ja: '食い違い', cat: 'proof',
    synonyms: ['disagrees', 'says otherwise', '食い違い', '食い違う', '不一致', '答えが割れる'] },
  { key: 'cannot_tell', en: 'cannot tell', ja: '言えない', cat: 'proof',
    synonyms: ['cannot tell', 'no answer', '言えない', '答えられない', '判断できない'] },
  // ADR-255 D6: why the arm cannot be there or go on (`NO_MOVE`). One fact each: 「動けない」 alone says none of them. Scoped: 届かない is not the check 届く turned round.
  { key: 'far', en: 'out of reach', ja: '届かない', cat: 'cannotMove',
    synonyms: ['out of reach', 'does not reach', 'stretched out', '届かない', '伸びきり', '腕が短い'] },
  { key: 'near', en: 'too near to the arm', ja: '近すぎる', cat: 'cannotMove',
    synonyms: ['too near to the arm', 'folded up', '近すぎる', '畳みきれない'] },
  { key: 'limit', en: 'joint limit', ja: '関節の角度の限界', cat: 'cannotMove',
    synonyms: ['joint limit', 'joint angle limit', 'end of its range', '関節の角度の限界', '関節の範囲の外', '可動域の外'] },
  { key: 'flips', en: 'singularity', ja: '特異点', cat: 'cannotMove',
    synonyms: ['singularity', 'crosses a singularity', '特異点', '特異点を跨ぐ', '腕の形が変わる', '裏返る'] },
  { key: 'put_place', en: 'place to put down', ja: '置き先', cat: 'what',
    synonyms: ['place to put down', 'put place', '置き先', '置く所', '置く場所'] },
  { key: 'look_distance', en: 'distance to look from', ja: '撮る距離', cat: 'what',
    synonyms: ['distance to look from', 'look distance', 'standoff', '撮る距離', '撮影距離'] },

  // ── Measurements (ADR-213 — what a measured line says) ─────────────────────
  // key === MEASURE_KIND (domain/measurement.js), pinned by measurement.test.js.
  // Scoped: `gap` / 差 already mean a shortfall in the shared lookup.
  { key: 'distance', en: 'distance', ja: '2 点の距離', cat: 'measurement',
    synonyms: ['distance', 'point to point', '2 点の距離', '距離'],
    gloss: { says: '選んだ 2 点を結ぶ直線の長さ', notSays: '物どうしがいちばん近い所の離れ・面に垂直な間隔' },
    example: { ja: '箱の角から角までの距離は 125 mm', term: '距離' } },
  { key: 'edgeLength', en: 'edge length', ja: 'エッジの長さ', cat: 'measurement',
    synonyms: ['edge length', 'length', 'エッジの長さ', '辺の長さ', '長さ'],
    gloss: { says: '選んだエッジ 1 本の、端から端までの長さ', notSays: '物の向き・ほかの辺の長さ' },
    example: { ja: '箱のエッジの長さは 100 mm', term: 'エッジの長さ' } },
  { key: 'faceGap', en: 'face gap', ja: '面の間隔', cat: 'measurement',
    synonyms: ['face gap', 'gap', '面の間隔', '間隔', 'すき間'],
    gloss: { says: '平行な 2 面の、面に垂直な間隔。横のずれは入らない', notSays: '面が向かい合っているか・物どうしがいちばん近い所の離れ・目標との差 (why の gap)' },
    example: { ja: '箱と架台のすき間は 35 mm', term: 'すき間' } },

  // ── Outcomes (ADR-254 — how a project turned out) ──────────────────────────
  // key === OUTCOME_STAGE / OUTCOME_BASIS (context/Outcomes.js), pinned by Outcomes.test.js.
  // Scoped: 決定 and 実測 already mean a Decision and a fact in the shared lookup.
  { key: 'outcome', en: 'result', ja: '結果の記録', cat: 'outcome',
    synonyms: ['result', 'outcome', '結果の記録', '結果', '実績'],
    gloss: { says: 'ある日の写し 1 つ — 決めた値、誰の基準か、実際の値', notSays: '今の決定 (それは decision)・検査の答え (毎回出し直す)' },
    example: { ja: 'この案件の結果を残す', term: '結果' } },
  { key: 'decided', en: 'when decided', ja: '決めたとき', cat: 'outcome',
    synonyms: ['when decided', 'decided', '決めたとき', '決定時'],
    gloss: { says: '数字が、決めた値から出した見込みであること', notSays: '全員が合意したか・その値で動いたか' },
    example: { ja: '決めたときのタクトは 5.4 秒', term: '決めたとき' } },
  { key: 'ran', en: 'after running', ja: '動かした後', cat: 'outcome',
    synonyms: ['after running', 'ran', '動かした後', '運転後', '稼働後'],
    gloss: { says: '数字を、動いている実物から読んだこと', notSays: '期待に届いたか' },
    example: { ja: '動かした後のタクトは 6.1 秒', term: '動かした後' } },
  { key: 'derived', en: 'calculated', ja: '計算した値', cat: 'outcome',
    synonyms: ['calculated', 'derived', '計算した値', '計算値'],
    gloss: { says: '決めた値から、このアプリの検査が出した数字', notSays: '実物がそうなること' },
    example: { ja: '落とさない余裕は計算値', term: '計算値' } },
  { key: 'declared', en: 'entered', ja: '手で入れた値', cat: 'outcome',
    synonyms: ['entered', 'declared', '手で入れた値', '見積もり', '見積'],
    gloss: { says: '人が知っている、または見積もった数字', notSays: '実物を測ったこと' },
    example: { ja: '設備費は見積もり', term: '見積もり' } },
  { key: 'measured', en: 'measured', ja: '測った値', cat: 'outcome',
    synonyms: ['measured', 'read off', '測った値', '実測値'],
    gloss: { says: '動いている実物から人が読んだ数字', notSays: '測り方や回数' },
    example: { ja: 'タクトの実測値は 6.1 秒', term: '実測値' } },

  // ── Spatial relation (ADR-168 — Arrangement axis values ⇄ NL) ─────────────
  // key === the domain's declarable value (domain/arrangement.js), pinned both
  // ways by src/SpatialRelationModelDoc.test.js. Scoped: never reached by the
  // category-free lookup (see CATEGORY_SCOPE).
  { key: 'touching', en: 'touching', ja: 'くっついている', cat: 'spatial',
    synonyms: ['touching', 'touch', 'in contact', 'contact', 'くっついている', 'くっついてる', 'くっつく', '接している', '接触', '接触している', '触れている', '密着'],
    gloss: { says: '接している — 2 つの面の距離が許容値 (CONTACT_TOLERANCE_MM) 以内', notSays: 'どの面で接しているか・どちらが上か (向きは別の語)' },
    example: { ja: 'ビンが作業台にくっついている', term: 'くっついている' }, contrast: { ja: 'ビンが作業台から離れている', term: '離れている' } },
  { key: 'apart', en: 'apart', ja: '離れている', cat: 'spatial',
    synonyms: ['apart', 'separated', 'not touching', 'with a gap', '離れている', '離れてる', '離れて', '離す', '非接触', '隙間がある'],
    gloss: { says: '離れている — どの面どうしも許容値より遠い', notSays: 'どちらの方向か・どれだけ離れているか (隙間の宣言は DEF-072)' },
    example: { ja: 'ビンは作業台から離れている', term: '離れている' }, contrast: { ja: 'ビンは作業台に接している', term: '接している' } },
  { key: 'above', en: 'above', ja: '上方', cat: 'spatial',
    synonyms: ['above', 'over', 'higher than', '上方', '上方にある', '上空'],
    gloss: { says: '離れていて、重力で見て上方にある', notSays: '接しているか (接していれば above ではない)・真上かどうか' },
    example: { ja: '照明は作業台の上方にある', term: '上方' }, contrast: { ja: '照明は作業台の下方にある', term: '下方' } },
  { key: 'below', en: 'below', ja: '下方', cat: 'spatial',
    synonyms: ['below', 'under', 'beneath', 'lower than', '下方', '下方にある'],
    gloss: { says: '離れていて、重力で見て下方にある', notSays: '接しているか (接していれば below ではない)・真下かどうか' },
    example: { ja: '作業台は照明の下方にある', term: '下方' }, contrast: { ja: '作業台は照明の上方にある', term: '上方' } },
  // front / back / left / right are a declared VIEWER's (relative). Only the
  // words that are always the speaker's own are here: 手前 / 奥 (near / far from
  // whoever speaks). 前・後ろ・左手・in front of・behind・left of are refused —
  // "the robot's front" is the robot's own (intrinsic), see the note above.
  { key: 'front', en: 'nearer', ja: '手前', cat: 'spatial',
    synonyms: ['front', 'nearer', 'closer', '手前', '手前側'],
    gloss: { says: '宣言した見る人から見て手前 (相手より見る人に近い)', notSays: '相手自身の正面 (それは面の語 — 前・in front of は二択なので辞書に入れない)' },
    example: { ja: '工具は箱の手前にある', term: '手前' }, contrast: { ja: '工具は箱の奥にある', term: '奥' } },
  { key: 'back', en: 'farther', ja: '奥', cat: 'spatial',
    synonyms: ['back', 'farther', 'further away', '奥', '奥側', '向こう'],
    gloss: { says: '宣言した見る人から見て奥 (相手より見る人から遠い)', notSays: '相手自身の背面 (それは面の語 — 後ろ・behind は二択)' },
    example: { ja: '工具は箱の奥にある', term: '奥' }, contrast: { ja: '工具は箱の手前にある', term: '手前' } },
  { key: 'left', en: 'left', ja: '左', cat: 'spatial',
    synonyms: ['left', 'to the left', '左', '左側'],
    gloss: { says: '宣言した見る人から見て左', notSays: '相手自身の左 (それは面の語 — 左手・left of は二択)' },
    example: { ja: '工具は箱の左にある', term: '左' }, contrast: { ja: '工具は箱の右にある', term: '右' } },
  { key: 'right', en: 'right', ja: '右', cat: 'spatial',
    synonyms: ['right', 'to the right', '右', '右側'],
    gloss: { says: '宣言した見る人から見て右', notSays: '相手自身の右 (それは面の語 — 右手・right of は二択)' },
    example: { ja: '工具は箱の右にある', term: '右' }, contrast: { ja: '工具は箱の左にある', term: '左' } },
  { key: '+z', en: 'top face', ja: '上面', cat: 'spatial',
    synonyms: ['+z', 'top', 'top face', 'top surface', '上面', '天面', '天'],
    gloss: { says: '相手自身の +z 面 — 接していればその面に、離れていればその面が向いている側に', notSays: '世界の上下 (相手が傾けば変わる)・容器の中か外か' },
    example: { ja: 'ビンは作業台の上面に接している', term: '上面' }, contrast: { ja: 'ビンは作業台の底面に接している', term: '底面' } },
  { key: '-z', en: 'bottom face', ja: '底面', cat: 'spatial',
    synonyms: ['-z', 'bottom', 'bottom face', 'underside', '底面', '下面', '底'],
    gloss: { says: '相手自身の -z 面 — 接していればその面に、離れていればその面が向いている側に', notSays: '世界の上下 (相手が傾けば変わる)' },
    example: { ja: '作業台はビンの底面に接している', term: '底面' }, contrast: { ja: '作業台はビンの上面に接している', term: '上面' } },
  { key: '+x', en: '+x face', ja: '+x 面', cat: 'spatial', synonyms: ['+x', '+x面', '+x 面'],
    gloss: { says: '相手自身の +x 面 — 接していればその面に、離れていればその面が向いている側に', notSays: '世界の向き (相手を回せば回る)・相手の正面かどうか' },
    example: { ja: 'トレイはロボットの +x 面に接している', term: '+x 面' }, contrast: { ja: 'トレイはロボットの -x 面に接している', term: '-x 面' } },
  { key: '-x', en: '-x face', ja: '-x 面', cat: 'spatial', synonyms: ['-x', '-x面', '-x 面'],
    gloss: { says: '相手自身の -x 面 — 接していればその面に、離れていればその面が向いている側に', notSays: '世界の向き (相手を回せば回る)' },
    example: { ja: 'トレイはロボットの -x 面に接している', term: '-x 面' }, contrast: { ja: 'トレイはロボットの +x 面に接している', term: '+x 面' } },
  { key: '+y', en: '+y face', ja: '+y 面', cat: 'spatial', synonyms: ['+y', '+y面', '+y 面'],
    gloss: { says: '相手自身の +y 面 — 接していればその面に、離れていればその面が向いている側に', notSays: '世界の向き (相手を回せば回る)' },
    example: { ja: 'トレイはロボットの +y 面に接している', term: '+y 面' }, contrast: { ja: 'トレイはロボットの -y 面に接している', term: '-y 面' } },
  { key: '-y', en: '-y face', ja: '-y 面', cat: 'spatial', synonyms: ['-y', '-y面', '-y 面'],
    gloss: { says: '相手自身の -y 面 — 接していればその面に、離れていればその面が向いている側に', notSays: '世界の向き (相手を回せば回る)' },
    example: { ja: 'トレイはロボットの -y 面に接している', term: '-y 面' }, contrast: { ja: 'トレイはロボットの +y 面に接している', term: '+y 面' } },
])

/**
 * Which lookup reaches each category (ADR-168). `global` = the category-free
 * `canonicalKey` (and `canonicalKeyIn`); `scoped` = `canonicalKeyIn` only.
 * A category missing here throws at module load (原則 #31 — "global by default"
 * would be a decision nobody made, and the next colliding category would
 * silently rewrite the shared lookup).
 */
export const CATEGORY_SCOPE = Object.freeze({
  operator: 'global',
  why:      'global',
  how:      'global',
  what:     'global',
  verb:     'global',
  spatial:  'scoped',
  place:    'scoped',
  materialFlow: 'scoped',
  check:    'scoped',
  measurement: 'scoped',
  kpiPicture: 'scoped',
  outcome:  'scoped',
  cannotMove: 'scoped',
  proof:    'scoped',
})

/**
 * Categories whose every entry carries its CORE IMAGE and its EXAMPLES
 * (当事者 2026-10-25 — 辞書には語・意味・例文が必ず在る):
 *
 *   gloss    { says, notSays } — the one fact the word says, and what it does
 *            NOT say. The "not" line is what keeps a word from carrying a second
 *            fact (原則 #33-1).
 *   example  { ja, term } — a sentence and the surface term in it that folds
 *            onto this entry.
 *   contrast { ja, term } — the minimal pair: one word changed, a different
 *            entry. A word is understood by what it is NOT next to it.
 *
 * Every example is executable: `src/context/SpatialExamples.test.js` checks the
 * term folds onto the entry, the contrast onto another, and grounds both in a
 * small layout read by the domain's own geometry (原則 #33-4).
 * Not retroactive: the 5W1H categories and the operators have no gloss yet.
 */
export const GLOSSED_CATEGORIES = Object.freeze(['spatial'])

/**
 * PHRASES — ways of saying that are not one axis value, laid onto the grid of
 * cells (`domain/relationCells.js` — contact × direction; 当事者 2026-10-25:
 * 「組み合わせ表を先に作って、辞書を後で当てはめる」). A phrase names the cells it
 * can mean; what KIND of phrase it is follows from how many readings it has —
 * derived, never stored (`phraseKind`):
 *
 *   combination (組)  one cell, both axes said — 載っている = `touching:+z`.
 *                     Nothing is chosen for the speaker; it folds.
 *   choice (二択)     two readings or more — 上 = `touching:+z` or `apart:above`.
 *                     Folding would choose for the speaker; the caller asks,
 *                     and can offer exactly these readings.
 *
 * A one-axis value is a WORD (QUOTIENT_TABLE), not a phrase: a phrase whose one
 * cell leaves an axis unsaid throws at load.
 *
 *   cells  — cell IDs of the grid (throws on an ID outside it or a cell the
 *            validator refuses)
 *   notYet — readings that have no cell yet, each naming the deferral that
 *            holds it (「機械の前」 = the machine's own front: DEF-073). Counted as
 *            readings, so 前 is a choice even though only one of its readings
 *            is a cell today.
 *
 * @type {ReadonlyArray<{key:string, en:string, ja:string, cat:string, cells:string[],
 *                       notYet?:string[], synonyms:string[], gloss:{says:string, notSays:string},
 *                       example:{ja:string, term:string}, contrast:{ja:string, term:string}}>}
 */
export const PHRASE_TABLE = Object.freeze([
  // ── combinations (組) ──
  { key: 'resting_on', en: 'resting on', ja: '載っている', cat: 'spatial',
    cells: ['touching:+z'],
    synonyms: ['載っている', '載ってる', '載せてある', 'resting on', 'sitting on', 'on top of'],
    gloss: { says: '接していて、相手自身の +z 面の側にある (touching + +z)', notSays: '固定されているか (可動性は jointType)・容器の中か上か' },
    example: { ja: 'ビンは作業台に載っている', term: '載っている' }, contrast: { ja: 'ビンは作業台の上方にある', term: '上方' } },
  // ── choices (二択) ──
  { key: 'up_choice', en: 'up', ja: '上', cat: 'spatial',
    cells: ['touching:+z', 'apart:above'],
    synonyms: ['上', '上に', 'up'],
    gloss: { says: '相手より上のどこか — 載っているか、離れて上方か', notSays: 'そのどちらか (話し手に問う)' },
    example: { ja: 'ビンは作業台の上にある', term: '上' }, contrast: { ja: 'ビンは作業台の下方にある', term: '下方' } },
  { key: 'down_choice', en: 'down', ja: '下', cat: 'spatial',
    cells: ['touching:-z', 'apart:below'],
    synonyms: ['下', '下に', 'down'],
    gloss: { says: '相手より下のどこか — 底面に接しているか、離れて下方か', notSays: 'そのどちらか (話し手に問う)' },
    example: { ja: '作業台は照明の下にある', term: '下' }, contrast: { ja: '作業台は照明の上方にある', term: '上方' } },
  { key: 'beside_choice', en: 'beside', ja: '横', cat: 'spatial',
    cells: ['touching:+x', 'touching:-x', 'touching:+y', 'touching:-y',
            'apart:+x', 'apart:-x', 'apart:+y', 'apart:-y', 'apart:left', 'apart:right'],
    synonyms: ['横', '横に', 'そば', 'beside', 'next to', 'by'],
    gloss: { says: '相手の側面のどこか — 接しているか離れているか、どちらの側か', notSays: '接触も、どの側かも (話し手に問う)' },
    example: { ja: 'トレイはロボットの横にある', term: '横' }, contrast: { ja: 'トレイはロボットの上方にある', term: '上方' } },
  { key: 'on_choice', en: 'on', ja: 'on', cat: 'spatial',
    cells: ['touching:+x', 'touching:-x', 'touching:+y', 'touching:-y', 'touching:+z', 'touching:-z'],
    synonyms: ['on'],
    gloss: { says: '接している (on the table / on the wall)', notSays: 'どの面か (話し手に問う)・支えているか (支えは軸ではなく、touching:+z の面から導く — ADR-168 S3)' },
    example: { ja: 'the bin is on the workbench', term: 'on' }, contrast: { ja: 'the bin is apart from the workbench', term: 'apart' } },
  { key: 'front_choice', en: 'in front of', ja: '前', cat: 'spatial',
    cells: ['apart:front'], notYet: ['相手自身の正面 (DEF-073)'],
    synonyms: ['前', '前方', '前側', 'in front of'],
    gloss: { says: '話し手 (見る人) の手前か、相手自身の正面か', notSays: 'そのどちらか (話し手に問う)。相手自身の正面はまだマスが無い' },
    example: { ja: '工具は箱の前にある', term: '前' }, contrast: { ja: '工具は箱の奥にある', term: '奥' } },
  { key: 'behind_choice', en: 'behind', ja: '後ろ', cat: 'spatial',
    cells: ['apart:back'], notYet: ['相手自身の背面 (DEF-073)'],
    synonyms: ['後ろ', '後方', 'behind'],
    gloss: { says: '話し手 (見る人) から見て奥か、相手自身の背面の側か', notSays: 'そのどちらか (話し手に問う)。相手自身の背面はまだマスが無い' },
    example: { ja: '工具は箱の後ろにある', term: '後ろ' }, contrast: { ja: '工具は箱の手前にある', term: '手前' } },
  { key: 'left_choice', en: 'left of', ja: '左手', cat: 'spatial',
    cells: ['apart:left'], notYet: ['相手自身の左 (DEF-073)'],
    synonyms: ['左手', 'left of'],
    gloss: { says: '話し手 (見る人) から見て左か、相手自身の左か', notSays: 'そのどちらか (話し手に問う)。相手自身の左はまだマスが無い' },
    example: { ja: '工具は箱の左手にある', term: '左手' }, contrast: { ja: '工具は箱の右にある', term: '右' } },
  { key: 'right_choice', en: 'right of', ja: '右手', cat: 'spatial',
    cells: ['apart:right'], notYet: ['相手自身の右 (DEF-073)'],
    synonyms: ['右手', 'right of'],
    gloss: { says: '話し手 (見る人) から見て右か、相手自身の右か', notSays: 'そのどちらか (話し手に問う)。相手自身の右はまだマスが無い' },
    example: { ja: '工具は箱の右手にある', term: '右手' }, contrast: { ja: '工具は箱の左にある', term: '左' } },
])

/** What kind of phrase a row is — derived from its readings, never stored. */
export function phraseKind(phrase) {
  const readings = phrase.cells.length + (phrase.notYet?.length ?? 0)
  return readings === 1 ? 'combination' : 'choice'
}

/** Operator-key → comparison symbol, for compact rendering when wanted. */
const OP_SYMBOL = Object.freeze({
  at_least: '≥', at_most: '≤', greater_than: '>', less_than: '<', equal_to: '=', within: '∈',
})

// Pre-compute the surface-term → key lookups once at module load (the quotient
// maps): the shared one, and one per category.
const _termToKey = new Map()
/** @type {Map<string, Map<string, string>>} */
const _termToKeyByCat = new Map()
const _entryByKey = new Map()
for (const entry of QUOTIENT_TABLE) {
  const scope = CATEGORY_SCOPE[entry.cat]
  if (!scope) {
    throw new Error(`SynonymQuotient: category "${entry.cat}" (key "${entry.key}") has no declared lookup scope in CATEGORY_SCOPE`)
  }
  if (_entryByKey.has(entry.key)) throw new Error(`SynonymQuotient: key "${entry.key}" is declared twice`)
  _entryByKey.set(entry.key, entry)
  if (!_termToKeyByCat.has(entry.cat)) _termToKeyByCat.set(entry.cat, new Map())
  const maps = scope === 'global' ? [_termToKey, _termToKeyByCat.get(entry.cat)] : [_termToKeyByCat.get(entry.cat)]
  for (const term of [entry.key, entry.en, entry.ja, ...entry.synonyms]) {
    const norm = _norm(term)
    if (!norm) continue
    for (const map of maps) {
      const prior = map.get(norm)
      if (prior && prior !== entry.key) {
        throw new Error(`SynonymQuotient: "${term}" is claimed by both "${prior}" and "${entry.key}" in one lookup — a term folds onto one key per scope`)
      }
      map.set(norm, entry.key)
    }
  }
}

function _requireGloss(entry, table) {
  if (!GLOSSED_CATEGORIES.includes(entry.cat)) return
  const ok = (o, ...ks) => o && ks.every(k => typeof o[k] === 'string' && o[k] !== '')
  if (!ok(entry.gloss, 'says', 'notSays')) throw new Error(`SynonymQuotient: ${table} "${entry.key}" has no gloss { says, notSays } — category "${entry.cat}" carries its core image`)
  for (const k of ['example', 'contrast']) {
    if (!ok(entry[k], 'ja', 'term')) throw new Error(`SynonymQuotient: ${table} "${entry.key}" has no ${k} { ja, term }`)
    if (!entry[k].ja.includes(entry[k].term)) throw new Error(`SynonymQuotient: ${table} "${entry.key}" ${k}: "${entry[k].term}" is not in "${entry[k].ja}"`)
  }
}
for (const entry of QUOTIENT_TABLE) _requireGloss(entry, 'QUOTIENT_TABLE')

/** @type {Map<string, Map<string, object>>} */
const _phraseByCat = new Map()
for (const phrase of PHRASE_TABLE) {
  if (CATEGORY_SCOPE[phrase.cat] !== 'scoped') throw new Error(`SynonymQuotient: phrase "${phrase.key}" is in category "${phrase.cat}", which is not a declared scoped category`)
  if (_entryByKey.has(phrase.key)) throw new Error(`SynonymQuotient: phrase key "${phrase.key}" is also a word key`)
  if (!Array.isArray(phrase.cells) || phrase.cells.length === 0) throw new Error(`SynonymQuotient: phrase "${phrase.key}" names no cell — a phrase that means nothing on the grid is not a phrase`)
  const cells = phrase.cells.map(id => {
    const cell = cellById(id)   // throws outside the grid
    if (!cell.declarable) throw new Error(`SynonymQuotient: phrase "${phrase.key}" names the cell ${id}, which cannot be declared: ${cell.reason}`)
    return cell
  })
  if (new Set(phrase.cells).size !== phrase.cells.length) throw new Error(`SynonymQuotient: phrase "${phrase.key}" names a cell twice`)
  if (phraseKind(phrase) === 'combination' && !bothAxesSaid(cells[0])) {
    throw new Error(`SynonymQuotient: phrase "${phrase.key}" has one reading (${cells[0].id}) that leaves an axis unsaid — that is a word, not a combination`)
  }
  _requireGloss(phrase, 'PHRASE_TABLE')
  if (!_phraseByCat.has(phrase.cat)) _phraseByCat.set(phrase.cat, new Map())
  const words = _termToKeyByCat.get(phrase.cat) ?? new Map()
  const phrases = _phraseByCat.get(phrase.cat)
  const answer = Object.freeze({
    key: phrase.key,
    kind: phraseKind(phrase),
    cells: Object.freeze(cells),
    notYet: Object.freeze([...(phrase.notYet ?? [])]),
  })
  for (const term of [phrase.key, phrase.en, phrase.ja, ...phrase.synonyms]) {
    const norm = _norm(term)
    if (!norm) continue
    if (words.has(norm)) throw new Error(`SynonymQuotient: "${term}" is both the word "${words.get(norm)}" and the phrase "${phrase.key}" — a term folds onto one thing per scope`)
    const prior = phrases.get(norm)
    if (prior && prior.key !== phrase.key) throw new Error(`SynonymQuotient: "${term}" is claimed by phrases "${prior.key}" and "${phrase.key}"`)
    phrases.set(norm, answer)
  }
}

/** Normalise a surface term for lookup (lower-case, trim, strip stray spaces). */
function _norm(term) {
  return typeof term === 'string' ? term.trim().toLowerCase() : ''
}

/**
 * Project a surface term onto its equivalence-class representative (φ on the
 * lexicon). Returns the canonical entry, or `null` when the term is outside the
 * quotient (no synonym class claims it — the caller keeps the surface term).
 *
 * @param {string} term
 * @returns {{key:string, en:string, ja:string, cat:string, synonyms:string[]}|null}
 */
export function canonicalize(term) {
  const key = _termToKey.get(_norm(term))
  return key ? _entryByKey.get(key) : null
}

/** The canonical key for a term, or `null` if outside the quotient. */
export function canonicalKey(term) {
  return _termToKey.get(_norm(term)) ?? null
}

/**
 * The canonical key for a term **within one category**, or `null` when the
 * category does not claim it. The only way to reach a `scoped` category
 * (ADR-168 — the spatial words). Throws on a category that is not declared:
 * asking an undeclared category for a word is a typo, not an empty answer.
 *
 * @param {string} term
 * @param {string} cat  a key of CATEGORY_SCOPE
 * @returns {string|null}
 */
export function canonicalKeyIn(term, cat) {
  if (!CATEGORY_SCOPE[cat]) throw new Error(`SynonymQuotient: category "${cat}" is not declared in CATEGORY_SCOPE`)
  return _termToKeyByCat.get(cat)?.get(_norm(term)) ?? null
}

/**
 * What a term means **as a phrase** within one category: its kind (combination
 * or choice), the cells it can mean, and the readings that have no cell yet —
 * or `null` when no phrase claims it. A word (`canonicalKeyIn`) and a phrase
 * never share a term. Throws on an undeclared category, as `canonicalKeyIn` does.
 *
 *   phraseIn('載っている', 'spatial') → { key: 'resting_on', kind: 'combination', cells: [touching:+z] }
 *   phraseIn('上', 'spatial')        → { key: 'up_choice', kind: 'choice', cells: [touching:+z, apart:above] }
 *
 * @param {string} term
 * @param {string} cat
 * @returns {{key: string, kind: 'combination'|'choice', cells: ReadonlyArray<object>, notYet: ReadonlyArray<string>}|null}
 */
export function phraseIn(term, cat) {
  if (!CATEGORY_SCOPE[cat]) throw new Error(`SynonymQuotient: category "${cat}" is not declared in CATEGORY_SCOPE`)
  return _phraseByCat.get(cat)?.get(_norm(term)) ?? null
}

/**
 * Pick the representative surface form of a canonical key in one language. Falls
 * back to the key itself when unknown. This is the one-representative-per-class
 * map φ⁻¹ is allowed to produce (it cannot restore the original synonym).
 *
 * @param {string} key — a canonical key
 * @param {'ja'|'en'} [lang]
 * @returns {string}
 */
export function localize(key, lang = 'ja') {
  const entry = _entryByKey.get(key)
  if (!entry) return key
  return lang === 'en' ? entry.en : entry.ja
}

/**
 * Render a comparison operator (criterion.op or a canonical operator key) as NL.
 * `'>='` / `'at_least'` → "以上" (ja) / "at least" (en). Unknown ops fall through
 * verbatim so a malformed criterion never crashes the narrator (PHILOSOPHY #11).
 *
 * @param {string} op
 * @param {'ja'|'en'} [lang]
 * @returns {string}
 */
export function localizeOperator(op, lang = 'ja') {
  const key = canonicalKey(op)
  if (key && _entryByKey.get(key)?.cat === 'operator') return localize(key, lang)
  return typeof op === 'string' ? op : ''
}

/** The comparison symbol for an operator key/term (≥ ≤ > < = ∈), or the input. */
export function operatorSymbol(op) {
  const key = canonicalKey(op)
  return (key && OP_SYMBOL[key]) || (typeof op === 'string' ? op : '')
}

/**
 * The full equivalence class (every surface synonym) of a key — the preimage φ⁻¹
 * cannot pick a single element of. Exposed for tooling/tests that need to show
 * "these all mean the same thing"; the narrator never uses the whole class.
 *
 * @param {string} key
 * @returns {string[]}
 */
export function synonymsOf(key) {
  const entry = _entryByKey.get(key)
  return entry ? [...entry.synonyms] : []
}
