# 266. 閉じると先が前へ出る手は、その動きごと検査する。カップが並ぶ手も書ける

- Status: Accepted (2027-01-01 — 当事者の指摘と依頼)
- Date: 2027-01-01
- Deciders: yuubae215 (「TCPが変わるやつじゃなかったっけ？干渉のストローク工夫した？」、製品の指名), Claude (図面の読み取り・動きの式・検査の形・起票・実装)
- 状態台帳: 新しい状態は無い。`hand.swing` と `hand.cups` は手の形の宣言で、画面だけの開き (`opening`) は保存しない
- Retires: none
- Supersedes / Superseded by: ADR-265 の「払うもの」のうち、閉じると先が前へ出る分を検査に入れる

## Context — Goal と力学

### Goal (性質)

> **「掴める」という答えの手の位置が、実物の指が閉じたときの位置と同じになる。**

### 力学

1. Robotiq 2F と OnRobot RG2 の指はリンクで動く。閉じると先が前へ出る。最大で 2F-85 は 13.5 mm、2F-140 は 23.1 mm、RG2 は 39.2 mm。
2. ADR-265 までは、開いた指の先で部品を掴む計算だった。その位置で実物が閉じると、RG2 で幅 60 mm の物なら、頼んだ深さより 32 mm 深く入る。
3. 取付けの長さ (TCP) は 1 つの数で、どのチェックも読んでいる。掴む幅で変わる数にすると、全部に響く。
4. 当事者が挙げた吸着の製品は、大半がカップを何個も並べる。宣言には中央のカップ 1 個しか書けなかった。

## Options considered

- **A (採用): 取付けの長さは開いた先のままにし、リンクの長さと前へ出る量を手の宣言に足す。掴むときの先は、掴む幅から計算する。**
- **B: 取付けの長さを、閉じた先にする。** 開いた指が実際より長くなり、上から入るときの当たりが嘘になる。却下。
- **C: 前へ出る量の最大だけ、いつも余裕を見る。** 薄い物には正しく、幅の広い物では掴む深さが嘘になる。却下。
- **D: リンクを 1 本ずつ検査の形にする。** ADR-265 と同じ理由で、要る案件がまだ無い。却下。

## Decision

- **D1 — リンクの手は `hand.swing` に、リンクの長さ `link` と、閉じ切ったとき先が前へ出る量 `travel` を書く。** 先は半径 `link` の円の上を動く。幅 w で出る量は、開き切りと閉じ切りの 2 点を通る円から決まる (`tipShift`)。無い手は今までどおり動かない。

| 製品 | リンク | 前へ出る量 | 幅 80 | 幅 60 | 幅 20 |
|---|---|---|---|---|---|
| Robotiq 2F-85 | 57.1 | 13.5 | 2.0 | 8.1 | 13.6 |
| Robotiq 2F-140 | 100 | 23.1 | 17.3 | 20.3 | 23.2 |
| OnRobot RG2 | 55 | 39.2 | 24.3 | 31.8 | 38.7 |

  前へ出る量は、どれもメーカーの図面の 2 つの高さの差。RG2 のリンクは作業範囲図の R55。Robotiq のリンクはマニュアルに無いので、ROS-Industrial の公開している手の記述から取り、行の説明に書く。その記述の開き切りの角度 (41.2°) は、図面の 2 点から出した角度 (40.6°) と合う。
- **D2 — 部品を持つ位置は、閉じた先で決める。** 手首は、先が前へ出る分だけ後ろに立つ。掴む、置く、運ぶ、落とさない、時間、ばらつき、ばらの部品、絵の全部が、同じ関数 (`handOn`) で読む。
- **D3 — 指が閉じる途中で通る場所は、全部空いていなければならない。** 開き切りから掴む幅までを 3 つに切り、その間の指が全部入る箱を 1 本あたり 3 つ置く。箱は手の胴から先まで届くので、途中の指は必ず中にある。ほんとうより少し広く、狭いことは無い。
- **D4 — 絵も閉じる。** 掴んだ姿勢と 1 サイクルの再生で、指は前へ出ながら閉じ、リンクも付いてくる。
- **D5 — カップが並ぶ手は `hand.cups` に、縦横の数と間隔を書く。** カップは全部が 1 つの面に載らなければならない。力は全部のカップの合計として読み、傾ける力には一番外の列が先に負けるとして数える。
- **D6 — 寸法の分かった製品をリストに足す。** Zimmer GEP2010、OnRobot VGC10・VGP20、Convum SGS (PJG60・PJG80・PBG75)、Schmalz FMG (12・3・2 個)、SMC の平行エアグリッパー (MHZ2-16・20・25、RMHZ2、RMHF2)、CKD の平行エアグリッパー (LSH-A16・A20・A25、RLSH、RHLF)。図面に数字の無い寸法は、図面の縮尺から測り、どれがそうかを行の説明に書く。前に入った 3 つの手は、版 3 を足す。図面を読めなかった製品は入れない: 鍋屋バイテックと TAIYO は、ページが自動の読み取りを断る。日東工器の電動吸着ハンド EVE-500 は、胴の大きさは分かったが、カップの並びと高さの図面をまだ読めていない。

