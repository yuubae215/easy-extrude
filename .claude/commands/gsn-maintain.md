---
description: リポジトリ内の .gsn 論証木を棚卸しし、証拠を再実行して鮮度を更新(リリース前・大きめのマージ後に)
argument-hint: "[任意: 対象パス / 特定ADR番号]"
allowed-tools: Read, Glob, Grep, Bash, Write, Edit
---

# GSN 論証木のメンテナンス

ADR の相棒 `.gsn`(および `docs/assurance/` 等の検証木)は、書いた瞬間から古び始める。
このコマンドは §2 のループ(Observe → 検証 → 証拠で閉じる)を論証アーティファクトに適用し、
**証拠の鮮度を現実に同期**させる。実行タイミングの目安: リリース準備時、大きめのマージ後、
ADR を Supersede したとき。対象の絞り込み: $ARGUMENTS

前提知識は `.claude/skills/gsn-meta-framework/` を読む
(特に `references/verification-mode.md` の「Freshness and persistence」と「Evidence quality ladder」)。
ツール: `TOOL=.claude/skills/gsn-meta-framework/scripts/gsn_tool.py`

## 手順

1. **棚卸し (Observe).**
   ```bash
   git ls-files '*.gsn'
   python3 $TOOL lint  <見つかった全ファイル>
   python3 $TOOL stats <見つかった全ファイル>
   ```
   lint エラーは他の何より先に直す(壊れた論証木は保守できない)。CI の `pnpm test:gsn`
   が同じ lint を回しているので、ここでエラーが出るなら gate も赤い。
   stats は 2 つの数を出す — evidence debt(ToBeDeveloped 率)と stale(ToBeReviewed)件数、
   そして **未探索/探索中の内訳**。後者が本コマンドの作業量そのもの:
   `support-exploring` は「名指しされた検査を走らせれば閉じる枝」、
   `support-unexplored` は「何を走らせるか決める段から要る枝」で、手順 3 の対象は前者のみ。

   当事者を待っている枝は `python3 $TOOL review --open docs/gsn/*.gsn` で一覧にする
   (判断待ち `owner-decision` と実利用待ち `owner-trial`)。満期の近い実利用待ちはレポートの先頭へ。

   **ADR の木 (`docs/gsn/adr-*.gsn`) では手順 2〜3 は要らない (ADR-187 D2)。** 証拠のテストは CI が毎回
   走らせ (`pnpm test:gsn-debt` G9 が範囲を数える)、落ちれば PR が通らない — 鮮度は CI が持つ。最上位の
   state も ADR の Status と未決の枝から導かれる (G8 — 手順 4)。手順 2〜3 が当たるのは、CI で走らない
   証拠 (手の実測・実機・外部サービス) を刻印つきで書いた solution と、`docs/assurance/` 等の ADR に
   併設しない検証木だけ。

2. **鮮度判定 (CI で走らない証拠だけ).** その Solution ノードは `summary` にコマンド、末尾に
   `(commit <hash>, <date>)` を刻んでいる(verification-mode の規約)。
   現 HEAD (`git rev-parse --short HEAD`) と突き合わせ:
   - 刻印コミット以降に、その論証の blast radius 内のファイルが変わっていれば **stale**。
     判定は `git diff --stat <hash>..HEAD -- <関連パス>` で機械的に。
   - 変更が無ければ fresh のまま。むやみに全再実行しない(§0 一番安いレンズ)。

3. **証拠の再実行 (Act → 再 Observe).** stale な Solution と、`ToBeDeveloped` のまま残る
   Assumption(当時実行できなかった検査)について:
   - summary に刻まれたコマンドをそのまま実行し、決定的な出力(件数・exit code・数値)を捕捉。
   - **合格:** summary の刻印を現コミット・今日の日付に更新、親 goal を `Approved` に。
     Assumption が実証拠に昇格できるなら `assumption` → `solution` に置換(§1.2 の成熟)。
     置換した goal は支えを得たので **`labels support-exploring` を外す**(支えの宣言は
     不在の宣言なので、支えが実在した時点で矛盾になる — lint がエラーで教える)。
     solution の `artifacts` に書いたパスは repo ルート相対で**実在必須**(lint がエラー)。
   - **不合格:** これは *発見* であり隠さない。親 goal を `Disapproved` にし、
     対応する ADR の再検討(Supersede 候補)としてレポートに載せる。
   - **実行不能:** 理由を assumption の summary に追記し `ToBeDeveloped` を維持。

4. **Status 同期.** ADR の木の最上位 state は ADR の Status と未決の枝の数から**導く** (ADR-187 D1 —
   `pnpm test:gsn-debt` G8 が照合、`node scripts/check-gsn-debt.mjs --fix-state` が書く)。手で合わせない。
   Status そのものの変更は人の採択事項 — 勝手に Accepted にしない。ずれが「Status のほうが古い」
   (実装済みなのに Proposed のまま等) なら、判断が要る差分として報告する。

5. **レポート → 承認後に Write.** 変更予定の全ファイルと差分を提示し、承認を得てから書く。
   レポートは `.claude/READABLE-OUTPUT.md` の形で出す — 先頭に要約 (3 行以内: 見た木の数 /
   落ちた証拠の数 / 判断が要る件数) と「判断が要ること」を置き、下の表はその根拠として後ろに。
   `Disapproved` `ToBeDeveloped` `support-exploring` などの状態名は初出で平易に言い換える
   (例:「Disapproved (証拠を取り直したら主張が成り立たなかった)」)。レポート様式:

   ```
   # GSN maintenance report (HEAD <hash>, YYYY-MM-DD)
   | file | before → after (evidence debt) | re-run | passed | failed | still-open |
   |------|--------------------------------|--------|--------|--------|------------|
   ## Failures(要判断)
   - docs/adr/0007-….gsn G1.2 → Disapproved: <決定的出力>。ADR-0007 の再検討候補。
   ## Status ずれ(要判断)
   ```

## ガードレール(§5)
- 実行していない検査を fresh に塗り替えない(証拠なき完了禁止)。
- 失敗した証拠を握りつぶして `Approved` を維持しない(暗黙の冗長=現実との乖離)。
- 変更が無い枝の全再実行で時間を溶かさない(過剰モデリング禁止の実行版)。
- **`support-unexplored` を黙って `support-exploring` に格上げしない。** 検査を名指しする
  assumption を実際に書いた時だけ格上げできる(lint が assumption 0 本の exploring を
  エラーにするのはこのため)。逆に、埋まらない枝を消して木を綺麗にするのも禁止 —
  空枝は既知の欠落であり、消せば 0 は再び「見えないから無い」に戻る。
