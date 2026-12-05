# ADR 木の型 (schema-adr)

ADR に併設する `.gsn` の**骨格を固定する**。目的は当事者の投資判断のレビューで、読む人が
木ごとに読み方を覚え直さなくて済むこと。ゴールの粒度と分解の軸は書き手 (Claude) が選ばず、
既にレビューされている正本 (利益の式の項・ADR の段・ADR の決定・残し) に 1 対 1 で結ぶ。

top goal の `labels` に `schema-adr` を書いた木だけが、この型で検査される
(`gsn_tool.py lint`)。旧い木は触ったときに移す。

## 骨格

```
G0  ADR-n は〈利益の式の項〉を動かす: 〈何が変わるか〉          labels: schema-adr, term-*, change-*
    context  "現状: …"          (今の悪さの実測・観測)
 S  "確かめ方・一般性・折り合いで論じる"
  G1  pillar-probe     結論まで安く速く着く
   S  "段ごとに論じる"
    goal stage-<段>    〈段〉で〈何が分かるか〉が分かる
       └ solution / context "工数: 見積 … / 実績 …"  + 分かったことの証拠
  G2  pillar-general   設計は一般的な形と準同型
   S  "決定ごとに論じる"                        (計算を含まない ADR)
    goal decision-Dn   決定 Dn が成り立たせる性質 (1 文 1 主張)
       ├ context        "一般形: …"           (崩れがあれば "崩れ: …" も)
       ├ justification  "却下: …"
       └ solution       証拠
   ─ または、計算を含む ADR (root に computational) では ─
   S  "論理と計算機に分けて論じる"
    G2L layer-logic     何を計算するか
     S "決定ごとに論じる" → decision-Dn (全決定。計算機の語を書かない)
    G2M layer-machine   どう計算するか
     S "決定ごとに論じる" → decision-Dn (計算機の面がある決定だけ。G2L の同じ Dn の詳細化)
  G3  pillar-tradeoff  折り合いが名指しされている
   S  "残しと崩れごとに論じる"
    goal  速さのために捨てた一般性と、後で戻す費用 — 状態はちょうど 1 つ:
          def-NNN         残し        登録簿に行があり (ticket = この ADR)、満期で戻す     開
          owner-decision  判断待ち    残しにするか受け入れるかを当事者が決めていない       開
          accepted-break  受け入れた崩れ  戻さない。反証の形を書いた assumption を持つ    閉
          (崩れから来た goal は from-Dn も持つ)
```

**木が閉じる = 残しも判断待ちも 0 個。** 決着した残しは木から消える (経緯は git と ADR 本文が持つ)。
状態機械は `docs/STATE_TRANSITIONS.md` §ADR の木の折り合い、決定の正本は ADR-177。

## 規則 (lint が落とすもの)

1. **G0** は `term-*` をちょうど 1 つ持ち、ADR (`docs/adr/ADR-*.md`) を artifacts に持つ。
2. **戦略の文言は 5 つだけ**: 「確かめ方・一般性・折り合いで論じる」「段ごとに論じる」
   「決定ごとに論じる」「論理と計算機に分けて論じる」「残しと崩れごとに論じる」。
   新しい分解の軸を作らない — 軸が要ると感じたら ADR の切り方を疑う。
3. G0 の下は `pillar-probe` / `pillar-general` / `pillar-tradeoff` の 3 goal ちょうど。
4. **段**: `stage-*` の goal が 1 つ以上。各段に `工数:` で始まる solution か context が要り、
   **見積の値を持つ** (`見積 記録なし` は通さない)。見積は起票時に、実績は実装後に (コミットの日付・件数・
   差分行数で足りる) 書く。型より前に起票された木を移すときだけ、G0 に `estimate-predates-schema` を付ける。
5. **決定**: `decision-Dn` の集合 = ADR の Decision 節の `Dn` の集合 (平置き、または論理層)。
   計算機層の `decision-Dn` は論理層に同じ Dn があること。番号の無い決定は ADR 側に番号を振る。
6. 平置き・論理層の決定は `一般形:` の context と `却下:` の justification を持つ。
   計算機層の決定は `一般形:` の context を持つ (却下は任意)。
7. **崩れ**: 一般形と対応しない決定には `not-homomorphic` を付け、`一般形:` の context に
   `崩れ:` を書き、G3 に同じ Dn の `from-Dn` を持つ goal を置く。`from-Dn` は `not-homomorphic` の
   決定だけを指す。近似・許容誤差・打ち切り・離散化は計算機層の崩れの典型。
8. **残しは登録簿と双方向に対応する**: G3 の `def-NNN` の集合 = `docs/DEFERRAL_LEDGER.md` の行のうち
   ticket がこの ADR のもの。登録簿から行を消した (決着した) ら、同じ commit で goal を消すか、崩れが残るなら
   `accepted-break` に移す。ADR 本文の「残し」節は起票時の記録で、照合には使わない (本文は動かないので、
   それを源にすると木が閉じない — ADR-177 D3)。
9. **折り合いの状態はちょうど 1 つ**: `def-NNN` / `owner-decision` / `accepted-break`。`accepted-break` は
    `from-Dn` と、何が反証すれば開け直すかを書いた `assumption` を持つ。
10. goal の summary は 100 字以内の 1 文 1 主張。経緯・起票時の記述・議事録は書かない
   (経緯は git と ADR が持つ。状態が変わったら summary を書き換え、state を動かす)。

## 書き分け

- **論理層**: 数学・仕様として何が成り立つか。浮動小数点・刻み・データ構造・並列・計算量の
  語が出たら計算機層の主張。
- **計算機層**: 論理をどう計算したか。アルゴリズム・誤差・計算量・対象での時間。
  論理を保つ (準同型) なら `一般形:` に対応だけ書き、保たないなら崩れとして名指しする。
- **context** は前提となる事実と範囲だけ。当事者の発言は ADR 本文に置く。
- **assumption** は反証されうる仮説と、反証の形。
- **`owner-decision`** ラベル: 当事者の判断を待っている goal。`gsn_tool.py review` が冒頭に集める。
- **固定の戦略の fan-out** は正本 (段・決定・開いている残し) が決めるので、推奨の 2〜7 で警告しない。
- **移行の数**: 型を名乗らない ADR の木の本数は `pnpm test:gsn-debt` G7 が ratchet で数える。移したら
  同じ commit で `UNMIGRATED_BASELINE` を下げる (DEF-083)。

## レビューの読み方

`python3 .claude/skills/gsn-meta-framework/scripts/gsn_tool.py review docs/gsn/<木>.gsn`
は、どの木も同じ順 (判断待ち → 項と開閉 → 確かめ方と工数 → 決定と一般形・崩れ → 折り合い: 残し / 判断待ち /
受け入れた崩れ) の
Markdown を出す。当事者が読むのはこれで、`.gsn` は機械と差分のための正本。

手本: `docs/gsn/adr-172-a-response-says-each-fact-in-one-vocabulary.gsn` (平置き)、
`docs/gsn/adr-157-interference-is-asked-per-motion-phase.gsn` (論理と計算機)、
`docs/gsn/adr-177-an-adr-tree-has-one-skeleton-and-closes-with-the-ledger.gsn` (見積を持つ新しい木・受け入れた崩れ)。