Tier: Contract (原則 #29)。

## Consequences

- 見本のセルで、2F-140 は版 3 でも、手の長さ 220.9、開き 140、持ち上げ 136 で 11 個の答えが全部はいになる。Convum SGS PJG60 は、吸着の見本で手の長さ 71、カップ 60、持ち上げ 140 で 9 個全部はいになる。
- **払うもの:** 掴み方の候補を探す計算 (`core/`) は、今も開いた先と 1 個のカップで数える。カップが並ぶ手には、全部を囲む円を 1 個のカップとして渡すので、広く見積もる。リンクの手の候補は、先の動きを知らない。正しい答えは、判定の側が出す。
- **払うもの:** Robotiq の、指が物に巻き付く掴み方 (劣駆動) は扱わない。平行に挟む掴み方だけ。
- **払うもの:** カップを 1 個ずつ切れる製品でも、全部が載ることを求める。
- **払うもの:** FMG のカップは、吸う時に 10 mm 伸びる。いつも伸びた姿で検査する。
- Convum SGS と GEP2010 の片側だけの出っ張りは、両側にあるとして箱にした。SMC の RMH と CKD の RLSH のコネクタも同じ。
- **払うもの:** エアグリッパーは、製品に付いている爪だけの姿で入る。物を掴む指は使う人が作るので、その長さと厚みは人が入れ直す。CKD の RHLF だけは、試し掴み用の指を付けた姿で入る。

### 検証 (証拠)

- `src/context/ClosingHand.test.js` — 先が円の上を動き、RG2 の作業範囲図の 81.8 mm に着くこと。閉じる途中の指が必ず検査の箱の中にあること。答えの姿勢で、閉じた先が頼んだ深さにちょうど来ること。レールの手の答えが変わらないこと。カップの並びが面に載る向き、傾きへの強さ。新しい製品の長さ。
- `src/view/handLook.test.js` — 閉じるとき、リンクと指が同じだけ動くこと。並ぶカップの胴が箱の中に収まること。
- `e2e/equipment-phone.spec.js` — スマホの幅で、2F-140 の版 3 を選べること。
- まだ確かめていないこと: 実物の指先の動きを測った数との差。
- goal ごとの支えの正本は `docs/gsn/adr-266-fingertips-move-as-the-hand-closes.gsn`。

## References

- ADR-151 (取付けの長さ), ADR-152 (手の形の宣言), ADR-214 (掴み方の判定), ADR-221 (1 サイクル), ADR-258 (機器の台帳), ADR-265 (メーカーの手の大きさ)
- [OnRobot RG2](https://onrobot.com/storage/datasheets/rg2/datasheet_rg2_v1.8_en.pdf) の作業範囲図、[Robotiq 2F](https://blog.robotiq.com/hubfs/support-files/2F-85_2F-140_General_PDF_20210623.pdf) Fig. 5-1 から 5-4、[ROS-Industrial の手の記述](https://github.com/ros-industrial/robotiq)
- [OnRobot VGC10](https://onrobot.com/storage/datasheets/vgc10/datasheet_vgc10_v1.7_en.pdf)、[VGP20](https://onrobot.com/storage/datasheets/vgp20/datasheet_vgp20_v1.7_en.pdf)、[Convum SGS](https://www.convum.co.jp/product/catalog/sgs-j.pdf)、[Zimmer GEP2010](https://www.zimmer-group.com/fileadmin/pim/MER/GD/PG/MER_GD_PG_GEP2010IL-00-A__SEN__APD__V1.pdf)、[Schmalz FMG](https://pimmedia.schmalz.com/MAM_Library/Dokumente/Datenblatt_Produktfamilie/0_/062/06292/Datasheet_Matrix%20Area%20Grippers%20FMG_en-EN.pdf)
- [SMC MHZ2](https://ca01.smcworld.com/catalog/en/rotary_airchuck/MHZ_2-E/7-6-3-p0469-0549-MHZ_en/data/7-6-3-p0469-0549-MHZ_en.pdf)、[SMC RMHZ2・RMHF2](https://ca01.smcworld.com/catalog/New-products/mpv/S160-7-RMH/data/S160-7-RMH.pdf)、[CKD の空圧シリンダ総合カタログ 5](https://www.ckd.co.jp/kiki/en/digitalcatalog/rj_006aa/) の LSH-A-HP1・RLSH-UR・RHLF-UR の外形図
