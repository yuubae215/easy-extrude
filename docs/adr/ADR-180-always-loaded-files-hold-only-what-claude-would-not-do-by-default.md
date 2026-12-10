# 180. 毎回読み込む文書には、Claude が既定では取らない振る舞いと固有の事実だけを置く

- Status: Accepted (2026-12-10 — 当事者が「一括で減らす」「核は意図的なずれとして VERSION に記録」「ADR に記録」を選んだ。実装は同じ commit)
- Date: 2026-12-10
- Deciders: yuubae215 (「毎回読み込まれるデータサイズが大きい割に、毎回読み込まなくてもすでに Claude が知っている考え方が多いと分析された。コンテキストを圧迫しているなら減らしたい」), Claude (計測・線引きの提案・起票)
- 状態台帳: 変更なし (文書の置き場所の規則は状態を持たない)
- 段: a (3 ファイルを縮め、退避先へ移し、字数の上限をテストにする — この commit)
- Retires: GREP:.claude/rules/10-principles.md::SUPPORT_SURFACE_BY_KIND · GREP:.claude/rules/00-kernel.md::持ち越しの本体 · GREP:CLAUDE.md::Studio\s型の作業セル
- Supersedes / Superseded by: なし。ADR-166 M2 (モーション・アイデンティティを CLAUDE.md の 1 節に固定) の**置き場所だけ**を `docs/motion/identity.md` へ移す (1 か所に固定する決定と 5 軸の中身は変えない)

## Context — Goal と力学

### 出所

当事者の言葉 (Deciders 欄)。数日前のセッションで「毎回読み込まれる文書のうち、Claude が既に知っている一般論が
多い」と分析され、その後リポジトリには何も反映されていなかった (2026-12-10 に git・ADR・kernel-log で確認)。

### 計測 (2026-12-10、HTML コメントは読み込み前に除かれるので除いた字数)

| ファイル | 字数 | 中身 |
|---|---|---|
| `CLAUDE.md` | 12,656 | 固有の事実 + モーション 5 軸の表 (1,569) + WASM 手順 (約 1,000) + 契約の版上げ規則が 2 節に重複 |
| `.claude/rules/00-kernel.md` | 6,249 | 5NF・DDD・Clean Architecture・GSN・OODA の説明、レンズ選択表、核の保守手順 |
| `.claude/rules/10-principles.md` | 9,340 | 原則 33 本の 1 行説明 + 「§このリポジトリでの写像」(4,932 — 事例と経緯の列挙) |
| 計 | **28,245** | 日本語でおよそ 2 万トークン |

### Goal (性質)

> **毎回読み込まれる文書の各行が、Claude の既定の振る舞いを変える。一般論・事例・経緯は、要るときに
> 名指しした文書から引ける。**

### 力学

1. **一般論は読み込んでも振る舞いを変えない。** 純粋関数と副作用の分離、無言の失敗の禁止、5NF の説明は
   Claude が既定で持つ。これらは字数だけを払う。
2. **字数は守られなさを悪化させる。** 憲法 Q3 が言う希釈 — 文書が太ると、効く行 (台帳の累積判定、
   段の実装前の俯瞰、実測で決める置き場所) を引き当てる注意が薄まる。
3. **行を足すのは安く、削るのは誰の仕事でもない。** 散文で「一般論を置かない」と書いても、足す瞬間には
   読み返されない。上限は機械が問わないと保てない。
4. **核は canonical の写しである。** `.claude/VERSION` が差分を管理している。ここだけ削ると canonical とずれる。

## Options considered

- **A (採用): 一括で縮め、退避先を名指しし、字数の上限をテストにする。核は意図的なずれとして記録する。**
  tradeoff: 一般論の原則が毎回は目に入らなくなる。canonical との差分が増える。
- **B: 原則の写像だけを移す (最も安全な一部だけ)。** tradeoff: 減るのは 17% で、核と CLAUDE.md の一般論が残る。
- **C: 核には触らない。** tradeoff: 6,249 字の一般論が残る。canonical を先に直すと他のリポジトリにも波及し、
  このリポジトリの判断だけでは決められない。

## Decision — Strategy

### D1. 毎回読み込む場所に置く基準

