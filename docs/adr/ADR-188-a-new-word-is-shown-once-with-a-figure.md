# 188. 新しい語は、その機能を初めて開いたときに 1 度だけ、実画面の実物を照らして示す

- Status: Accepted (2026-12-19 — 当事者が「画面を暗くしたカード」と「Context ▾ の 3 語」を選び、PR #511 で描いた図に代えて「実画面のスポットライト」を選んだ)
- Date: 2026-12-19
- Deciders: yuubae215 (要件 — Issue #481 の最後の項目「初出時の図つき説明」。形は暗くしたカードで、閉じるまで残る。語は Context ▾ の 3 つ。「実際にキャプチャした画像の方がわかりやすくないか — ゲームのチュートリアルもそう」を受けて、実画面を照らす形を選んだ), Claude (起票)
- 状態台帳: `docs/STATE_LEDGER.md` に「説明済みの語」の行 (0..3、端末ごと) を足し、「画面を占める面 (段)」の行に COACH 段の 2 面目を足した (コードと同じ commit)
- Retires: なし
- Supersedes / Superseded by: なし (ADR-113 の COACH 段に 2 面目を宣言する — 段の 0..1 は保つ)

## Context — Goal と力学

### Goal (性質)

> **Context ▾ から機能を初めて開いた人が、そこで使われる語 (Requirements panel / Adjust ranges in 3D /
> Undecided ranges) が画面のどれを指すかを、実物が照らされた画面と 1 行で一度だけ見る。二度目からは邪魔をせず、見直したいときは
> パネルの見出しの ⓘ で引ける。**

### 力学

1. **語の対訳はもうある** (`src/view/Glossary.js` — PR #508)。ⓘ を押せば 1 行が開く。だが ⓘ は押されないと
   読まれず、初めて開いた人はそこに語の説明があることを知らない。
2. **3 つの語は画面の物を指す。** 要件パネル、3D でつまめる範囲、3D の薄い範囲。文で言うより
   「これ」と指す方が短い。描いた図は実物と見た目が違い、撮った画像は画面が変わるたびに古くなり、
   スマホとデスクトップで配置が違うので 1 枚では両方に合わない (PR #511 での当事者との検討)。
3. **画面を占める面は段ごとに 0..1** (ADR-113)。初回のジェスチャーのヒントも COACH 段に居る。同時に出すと
   どちらも読まれない。
4. **人ごとに一度で足りる。** 説明はシーンにも文書にも属さない (原則 #29)。端末に覚えるだけで足りる。

## Decision

- **D1 — 語は場のモードから決める。** `COACH_BY_FLOOR_MODE` (`src/view/TermCoach.js`) が
  negotiate → Requirements panel、author → Adjust ranges in 3D、ghost → Undecided ranges を宣言する。
  宣言の無いモードは throw (原則 #31)。場が開いた瞬間がその機能を開いた瞬間。モードの値の源は
  `FLOOR_MODE` (`src/view/FloorMode.js`) ただ 1 つで、`ContextController` は `contextStart({ mode })` と
  `this._mode` にその member だけを書く — 文字列の直書きは `TermCoach.test.js` が落とすので、新しいモードは
  利用者の画面ではなく CI で throw する (PR #511 レビュー)。
- **D2 — 実画面の実物を照らす。** `COACH_TARGET` が語ごとに照らす先を宣言する: Requirements panel →
  パネルの要素 (`data-coach-target="panel"`)、2 つの範囲の語 → 開いたモードの範囲。範囲は
  `ContextController.regionsScreenRect()` が各ビューの `worldCorners()` をカメラで投影して画面の矩形にし
  (`screenRectOfNdc` — キャンバスで切り、パネルの下に回った部分は除く)、カードは毎フレームそれを読むので
  カメラと配置に追従する。照らす以外は暗くし、カードは光の隣に置く (`placeCoachCard` — 上・下・右・左の
  順に空いた側)。範囲が画面外なら全体を暗くしてカードを中央に置く。枠の色は `COLOR.revealTone` —
  `accent` は「いま操作している物」の意味に予約されている (tokens census)。語と 1 行は `Glossary.js` から
  引き、カードに第二の言い方を書かない。
  (改訂 2026-12-19 — PR #511: 初版は語ごとに描いた SVG の図を中央のカードに載せていた)
- **D3 — 見たことは端末に覚える。** localStorage `ee_terms_seen` (語の集合)。壊れた値は空として読み、
  書けなければ黙ってこのタブの間だけ覚える (説明がもう一度出るだけで、何も壊れない)。
- **D4 — COACH 段を初回のヒントと分け合い、ヒントが先。** 純粋関数 `coachToShow()` ただ 1 つが
  どちらを出すかを決める。ヒントが出ている間、語は待つ。`CLAIM_DECLARATION` に `term-coach` を宣言。
- **D5 — 閉じるまで残る。** 「Got it」・Esc・暗い所 (照らした所を含む) を押すと閉じる。照らした実物は
  この間は押せない — 説明と操作を混ぜない。カードは `aria-modal` を名乗るので、Tab / Shift+Tab もカードの
  中に留め、下のパネルやアプリの Tab キー (Object ⇄ Edit) へは届かせない (PR #511 レビュー)。
  時間では消さない — 読む速さは人による。
- **D6 — 見直す場所を名指しする。** カードは「パネルの上の ⓘ でもう一度説明する」と言うので、Context の
  パネルの見出しに、その語の `TermHint` (ⓘ) を置く。
- **D7 — e2e は既定で全部を「見た」状態にする。** `playwright.config.js` の `storageState` が全語を
  見たことにする。これを外すのは `e2e/term-coach.spec.js` だけ。ほかの spec がカードに隠されない。

## Consequences

- 「Robot Cell — Simple」を開くと要件パネルが開き、パネルだけが照らされ、その上に「Requirements panel」の
  カードが出る。閉じれば、再読み込みしても出ない。
- Undecided ranges / Adjust ranges in 3D は 3D の範囲が照らされ、カードはその上か下に出る。
- 語を足すには、`Glossary.js` に行・`COACH_TARGET` に照らす先・`COACH_BY_FLOOR_MODE` に行。足りなければ
  テストが落ちる。新しい照らす先の種類は `SPOTLIGHT` に足し、読み方を `TermCoach.jsx` に足す。

## 正直な限界

- 端末ごと・ブラウザごとに覚える。別の端末ではもう一度出る。
- 説明は Context ▾ の 3 語だけ。ほかの語は ⓘ のまま。
- 照らすだけで、範囲をつまむ動きそのものは見せない。
- 範囲がカメラの外にあると照らす物が無く、カードだけになる (カメラは動かさない — 人の視点を勝手に変えない)。

## 検証

goal ごとの支えの正本は論証木 `docs/gsn/adr-188-a-new-word-is-shown-once-with-a-figure.gsn` (事業木では p_reach の `ByRemovingDeadEndsBeforeTheVerdict` に吊る)。

- `src/view/TermCoach.test.js` — モードの宣言と未宣言の throw、語ごとの対訳と照らす先、見た集合の往復、
  段の優先、投影した点の矩形 (キャンバスでの切り取り・カメラの後ろ)、カードの置き場所。
- `src/ScreenClaimCensus.test.js` — COACH 段の 2 面が同時に立たない。
- `e2e/term-coach.spec.js` — 初回に光がパネルを覆い、カードは光に重ならず、閉じれば再読み込みでも出ない。
  Undecided ranges は光が 3D のキャンバスの中・パネルより上にあり、Esc で閉じてパネルは開いたまま。
