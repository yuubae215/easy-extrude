# 189. シーンは空になれる — 最後の物も消せ、空のシーンは最初の一手を示す

- Status: Accepted (2026-12-19 — 当事者が「最後の 1 つも消せるようにする」を選んだ)
- Date: 2026-12-19
- Deciders: yuubae215 (要件 — Issue #482 の方向性の案 2「空の状態では、最初の一手 (箱を置く・テンプレートを選ぶ・ツアーを始める) を画面中央に示す」。作る途中で「最後の 1 つは消せない」ために空の状態が起きないと分かり、3 つの案から「最後の 1 つも消せるようにする」を選んだ), Claude (起票)
- 状態台帳: `docs/STATE_LEDGER.md` に「シーンの物の数」の行 (**0..N — 0 が正当**) と「空のシーンの案内」の行 (0..1、導出) を足した (コードと同じ commit)
- Retires: なし
- Supersedes / Superseded by: なし (`_deleteObject` の「Scene must contain at least one object」の拒否を取り除く — 文書化された決定ではなかった)

## Context — Goal と力学

### Goal (性質)

> **シーンの物を全部消した人が、壊れたのか待てばよいのか迷わず、次の一手 (箱を置く・レイアウトの
> テンプレートから始める・ツアー) を画面の中央で選べる。空のシーンでも、どの操作もエラーを出さない。**

### 力学

1. **空の状態は起きなかった。** `_deleteObject` が幾何の物が 1 つのときに削除を拒み
   (「Scene must contain at least one object」)、空のプロジェクトも Cube を 1 つ置いて始まる。Issue #482 の
   案 2 は、答える状態が存在しなかった。
2. **拒否は不変条件を隠していた。** 拒否を外すと、最後の箱を消した直後に**選択が残る**: 次の選択先を
   「消える物以外」から選ぶとき、消える物自身の Origin フレーム (一緒に消える) を選んでいた。他に物が
   ある間はその前に別の物が見つかるので表に出ず、空になったときだけ「選択 1・active なし」になり、G が
   何も無いものの掴みを始め、以後のマウス移動ごとに `clearSnapDisplay` / `clearPivotDisplay` が null で投げた。
3. **0 は状態である** (原則 #31)。カメラは既に空のシーンを扱う (`EMPTY_SCENE_RADIUS`)、ツアーは
   `solidCount === 0` を扱う、削除のコマンドは「次が無い」(null) を扱う — 拒否だけが 0 を認めていなかった。

## Decision

- **D1 — 最後の物も消せる。** `_deleteObject` の幾何の数の拒否を取り除く。Origin フレームを消せない規則
  (ADR-037) とロボットの削除の確認 (ADR-090 D5) はそのまま。
- **D2 — 次の選択先は残る物から選ぶ。** `_execDeleteObject` は消える物とその子孫フレームの集合
  (`leaving`) を先に作り、次の active をその外から選ぶ。無ければ選択は空。
- **D3 — 空のシーンは最初の一手を示す。** `EmptyScenePrompt` (`src/view/EmptyScenePrompt.js` が純粋な部分、
  カードは `src/components/Onboarding/EmptyScenePrompt.jsx`) が、物が 0 個でホーム・テンプレートの一覧・
  要件パネル・案内ストーリーのどれも出ていないとき、画面の中央に 3 つの一手を出す: **Add a box**
  (`outlinerOnAdd` — Outliner の + Add と同じ)、**Start from a layout template** (`onOpenHome`)、
  **Take the quest tour** (`onTourRestart` — ツアーが動いている間と、ツアーのカードを描かない狭い画面 (Issue #497) では出さない)。語は対訳表から。
  テンプレートの読み込みは一瞬シーンを空にするので、400 ms 空のままのときだけ出す。
- **D4 — 画面を占めない。** カード自身だけが押下を受け、周りの 3D は回せる。画面の段 (ADR-113) には
  宣言しない (全面を覆わない)。
- **D5 — 掴みの探索は「シーンが空」と「シーンが無い」を分ける。** `resolveSearchLayout`
  (`src/domain/searchGeometry.js`) は、シーンが在って物が 0 個のとき文書の物へ倒れず、`dsl: null`
  (幾何の源はシーン) を返す。文書へ倒れる行 (ADR-132) は、シーンをシリアライズできない場合
  (test lane / headless) だけのもの。D1 の前は最後の物を消せなかったので、ブラウザではこの区別が要らなかった。
  空のシーンで要件ファイルが開いていても、探索は「Nothing to search — the scene is empty」で止まり、
  画面に無い物を掴みに行かない (ADR-132 D1)。読めない物 (取り込んだメッシュなど) だけのシーンは
  「空」とは言わず、読めない物があると言う (原則 #11)。PR #512 のレビューで見つかった。

## Consequences

- 箱を消すと、画面の中央に「The scene is empty」とアプリの目的の 1 文、3 つの一手が出る。Undo で箱が戻り、
  カードは消える。
- 空のシーンで G / R / Tab / N / F / クリック / ドラッグ / Undo / Redo / エクスポート / ロボットの追加と削除 /
  レイアウトの読み込みがエラーを出さないことを確かめた (e2e と手元の探り)。

## 正直な限界

- 空のシーンを試したのは上の操作まで。ほかの入口 (例: 掴み以外の編集の操作) に「物が在る」前提が
  残っている可能性はある。見つけたら D2 / D5 と同じく、前提を問いの形にして直す (D5 がその 1 つ目)。
- 要件の文書だけで物の無いテンプレート (例: Robot Cell — Simple) を読むと、要件パネルを閉じたあと
  「The scene is empty」が出る。物が無いのは事実なので、この言い方のままにした。

## 検証

goal ごとの支えの正本は論証木 `docs/gsn/adr-189-the-scene-may-be-empty.gsn` (事業木では p_reach の `ByRemovingDeadEndsBeforeTheVerdict` に吊る)。

- `src/view/EmptyScenePrompt.test.js` — 出る条件 (物 0 個 × 何も開いていない)、一手の並び、ツアーが動いている
  間はツアーを出さない、各一手のコールバックが登録されていて語が対訳表のもの。
- `e2e/empty-scene.spec.js` — 最後の箱を消すと中央に一手が出て、Add a box で消える。レイアウトの一手で
  ホームが開く。ツアーを閉じるとツアーの一手が出る。空のシーンで選択が 0、キーとクリックがエラーを出さず、
  Undo で Cube が戻る (D2 を外すとこの 1 本が落ちる)。
- `e2e/empty-scene-phone.spec.js` — スマホではツアーの一手を出さず、Add a box はタップで効く。
- `src/domain/searchGeometry.test.js` / `src/controller/GraspController.test.js` — D5: 空のシーン + 開いている要件ファイルで、探索は文書の物へ倒れずに止まり、読めない物だけのシーンは「空」と言わない。
