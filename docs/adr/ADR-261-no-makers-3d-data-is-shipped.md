# 261. メーカーの 3D データは持たない — どの腕も、円柱で組んだ簡易モデルで描く

- Status: Accepted (2027-01-01 — 当事者「外形モデルは権利があるので簡易モデルを今後は使おうと思います」「データも消す」)
- Date: 2027-01-01
- Deciders: yuubae215 (簡易モデルにそろえること・データも消すこと), Claude (形の作り方・検査・起票・実装)
- Retires: PATH:public/robot/ur5e_visual/NOTICE.md · PATH:scripts/simplify-robot-meshes.mjs · PATH:src/view/robotMeshLod.js · PATH:src/view/realisticRobotAsset.js · GREP:src/domain/robotModel.js::VENDOR_MESHES · GREP:src/domain/robotVisualStyle.js::createSharedAsset · GREP:src/domain/robotVisualStyle.js::REALISTIC_BASE_YAW_CORRECTION
- Supersedes / Superseded by: ADR-150 の D1 (共有アセット) と、ADR-166 の M8 (メッシュの簡略化) を置き換える。ADR-149 のうち、既定の見た目をメーカーのメッシュにする部分を置き換える。ADR-179 の D6 (UR20 はプリミティブで組む) を、すべての機種に広げる

言葉: **骨組み**は `ROBOT_MODELS` の `urdf`。検査が判定し、STEP に出る円柱。**見た目**は `realisticUrdf`。画面に描く形。

## Context — Goal と力学

### Goal (性質)

> **このリポジトリと公開サイトは、メーカーの 3D データを 1 つも配っていない。それでも画面の腕は、部品の位置と長さが実物と合っている。**

### 力学

1. UR5e だけが、Universal Robots の 3D データ (約 9.5 MB) で描かれていた。配布元は Apache-2.0 と書いていて、出典を示せば使えた。UR20 は利用条件が別で、はじめから使っていない。機種ごとに権利を確かめ続ける手間が残る。
2. 判定と STEP は、前から骨組みを使っている。3D データは画面だけのもので、消しても答えは変わらない。
3. 骨組みの寸法が実物と合うことは、3D データと比べて確かめていた (Issue #640)。データを消すと、比べる相手が無くなる。

## Options considered

- **A (採用): データも消し、UR5e の見た目を UR20 と同じ作り方で組む。**
- **B: 表示だけ替え、データは残す。** あとで戻せるが、配り続けることに変わりがない。当事者が A を選んだ。却下。
- **C: 見た目をやめ、骨組みをそのまま描く。** ファイルは 1 つで済むが、判定用の円柱は蓋も帯も無く、UR20 とも見た目がそろわない。却下。

## Decision

- **D1 — メーカーの 3D データを持たない。** `public/robot/` には、円柱だけの URDF しか置かない。新しい機種も同じ。利用条件がゆるくても例外にしない。
- **D2 — どの機種の行も、見た目の URDF を 1 つ名指す。** 作り方の語彙 (`realisticLook`) は、値が 1 つになったので消した。UR5e の見た目は `ur5e_primitive_visual.urdf`。色と組み方は UR20 と同じ。関節は骨組みの写し。
- **D3 — 比べる相手は、出所つきの数字にする。** UR5e の関節の原点、上腕と前腕の管の位置、台座と前腕の端を、消す前のデータから測って `RobotVisualStyleAgreement.test.js` に書いた。骨組みと見た目の両方を、この数字と比べる。
- **D4 — 何も取りに行かない。** 見た目は同梱する。共有の読み込みと先読みは消した。

Tier: Contract (原則 #29)。

## Consequences

- 公開サイトは約 9.5 MB 軽くなり、腕を足したときに待たない。
- 検査の答えと、書き出す STEP は変わらない。骨組みの円柱に触っていない。
- **払うもの:** 画面の UR5e は近似になる。ボルトや面取りは無く、太さは円柱 1 本で表せる値に丸めた。ロボットのパネルが、近似だと言う。
- **払うもの:** 過去の commit には、3D データが残る。履歴は書き換えない。
- **払うもの:** 数字は、測った日の配布物のもの。メーカーが形を変えても、検査は気づかない。

### 状態と基数

`docs/STATE_LEDGER.md` の「実写アセット」の行は、実体が無くなったので退役させた。腕の描画スタイルと初見の行は残る。

### 残し

- **腕の初見を待つ仕組みを、残すか片付けるかは保留 (DEF-098)。** 待つ間の光、`LOADING…` の表示、骨組みへ落ちる道は残した。今は待ちが 1 フレームより短く、画面には見えない。腕が現れるときの 0.3 秒のフェードも、同じ仕組みが出している。片付けるなら、ADR-148・ADR-150・ADR-164・ADR-166 の支えも動く。

### 検証 (証拠)

- `src/RobotVisualStyleAgreement.test.js` — 骨組みと見た目を数字と比べること、関節が同じこと、`public/robot/` に円柱の URDF しか無いこと。
- `src/view/RobotStageFirstLook.test.js` — 腕が着地するまで隠れること、描けないときに骨組みへ落ちること。通信を止めて確かめていた e2e の 3 件を、止める通信が無くなったので、ここへ移した。
- `e2e/robot-appearance.spec.js` — 腕を足しても何も取りに行かないこと、骨組みを 1 フレームも見せないこと。
- まだ確かめていないこと: 当事者が画面で見て、UR5e だと分かるか。
- goal ごとの支えの正本は `docs/gsn/adr-261-no-makers-3d-data-is-shipped.gsn`。

## References

- ADR-088 (骨組みがただ 1 つの源), ADR-148, ADR-149, ADR-150, ADR-164, ADR-166, ADR-179, Issue #640
