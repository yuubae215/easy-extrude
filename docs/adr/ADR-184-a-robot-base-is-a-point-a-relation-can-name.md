# 184. ロボットの台座は、関係が名指せる 1 点である

- Status: Accepted (2026-12-13 — 当事者が S3 の俯瞰の Q1〜Q3 に「推奨で良い」。**S3 実装済み** — 下の「実装メモ (S3)」)
- Date: 2026-12-13
- Deciders: yuubae215 (Issue #477 S3 の要件 — ロボット台座を動かした物として受け付け、着地先で `touching:+z`、ゾーンで所属を出す / 見る人の言い方を面語の横に表示だけ添える (0 人なら何も足さない、2 人以上なら名指しで並べる) / 取り込み形状を相手に加える / `touching:+z` の相手は `providesSupportSurface` が true の種に絞る。S3 の俯瞰への返事「推奨で良い」— Q1 台座は主語にだけ書け、原点の 1 点として読む / Q2 取り込み形状は文書が名前を持つまで相手にしない (残しへ) / Q3 台座の接触は箱と同じ接触の読みに通し、スタックの着地は並びにだけ使う), Claude (起票)
- 状態台帳: `docs/STATE_LEDGER.md` の「2 つの物の関係」(主語の範囲) と「移動の証拠」(動かした物の範囲) の行を改めた (コードと同じ commit)。新しい状態は無く、状態機械の節は起こさない
- 段: S3 のみ (Issue #477 の S4 — 面合わせスナップ — はこの ADR の段ではない)
- Retires: なし — 消えるのは提案側と状態の読み側にあった物の形の 2 つの写し (`SemanticInferencer.bodyOfSolid` と `ArrangementReport` の中の `bodyOf` の式) で、同じ commit でコードから消した (数え上げられる番地ではない)
- Supersedes / Superseded by: ADR-168 D3 の「主語と相手は Solid」を、主語についてだけ広げる (相手は Solid のまま)。ADR-168 の他の決定は変えない

## Context — Goal と力学

### 出所

Issue #477 S3 (当事者 2026-12-13): 関係の提案 (ADR-182 / ADR-183) は Solid を動かしたときにしか出ない。ロボットの
台座を台から机へ移しても、「台座は机に載っている」と言う道が無い。見る人 (`frameRole: 'viewer'` — ADR-168 D2) を
置いても、提案の面語 (`+x`) は見る人の言い方に直されない。

### Goal (性質)

> **台座を動かせば、台座の関係も同じ帯で差し出され、受けた主張は差し出したとおりに「一致」と読まれる。
> 見る人が居れば、横の面がその人からどちらに見えるかが添えられ、文書には書かれない。**

### 力学

1. **台座は文書の中で主張に書けなかった。** 主張の検査 (`arrangementIssues`) は主語・相手とも Solid だけを
   許していた。提案だけ広げても、受けた瞬間に文書が読めなくなる。
2. **台座の形は既に宣言されている。** 置き方の表は台座の足元を原点の 1 点 (`ORIGIN_POINT`)、底を原点の z
   (`ORIGIN_Z`) と宣言している (ADR-097 / ADR-102)。台座を箱として読めば、「ロボットはどこに立つか」に 2 つ目の
   答えができる。
3. **提案の読みと状態の読みは同じでなければならない。** 物の形を読む式が提案側と状態の読み側の 2 か所にあった。
   台座を足すと写しが 2 倍になり、「提案どおり受けたのに不一致」が起きうる形になる。
4. **着地先だけでは、前から載っていた台座が言えない。** スタックの補助は「同じ天板を滑らせただけ」では何も
   返さない (ADR-182 実装メモ)。着地先だけで言えば、載ったまま少し動かした台座には何も出ない。
5. **取り込み形状は文書に名前を持たない。** 文書の書き出しは取り込み形状を「この版では書けない種類」として外す
   (`LayoutDecompiler` の `UNCONVERTIBLE_TYPES`)。名前の無い物は主張に名指せない。

```mermaid
flowchart LR
  subgraph domain
    RB[relationBody.relationBodyOf<br/>Solid → 箱 / 台座 → 1 点 / 他 → null]
    OC[arrangementGeometry.observeContact]
  end
  SI[service/SemanticInferencer<br/>提案] --> RB
  AR[layout/ArrangementReport<br/>状態] --> RB
  SI --> OC
  AR --> OC
```

## Options considered

- **A: 台座を主語に書けるようにし、原点の 1 点として読む (選択)** — tradeoff: 点には面が無いので、台座は相手には
  なれない。台座の大きさ (土台の箱) は言えない。
- **B: 機種ごとの土台の箱として読む** — tradeoff: 機種表に寸法の欄を足すことになり、置き方の表の「原点の 1 点」と
  2 つの答えが並ぶ (力学 2)。
- **C: 主張には書かず、所属 (ゾーン) だけ差し出す** — tradeoff: 安いが、Issue の言いたい文「台座は机に載っている」が
  言えないまま。

## Decision — Strategy

### D1. 主張の主語に、世界に直接つながる台座を書ける

主語は Solid か、親を持たない台座 (`isRobotBaseFrame` かつ TF の子でない)。tcp・カメラ・見る人・普通の座標系
フレームは書けない。検査の入口は今のまま `arrangementIssues` の 1 つで、世界の事実に `robotBaseRefs` を足した
(`ArrangementReport.arrangementWorldOf` が layout の実体から作る)。可動性の照合 (`mobilityBetween`) は台座にも効く
(テンプレートの `robot_base → robot_mount` の fixed は、台座と台の間の可動性として読まれる)。

### D2. 台座は原点の 1 点として読む — 物の形を読む関数は 1 つ

`domain/relationBody.js` の `relationBodyOf` が、Solid を箱 (中心・寸法・向き・内寸)、台座を原点の 1 点 (寸法 0) と
して読み、それ以外には `null` を返す (既定の形で埋めない — 原則 #31)。生きたシーンの実体と、コンパイル済みの
layout の物の両方を読む。提案 (`SemanticInferencer`) と状態 (`ArrangementReport`) はどちらもここを呼ぶ。

台座の接触は、箱と同じ閉形式 `observeContact` で読む。原点が天板の内側にあれば `+z` に接しており、天板の縁に
あれば 2 面 (ADR-182 の「辺」と同じ扱い)。スタックの着地 (E2) は並びの順位にだけ使う。こうすると、台座でも
「新しく接した」「前から接していた」が区別でき (力学 4)、受けた主張は差し出したのと同じ式で読まれる (力学 3)。

### D3. 相手は Solid のまま

点には面が無いので、台座は主張の相手 (`of`) にならない。何かが台座に「載っている」とは言わない。

### D4. 上の面の相手は、上に物が載る面を持つ種だけ

`touching:+z` の相手は `providesSupportSurface` (置き方の表の宣言 — ADR-102) が true の種に絞る。今の相手は
Solid だけで、Solid は true なので、結果は変わらない。この絞りは、取り込み形状などの相手が加わったときに効く。

取り込み形状は、文書が名前を持つまで相手にしない (力学 5)。名前の無い物を差し出すと、受けても書けない提案に
なる。→ 残し (DEF-093)。

### D5. 台座の所属は、原点がゾーンの板の中にあるかで読む

ゾーンへの所属 (ADR-170 D1) は「足元の面がゾーンの高さで板と面積を共有する」だった。台座の足元は 1 点で面積を
持たないので、「点が板の中にある」に縮める (`overlapsZone` — 足元が 1 点のとき)。足元は `relationFootprintOf` が
言う (Solid は 8 隅、台座は原点 1 点)。

### D6. 見る人の言い方は表示だけで、文書に書かない

横の面 (`±x` / `±y`) の提案に、宣言された見る人ごとの言い方 (`front` / `back` / `left` / `right`) を添える。読みは
相対方向の主張の状態を読むのと同じ `observeRelative` の 1 つ。

- 見る人 0 人: 何も添えない (ビューポートのカメラは見る人ではない — ADR-168 D2)。
- 見る人 N 人: 名前の順に全員を名指しで並べる (暗黙に 1 人を選ばない)。不感帯の中でどの向きも言えない見る人は
  外す。
- 主張は面のまま (`touching` の向きは相手の面 — ADR-168 D1)。言い方を主張に書くなら、それは相対方向の別の主張で、
  別の操作で書く。
- 見る人として読むのは親を持たない見る人だけ (TF の子は見る人として拒まれている — `viewerFrameGap`)。

帯の語は `seenFromWords` の 1 か所 (「left as seen from operator」)。

## Consequences — Evidence と tradeoff

- 肯定的: 台座を動かすと、Solid と同じ帯で「机に載っている」とゾーンへの所属が差し出され、受けた主張は一致と
  読まれる。見る人が居れば横の面の提案に「operator から見て left」が添わる。物の形の写しが 1 つになった。
- 受け入れるコスト / 否定的: 台座の大きさは言えない (1 点)。台座は相手になれない。取り込み形状はまだ相手に
  ならない (DEF-093)。台座を動かすのは G キーの掴みだけ (マウスドラッグはフレームを対象外にしている — 原則 #21)。
- 検証(証拠): 論証木 `docs/gsn/adr-184-a-robot-base-is-a-point-a-relation-can-name.gsn` が goal ごとの支えの正本。
  入口は `src/domain/relationBody.test.js` (箱・1 点・形の無い物・足元)、`src/service/SemanticInferencer.test.js`
  (台座のスタック・前から接していた・床・TF の子・相手にならない・ゾーン・見る人 0/N・面のまま)、
  `src/domain/arrangement.test.js` と `src/layout/ArrangementReport.test.js` (台座の主張が通り一致と読まれる・相手や
  tcp は拒む)、`src/domain/zone.test.js` (点の足元)、`src/service/OfferChoice.test.js` (見る人の語)、
  `e2e/arrangement-status.spec.js` (台座を G キーで台から机へ — 着地で差し出され、受けると一致、undo 1 回で戻る)。
- 波及(blast radius): 新規 `domain/relationBody` / `domain/arrangement` (主語の検査) / `layout/ArrangementReport`
  (世界の事実と物の形) / `domain/zone` (点の足元) / `domain/viewerFrame` (生きたフレームも見る人として読む) /
  `SemanticInferencer` / `OfferChoice`・`OfferBannerController`・帯 (見る人の語) / `AppController` (台座を提案の対象に)。
  契約・`core/`・Context DSL のスキーマは変えない (主語は文字列のままで、意味の検査だけが広がる)。

## 残し

- **未実装: 取り込み形状を提案の相手にする** (DEF-093)。取り込み形状は文書に名前を持たないので主張に名指せない。
  満期は取り込み形状が文書に書けるようになったとき (`LayoutDecompiler` の書けない種類から外れたとき)。

## 実装メモ (S3)

- 実装で見つけたこと: 見る人を集めるために、シーンの物の列を 2 回読む形にしたところ、シーンが渡すのは反復子
  (`Map.values()`) で、1 回目で尽きて相手の読みが空になった — 単体テストは配列を渡していたので緑のまま、e2e
  だけが落ちた。列を 1 度配列にしてから読む形にし、単体テストにも反復子を渡すケースを足した。
- 生きた `CoordinateFrame` は `type` を持たないので、`isViewerFrame` は生きたフレームを見る人と読めなかった
  (`frameRole` を読むのは `viewerFrame.js` だけ — IDENTITY_RULES)。`instanceof CoordinateFrame` も見るようにした。
