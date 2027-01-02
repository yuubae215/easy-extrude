# Algorithms — いま実際に使っている計算と、その置き場所

**この文書は「何をどう計算しているか」の索引である。**「なぜその設計か」は ADR、
「どこに置いてよいか」の規則は `CLAUDE.md` §AI 向けガード (ADR-176 — 重さだけ) にあり、
**ここには複製しない** (§1.1)。ここが答えるのは 1 つだけ:

> ある量は**どの式で**、**どのファイルで**、**どちらのレイヤで**計算されているか。

起票の経緯: 当事者の「設計書か何かに使用してるロジックは書くようにして」。
散文は腐るので、各行は**実在するファイル**を名指しし、検査が在るものは検査も名指しする
(名指しの無い記述は次に読む人が確かめられない — ADR-115)。

---

## 1. 置き場所の一覧 (レイヤ表)

| 計算 | 式・手法 | 置き場所 | レイヤ |
|---|---|---|---|
| 順運動学 (URDF) | 関節ごとの四元数回転 + 並進の累積 | `src/robotics/Kinematics.js: forwardKinematics` | front |
| 順運動学 (DH) | `T_i = Rz(θ)·Tz(d)·Tx(a)·Rx(α)` の累積積 | `core/…/engine/ur_kinematics.py: forward_kinematics_chain` / `src/robotics/urKinematics.js` | 両方 (導出) |
| 逆運動学 (UR) | 閉形式・最大 8 解 (Hawkins 2013) | `core/…/engine/ur_kinematics.py: inverse_kinematics` / `src/robotics/urKinematics.js` | 両方 (導出) |
| 候補 frame ⇄ フランジ gauge | 宣言された 2 つの規約 | `core/…/engine/pose_codec.py` + `ur_solver.py` / `src/robotics/graspPoseGauge.js` | 両方 (導出) |
| 候補生成 | 表面サンプル × 傾き × ロールの離散列挙。把持仕様では許容傾きで刻みを絞り、閉じ軸でロールを 2 通りに、TCP を深さぶん進める (ADR-152 D5) | `core/…/engine/candidates.py` (`generate_candidates` / `generate_spec_candidates`) | core のみ |
| 閉じ軸 → ロール | 閉じ軸を進入に直交な面へ射影し `_basis_from_z` と同じ gauge で `atan2` | `core/…/engine/pose_codec.py: roll_aligning_x` | core のみ |
| 手の干渉 (形) | 筐体 + 開いた爪 / カップを flange 座標の OBB に置き、進入線分上 6 点で障害物と分離軸判定 (15 軸) (ADR-152 D5) | `core/…/engine/feasibility.py: NaiveHandCollisionChecker` / `types.py: obb_overlap` | core のみ |
| 面の世界向きの語 | 局所面の法線を物体の四元数で回し、最も近い世界軸 (ROS: 前/後/左/右/上/下)、30° 超は `tilted` (ADR-152 D2) | `src/domain/graspFeature.js: faceWorldWord` | front (公知の閉形式・表示) |
| 見えるか (検査 `camera_sees`) | ワークの箱の 8 隅をカメラの光学座標へ回し、`\|x/z\| ≤ tan(半角)` の矩形視野・ピンホール写像の外接の短い辺 (px)・視線方向の深さの範囲を比べる (ADR-197 D3)。相手が見る場所なら、その矩形の 4 隅・法線とカメラの向きの内積・像の上の短い辺で同じことを問う。ずれの余裕 `margin` は、見る場所は面の中で四方へ広げ、部品全体は床の上で前後左右へずらした隅を問う (ADR-208) | `src/context/SensingPreconditions.js: judgeCameraSees` | front |
| 「yes」になる値の範囲 (試すバー) | 変数の範囲を約 1000 目盛り (1・2・5 × 10ⁿ 刻み) に分け、目盛りごとに「決定を 1 つ足した写し」でカメラと手の検査を判定し、続けて全部 yes の区間をつなぐ (ADR-209 D4) | `src/context/TrialRange.js: yesRanges` | front |
| 測定で選ぶもの | 画面の距離で、頂点 → エッジ → 指した面 → 床の順に最初に届いたもの。エッジの上の点は、画面の比を奥行き (1/w) で割り戻す。隠れているかは、カメラからその点へ光線を 1 本飛ばして手前に物があるかで見る (ADR-213 D5) | `src/controller/snap/MeasurePicking.js: pickForMeasure` | front |
| STEP の上の軸 | ファイルの Y が上なら、(x, y, z) を (x, −z, y) へ回す。x 軸まわりの 90° 回転 (行列式 1) なので、左右は入れ替わらない (ADR-217 D3) | `src/domain/stepImport.js: turnedUp` | front |
| 取り込んだ形の面・エッジ・円 | 添字でつながる三角形を 1 つの面に束ね (union-find)、1 枚の三角形だけが持つ辺を輪郭とし、0.1 µm 以内で重なる点を同じ点として隣の面を知る。輪郭は、隣の面が替わる所と 35° を超えて曲がる所で切る。3 点の外接円から全部の点が 2 µm 以内なら円 (ひと回り) か弧。頂点が円に乗る多角柱は、辺ごとに隣の面が替わるので円にしない (ADR-220) | `src/domain/meshElements.js: meshElements` | front |
| 面の間隔 (測定) | 2 面の法線の間の向きへ、面の中心の差を射影する。平行の判定は `atan2(\|a×b\|, a·b) ≤ 0.1°` (acos は小さい角を見分けられない)。線を引く所は、2 つの四角を同じ平面へ写して切り取った重なり (Sutherland–Hodgman) の真ん中 (ADR-213 D3) | `src/domain/measurement.js: faceGap` | front |
| まとめて試すときの緑の範囲 | ほかの値を止めたまま、目盛りの 24 か所と今の値で全部の問いを (計算だけの問いから順に、最初の no で打ち切って) 問い、yes と no の境目を目盛りの細かさまで二分探索で詰める。答えは、その問いが読む値の組で使い回す (ADR-215 D6) | `src/context/ManyTrial.js: rangeOf, questionsOf` | front (worker) |
| 変える数のいちばん少ない案 | 1 つだけなら緑の範囲のいちばん近い端。2 つ以上は、変える数の少ない順、その中で動かす量 (範囲に対する割合の和) の小さい順に、値ごと 9 か所と、その値だけで決まる問いの yes の始まりと終わり (二分探索。ADR-262 D5) の組を試し、最初に全部 yes になった組の各値を今の値へ二分探索で戻す。無ければ、最初の no が数の要求だった組を譲り幅の小さい順に見直し、ほかが全部 yes の最初の組を言う。固定した値は動かす候補から外す。計算の時間で 1 分で打ち切る (ADR-215 D5、ADR-227 D4・D5、ADR-262 D5) | `src/context/TrialProposal.js: proposalFrom` | front (worker) |
| 面になぞった四角 | 押した所に最も近い面を始めに決め、指の視線とその面の平面の交点を部品の座標へ戻し、mm に丸めて面の端で止める。2 点の間が四角 (ADR-210 D3)。視点は面の法線から 10° 傾けて、辺が画面の縦横に沿う向き | `src/domain/lookPlace.js: rectOnFace`, `src/view/CameraMath.js: facePose` | front |
| 掴めるか (検査 `hand_fits`) | どれか 1 辺がストロークに入る / 指の長さ ≥ 掴む深さ / いちばん広い面の短い辺 ≥ カップの直径。候補ごとの門 (core) とは別の問い (ADR-197 D3) | `src/context/SensingPreconditions.js: judgeHandFits` | front |
| 掴む姿勢が在るか (検査 `can_grip`) | 開きに入る辺ごとに、その軸のまわりを 15° ごとに傾けた掴み方を部品の座標で並べ、指先が `gripDepth` 入ったフランジ姿勢の閉形式 IK を解き、アーム・手・持った部品の外接箱どうしの当たりを問う。`preGraspDistance` があれば 20 mm 刻みで真っすぐ抜く。カップは面に垂直で 8 向き (ADR-214 D1) | `src/robotics/gripSurvey.js` / `src/context/GripPreconditions.js` | front |
| 持ち替えずに置けるか (検査 `can_place`) | `can_grip` で残った掴み方だけを、`putPlace` を持つ座標系に立てた部品で同じように問う。`turns` の向きを順に試し、最初に残った所で止める (ADR-214 D2, D3) | `src/context/GripPreconditions.js` / `src/domain/putPlace.js` | front |
| 当てずに運べるか (検査 `can_carry`) | 1 サイクルの動きと同じ探索。始まりは撮る検査で撮れた関節角の全部 (無ければ運ぶ移動だけ)。姿勢の間を MOVJ (3° 刻み) で結び、腕の形 (肩・肘・手首の 3 つの符号、`urKinematics.js: armFormOf`) が刻みのどこでも変わらず、`maxTurn` があれば最大の関節の回転もその中に収まる組だけを、検査が見せる姿勢から先に、回転の小さい順に当たりを問う。持った部品も、腕や手と同じ余裕 (`clearance`) を物から取る (ADR-222, ADR-223, ADR-224) | `src/context/CarryPreconditions.js` / `src/robotics/cyclePath.js: planCycle` | front |
| 動かした値を残す案 | 動かした値を止め、ほかの 1 つなら緑の範囲のいちばん近い端、2 つなら値ごと 5 か所の組を、動かす量の小さい順に試す。無ければ、動かした値も含めて「変える数のいちばん少ない案」を探す。答えの 1 つでも no と分かっている組は、アームに問わない (ADR-227 D2) | `src/context/TrialProposal.js: proposalFrom, fewest` | front (worker) |
| 通る案を複数 | 始まりは「変える数のいちばん少ない案」。速い方: 値を 1 つずつ、yes の範囲の両端と真ん中で問い、0.02 s より多く縮む所へ動かす。無くても 0.02 s しか延びない変更は戻す。余裕のある方: いちばんきつい値を範囲の真ん中へ (片側だけが no なら、目盛り幅の 10 % 離す)。広がらなければ、動かせる値を 1 つずつ真ん中へ寄せ、測り直す。5 回まで。余裕は、今の値から外へ目盛り幅の 1/24 ずつ進み、最初の no との境を二分探索で詰めて測る。それまでの最小より遠くは問わず、前の案でいちばんきつかった値から測る。2 つの方向は別のワーカーで探す。運べる (`can_carry`) と分かった組では「掴める」「置ける」を問わない (`ManyTrial.refusals`) (ADR-273 D1 D2 D5) | `src/context/PlanSearch.js: plansFrom` | front (worker) |
| 1 サイクルの時間 | `can_carry` が見つけた道の動きごとに、台形の速さ (加速・一定・減速) で足す。姿勢の間はいちばん回る関節、出入りは手先の直線。掴む時間は指の移動と、要る力に届くまでの 1 次遅れ (95 % まで)、離す時間は 95 % が抜けるまで (ADR-228 D1 D3) | `src/context/CycleLoad.js: cycleTimeOf` / `src/robotics/cycleTiming.js` | front (worker) |
| 関節が手先についてくるか (検査 `joints_keep_up`) | まっすぐな出入りは、幾何ヤコビアンを解いた 1 mm あたりの回転 q′ = J⁻¹·[d; 0] と、その前後 0.05 mm の差 q″ から、速さ q′·v と加速度 q″·v² + q′·a を 4 mm ごとと加減速の境目で出す (検査の刻みの間は 3 次エルミート)。姿勢の間は、いちばん回る関節に対する割合。限界と比べて一番きつい所を言い、sin から見て伸びきり・手首のそろいまで 20° を切ればそう言う (ADR-255 D2) | `src/robotics/jointLoad.js: jointMoments` / `mostOfEach` / `src/context/JointsKeepUp.js` | front (worker) |
| いちばん惜しい掴み方 (見せるだけ) | 掴み方 × 逆運動学の解ごとに、まわりのすき間を一様に減らして掴めるようになる量を二分 (0.05 mm、上限 30 mm)。最小から 1 mm 以内を同着とし、肘が上 → 傾きが小さい → 第 4 関節が土台側の順 (ADR-255 D8) | `src/robotics/gripSurvey.js: nearestTouch` | src のみ |
| 腕が自分に当たるか | 間に関節が 2 つ以上ある、腕・手・持った部品の全部の組。円柱どうしは軸の線分の最短距離で先に決め (Ericson)、残りだけ 16 角柱の分離軸。箱は `touches` と同じ。余裕 0 mm。隣でなくても、間の 2 関節を 30° ごとに回していつも重なる組は、腕を読むときに外す (ADR-260) | `src/robotics/armBody.js: selfHit` / `partsMeet` / `alwaysMeeting` | front (worker) |
| 腕が動けないわけ | 閉じた形の逆運動学を、関節の範囲で落とす前に見る。解が無ければ、肩から手首までの長さとリンク 2 本の和・差との差 (いちばん小さい枝) が足りない長さ。在って範囲の外なら関節の番号。まっすぐな道で、範囲を外しても隣 (どの関節も 0.6 rad 以内) に解が無ければ特異点。止まる所は 20 mm の刻みを 5 回二分 (ADR-255 D6) | `src/robotics/cannotMove.js: whyNoPose` / `stopBetween` / `nearestStuck` | front (worker) |
| 見えている姿勢の、いちばん近いすき間 | 答えが見せている関節角から、腕・手・持った部品を箱と円柱にして置き、まわりの箱との最短距離を全部の組で測る (`Shape.contactShape`)。離す距離以下なら no。名前の組ごとに 1 つにまとめ、近い順に言う (ADR-259) | `src/context/PoseEvidence.js: poseQuestion` / `packages/proof-rapier/index.js` | front (worker、Rapier の WASM) |
| 2 つの物のすき間 (検査 `gap_between`) | それぞれを箱に分け (トレーは底と 4 つの壁)、全部の組の最短距離 (`Shape.contactShape`) のいちばん小さいもの。単精度の誤差で境目がずれないよう 0.01 mm に丸め、求めた数以上なら yes (ADR-262) | `src/context/AddedChecks.js: judgeAdded` / `packages/proof-rapier/index.js: gapBetween` | front (page と worker、Rapier の WASM) |
| 掴んで滑らないための力 (検査 `stays_held`) | 限界曲面の楕円体近似 (Howe と Cutkosky、1996) を力について解く。指 1 本に半分ずつの力とねじり、傾けようとする分は指の間の偶力。荷重は、部品の質量・重心・慣性を持つ 8 点で、動きごとに 24 か所 (ADR-228 D2)。滑るなら、時間の順で最初に超える所と、それが重さだけでも超えるか、境の摩擦係数を言う (D6) | `src/robotics/gripLoad.js: gripNeeded` / `slipOn` / `leastFriction` | front (worker) |
| 箱の部品の見渡しと、ばらの山 | 整列は描いた部品から `gap` ごとの格子。ばらは決まった擬似乱数 (mulberry32) で 1 個ずつ: 1 段は重ならない所、山は、下の高さを 7 × 7 点で感じ、中心がいちばん低い面に寝かせる (傾き 2 つの入れ子の三分探索)、食い込めば少し上げ、2 か所の低い方。1 個ごとに、ほかを障害物にして `can_carry`・`stays_held`・時間を問う (ADR-229 D2 D3)。空にするときは、上に載るものが無い部品を高い順に問い直す (D6) | `src/robotics/partPile.js: pileOf` / `liesOn` / `src/context/LyingPlaces.js: lyingPlaces` / `src/context/SupplySurvey.js: surveySupply` / `nextFromTop` | front (worker) |
| ずらして 200 回取る | 手のずれ (各軸の位置と回転) と摩擦を正規乱数 (mulberry32 と Box–Muller) で引き、開いた手を直線で下ろして部品とまわりの箱に触れるかを問い、ずれた位置と減った接触の広さで `loadsOnTheWay` → `slipOn`。斜めに残る角度は `min(傾き, atan μ − atan(触れる長さ ÷ 幅))` (ADR-230 D2 D3) | `src/robotics/pickSpread.js: pickAgain` / `staysCrooked` / `src/robotics/lots.js` | front (worker) |
| 物をフレームから置く | `世界の姿勢 = 親の姿勢 ∘ 局所の姿勢` を、世界に立つ親までたどる。画面では、フレームの姿勢が前のコマと違えば物を置き直し、同じで物だけ違えば `局所 = 親⁻¹ ∘ 世界` を測り直す (ADR-231 D2 D3) | `src/domain/placedOnFrame.js: solidsInWorld` / `keptTogether` / `measuredFrom` | front |
| 取れないわけと、効く変更 | 掴み方の全部を `judgeHolds` に問い、止まったわけごとに数える。ほかの部品を消すと取れる掴み方が在れば、母数をそれだけにする。どければ足りる部品は 1 個ずつ消して問う。値は範囲の 9 か所を今の値に近い順に問い、最初の「取れる」から今の値へ 1 目盛りまで二分して戻す。姿勢を変えない値 (速さ、力) は、掴み方が無い部品では問わない (ADR-232 D1 D2) | `src/context/WhyNot.js: whyNot` / `whatWouldDo` | front |
| 部品ごとに、カメラに写るか | 検査の姿勢 (8 つの向き) のうち、いちばん多くの部品が入る 1 枚。入らない部品は、同じ高さで真上へ動かした 8 つの向きで問う。隠れる割合: カメラを向く面を 8 × 8 点に分け、点ごとに (面積 × 傾き ÷ 距離²) を重みにし、目からの線分が箱を横切るかを見る (ADR-233 D1 D3) | `src/context/PartsInPicture.js: picturesOf` / `shareSeen` | front (worker) |
| 吸着の手で離れないための力 (検査 `stays_held`) | 半径 r の輪。要る力 = p + max(√(f² + (τ/r)²)/μ, 2M/r)。後の項は、輪の線圧が 1 点で 0 になる所 M = N·r/2。荷重の 8 点と 24 か所は 2 本指と同じ (ADR-234 D1 D2)。止まった部品の採点 `suction_hold` (§3.4) とは別で、こちらは腕の加速を持つ | `src/robotics/gripLoad.js: loadsOnTheWay` / `gripNeeded` / `slipOn` | front |
| 傾いた床に留まるか | 滑り: 支えの無い向きの傾き ÷ (1 + 支えに押す分) > μ。倒れ: 重心から重力の向きの線 (傾きは μ まで) が底の角の凸包から出る。境の角度は二分法。支えは、留まる物が増えなくなるまで問い直す (ADR-235 D1 D2) | `src/robotics/restsOn.js: restsOn` | front (worker) |
| 押された部品の動き | 手を 1 mm ずつ進め、触れた箱の対ごとに、いちばん浅い分離軸 n と共有する面の真ん中を出す。横の分 ≤ μ(下向きの分 + μ′) なら乗る。でなければ n の向きに k = δ/(1 + m²/c²)、回転 k·m/c²。次の部品へは同じ式で伝え、壁で止める (ADR-236 D1 D2 D6) | `src/robotics/pushAside.js: pushAside` / `contactOf` | front (worker) |
| 手首カメラで見えるか (検査 `camera_sees` + `lookDistance`) | 見る面に正対した姿勢を視線まわり 8 向きで作り、写る (`judgeCameraSees`)、視線の角錐に手が入らない (分離軸定理)、IK の解が在る、当たらない、を順に問う (ADR-214 D4) | `src/context/WristCamera.js` / `src/robotics/convexMeet.js` | front |
| サイクルの図の道 | 検査が見つけたサイクルの関節角ごとに、順運動学で指先の位置を求める。姿勢の間の移動は 24 等分して曲がりを見せ、まっすぐな出入りは検査の刻みのまま。秒数は ADR-228 の区間ごとの時間を 6 つにまとめる (ADR-226 段 3) | `src/robotics/cyclePath.js: tipWay`, `src/context/KpiPicture.js` | front |
| KPI の図の数字 (写る幅・1 mm の画素数) | 部品の角をカメラ座標へ写し、いちばん近い奥行き d での幅 2·d·tan(半画角)、画素数は画像の横画素 ÷ その幅。手首カメラの位置は検査が試した向きのもの。式の値と 2% を超えて違えば両方を言う (ADR-226 D2) | `src/context/KpiPicture.js: kpiPictureOf` | front |
| 1 サイクルの動き (再生) | 傾きの小さい掴み方から、取る所と置く所の IK の解と、真っすぐ出入りする 20 mm 刻みの線を並べ、関節の最大の回転の和が小さい順に、間を MOVJ (3° 刻み) で当たりを問い、最初に全部通ったものを選ぶ。関節は限界の中で 1 回転ずらして近い方を取る。無ければいちばん先まで進んだもの (ADR-221 D2)。腕の形は待機姿勢との行き来を除いて変えない (ADR-224)。時間は回転量と線の刻み数で配分し、要求の cycle time に合わせる | `src/robotics/cyclePath.js: planCycle`, `src/view/CycleMotionMath.js: cycleTimeline` | front (worker) |
| 届くか (検査 `robot_reach`、名前で指す形) | ワークを囲む球に Fibonacci 格子で均等に置いた 100 方向 × ロール 8 で UR の閉形式 IK を解き、解の在る方向の割合。手先は「中心からその方向へ出る点」。`preGraspDistance` があれば 20 mm 刻みの MOVL を、関節の飛び ≤ 0.6 rad で辿れるか (ADR-197 D8) | `src/robotics/approachSurvey.js: surveyApproaches` / `src/context/ArmPreconditions.js` | front |
| 当たらないか (検査 `collision_free`、名前で指す形) | 骨組みの円柱と障害物の箱を、カプセルの距離と、円柱の幅で測る分離軸 (最後は最近点を往復して得た向き) の**両方**が離れていると言えなければ当たり。手先の回転は最後の関節だけなので、腕は 1 度・手は 8 通り。MOVJ は待機姿勢から関節空間の直線を 3° 刻み (ADR-197 D8) | `src/robotics/armBody.js: touches` / 同上 | front (腕に太さが在る。core は線分 — ADR-145) |
| 宣言の確認の絵 | 面領域の角・深さ面・爪の断面・手のプレビューを局所 → 世界へ置く (判定しない) | `src/view/GraspDeclarationMath.js` | front (公知の閉形式・表示) |
| 3D の名札の置き場所 | 選んだ名札を先に、残りを作った順に、自分の点の右上 → 右下 → 左上 → 左下 → その上下の段 (5 段まで) と試し、ほかの名札・gizmo・PERSP と 2 px 以上離れる最初の所に置く。戻るときだけ 6 px 求める | `src/view/LabelPlaces.js: placeNames` | front |
| リーチ判定 | 球殻 `[reach_min, reach_max]` の距離比較 | `core/…/engine/feasibility.py: within_reach` | core のみ |
| 干渉 (進入経路) | 線分 vs 障害物の表面距離 | `core/…/engine/feasibility.py: NaivePathCollisionChecker` | core のみ |
| 干渉 (腕リンク + ツール) | FK チェーンの各リンクを線分近似 + フランジ→TCP のツール区間 (ADR-150) | `core/…/engine/feasibility.py: NaiveArmSweepCollisionChecker` | core のみ |
| 干渉の動作相 | 6 相の列 (transit / approach / close / lift / transport / place)。相ごとに動く部位を宣言表 `PHASE_COVERAGE` が持ち、棄却は最初に当たった相へ帰属 (ADR-157) — §3.2c | `core/…/engine/phases.py` | core のみ |
| 再生のフレーム (導出) | 判定した標本の間を、TCP は相の直線上で線形、腕は関節空間で線形 (どの関節も `|Δq| ≤ π/2` のときだけ — 超えたら直前の標本を保持)。時間 → (相, s) は相ごとの区間の連結 (ADR-158 R2) — §3.2c | `src/view/GraspReplayMath.js: replayFrame` | front (表示 — core は補間しないので第二の源ではない) |
| 爪を閉じる掃引 | 開いた位置から閉じた位置までの爪の並進を 1 つの箱で (厳密、離散化なし) | `core/…/engine/phases.py: _finger_sweep` | core のみ |
| 引き上げ | 閉じた手 + 携行物 (対象 box を相対 1e-6 縮めた OBB) を宣言した方向・距離の線分上 t ∈ (0, 1] の 6 点に置いて分離軸判定 | `core/…/engine/phases.py: phase_hits(LIFT)` | core のみ |
| 可視性 | カメラ→把持点の線分遮蔽 + 視野円錐 | `core/…/engine/feasibility.py: sightline_occlusion_miss` | core のみ |
| カメラの視線 (ワイヤ) | カメラ実体の世界回転で optical `+Z` を回す (ROS optical frame: +Z 視線・+Y 画像の下)。保存せず毎回導出 (ADR-164 D3) | `src/domain/visionCamera.js: wireCameraOf` | front (公知の閉形式・宣言の写像) |
| 視点の写し | THREE のカメラ基底 (−Z 視線・+Y 上) を x まわり半回転して optical 基底へ、基底 → 四元数は Shepperd 法 (ADR-164 D3) | `src/domain/visionCamera.js: cameraPoseFromViewport` / `quaternionFromBasis` | front (公知の閉形式) |
| 視錐台 (描画) | 四角錐 — 側面が ±水平半角・±垂直半角。判定される四角錐と同じ形 (ADR-171。一致は `fixtures/cross-language/camera-rectangular-view.json`) | `src/domain/visionCamera.js: frustumCorners` | front (表示 — 導出) |
| 矩形の視野 (判定) | 前 f = 視軸、上 u = imageUp − (imageUp·f)f、右 r = f × u。視線 d について `d·f > 0 ∧ \|d·r\| ≤ (d·f)·tan(水平) ∧ \|d·u\| ≤ (d·f)·tan(垂直)`。円錐 (`fovHalfAngle`) との同時宣言は拒否 (ADR-171) | `core/easy_extrude_core/engine/feasibility.py: inside_rectangular_view` | core (源) |
| 把持性 (平行ジョー) | 閉じ軸への射影幅 vs 開口。閉じ軸を宣言した仕様では対象 box の閉じ方向の厚み `2·Σ hᵢ·|aᵢ·x|` (ADR-152) | `core/…/engine/feasibility.py: NaiveParallelJawGraspChecker` | core のみ |
| 深さのゲート | `depth − (toolLength − palm_z) > 0` なら把持性で棄却 (パームが面の下へ潜る) | `core/…/engine/feasibility.py: palm_depth_miss` | core のみ |
| 把持性 (吸引) | カップ footprint 内の法線の揃い | `core/…/engine/feasibility.py: NaiveSuctionGraspChecker` | core のみ |
| スコア | 正規化 objective の加重和 | `core/…/engine/scoring.py` + `objectives.py` | core |
| 吸着の保持 (`suction_hold`) | めくれ・すべりの静力学で利用率 u、物理の両端 (u = 1 → 0 点, u_best → 1 点) で正規化 (ADR-156) — §3.4 | `core/…/engine/objectives.py: suction_utilisation / suction_hold_score` | **core のみ (アイデア — ADR-156 D7)** |
| 重心の世界座標 | 物体座標の宣言点を物体の姿勢で回して位置を足す。`assumedHomogeneous` は箱の中心 (ADR-121) | `src/domain/targetMass.js: centerOfMassWorld` | front (公知の閉形式・宣言の写像) |
| 推薦 (propose) | embedding 類似度 | `core/recommendation/` | core (重い + propose-only のレーン — ADR-077) |
| 判定基準の満たされ具合 J・関心・差し出すもの | J = Σ_u Σ_c 比重share × 平均_e(重み × clip(余裕/scale, −1, 1))、期待値は可行の境界。関心 = 人 u の大項目 c を probe だけ緩めた線での J'(x\*') − J'(x\*) を最大で正規化 (シャドウプライスの有限差分)、差し出すもの = 提案後の線で解き直した案との余裕の減り (ADR-165 §PR4 の俯瞰 4) | `core/…/criteria/assessment.py` (係数は `catalog.py`、案は `cells.py` の `CellSource` — naive 既定は名目セル表) | **core のみ (アイデア — ADR-165 D6)** |
| 比重の近さ (似た案件 — ADR-257) | 比重を合計 100 に揃え、½ Σ_c \|a_c − b_c\| (総変動距離)。10 点までを似ているとし、型の言葉はいちばん近い型から | `src/context/AlikeOutcomes.js` | front (軽い) |
| 期待値と実態の差の顔 (☺ ○ ☹ ?) | `op` の向きの余裕の符号、余裕 < 期待値の 10 % で ○、実態の幅が期待値をまたげば ? (重みを読まない) | `src/view/CriteriaGapMath.js: gapOf` | front (公知の閉形式・表示 — `CriteriaIndicatorCensus.test.js` が重みを読まないことを問う) |
| 2 つの物の関係の state (接触・面) | 相手の座標系で subject の 8 頂点の区間を取り、相手の箱 (容器は `shellParts` の床と壁) ごとに軸 a の符号付き分離 `d_a = max(s_a.min − (c_a+h_a), (c_a−h_a) − s_a.max)`。`max_a d_a ∈ [−ε, ε]` で接触、`< −ε` でめり込み、`> ε` で離れている (ε = `CONTACT_TOLERANCE_MM` = 1 mm)。面 = `|d_a| ≤ ε` の軸に subject の側の符号。回転した subject は区間で外接するので縁では接触寄り (ADR-168 D4) | `src/domain/arrangementGeometry.js: observeContact` | front (公知の閉形式 — 判定ではなく宣言の照合。どれだけ外れたかの連続量は作らない — 軸 1) |
| 2 つの物の関係の接触面 (S1b の絵) | `observeContact` と同じ分離の読み (`partReadings`) で接触した箱・軸を取り、面の平面 `c_a ± h_a` 上に、残り 2 軸の区間の重なり `[max(s.min, c−h), min(s.max, c+h)]` の矩形を置いて相手の姿勢で世界へ戻す (ADR-168 S1b) | `src/domain/arrangementGeometry.js: contactPatches` | front (公知の閉形式・表示) |
| 面合わせスナップ (ADR-185) | `observeContact` と同じ分離の読み (`partReadings`) を相手の外側の箱に対してとり、相手の横の軸 a ∈ {x, y} ごとに: 2 つの箱の軸が 1° 以内で平行・他の 2 軸の `d < −ε`・subject の中心が面の外・`|d_a| ≤ capture`・区間開始 (`from`) より `d_a` が小さい (近づいた) なら候補。補正 = 相手の軸 a の世界方向 × (側が + なら `−d_a`、− なら `+d_a`)。最小の `|d_a|` (差が ε = 1mm 以内なら同じ平面とみなし、面の上で重なる面積 = 他の 2 軸の重なりの積 の大きい方、それも同じなら相手 id 順) で 1 つ。capture = min(12px × 奥行きでの 1px の mm, 50mm) (原則 #27。奥行きは要求した位置で測る — 寄った後の位置で測ると境目で外れる)。箱の中心は角から取る (`middleOfBody` — 面を引き出した箱の `_position` は中心ではない) | `src/domain/arrangementGeometry.js: faceSnapDelta / faceSnapCapture` | front (公知の閉形式 — 補正は要求に足すだけ。床とスタックはその後に効く) |
| 2 つの物の関係の state (向き) | 上下 = 世界 z の区間の差 (> 1 mm の不感帯)、前後左右 = 中心の差を宣言された見る人の座標系 (+X 前・+Y 左 — REP-103) へ回した x / y の符号 (ADR-168 D1/D2) | `src/domain/arrangementGeometry.js: observeVertical / observeRelative` | front (公知の閉形式) |

**両方 (導出)** の行だけが `src/` に写しを持つ。その 3 行は ADR-146 D3 の条件
(共有フィクスチャの準拠テスト) を満たしており、登録簿は
`src/robotics/CrossLanguageDerivation.test.js` の `CROSS_LANGUAGE_DERIVATIONS`。
スコアと推薦が `src/` に無いのは、判定エンジンの中で使っているから。置き場所は重さだけで決め、
重いと実測でわかったものだけを `core/` へ移す (ADR-176)。新しい計算は `src/` で試してよく、
両側に要るなら上の導出の条件を満たす。

---

## 2. 運動学

### 2.1 DH 規約 (standard / distal)

    T_i = Rz(θ_i) · Tz(d_i) · Tx(a_i) · Rx(α_i)

α = `[π/2, 0, 0, π/2, −π/2, 0]` は**構造**であって設定ではない (これが「UR である」
ことの定義)。機種差は 6 つの長さ `d1, a2, a3, d4, d5, d6` だけに閉じる。
UR5e: `d1=0.1625, a2=−0.425, a3=−0.3922, d4=0.1333, d5=0.0997, d6=0.0996`。

**この 6 数は手書きされていない** — `kinematicsDeclarationFromUrdf` が
`public/robot/skeleton_arm.urdf` から導出する。画面に出る腕と探索が解く腕が同じ 1 台で
あることの根拠 (ADR-141)。

### 2.2 FK チェーン (ADR-145 D1)

`forward_kinematics_chain` は累積積の**各段**を返す (7 要素: ベース原点 + 6 関節原点)。
`forward_kinematics` はその最終要素を返す薄いラッパ — 途中段と最終段が別々にずれる
余地を作らないため。

隣り合う原点を結んだ線分が**腕リンクの近似**で、干渉判定 (§3.2) の入力になる。
標準 DH の frame は「リンクの終わり」に在るので、この原点は物理的な関節中心とは
`a_i`/`d_i` ぶんずれる — 線分近似である以上これは誤差の一部であり、**正確な腕の体積が
要るならリンクのメッシュを持つしかない**。

### 2.3 逆運動学 (閉形式・最大 8 解, ADR-127)

軸 2/3/4 が平行という構造から位置 3 自由度と姿勢 3 自由度が代数的に分離でき、
**肩の左右 × 肘の上下 × 手首の反転 = 2³ = 8 解**が得られる。手順:

1. **θ1** — 関節 5 の原点を base の XY へ落とし、肩オフセット `d4` から 2 通り。
2. **θ5** — `cos θ5 = (px·s1 − py·c1 − d4)/d6` から 2 通り (手首の反転)。
3. **θ6** — `T56` の向きから。`|sin θ5| < 1e-7` の**手首特異点では定まらないので 0 を
   宣言的に選ぶ** (「たまたま 0」ではなく「選んだ 0」)。
4. **θ3** — 平面 2 リンク問題へ落として余弦定理から 2 通り (肘の上下)。
   **平面は frame1 の x–y** (α1 = π/2 が z1 を関節 2 の軸に向ける)。x–z で解くと
   肘の角がわずかにずれ、しかも「それらしい」値が出るので値を眺めても気づけない。
5. **θ2** — 肩から手首への向き − 肘が作るオフセット角。
6. **θ4** — 残りの回転を `T34` から読む。

**数値反復が無いので「収束失敗」という状態が存在しない。** 届かない姿勢は
**空**を返し、空は「解が無い」であって「解けなかった」ではない。

検証の形 (原則 #28): 多対一なので `IK(FK(q)) == q` は**求めない**。求めてよい同一性は
商の上の fixpoint、すなわち **`FK(IK(T)) == T` が全解について成り立つこと**。

### 2.4 代表解 (ADR-127 D5)

8 解のうちワイヤに載るのは**決定的に選んだ 1 つ**。基準は**関節総移動量が最小**
(= 原点姿勢に最も近い解)、同点は `inverse_kinematics` の決定的な順序が破る。
順序ではなく量で選ぶのは、入力が少し変わったときに代表解が飛ばないようにするため。

**クライアントも同じ規則を使わなければならない** — 違う代表を選ぶと、画面の腕と
探索が解いた腕が*どちらも正しい解*でありながら別物になる。

### 2.4b 代表解が干渉したら、干渉しない次点 (ADR-145 Option B — 2026-11-10)

代表解は**干渉を知らずに**選ばれる。代表解が (評価するどれかの相で) 当たったら、同じ優先順
(関節総移動量の昇順、`ranked_solutions`) で次点を順に問い、**最初に当たらない解**をその候補の
関節解にする = 干渉しない解の中で総移動量が最小。全部当たれば候補は棄却され、帰属は代表解が
最初に当たった相のまま。

```
使う解 = min { Σ|q_i| : q ∈ IK(T) ∩ 関節限界 ∩ 干渉なし }      (空なら棄却)
```

- 代表解が通る候補では代表解のまま (この探索の前と同じ答え)。払うのは代表解が当たった候補だけで、
  幅は高々 7 解。
- ワイヤの `reachSolution.joints` に載るのは**選ばれた解**。クライアントが自分で解くのは
  `reachSolution` が `undeclared` のとき (core/ が腕を解いていない = 次点探しも無い) だけなので、
  上の「同じ規則」は破れない。
- 置き場所: `core/` (エンジンの探索の中の選択。フロントに写すなら導出として)。
- 実測 (台座テンプレ): 干渉棄却 4 件は 4 件とも次点で通る (肩 −2.35 → −1.05 rad の枝)。

### 2.5 2 つの gauge と固定の取付け (ADR-147 → ADR-150 D5)

契約に載る候補 frame と IK が解くフランジ目標は**同じ向きではない**:

| | +Z 軸 | +X 軸 | 原点 | 宣言 |
|---|---|---|---|---|
| 候補 frame (ワイヤ) | **−approach** | 閉じ軸 (`basisFromZ(−a)` を roll) | TCP | `pose_codec.py` の FRAME_CONVENTION |
| フランジ目標 (IK 入力) | **+approach** | **候補 frame の +X そのもの** | TCP − L·a | `ur_solver.py` の `FLANGE_Z_IS_APPROACH` |

すなわち**フランジ = 候補 frame を自身の x 軸まわりに 180° 回し、approach の逆向きに
ツール長 L だけ戻したもの** — ツールがフランジに剛体で付いている、という事実の式:

$$x_f = x_c,\qquad z_f = a = -z_c,\qquad y_f = z_f \times x_f = -y_c,\qquad p_f = p_{tcp} - L\,a .$$

L は `robot.toolLength` (未宣言 = 0 = ADR-150 以前の「フランジ = TCP」)。フロントは L を
**そのロボットの tcp の取付け** `tool0 → tcp` の +Z 長から導出する (ADR-151 — `axialToolLengthM`)。
取付けが +Z 方向でない (オフセット・回転つき) ときは上の式が成り立たないので、第一段では
探索を理由つきで止める。一般形 $p_f = T_{tcp}\,T_{mount}^{-1}$ は第二段 (DEF-045)。

シーンでの tcp の世界姿勢は、腕の関節の辺がシーンの木に無いので休止姿勢で合成する:

$$T_{tcp}^{world} = T_{base}^{world}\;\cdot\;T_{tool0}^{base}(q_{rest})\;\cdot\;T_{tcp}^{tool0}$$

中央の項は URDF の順運動学 (`deriveFlangeRestPose` → `FLANGE_REST_POSE`、導出であって保存しない)、
右の項が保存される唯一の辺 (取付け)。画面の印は同じ右の項を `wrist_3_link` の子として置くので、
プレビュー姿勢 $q$ でも $T_{base}\cdot T_{tool0}^{base}(q)\cdot T_{tcp}^{tool0}$ に構成上立つ。

ADR-147 はフランジの x を `basisFromZ(+a)` から**張り直して**おり、閉じ軸がフランジ座標で
$(-\cos 2r,\ \sin 2r)$ — roll の 2 倍で回っていた。当時「180° 回せばよい、ではない」と
焼いていたのはその張り直しの帰結だった。いまは**近道そのものが規約**で、
`CrossLanguageDerivation.test.js` が全フィクスチャで「固定の取付け」を問う。
θ6 だけが変わるが、代表解 (関節総移動量最小) は θ6 を含む和なので**代表の枝が変わる
候補がある** (ペデスタルテンプレートで 36 中 18)。

---

## 3. 判定 (ドメイン段階フィルタ)

    候補生成 → リーチ → IK → 把持性 → 可視性 → 干渉 → 加重和スコア → 上位N件

各段で**短絡**するので棄却段は排他 = ファネル恒等式
`生成 = Σ棄却 + 通過` が成り立つ。並びの根拠 (安い順) は `pipeline.py` の
docstring にコスト実測とともに書いてある。

> **並びの根拠は古い** (DEF-038)。ADR-081 の順序は naive IK の 5µs で測られており、
> 再測 (2026-09-21) では最も高い段は干渉ではなく**解析解 IK の 368µs** だった。
> 把持性・可視性を IK の前へ出す余地が在るが、並べ替えは棄却の帰属を変えるので別判断。

### 3.1 障害物の形 (ADR-133 D5)

`obstacles[]` は **kind 判別の union**:

| kind | 幾何 | 距離の式 |
|---|---|---|
| `sphere` | 中心 + 半径 | `distance_point_to_segment(c, a, b) − r` |
| `box` | 中心 + 半外寸 + 姿勢 (OBB) | 箱のローカル系へ戻して AABB 距離、線分方向は黄金分割探索 |

どちらも `surface_distance_to_segment(a, b)` という**1 つの問い**に答える
(原則 #17)。符号つきで、負なら線分は内部を通っている。干渉 (`<= probe_radius` か)・
遮蔽**深さ** (`−値`)・approach clearance (余裕量) はすべて**この同じ量**から導く。

**線分 vs OBB に閉形式を書かない理由**: 点と凸集合の距離は線分パラメータ `t` について
**凸**なので、黄金分割探索は単峰性に乗って大域最小へ収束する。手で書くと面・辺・頂点の
26 通りの分岐になり、**どれか 1 つを落としても「それらしい」値が出る**。
刻み幅を持つサンプリングでは刻みより細い接触を見落とす。

**外接球をやめた理由** (ADR-133 D5 / ADR-145): 球は「棄却側にしか外れない安全な丸め」
として選ばれたが、それは進入経路だけを見ていた頃の話。腕リンクが第二の消費者になった
瞬間、同じ保守性が破綻する — ペデスタル (300×300×120) の外接球は半径 220.5mm で、
**ロボット自身のベースが中心から 60mm** の位置に入る。箱なら据付面で接するだけ。

**空洞は 5 枚** (ADR-133 D2): `innerDimensions` を宣言した実体は床 1 + 壁 4 に展開する
(`src/domain/graspTargets.js: hollowBodyBoxes`)。1 つの箱にするとトレーの中身が
詰まっていることになり、**中へ入る候補がすべて干渉で棄却される**。壁厚は宣言せず
`(outer − inner)/2` から導出する (両方宣言すると食い違える)。上面は開いている。

### 3.2 腕リンクの干渉 (ADR-145)

代表解の FK チェーンから**関節に依存して動く 5 本**のリンク線分を作り、同じ障害物集合と
照合する。**ベース→関節 1 の 1 本は外す** — θ1 の回転軸そのもので原点が `(0,0,d1)` に
固定、つまりどの配置でも同じ場所に在るので候補を区別する力を持たない一方、据付台を
ほぼ常に「衝突」と答えてしまう。

**`JointSolution` を持たない候補では腕を見ない** (型で分岐、原則 #2)。素朴ソルバが返す
占位解は 1 個の数であって 6 関節の配置ではないので、腕のジオメトリを再構成できない。
返るのは**空タプル**で、空は「腕が触れていない」ではなく**「腕を見ていない」**。

### 3.2b 手の形 (ADR-152 D3/D5)

フランジ座標 (ADR-150 D5: `z = approach`, `x` = 候補 frame の x = 閉じ軸, `y = z × x`) で
手の部品を**軸平行箱**として持つ。円筒の筐体は外接箱 (保守側 — 偽の「当たる」は出うるが
偽の「取れる」は出さない)。

```
flange(TCP) = TCP − z·toolLength
body   : center (0, 0, L_b/2),              half (r, r, L_b/2)   (円筒) | size/2 (箱)
finger : center (±(w_open/2 + t/2), 0, L_b + L_f/2), half (t/2, w/2, L_f/2)
cup    : center (0, 0, L_b + h/2),           half (d/2, d/2, h/2)
```

爪は**開いた状態** (内面間 = `maxOpening`) に置く — 進入中の爪は開いている。プリグラスプ →
把持の線分上 `HAND_PATH_STEPS = 6` 点 (端点を含む) で各部品を置き、障害物と交差判定する
(球: OBB 上の最近点との距離 ≤ r、箱: 分離軸定理 — 面法線 6 + 辺の外積 9、平行な辺は飛ばす、
接触は当たり)。**離散化なので、刻みより薄い障害物は間をすり抜けうる。**

形と取付けは別の事実で、互いに導出しない。矛盾の検査だけを置く:

```
ジョー:  L_b ≤ toolLength ≤ L_b + L_f        吸引:  toolLength = L_b + h   (相対許容 1e-6)
```

外れていればフロントのゲートが理由を出して止め、`core/` も `DeclarationError` → 400
`invalid_declaration` で拒否する。

### 3.2c 動作相 (ADR-157 — 式の正本はここ)

干渉の段の中を、ピック動作の相で割る。相は分岐の無い列で、相ごとに**動く物体の集合**が違う:

| 相 | 動くもの | 判定 |
|---|---|---|
| transit / transport / place | (経路が決まっていない) | `unevaluated{notYetDecided}` (DEF-057) |
| approach | TCP の線分 · 腕 (把持姿勢の代表解だけ) · 開いた手 (6 点) | §3.1 / §3.2 / §3.2b そのもの |
| close | 平行ジョーの爪 (吸引は動く部品なし = 常に clear) | 掃引の箱 (下式) |
| lift | 閉じた手 (形が無ければ TCP の線分) · **携行物** | 宣言した方向 `d` へ距離 `D` |

候補 c の棄却相と、応答の恒等式:

$$\text{棄却相}(c) = \min\{\,k \mid v_k(c) = \texttt{collides}\,\},\qquad
\texttt{rejected}_{\text{interference}} = \sum_{k \in \text{evaluated}} \texttt{rejected}_k$$

(左辺は診断の段の列 `stages` の干渉の段 — 契約 v13 / ADR-172。)

### 段の「入った数」と、出どころの行 (ADR-172 — 式の正本はここ)

探索は段を $s_1 \dots s_5$ (リーチ・IK・把持性・可視性・干渉) の順に短絡する。問うた段について

$$\texttt{entered}(s_1) = \texttt{generated},\quad \texttt{entered}(s_{i+1}) = \texttt{entered}(s_i) - \texttt{rejected}(s_i),\quad \texttt{entered}(s_6) = \texttt{feasible}$$

(問うていない段は誰も落とさないので、次の段にそのまま流れる)。出どころ $r$ (仕様ごと + 導出) の行は全体を分ける:
$\sum_r \texttt{generated}_r = \texttt{generated}$、$\sum_r \texttt{feasible}_r = \texttt{feasible}$、段ごとに $\sum_r \texttt{rejected}_r(s) = \texttt{rejected}(s)$。
フォールバックのリスクのドメインの通過率は、そのドメインの問うた段の通過率の積
$\rho_D = \prod_{s \in D,\ \texttt{entered}(s) > 0} \bigl(1 - \texttt{rejected}(s)/\texttt{entered}(s)\bigr)$ で、$\rho_D = 0$ なら L5 (core/ — `engine/stages.py`)。

爪の掃引 (閉じ軸 = フランジ x、爪の厚み `t`、閉じた内面間 `w = min(maxOpening, 2 Σ hᵢ |aᵢ·x|)`):

```
x_open   = maxOpening/2 + t/2        x_closed = w/2 + t/2
center.x = ±(x_open + x_closed)/2    half.x   = t/2 + (x_open − x_closed)/2
```

引き上げの方向: `reverseApproach` なら `d = −approach`、`worldUp` なら `d = +Z`。携行物は
`t ∈ (0, 1]` の各点で対象 box を `t·D·d` だけ動かし、半寸法を `1 − 1e-6` 倍して置く —
`t = 0` は閉じた直後の状態そのもので、床や隣のワークとの**面一の静止接触**は動作が起こした
当たりではない。**離散化なので、刻みより薄い水平な障害物は斜めの引き上げですり抜けうる。**

全相分析 (`interferenceAnalysis: allPhases`) は同じ計算を最初の当たりで止めずに最後まで
回して `(相, 部位, 障害物添字)` ごとに候補を数えるだけで、帰属と答えは変えない。

**腕を経路に沿って測る (ADR-158 PR1 — 測定であって判定ではない)。** 全相分析で運動学が
宣言されているときだけ、approach と lift (宣言時) の TCP の直線を `n = 6` 点
(`s = i/(n−1)`、相の中の進み具合 — 秒ではない) に割り、各点で IK を解き直して腕
(リンク + ツール区間、§3.2 と同じ線分) を置く。枝は**ピック姿勢で判定した代表解から
外へ 1 点ずつ**渡す:

$$q_{i} = \arg\min_{q \in \mathrm{IK}(p_i)\,\cap\,\text{限界}} \sum_{j=1}^{6} \bigl|\mathrm{wrap}(q_j - q_{i\pm1,j})\bigr|$$

(approach は `i = n−1 → 0`、lift は `0 → n−1`)。当たらない枝を探しには行かない
(回避しない — 当事者合意 2026-10-15、代替解の探索は DEF-037)。解の無い点は
`noSolutionOnPath` に数え、次の点は最後に置けた姿勢に近い解を選ぶ。集計は
「ピック姿勢で当たった候補」と「相の経路 (ピック姿勢の点を除く) で当たった候補 /
そのうち経路でだけ当たった候補」で、どれも**棄却には数えない** — 被覆表の
lift × arm は `measuredOnly` (測るが判定しない、決定であって残しではない)。

**再生の標本 (ADR-158 再生の段 R1 — 判定の割り直し)。** 返した候補ごと・評価した相ごとに、
上と同じ点 `p_i` (`s = i/(n−1)`) で判定を**標本へ割る**。判定 $H_k(c)$ (相 k の
`(部位, 障害物)` の集合 = `phase_hits` の全件) と標本ごとの当たり $h_{k,i}(c)$ の関係:

$$H_k(c) = \bigcup_{i} h_{k,i}(c)\;\cup\;\{(\text{arm}, o) \mid o \in \text{arm}_{k,i},\ \text{judged}_{k,i}\}$$

- 点の判定 (手の OBB・携行物) は点 `p_i` に帰属する。引き上げは `i ≥ 1` だけ (`t = 0` は静止接触)。
- 線分の判定 (tcpPath) は区間 `[p_{i−1}, p_i]` を標本 `i` に帰属させる (線分の和集合 = 元の線分なので一致は厳密)。
- 腕が `judged` なのは被覆表のセルが `atEndOnly` のピック姿勢 (approach の `s = 1`) だけ。他は `measured` で上の等式に入らない。
- 爪を閉じる相は 1 つの掃引体積なので標本に割らない (時点を捏造しない)。

等式は `core/tests/test_motion_phases.py` が全候補・全評価相で問う。時間は `s` だけで秒・fps は無い (ADR-158 D3)。

**再生のフレーム (ADR-158 再生の段 R2 — フロントの導出、判定しない)。** 時間軸は相を動作の順に
並べた区間の連結で、判定した相 (経路・掃引) の長さを 1、判定していない相を `UNJUDGED_SPAN = 1/4` とする:

$$x \in [0, T],\quad T = \sum_k \ell_k,\qquad x \mapsto (k, u),\ u = (x - x_k)/\ell_k \in [0,1]$$

再生ヘッドは時計の関数 $x(t) = \min(T,\ x_0 + (t - t_0)/\tau)$ ($\tau$ = `REPLAY_PHASE_MS`) で、積算しない
(fps に依らない)。経路の相で $|u - s_i| \le$ `SAMPLE_SNAP` なら**標本のフレーム** (ワイヤの tcp・当たり・腕
そのもの)。それ以外は $s_i < u < s_{i+1}$ の**補間のフレーム**で、

$$\text{tcp}(u) = \text{tcp}_i + w(\text{tcp}_{i+1} - \text{tcp}_i),\quad w = \frac{u - s_i}{s_{i+1} - s_i},\qquad h(u) = \varnothing$$

TCP は相の直線そのもの (core の `path_points` が同じ直線上の等分点なので厳密)。腕は
$\max_j |q_{i+1,j} - q_{i,j}| \le \pi/2$ のときだけ $q(u) = q_i + w(q_{i+1} - q_i)$ — 超えたら解の枝が
飛んだとみなし $q_i$ を保持する (誰も解いていない回転を描かない)。補間の当たりは常に空 (判定していない)。
掃引の相は 1 つの判定なので区間全体に同じ当たり、判定していない相は最寄りの標本の姿勢を保持する。

### 3.3 near-miss (ADR-079 / ADR-081)

可視性・把持性の Protocol は bool ではなく**不足量**を返す: `0.0` = 合格、正 = その量
だけ足りない、`inf` = その軸では測れない棄却 (視野外 / 接触対なし)。ゲート
(`miss <= 0`) と診断 near-miss を**一つの計算**で賄う (二度走らせない)。

> **測らなかった objective には欄が無い** (ADR-120)。閉じたスコア層に optional 兄弟を
> 生やせないので、区別を運ぶのは**鍵の不在**だけ。0 点と評価不能は値で比べるとまさに
> 同じ数に見える。

### 3.4 吸着の保持 `suction_hold` (ADR-156 — 式の正本はここ)

記号: 接触点 p (= TCP − depth·approach)、外向き法線 n (単位)、カップ半径 r = `cupDiameter`/2、
重心 c (ADR-121 の宣言点)、質量 m、g₀ = 9.80665 m/s²、重力 **W** = m g₀ (0, 0, −1) (ROS world)、
保持力 F = `hold.force` (N)、パッドの摩擦係数 μ = `hold.friction`。

```
F_n    = −W · n                              引き剥がす力 (負 = 押し付け)
F_t    = | W − (W · n) n |                    面に沿う力
M_peel = | τ − (τ · n) n |,  τ = (c − p) × W  カップをめくるモーメント

u_peel = ( F_n + M_peel / r ) / F             めくれ: 縁を支点に M_peel ≤ (F − F_n) r
u_slip = ( F_n + F_t / μ   ) / F              すべり: F_t ≤ μ (F − F_n)
u      = max(u_peel, u_slip)                  u < 1 ⇔ 外れない

u_best = (m g₀ / F) · min(1, 1/μ)             引き剥がす向き (F_n ≥ 0) の全姿勢での u の下限
score  = 0                          (u_best ≥ 1 — どこでも外れる。評価不能ではない)
       = clamp((1 − u)/(1 − u_best), 0, 1)   (それ以外)
```

- 長さは `M_peel / r` の比でしか現れないので u は長さ単位に依らない (mm でも m でも同値 — テストで焼いてある)。
- `score == 0 ⇔ u ≥ 1`。クライアントはここから「外れる」札を導出する (`GraspScoreMath.VERDICT_AT_ZERO`)。
- 下限の導出: `u ≥ u_slip ≥ (m g₀/F)(cos θ + sin θ / μ)` (θ = 重力と −n の角) で、右辺は [0, π/2] で上に凸なので最小は端点。
  **実装で分かった限界:** μ > 1 のとき下限は θ = π/2 (側面を吸う) 側で、等号には重心が接触面上にあること
  (M_peel = 0) が要る — 厚い物体では到達できない下限になりうる。そのとき上面の最良位置は 1 点に届かない
  (`1/μ < 1` のぶん低い)。スコアは「この組で物理的に可能な範囲のどこにいるか」の保守側の読みになる。
- 入力が 1 つでも欠ける (質量・重心・`hold`・吸着ハンドでない・カップ径 0) と鍵を出さない (ADR-156 D4)。
- 剛体カップ・静荷重の近似。n まわりのねじりと搬送加速度は数えない (ADR-156 D8)。

---

## 4. クライアントが解いてよいもの (ADR-146 / ADR-147)

`core/` が居ない環境 (GitHub Pages) では `reachSolution` が常に `undeclared` で返る。
このときクライアントは **§2 の閉形式をそのまま走らせて**腕を描く。

- **姿勢は厳密**。位置も向きも機械精度で候補と一致する (共有フィクスチャで 1e-9 以内)。
- **検証はされていない**。干渉・可視性・把持性・スコアは `core/` しか答えられない。
  だから権威は `unverified` であって `approximate` ではない — **粗いのではなく、
  誰も確かめていない**。表示は半透明のゴーストで、行のキャプションがそう述べる。
- 届かなければ **`null`**。「一番近い配置」は出さない (原則 #11)。

> ADR-144 が実装した**サンプリング探索**(4 サンプル格子 × 8 スタート × 12 ラウンド、
> 許容差 10mm、位置のみ一致) は ADR-147 で**退役した**。閉形式が使える機種で 2 つの
> 答えを持つのは §1.1 違反であり、精度・姿勢・コストのすべてで劣っていた。

---

## 5. 単位と座標系

- **ワールドはミリメートル** (ADR-136)。ロボティクスは**ワイヤで**メートルへ変換する。
  変換の境界は `src/domain/worldUnits.js` ただ 1 箇所。
- **ROS world frame** (+X 前方 / +Y 左 / +Z 上、右手系)。URDF は ROS 標準のまま読み込み、
  `RobotStage` が掛けるのは一様 ×1000 スケールのみ (軸の入れ替えは無い)。
- 契約は**単位を名指ししない**。長さは「レイアウト自身の長さ単位」。

---

## 6. この文書の保ち方

- 計算を足したら**表に行を足す**。表に無い計算は「置き場所を誰も決めていない」の印。
- 式そのものが要るのは**自明でないもの**だけ (DH・IK の手順・距離の定義)。
  自明な計算まで書き写すと、コードと文書の 2 つの源ができる (§1.1)。
- **数値 (実測) を書くときは測った日と条件を添える。** 数の無い「速い/遅い」は
  次に読む人が確かめられず、古くなったことにも気づけない (DEF-038 がその実例)。
