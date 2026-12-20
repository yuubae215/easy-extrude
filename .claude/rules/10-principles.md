# 設計原則ダイジェスト (crystallized principles)

<!--
配置: グローバル版 ~/.claude/rules/10-principles.md / ポータブル版 <repo>/.claude/rules/10-principles.md
このコメントは context 注入前に除去される。
本リポジトリ版は canonical より短い (ADR-180 — 意図的なずれ、.claude/VERSION に記録):
一般的な設計の常識と重なる原則は番号と名前だけ、§このリポジトリでの写像は docs/PHILOSOPHY.md へ移した。
-->

正本 (全文・事例・Yellow Cards・**原則ごとの写像**) は `docs/PHILOSOPHY.md`。ここは導出物で、
番号は正本と一致させる。追加・改稿は **正本 → ダイジェスト** の順。毎回読み込むので、
一般的な設計の常識と重なる原則は名前だけを置く (ADR-180)。

## 名前だけで足りる原則

#3 Pure / Side-Effect Separation · #5 Events, Not References · #6 Transformations Return New Instances ·
#7 Locking Strategy Before Code (`docs/CONCURRENCY.md`) · #8 Await at Its Layer · #9 Symmetric Alloc/Dealloc ·
#10 Delete Softly, Dispose Late (undo 生存のため) · #11 No Silent Failures · #12 One Continuous Gesture ·
#13 Touch Has No Hover · #14 Disable Shared Controls Only on True Conflict (OrbitControls; 奪ったら続け・終える手段を全入力に返す — 出口は幅でなく入力で決める) · #15 Fixed Slots ·
#16 Discovery Is a Deliverable · #17 Complete Polymorphic Interfaces (no-op 可) · #18 Emit the Event, Then Swap
(`objectRemoved`/`objectAdded`) · #19 Documentation Drift Is a Bug · #20 Narrow Focus Beats Broad Scans ·
#21 Coordinate Spaces Statically Distinguished · #23 Accessors Own Freshness · #25 Guard Logic in Named Predicates ·
#26 A Screen Edge Is a Shared Resource · #27 Screen-Space Size, World-Space Cap ·
#34 A Way There Lands on the Answer

## このリポジトリ固有の言い回しを持つ原則

1. **One Authoritative Entry Point** — 状態遷移・不変条件の入口はちょうど一つ (`setMode()` / 集約の公開 pose API / `SelectionManager` の公開 verb)。内部手続きでバイパスしない。
2. **Type Is the Capability Contract** — 能力分岐は型 (`instanceof Solid` 等) で行い、プロパティ値・文字列タグ・フラグで分岐しない。
4. **Every Visual Flag Has One Owner** — 表示状態の書き手はちょうど一箇所。
22. **Narrower Scope Wins in Hit-Testing** — 最小スコープ優先 (子を親より先に)。順位を決める場所は `CLICK_SCOPE_RANK` / `chooseClickTarget()` の 1 つ。
24. **Derive from Invariant Sources** — 周期計算の導出値を同じ計算の入力に戻さない。周期で更新されるキャッシュもこの閉路の辺 (pose は「セグメント開始の写し + 要求 delta」から — ADR-101)。
28. **Mutual = Round-Trip Up to Normal Form** — 多対一の相互変換に逆写像の同一性を求めず、商・正規形の上の fixpoint で検証する。
29. **Rigor on the Wire, Play in the Client** — ワイヤは閉じた版付き契約で決定された事実だけを運ぶ。演出はクライアントで導出する。全ワイヤは「契約あり」か「明示的対象外宣言」のどちらか。
30. **Motion Tier** — 動きは Fact / Affordance / Delight のどれかを実装前に宣言する。motion 削減の読み取り境界は `src/theme/motion.js` の 1 つ、transient の所有者は `MotionGovernor`。
31. **Zero Is a State That Does Not Look Like One** — 基数 (0 個・N 個) には欄が無いので、在るものを辿る検査は素通りする。**必要な種別を列挙して個数を検査**し、正当な 0 は宣言させる。種ごとの既定表は未宣言の種で throw する。
32. **An Obligation Belongs to the Event That Fires It** — 「A が起きたら B を消す」は A の側に書く (ADR の `Retires:` 欄、`docs/DEFERRAL_LEDGER.md` の満期)。
33. **Vocabulary Before Mechanism** — 最初の成果物は語彙。言いたい文が今の語で言えるかを先に問う (`/whiteboard` §0、語の正規形は `QUOTIENT_TABLE` に先に置く)。
