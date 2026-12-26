# 212. 人の行動の項は、当事者が試して初めて動いたと言える — 木に「試す段」を置き、e2e をその証拠に数えない

- Status: Accepted (2026-12-26 — 当事者が 4 つの提案を「4 件とも、次の ADR から」、記録の項目を「3 つに、迷った箇所を足す」と選んだ)
- Date: 2026-12-26
- Deciders: yuubae215 (適用の範囲と記録の項目の選択), Claude (起票・実装)
- 状態台帳: 行を追加 — `docs/STATE_LEDGER.md` の「当事者が試す段」(2 状態、対象の木に 1..N)
- Retires: GREP:.claude/commands/validate-all.md::commands/ux\.md
- Supersedes / Superseded by: ADR-177 D1 の型に段を 1 種類足す。ADR-187 D2 (証拠は CI が走らせるテストを指す) は変えず、e2e を置く場所だけを決める

## Context — Goal と力学

### Goal (性質)

> **「見つかる」「使える」が上がったと言う木を開いた人が、誰がどの端末で試して何と言ったかを、その木で読める。**

### 力学 (2026-12-26 の実測、main f0812aed)

1. **人の行動の項に、人が居ない。** 型の木のうち `p_reach` (見つけて使い始める率) と `p_operate` (使いこなせる率) を
   上げると言う木は 26 本。どれも確かめ方の柱で e2e を証拠に挙げる。当事者が試した記録を持つのは ADR-200 と
   ADR-202 の 2 本、試用待ちを宣言しているのは ADR-190 と ADR-194 の 2 本だけ。
2. **試すと答えが変わる。** その 2 本では、当事者が Android で触った 1 回目が「直感的でない」「半分で隠れた」で、
   どちらも決定を 1 つ足した。e2e は 1 回目の時点で緑だった。
3. **試用は起きているが、残らない。** 当事者は PR にコメントで答えている。木へ書く場所と書く人が決まっていなかった。
4. **`/ux` は古い画面を問う。** 点検表が名指す識別子のうち少なくとも 8 個 (`_hitFace`・`_infoEl`・`_nToggleBtn` など) が
   `src/` に無い。

## Options considered

- **A (採用): 次の ADR から、試す段を必須にして lint で問う。** 既存の木は書き換えない。
- **B: 既存の木にも当てる。** 20 本あまりが一度に試用待ちに並び、一覧が読まれなくなる。
- **C: 試す段を任意にする。** 任意の欄は空のままになる — 力学 1 が今の姿。
- **`/ux` を今の画面に合わせて直す。** 点検表は画面が変わるたびに古びる。使えるかは試用が、作りは e2e が既に問う。

## Decision — Strategy

- **D1 — 項が `p_reach` / `p_operate` で ADR が 212 以降の木は、確かめ方の柱に当事者が試す段 (`stage-trial`) を持つ。**
  試すまでは `owner-trial` と満期を付け、`review --open` と毎朝の Issue に並ぶ。試したら `試用:` で始まる solution を書く。
  記録の項目は 4 つ — 端末 / 感想 / 直した点 / 迷った箇所。無ければ「なし」と書き、空欄は lint が落とす。
  当事者の「次の ADR から」は 212 からと読む — 選んだ後、この ADR より先に ADR-211 (承認のバー) が main に入った。
- **D2 — e2e は「決めたとおりに作れた」証拠で、「使えた」証拠に数えない。** D1 の対象の木では、`e2e/` を指す
  solution を段の下に置くと lint が落とす。それが確かめる決定 (`decision-Dn`) の下に置く。
- **D3 — 画面は Claude が PR に貼り、試用の記録も Claude が木へ書き写す。** PR のひな形の「画面と試用」に、スマホ幅の
  スクリーンショットか screencast と、5 分以内で試せる手順を 3 行まで書く。当事者はふだんどおりコメントする。
  Claude はマージ前に同じ PR で書き写し、マージの後に来たコメントは次の PR で書き写す。迷った箇所が読めなければ
  1 問だけ聞く。画像は `pr-media` ブランチに置き、main の履歴を太らせない。
- **D4 — `/ux` を消す。** `/validate-all` と `.claude/DEVELOPMENT.md` の手順からも外す。

```mermaid
flowchart LR
  PR["PR: 画面 + 試してほしいこと"] --> Owner["当事者がスマホで試す"]
  Owner --> Comment["PR のコメント"]
  Comment --> Record["木の stage-trial に 試用: を書く<br/>(Claude)"]
  Wait["stage-trial + owner-trial + 満期"] --> List["review --open / 毎朝の Issue"]
  List --> Owner
  E2E["e2e"] --> Decision["decision-Dn の証拠"]
```

## Consequences — Evidence と tradeoff

- 対象の ADR を 1 本書くごとに、当事者の試用が 1 件増える。G10 の `OWNER_TRIAL_BASELINE` を同じ commit で動かす。
- 当事者が試した回数は 1 人分で、率そのものではない。率を測るのは事業木の `EveryTermIsMeasured` の仕事のまま。
- **崩れ (D1):** 211 までの木には当てない。古い木を読む人は、試した記録が無いことを木から知らされない。
- **崩れ (D3):** 書き写したかどうかは機械で問えない。コメントは GitHub にあり、lint は repo しか読まない。
  書き写し忘れた試用は `owner-trial` のまま残るので、満期の知らせで気づく。

## 残し

なし。

## 検証 (証拠)

論証木 `docs/gsn/adr-212-a-term-about-people-moves-when-a-person-tries-it.gsn`。
問い所: `pnpm test:gsn` (lint と selftest — 試す段が無い / 待ち / 記録の欠け / e2e の置き場所 / 211 以前は対象外)。

## Lens notes

- 状態 (§1.4): 試す段は「待っている / 試した」の 2 状態。どちらでもない段は lint が落とす。
- 真実の源 (§1.1): 感想の源は当事者のコメント。木は引用を持ち、言い換えない。