置くのは (a) このリポジトリ固有の事実・語・置き場所、(b) Claude が既定では取らない振る舞い
(状態台帳の累積判定、段の実装前に俯瞰を出して合意を待つ、未宣言の種で throw、置き場所を実測で決める、
バグ修正後の三問) の 2 種類だけ。一般論・事例・経緯は、`CLAUDE.md` が名指しする文書へ置く
(名指しがあれば源は 1 つ — 核 §4)。

### D2. 原則ダイジェストは、一般常識と重なる原則を番号と名前だけにする

`.claude/rules/10-principles.md` は、一般的な設計の常識と重なる 22 本を番号と名前の 1 行に、このリポジトリ
固有の言い回しを持つ 11 本 (#1・#2・#4・#22・#24・#28〜#33) を 1 行の説明に縮める。「§このリポジトリでの写像」は
`docs/PHILOSOPHY.md` の末尾「原則ごとの写像」へ移す。番号は残すので、ADR からの `#N` 参照は切れない。

### D3. 核は節番号を保ったまま縮め、canonical との意図的なずれとして記録する

`.claude/rules/00-kernel.md` は §0〜§6 の番号を保ち (外部から `核 §1.4` などで引かれている)、各節を既定では
起きない振る舞いだけに縮める。§6 (核の保守手順) の本文は `.claude/kernel-log.md` の冒頭へ移す。
canonical との差は `.claude/VERSION` の changes に「意図的なずれ」として書く。

### D4. CLAUDE.md は、演出と開発手順を名指しした文書へ移し、重複を 1 か所にする

モーション・アイデンティティの 5 軸の表は `docs/motion/identity.md` へ (`src/MotionIdentity.test.js` の
読み先も同じ commit で変える)。WASM レーンと契約パッケージの手順は `.claude/DEVELOPMENT.md` §5 へ。
契約の版上げ規則は「BFF と契約」節の 1 か所にする (AI 向けガードと Notes for changes の重複を消す)。

### D5. 上限を機械が問う

`src/AlwaysLoadedBudget.test.js` が、毎回読み込まれる文書の字数 (HTML コメントを除く) の合計を
12,500 字以下に保つ。母集団は `CLAUDE.md`・`.claude/CLAUDE.md`・`.claude/rules/*.md` の在るものから導く
(手書きの一覧にしない — 原則 #31)。上限を上げるときは、足した行がどちらの種類かを commit で言う。

## Consequences — Evidence と tradeoff

| ファイル | 前 | 後 |
|---|---|---|
| `CLAUDE.md` | 12,656 | 7,046 |
| `.claude/rules/00-kernel.md` | 6,249 | 1,961 |
| `.claude/rules/10-principles.md` | 9,340 | 2,386 |
| 計 | 28,245 | **11,393 (−60%)** |

- 肯定的: 毎回の読み込みがおよそ 1 万 2 千トークン軽くなる。残った行は全部が振る舞いを変える行になる。
- 受け入れるコスト / 否定的:
  - 一般常識と重なる 22 本の原則は名前しか目に入らない (D2 の崩れ — 下の論証木で accepted-break)。
    守らせていたのは文書ではなくテストとフックなので、それらは変えていない。
  - canonical との差分が増え、次に canonical を同期するときに手で合流させる手間がある (D3)。
- 検証(証拠): goal ごとの支えの正本は **`docs/gsn/adr-180-always-loaded-files-hold-only-what-claude-would-not-do-by-default.gsn`**。
  `node --test src/AlwaysLoadedBudget.test.js src/MotionIdentity.test.js`、`pnpm test`、`pnpm test:adr`、
  `pnpm test:gsn`、`pnpm test:gsn-debt`。
- 波及(blast radius): `CLAUDE.md`、`.claude/rules/00-kernel.md`・`10-principles.md`、`.claude/kernel-log.md`、
  `.claude/VERSION`、`.claude/DEVELOPMENT.md`、`docs/PHILOSOPHY.md`、`docs/motion/identity.md` (新設)、
  `docs/NAVIGATION.md`、`.claude/skills/animation-fx/SKILL.md`、`src/MotionIdentity.test.js`、
  `src/AlwaysLoadedBudget.test.js` (新設)、motion を指していた `src/` のコメント 10 か所。コードの振る舞いは変えない。

## 残し

なし。

## Lens notes

§1.1 (同じ事実を 2 か所に書かない) を、毎回読み込む場所と必要なときに読む場所の間にも当てた。退避した文は
写しではなく移動で、移した先を `CLAUDE.md` の Document navigation が名指しする。
