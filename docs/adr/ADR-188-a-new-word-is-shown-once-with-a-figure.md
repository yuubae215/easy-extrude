# 188. 新しい語は、その機能を初めて開いたときに 1 度だけ図つきで示す

- Status: Accepted (2026-12-19 — 当事者が「画面を暗くした中央のカード」と「Context ▾ の 3 語」を選んだ)
- Date: 2026-12-19
- Deciders: yuubae215 (要件 — Issue #481 の最後の項目「初出時の図つき説明」。形は暗くした中央のカードで、閉じるまで残る。語は Context ▾ の 3 つ), Claude (起票)
- 状態台帳: `docs/STATE_LEDGER.md` に「説明済みの語」の行 (0..3、端末ごと) を足し、「画面を占める面 (段)」の行に COACH 段の 2 面目を足した (コードと同じ commit)
- Retires: なし
- Supersedes / Superseded by: なし (ADR-113 の COACH 段に 2 面目を宣言する — 段の 0..1 は保つ)

## Context — Goal と力学

### Goal (性質)

> **Context ▾ から機能を初めて開いた人が、そこで使われる語 (Requirements panel / Adjust ranges in 3D /
> Undecided ranges) が何を指すかを、図と 1 行で一度だけ見る。二度目からは邪魔をせず、見直したいときは
> パネルの見出しの ⓘ で引ける。**

### 力学

1. **語の対訳はもうある** (`src/view/Glossary.js` — PR #508)。ⓘ を押せば 1 行が開く。だが ⓘ は押されないと
   読まれず、初めて開いた人はそこに語の説明があることを知らない。
2. **3 つの語は見た目が説明になる。** 交渉の流れ (上げる → 決める → 記録する)、両端をつまめる帯、
   点線の薄い範囲。文で言うより絵の方が短い。
3. **画面を占める面は段ごとに 0..1** (ADR-113)。初回のジェスチャーのヒントも COACH 段に居る。同時に出すと
   どちらも読まれない。
4. **人ごとに一度で足りる。** 説明はシーンにも文書にも属さない (原則 #29)。端末に覚えるだけで足りる。

## Decision

- **D1 — 語は場のモードから決める。** `COACH_BY_FLOOR_MODE` (`src/view/TermCoach.js`) が
  negotiate → Requirements panel、author → Adjust ranges in 3D、ghost → Undecided ranges を宣言する。
  宣言の無いモードは throw (原則 #31)。場が開いた瞬間がその機能を開いた瞬間。
- **D2 — 図は語ごとに 1 枚、色はトークンから。** `FIGURE` (`src/components/Onboarding/TermFigures.js`) の
  SVG。強調色は `COLOR.revealTone` — `accent` は「いま操作している物」の意味に予約されている (tokens census)。
  語と 1 行は `Glossary.js` から引き、カードに第二の言い方を書かない。
- **D3 — 見たことは端末に覚える。** localStorage `ee_terms_seen` (語の集合)。壊れた値は空として読み、
  書けなければ黙ってこのタブの間だけ覚える (説明がもう一度出るだけで、何も壊れない)。
- **D4 — COACH 段を初回のヒントと分け合い、ヒントが先。** 純粋関数 `coachToShow()` ただ 1 つが
  どちらを出すかを決める。ヒントが出ている間、語は待つ。`CLAIM_DECLARATION` に `term-coach` を宣言。
- **D5 — 閉じるまで残る。** 画面を暗くした中央のカード。「Got it」・Esc・暗い所を押すと閉じる。
  時間では消さない — 図を読む速さは人による。
- **D6 — 見直す場所を名指しする。** カードは「パネルの上の ⓘ でもう一度説明する」と言うので、Context の
  パネルの見出しに、その語の `TermHint` (ⓘ) を置く。
- **D7 — e2e は既定で全部を「見た」状態にする。** `playwright.config.js` の `storageState` が全語を
  見たことにする。これを外すのは `e2e/term-coach.spec.js` だけ。ほかの spec がカードに隠されない。

## Consequences

- 「Robot Cell — Simple」を開くと要件パネルが開き、暗い画面の中央に「Requirements panel」の図が出る。
  閉じれば、再読み込みしても出ない。
- 語を足すには、`Glossary.js` に行・`FIGURE` に図・`COACH_BY_FLOOR_MODE` に行。足りなければテストが落ちる。

## 正直な限界

- 端末ごと・ブラウザごとに覚える。別の端末ではもう一度出る。
- 説明は Context ▾ の 3 語だけ。ほかの語は ⓘ のまま。
- 図は静止画で、帯をつまむ動きそのものは見せない。

## 検証

goal ごとの支えの正本は論証木 `docs/gsn/adr-188-a-new-word-is-shown-once-with-a-figure.gsn` (事業木では p_reach の `ByRemovingDeadEndsBeforeTheVerdict` に吊る)。

- `src/view/TermCoach.test.js` — モードの宣言と未宣言の throw、語ごとの対訳と図、見た集合の往復、段の優先。
- `src/ScreenClaimCensus.test.js` — COACH 段の 2 面が同時に立たない。
- `e2e/term-coach.spec.js` — 初回に図つきのカードが出て閉じれば再読み込みでも出ない。Undecided ranges は
  Esc で閉じ、パネルは開いたまま。
