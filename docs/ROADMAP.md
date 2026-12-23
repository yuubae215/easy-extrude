# Roadmap — 凍結アーカイブ (2026-08-12)

> **この文書は凍結されている。追記しない。** `docs/SESSION_LOG.md` と同じ扱いで、
> ここに書かれた残しは **当時の記録であって今日の残しではない** (ADR-123 D1)。
>
> **なぜ凍結したか。** この文書は「完了 phase の記録」と「生きた backlog」の二役を
> 兼ねており、どちらの源でもないまま両方をドリフトさせていた (§1.1)。実測で、
> 優先度マーカー付きの生きた行が **29 行**あり、そのすべてが
> `scripts/check-deferrals.mjs` の母集団の**外**に在った — 残しの語彙ヒットが
> **0 件**だったからである。29 行は絵文字の優先度表と英語の "Backlog" という
> **別の記法**で書かれており、語彙を 1 語ずつ足す経路では永遠に届かなかった。
>
> **今日の残しはどこに在るか:**
>
> | 種類 | 置き場所 |
> |---|---|
> | 設計判断を伴う残し | `docs/DEFERRAL_LEDGER.md` (索引) + 決定を所有する ADR 本文 (正本) |
> | 機能要望 | GitHub Issues (委譲は登録簿 DEF-021 が宣言。**移管はまだ済んでいない** — 下記 §未移管) |
> | IA 再設計の段 | `docs/ia-redesign/03-implementation-order.md` |
> | grasp レーンの段 | `docs/grasp/implementation-order.md` |
>
> 完了記録としての価値は残るので削除しない。**読むのは「何が終わったか」を調べる
> ときだけ**で、「次に何をするか」には使わない (`docs/NAVIGATION.md` の案内も
> 2026-08-12 に張り替えた)。

## Design Direction (2026-03-20, updated 2026-04-15)

This project is a **solid-body modeling application with a spatial relationship layer**. Each shape is a deformable solid defined by a LocalGeometry graph (vertices / edges / faces). Complex scenes are built by placing and deforming multiple solid objects alongside coordinate frames, measurement annotations, and spatial annotations. Entities are connected through typed `SpatialLink` edges — ranging from geometric constraints (`mounts`, `fastened`, `aligned`) that drive world-coordinate computation, to topological relationships (`contains`, `adjacent`, `above`, `connects`) and semantic annotations (`references`, `represents`). `CoordinateFrame` entities serve as explicit spatial-interface contracts between entities; they are created only when a relationship demands a named point or surface. See `docs/adr/` for detailed design decisions.

---

## Spatial Annotation System (ADR-029)

Generic 2D annotation entities for city, building, and part-level scales:
`AnnotatedLine` (linear), `AnnotatedRegion` (areal), `AnnotatedPoint` (point),
classified by place type: Route / Boundary / Zone / Hub / Anchor.

Domain layer (entities, registry, service, serializer) is complete.
The phases below cover the rendering and UI layers.

### Phase 1 — Rendering layer ✅ (2026-04-11)

| Task | Details | ADR |
|------|---------|-----|
| `AnnotatedLineView` | Three.js `Line2` (fat line) with configurable stroke color; BoxHelper for selection; Route particle + Boundary marching-ants animations | ADR-029, ADR-031 |
| `AnnotatedRegionView` | Three.js `Line2` closed ring + translucent fill `Mesh` (ShapeGeometry); Zone breathing fill + rim ring animation | ADR-029, ADR-031 |
| `AnnotatedPointView` | Flat `CylinderGeometry` marker + HTML label overlay; Hub sonar ping + Anchor crosshair pulse animations | ADR-029, ADR-031 |
| Wire views into `SceneService.create*` | Views constructed with place-type color and geometry; `dispose()` implemented | ADR-029 |
| `AppController` instanceof guards | Grab (G key) allowed; Edit Mode blocked; Stack blocked; rect-selection guard | ADR-029 |

### Phase 2 — Classification UI (N-panel + Outliner) ✅ (2026-04-08)

| Task | Details | ADR |
|------|---------|-----|
| Outliner type icons | `⟿` for AnnotatedLine, `⬡` for AnnotatedRegion, `⬤` for AnnotatedPoint | ADR-029 |
| Outliner place-type badge | Coloured badge next to name when `placeType` is set | ADR-029 |
| N-panel "Place Type" section | Badge + Set/Change button + clear button; shown for all three entity types | ADR-029 |
| Place-type picker overlay | Grouped list filtered by geometry type (`getPlaceTypesByGeometry`); search input | ADR-029 |
| `SetPlaceTypeCommand` wired to controller | `AppController` subscribes `objectPlaceTypeChanged`; forwards to OutlinerView | ADR-029 |

### Phase 3 — Creation UX ✅ (2026-04-11)

> **Superseded by ADR-031** for interaction model details.
> Implemented as Map Mode Phases M-1 to M-5 (ADR-031).

| Task | Details | ADR |
|------|---------|-----|
| "Annotate" submenu in Add menu (Shift+A) | Entries: Route, Boundary, Zone, Hub, Anchor (geometry type inferred from selection) | ADR-029 |
| Placement interaction model | Three-state drawing model (idle→drawing→pending→confirm); platform-differentiated | ADR-031 |
| Naming before confirm | Name input in Map toolbar during `pending` state; default "{PlaceType} N" | ADR-031 |
| Mobile toolbar for annotation placement | Fixed-slot layout during `drawing` + `pending`; Confirm + Cancel slots | ADR-024, ADR-031 |

---

## SpatialLink (ADR-030)

Typed semantic edges between annotated elements — makes spatial relationships
machine-readable in the scene graph. Design defined in ADR-029 §Out of scope;
full specification in ADR-030.

### Phase 1 — Domain layer ✅ (2026-04-09)

| Task | Details | ADR |
|------|---------|-----|
| `SpatialLink` domain entity | `id`, `sourceId`, `targetId`, `linkType` (`references` / `connects` / `contains` / `adjacent`); no geometry | ADR-030 |
| `SceneService.createSpatialLink()` / `detachSpatialLink()` / `reattachSpatialLink()` | Emits `spatialLinkAdded` / `spatialLinkRemoved`; stored in `SceneModel._links` | ADR-030 |
| `CreateSpatialLinkCommand` / `DeleteSpatialLinkCommand` | Undo/redo support; factory naming convention; detach/reattach pattern (no meshView) | ADR-030, ADR-022 |
| `SceneSerializer` + `SceneExporter` + `SceneImporter` | `"links": [...]` top-level array; scene version bump to 1.2; backward-compatible load (missing links → []) | ADR-030 |

### Phase 2 — Scene graph integration ✅ (2026-04-09)

| Task | Details | ADR |
|------|---------|-----|
| `getSceneGraph()` extension | Include SpatialLinks as `relation: 'spatial'` edges with `linkType` field | ADR-030, ADR-028 |
| `SceneService.getLinksOf(entityId)` | Query helper: return all links where `sourceId` or `targetId` matches | ADR-030 |

### Phase 3 — Rendering ✅ (2026-04-09)

| Task | Details | ADR |
|------|---------|-----|
| `SpatialLinkView` | Three.js dashed line/arrow between source and target world centroids; updates per animation frame | ADR-030 |
| Color-coded by `linkType` | `references`=amber, `connects`=cyan, `contains`=violet, `adjacent`=slate | ADR-030 |
| Polymorphic interface completeness | No-op stubs for all AppController-called MeshView methods (PHILOSOPHY #17) | ADR-030 |

### Phase 4 — Creation UI ✅ (2026-04-09)

| Task | Details | ADR |
|------|---------|-----|
| Two-phase `L`-key link creation | Select source → `L` key → click target → linkType picker overlay → confirm | ADR-030 |
| N-panel "Spatial Links" section | List all links for selected entity with delete button per link | ADR-030 |
| Outliner badge for linked entities | Small link icon (`⟡` at first, a chain since #495) when entity participates in ≥ 1 SpatialLink | ADR-030 |
| `AppController` guards | Block Grab / Edit / Stack / Dup for `SpatialLink`; `showToast()` on blocked ops | ADR-030 |

---

## CoordinateFrame Phase C — Interface Contract Model (ADR-033)

CoordinateFrame は「空間的インタフェース契約」として再定義される。
Solid 作成時の auto-Origin 生成を廃止し、**SpatialLink の端点として必要になるとき**、
あるいは**ユーザーが明示的に作成**したときのみ CoordinateFrame を作成する。

全設計仕様は `docs/adr/ADR-033-coordinate-frame-phase-c.md` を参照。

### Phase C-1 — Auto-Origin 廃止（コード移行） ✅ (2026-04-15)

| Task | Details | ADR |
|------|---------|-----|
| `createCuboid()` から `createCoordinateFrame` 呼び出しを削除 | Solid 作成時に Origin フレームを自動生成しない | ADR-033 §1 |
| `extrudeSketch()` / `duplicateCuboid()` も同様に削除 | 3 箇所統一。既存シーンの "Origin" フレームは保持（後方互換） | ADR-033 §1 |
| `CODE_CONTRACTS §Auto Origin Frame` を更新 | "Superseded by ADR-033" と明記 | ADR-033 §1 |
| `CommandStack.clear()` 後の初期状態から Origin フレームを除去 | 初期 Solid に余分なエンティティが含まれない | ADR-033 §1 |

### Phase C-2 — PC 作成 UI ✅ (2026-04-15)

| Task | Details | ADR |
|------|---------|-----|
| N パネル「Frames」セクションに「+ Add Frame」ボタン | 対象 Solid 選択中に表示；`CreateCoordinateFrameCommand` を発行 | ADR-033 §5 |
| `L` キーフロー内の「New frame at…」オプション | 幾何学的リンク作成時にターゲットフレームを同時命名・作成 — 未実装 | ADR-033 §5, ADR-032 §8 |

### Phase C-3 — Mobile 作成 UI ✅ (2026-04-15)

| Task | Details | ADR |
|------|---------|-----|
| 長押しコンテキストメニューに「Add interface frame ⊞」 | Solid / Annotated\* を長押し → フレーム名入力 → 作成 | ADR-033 §5 |
| SpatialLink 作成フロー内の「New frame on this object」 | 「Link to…」タップ後に端点フレームを新規作成する分岐 — 未実装 | ADR-033 §5, ADR-032 §9 |

### Phase C-4 — ライフサイクル表示 ✅ (2026-04-15)

| Task | Details | ADR |
|------|---------|-----|
| Outliner / N パネルの「参照なし」バッジ | 参照 SpatialLink が 0 件の CoordinateFrame に `⊡` バッジを表示。Outliner 側は廃止し、参照が**ある**行の鎖の印に置き換えた (#495) | ADR-033 §4 |
| 削除警告ダイアログ | 参照 SpatialLink がある CF を削除しようとすると確認ダイアログ表示 | ADR-033 §4 |

---

## Geometric Host Binding — SpatialLink 空間拘束語彙 (ADR-032)

`SpatialLink` に幾何学的拘束カテゴリ（`mounts` / `fastened` / `aligned`）を追加し、
Map 要素・Solid・CoordinateFrame 間の空間関係を座標変換として実体化する。
linkType 語彙を英語前置詞体系（9 種）に整理し、位相的・意味的拘束も統一フレームワークで記述する。

全設計仕様は `docs/adr/ADR-032-geometric-host-binding.md` を参照。

> **前提**: ADR-033 Phase C-1（auto-Origin 廃止）が完了してから着手すること。
> CoordinateFrame が「インタフェース契約」として存在する状態で mounts を実装する。

### Phase H-1 — ドメイン層（linkType 拡張 + インデックス） ✅ (2026-04-15)

| Task | Details | ADR |
|------|---------|-----|
| `GEOMETRIC_LINK_TYPES` 定数を追加 | `['mounts', 'fastened', 'aligned']`；SceneService が毎フレーム座標変換を適用する対象 | ADR-032 §2 |
| linkType 語彙を 9 種に拡張 | カテゴリ A（幾何学的）/ B（位相的）/ C（意味的）に分類 | ADR-032 §2 |
| `SceneModel._mountsIndex` / `_mountedByIndex` を追加 | `addLink`/`removeLink` が自動維持；O(1) / O(k) クエリ | ADR-032 §3 |
| `getMountsLink(sourceId)` / `getMountedLinks(targetId)` | 既存 `getLinksOf()` に加えてマウント専用クエリを追加 | ADR-032 §3 |

### Phase H-2 — SceneService 座標変換 ✅ (2026-04-15)

| Task | Details | ADR |
|------|---------|-----|
| `_updateWorldPoses()` 内で `mounts` リンクを処理 | `hostPose = worldPoseOf(link.targetId)`（CF）→ 各頂点を変換 | ADR-032 §5 |
| マウント時の頂点空間変換（一度だけ） | `localVertex = H⁻¹ × worldVertex`；全頂点を上書き | ADR-032 §5 |
| マウント解除時のワールド座標復元 | `worldVertex = hostCurrentPose × localVertex`；SpatialLink 削除 | ADR-032 §5 |
| 循環検出と警告 | `mounts` グラフに閉路を検出した場合 → 循環エッジを無視してコンソール警告 | ADR-032 §(グラフ整合性) |

### Phase H-3 — コマンド（Undo / Redo） ✅ (2026-04-15)

| Task | Details | ADR |
|------|---------|-----|
| `MountAnnotationCommand(link, worldPositionsBefore, service)` | `execute()` = 頂点変換 + SpatialLink 作成；`undo()` = 頂点復元 + SpatialLink 削除 | ADR-032 §7 |
| 既存 `CreateSpatialLinkCommand` とは別コマンドとして実装 | マウントは「変換 + リンク」の不可分操作 | ADR-032 §7, ADR-022 |

### Phase H-4 — Grab 動作変更 ✅ (2026-04-15)

| Task | Details | ADR |
|------|---------|-----|
| マウント済み Annotated\* の Grab 平面をホストのローカル XY 平面に拘束 | 移動がホストフレームのローカル平面上に限定される | ADR-032 §6 |
| 未マウント Annotated\* の Grab 平面をワールド XY 平面に拘束 | 既存の Z 浮き上がりバグ修正も兼ねる | ADR-032 §6 |

### Phase H-5 — PC 作成 UI ✅ (2026-04-15)

| Task | Details | ADR |
|------|---------|-----|
| `L` キーフロー拡張：幾何学的拘束ではCF のみハイライト | `GEOMETRIC_LINK_TYPES` 選択時は CoordinateFrame 以外を半透明化 — 未実装 | ADR-032 §8 |
| Solid クリック時のガイドトースト | 「Add a frame to this object first」を表示 | ADR-032 §8 |
| linkType ピッカーの validation フィルタ | 選択エンティティ型の組み合わせに有効な linkType のみ表示 | ADR-032 §2 (validation) |

### Phase H-6 — Mobile 作成 UI ✅ (2026-04-15)

| Task | Details | ADR |
|------|---------|-----|
| 長押しコンテキストメニューに「Mount on frame ⊕」（Annotated\* 未マウント時） | `_mountPicking = { active: true, sourceId }` に遷移；CF を強調表示 | ADR-032 §9 |
| 「Unmount ⊗ \<フレーム名\>」（Annotated\* マウント済み時） | 確認なしで即時実行（Undo 可） | ADR-032 §9 |
| 「Link to... 🔗」（Solid / CoordinateFrame） | 既存 `_linkPicking` フローへ；validation 済み linkType のみ表示 | ADR-032 §9 |
| マウントピッキング中のステータスバー | 「Tap target frame (or empty space to cancel)」；Escape でキャンセル | ADR-032 §9 |

### Phase H-7 — `fastened` Constraint Solver (CF→CF) ✅ (2026-04-26)

| Task | Details | ADR |
|------|---------|-----|
| `SceneService._fastenedTransforms` Map | linkId → `{ sourceId, relativeOffset, relativeQuat }`；ADR-032 §3 インデックスと同パターン | ADR-032 §2 |
| `SceneService.fastenFrame(sourceCFId, targetCFId)` | バインド時に相対変換を計算・保存；pre-bind の translation/rotation を返してコマンドに渡す | ADR-032 §5 |
| `SceneService.unfastenFrame(link, translBefore, rotBefore)` | 拘束解除 + source CF を指定ポーズに復元（undo: pre-bind 値、forward: 現在値） | ADR-032 §5 |
| `SceneService.refastenFrame(link, relativeOffset, relativeQuat)` | Redo パス：保存済み相対変換で拘束を再適用 | ADR-032 §5 |
| `SceneService._updateFastenedFrames()` | 毎フレーム `_updateWorldPoses()` 末尾で呼び出し；source CF の世界ポーズを `targetPose × relativeTransform` に強制更新 | ADR-032 §5 |
| `FastenFrameCommand` | `execute()` = `refastenFrame`、`undo()` = `unfastenFrame`；post-hoc push パターン | ADR-032 §7 |
| `_computeValidLinkTypes` 更新 | CF→CF に `fastened` を追加（6-DOF 剛体結合） | ADR-032 §2 |
| L キーフロー：`fastened` → `_confirmFastenFrame()` | linkType ピッカーで `fastened` 選択時に専用ハンドラへルーティング | ADR-032 §8 |
| Mobile 長押しメニュー：「Unfasten ⊗」 | 拘束済み CF に対してのみ表示；Undo 可 | ADR-032 §9 |
| `reattachSpatialLink` fastened ブランチ | シーンロード時に現在ポーズから相対変換を再計算して `_fastenedTransforms` に登録 | ADR-032 §5 |

---

## CoordinateFrame Placement Policy (ADR-034)

Placement and initial pose policy for CoordinateFrame entities.
ADR-033 defines *when* to create a frame; ADR-034 defines *where*, *how*, and *who may change it*.
Key decisions: placement via pick sub-mode (no centroid fallback); identity rotation always;
parent axes ghost shown while selected; role-based provenance with console API until Auth.

Full design rationale in `docs/adr/ADR-034-coordinate-frame-placement-policy.md`.

### Phase P-1 — Parent axes ghost ✅ (2026-04-20)

| Task | Details | ADR |
|------|---------|-----|
| `showParentAxesGhost(worldPos, worldQuat)` in `CoordinateFrameView` | Lazily created Three.js group of three dimmed dashed axis lines (X=red, Y=green, Z=blue); `depthTest: false`; opacity 0.35; scaled from parent camera distance | ADR-034 §7 |
| `hideParentAxesGhost()` | Hides without disposing — reused on next selection | ADR-034 §7 |
| Wired into `AppController` selection change | Show on CoordinateFrame becoming active object; hide on deselection | ADR-034 §7 |
| `AppController._parentAxesOverlay` | Scene-level Three.js Group for pick sub-mode (no CoordinateFrameView exists yet); shown on pick sub-mode entry, hidden on confirm/cancel | ADR-034 §7 |
| `updateScale()` ghost scaling | Ghost scaled independently from camera distance to parent centroid | ADR-034 §7 |
| `dispose()` cleanup | `scene.remove` + traverse dispose for ghost group | ADR-034 §7 |

### Phase P-2 — Placement pick sub-mode ✅ (2026-04-20)

| Task | Details | ADR |
|------|---------|-----|
| `AppController._framePlacementState` | `{ active, parentId }` sub-mode state | ADR-034 §6 |
| PC: hover ghost + snap ring + click confirm | Mouse over parent entity → ghost frame follows cursor; left-click confirms; Escape/right-click cancels | ADR-034 §6 |
| Mobile: tap confirm + toolbar Cancel | Single tap on parent entity → frame placed; Cancel button aborts | ADR-034 §6 |
| N-panel "Add Frame" enters sub-mode | No centroid fallback; abort = no frame created | ADR-034 §5, §6 |
| Status bar / toolbar updates during pick | PC: "Click to place frame — Esc to cancel"; Mobile: "Tap to place frame" | ADR-034 §6 |

### Phase P-3 — Provenance model + console API ✅ (2026-04-20)

| Task | Details | ADR |
|------|---------|-----|
| `CoordinateFrame.declaredBy` field | `'modeller' \| 'integrator' \| null`; `null` = no restriction | ADR-034 §8.1 |
| `RoleService.js` | Module-level `_currentRole`; `getRole()` / `setRole()` / `canEdit(frame)` | ADR-034 §8.3 |
| Edit validation in `AppController` | Grab / R-key / rename / delete check `declaredBy` via `RoleService.canEdit()`; mismatch → toast | ADR-034 §8.2 |
| `window.__easyExtrude` console API | `setRole()` / `getRole()` exposed in `AppController` constructor | ADR-034 §8.3 |
| Serialisation: `declaredBy` in scene JSON | Included in `SceneSerializer`; `null` on missing key (backward-compatible) | ADR-034 §8.4 |

### Phase P-4 — Auth integration *(backlog)*

| Task | Details | ADR |
|------|---------|-----|
| Replace `RoleService._currentRole` with Auth session role | No scene data migration; validation logic unchanged | ADR-034 §8.4 |

---

## Spatial Node Editor Strategy (ADR-030 × ADR-016/017)

SpatialLink (ADR-030) と Node Editor (ADR-016/017) は、同じシーンオブジェクトに対する
**異なる抽象レベルのグラフ表現**である。

| レイヤー | エッジ種別 | 意味 | 効果 |
|---------|-----------|------|------|
| 幾何学的 (Geometric) | SpatialLink `mounts`/`fastened`/`aligned` | 空間拘束（位置・剛体・回転） | 毎フレーム座標変換を駆動（ADR-032） |
| 位相的 (Topological) | SpatialLink `contains`/`adjacent`/`above`/`connects` | 空間的構造関係 | グラフクエリ・解析のみ（ADR-032） |
| 意味的 (Semantic) | SpatialLink `references`/`represents` | 人間が読む意図・基準参照 | なし — アノテーションのみ（ADR-032） |
| 計算的 (Computational) | OperationGraph (BFF Phase D) | 形状依存関係 | サーバサイド計算を駆動 |
| 構造的 (Structural) | TransformGraph `'frame'` エッジ | SE(3) 親子 | 世界座標を駆動 |

三者はすでに `getSceneGraph()` (ADR-028) という統一データソースを共有している。
ADR-016 §4 の Extension path もこの方向を示唆している。

戦略的な機会は、**Node Editor パネルを三レイヤー統合グラフエディタとして育てる**ことにある。
それにより SpatialLink Phase 4 の `L` キー作成フローと、BFF Phase D の DAG 編集 UI が
「グラフに辺を追加する」同一 UX として収束し、二重実装を避けられる。

### Phase S-1 — Node Editor パネルへの統合シーングラフ表示 ✅ (2026-04-16)

| タスク | 詳細 | ADR |
|--------|------|-----|
| Node Editor が `getSceneGraph()` を読む | シーンエンティティをノード、`'frame'`/`'anchor'`/`'spatial'` エッジをレイヤー別に描画 | ADR-016, ADR-028, ADR-030 |
| エッジ視覚語彙 | SpatialLink は既存の linkType 配色 (amber/cyan/violet/slate) を継承; OperationGraph エッジは別スタイル (例: 白実線) | ADR-030, ADR-017 |
| レイヤーフィルタトグル | 各エッジ種別の表示/非表示を独立切替; 大規模シーンの視覚的複雑度を低減 | — |
| 読み取り専用 (Phase S-1) | 表示のみ; トポロジー編集は Phase S-2 以降 | — |

### Phase S-2 — Node Editor パネルでの SpatialLink 編集 ✅ (2026-04-16)

| タスク | 詳細 | ADR |
|--------|------|-----|
| ノード接続で SpatialLink 作成 | ソースノードの出力ポートからドラッグ → ターゲットノードの入力ポートにリリース → linkType ピッカーオーバーレイ → `CreateSpatialLinkCommand` | ADR-030 §8 (代替作成フロー) |
| エッジ選択で SpatialLink 削除 | 空間エッジをクリック選択（黄色ハイライト）→ Delete キー → `DeleteSpatialLinkCommand` | ADR-030, ADR-022 |
| `L` キーフローとの同期 | `_createSpatialLinkDirect()` を共有メソッドとして抽出; 両フローが同じ `CreateSpatialLinkCommand` を push | ADR-030 |

### Phase S-3 — 意味的エッジの計算的エッジへのアップグレード

> ⚠️ **着手前に新 ADR を作成すること。** 拘束ソルバーの設計（revolute / prismatic）は
> 非自明な設計選択を含むため、コードを書く前に ADR で設計を固める。

SpatialLink の意味型を起点に、段階的に「計算的効果を持つ構造」へ昇格させるパス。

| タスク | 詳細 | ADR |
|--------|------|-----|
| `references` → CoordinateFrame 親子化 | `references` エッジのコンテキストメニュー「親フレームとして昇格」→ `SpatialLink` を保持したまま `CoordinateFrame.parentId` を設定 | ADR-018, ADR-019, ADR-030 |
| `connects` → 拘束 (revolute / prismatic) | `connects` エッジから「拘束を追加」→ 拘束種別ピッカー → バックログの Revolute/Prismatic Constraint 実装を起動 | ADR-016 |
| アップグレードは非破壊的 | 元の SpatialLink は新しい構造的/計算的エッジと並存; ユーザーはいつでも降格できる | — |

> **設計上の注意**: アップグレードは SpatialLink を削除しない。意味的記述と計算的効果を
> 独立した関心として保持することで、PHILOSOPHY #3 (純粋計算と副作用の分離) を尊重する。

### Phase S-4 — 統合グラフ編集 (BFF Phase D Node Editor 項目を包含)

| タスク | 詳細 | ADR |
|--------|------|-----|
| DAG トポロジー編集 | Node Editor パネルで OperationGraph エッジを作成/削除; BFF Phase D の「Node Editor — DAG topology editing UI」を直接達成 | ADR-017 |
| 混在レイヤーグラフビュー | TransformGraph (構造) / SpatialLink (意味) / OperationGraph (計算) を単一キャンバス上にレイヤー切替表示 | ADR-016, ADR-028, ADR-030 |
| BFF Phase D 項目の置換え | Phase S-4 が完成したら「Node Editor — DAG topology editing UI」を BFF Phase D テーブルから削除し、このロードマップ項目に統合 | ADR-015, ADR-017 |

### アーキテクチャ上の前提

`getSceneGraph()` はすでに三レイヤー全体の統一データソースである。
Phase S-1 は新規データパイプライン不要 — Node Editor パネルの描画ターゲット追加のみ。
Phase S-2/S-3 は既存のコマンド/イベントシステムを拡張するだけで新規ドメイン概念を要しない。
**新 ADR は Phase S-3 (拘束ソルバー設計) および Phase S-4 (統合グラフ編集 UI) の着手前に作成する。**

---

## 2D/3D Spatial Link Semantics (ADR-043)

2Dマップオブジェクト（AnnotatedLine / AnnotatedRegion / AnnotatedPoint）と3Dソリッドを
`SpatialLink` で結び、空間的な意味論（安全距離・領域包含・物流インターフェース・公差ツリー）を
設計段階でリアルタイム検証するシステム。ケヴィン・リンチ分類の5要素（Route / Boundary / Zone / Hub / Anchor）を
3Dキネマティクスの一等市民として扱う。ADR-043参照。

### Phase 1 — bounded_by: AnnotatedLine × Solid クリアランス検証 ✅ (2026-05-21)

| 実装項目 | 詳細 | ADR |
|---------|------|-----|
| `bounded_by` セマンティクス | `SEMANTIC_TYPES` + `TOPOLOGICAL_SEMANTIC_TYPES` に追加 | ADR-043 |
| `SpatialLink.properties` フィールド | `clearance`（mm）などの型固有メタデータを格納；シリアライズ・ロード対応 | ADR-043 |
| `_minDistPolylineToPoints()` | XY投影 2D 最短距離計算（純JS）；polyline セグメント × solid corners の全組み合わせ O(M×N) | ADR-043 |
| `SceneService._evaluateClearanceLinks()` | 毎フレーム評価；`link.violated` + `link.errorMessage` 更新；`SpatialLinkView.setViolated()` 呼び出し | ADR-043 |
| `SpatialLinkView` アラート演出 | `setViolated(true)` → 赤パルス点滅（0xEF4444/0xFF9999 lerp + sin波）；dashSize縮小 | ADR-043 |
| リンク作成UI 3プリセット | AnnotatedLine/Region → Solid 時に「500mm / 1000mm / no gap」を picker に表示 | ADR-043 |

### Phase 2 — Zone 包含チェック（AnnotatedRegion × Solid）✅ (2026-05-22)

| 候補タスク | 説明 | 前提 |
|-----------|------|------|
| `_xyPointInPolygon()` ヘルパー | Ray-casting (odd-even) アルゴリズム；XY投影；`SceneService.js` モジュールスコープ関数として追加 | ADR-043 §Phase2 |
| `contains` セマンティクスの評価化 | `_evaluateClearanceLinks()` を拡張；Solid の全コーナーが Zone ポリゴン内か毎フレーム判定；複数 `contains` リンクが同一 Solid を指す場合は論理 OR で合成 | ADR-029, ADR-043 |
| Zone 侵犯ハイライト | `MeshView.setConstraintViolated(bool)` — `_syncEmissive()` で赤 emissive tint（0x550000）を付与；選択状態（0x112244）と合成；`SpatialLinkView` 赤パルス | ADR-043 |
| Phase 1 `bounded_by` との統合 | `_evaluateClearanceLinks()` 内で `semanticType` で分岐；`detachSpatialLink()` で `contains` リンク削除時に tint をクリア | ADR-043 |

### Phase 3 — Hub タクトタイム見積もり（AnnotatedPoint × 物流経路）✅ (2026-05-22)

| 候補タスク | 説明 | 前提 |
|-----------|------|------|
| `SpatialLink.properties.deadline` | Hub に要求タイミング（秒）を格納 | ADR-043 §Phase2 |
| `SpatialLink.properties.speed` | 搬送機器の移動速度（m/s）を格納 | — |
| タクト見積もり演算 | `（Hubまでの経路長 ÷ speed） > deadline` → `violated = true` | ADR-043 |
| Hub 表示 | タクト達成時 = 緑；未達 = 赤点滅（0.6 s 周期）；N パネルに見積もり秒数を表示 | ADR-029 (AnnotatedPoint) |
| Route 経路長 | `AnnotatedLine` の全頂点間距離の積算（polyline 全長） | ADR-029 |

### Phase 4 — Anchor 公差ツリー検証（AnnotatedPoint × CF チェーン）✅ (2026-05-22)

| 候補タスク | 説明 | 前提 |
|-----------|------|------|
| Anchor を公差ツリーの SSOT に設定 | `AnnotatedPoint (Anchor)` → `CoordinateFrame` の `references` リンクを起点に毎フレーム位置誤差を評価；`L` キーピッカーに ±1/5/10 mm プリセットを表示 | ADR-034, ADR-037 |
| 位置誤差評価 | Anchor 世界座標 ↔ CF 世界座標（`_worldPoseCache`）間の 3D 距離を mm 換算；`link.properties.currentDistance` に記録；`link.violated` 更新 | ADR-043 |
| 矛盾検出 | 複数の `references` リンクから同一 CF を異なる公差で拘束 → `anchorToleranceConflict` イベント → toast 表示 | ADR-043 |
| N パネル表示 | `references` リンク行に `${dist}mm/±${tol}mm` を緑/赤で表示 | — |
| Anchor 視覚フィードバック | `AnnotatedPointView.setToleranceViolated(bool)` 追加；violated = true → マーカー/クロスヘア赤変色、クロスヘアパルス周期 4 s → 1 s に短縮 | ADR-043 |

### Phase 5 — クリアランス評価の高精度化・Wasm 移行

| 候補タスク | 説明 | 前提 |
|-----------|------|------|
| 3D クリアランスモード | XY 投影ではなくワールド空間での最短距離（垂直方向安全確認、クレーン等） | ADR-027 |
| Wasm 移行 | `_evaluateClearanceLinks` の O(M×N) 計算を Wasm に移植；シーン規模 50 links 超で必要 | ADR-027 |
| カスタムクリアランス入力 | リンク作成 picker のテキストフィールドで任意 mm 値を入力 | ADR-043 §Phase2 |
| 空間インデックス | 大規模シーン向けに BVH/kd-tree で最近傍セグメント探索を高速化 | ADR-043 §Phase5 |

---

## Map Mode Interaction Model (ADR-031)

Full design specification in `docs/adr/ADR-031-map-mode-interaction-model.md`.
Implements a unified three-state drawing model (`idle → drawing → pending → confirm`)
with platform-differentiated interaction and redesigned animations.

### Phase M-1 — Visual state language ✅ (2026-04-11)

| Task | Details | ADR |
|------|---------|-----|
| Pending state dashed line style | `AnnotatedLineView` / `AnnotatedRegionView`: `setPending(bool)` switches `LineMaterial` to dashed variant | ADR-031 §3 |
| Pending state opacity | Drawing=70%, Pending=90%, Confirmed=100% | ADR-031 §3 |
| Pending stops rubber-band | `_enterMapPendingState()` freezes preview; `_showPendingPreview()` renders static `LineDashedMaterial` | ADR-031 §1 |

### Phase M-2 — Naming before confirm ✅ (2026-04-11)

| Task | Details | ADR |
|------|---------|-----|
| Name input in Map toolbar during `pending` | `showMapToolbar(…, pendingName)` adds `<input>` when `pendingName !== null`; auto-focused | ADR-031 §4 |
| Default name generation | `_mapMode.nameCounters` per-type; default `"{PlaceType} {N}"` | ADR-031 §4 |
| Confirm with current name | `_mapConfirmDrawing()` calls `getMapPendingName()` to read toolbar input | ADR-031 §4 |

### Phase M-3 — Platform-differentiated interaction ✅ (2026-04-11)

| Task | Details | ADR |
|------|---------|-----|
| Mobile drag model (all types) | `pointerdown` → `mobileDragStart`; `pointerup` → pending (or cancel if < 8 px for Line/Region) | ADR-031 §2 |
| Mobile Line = 2-point straight line | `pendingPoints = [start, end]`; no multi-click | ADR-031 §2 |
| Mobile Region = axis-aligned rectangle | Drag-to-rectangle; enter `pending` on release | ADR-031 §2 |
| PC Region = drag-rectangle only | `mobileDragStart` used for PC Region too; multi-click polygon removed | ADR-031 §2 |
| Remove immediate confirms | All types enter `pending`; `_enterMapPendingState()` is the single confirm-entry path | ADR-031 §2, §3 |
| Remove chain drawing | After confirm: `drawState = 'drawing'`, `points = []`; no carryover | ADR-031 §5 |

### Phase M-4 — Endpoint snapping (PC) ✅ (2026-04-11)

| Task | Details | ADR |
|------|---------|-----|
| Collect snap candidates | `_mapPickPoint()` skips snap on mobile; PC-only via `_mapSnapToEndpoint()` | ADR-031 §6 |
| 20 px screen-space snap | `_mapSnapToEndpoint(…, snapPx = 20)` returns `{ snapped, point }` | ADR-031 §6 |
| Snap indicator ring | `_updateSnapRing()` creates/shows `THREE.Mesh` with `RingGeometry`; hidden when not snapping | ADR-031 §6 |

### Phase M-5 — Animation overhaul ✅ (2026-04-11)

| Task | Details | ADR |
|------|---------|-----|
| Route bug fix | `AnnotatedLineView`: stores `this._points`; `setPlaceType()` calls `_rebuildParticles(this._points)` | ADR-031 §8 |
| Zone strengthened fill breathing | `FILL_OPACITY_MIN = 0.15`, `FILL_OPACITY_MAX = 0.65`, 4 s sine | ADR-031 §8 |
| Zone rim ring | `THREE.RingGeometry` at boundary; scale 1.0×→1.08×, opacity 0.40→0, 3 s cycle | ADR-031 §8 |
| Anchor crosshair pulse | `THREE.LineSegments` (±X, ±Y, 0.18 m); scale 1.0×→1.3×, 4 s sine, opacity 0.55 constant | ADR-031 §8 |

---

## Map Mode — Mobile Bug Fixes

Issues discovered during 2026-04-11 session. Bug ① was fixed; ②–④ are deferred.

### ① cursor null on touch tap ✅ (2026-04-11)

`_mapMode.cursor` was only updated in `_onPointerMove`. On touch, `pointermove`
does not fire between taps, so `cursor` stayed `null` and `_updateMapPreview()`
returned early — no cursor dot or preview line appeared after any tap.

**Fix**: set `cursor = pt.clone()` and call `_updateMapPreview()` immediately
after adding a point in the tap paths (`_onPointerDown` line tool / region
polygon, `_onPointerUp` zone first-tap else-branch).

---

### ② Two-finger unintended multi-point addition — ✅ Superseded by ADR-031

Mobile Line/Region no longer uses multi-click vertex accumulation (ADR-031 §2: Mobile =
single drag gesture).  Multi-point addition paths are removed entirely, so the
`_activeDragPointerId` guard issue becomes moot.

---

### ③ Zone drag preview corrupted by second finger movement ✅ Superseded by ADR-031

The drag gesture now uses `mobileDragStart` (set on `pointerdown`) and `_activeDragPointerId`
to filter `pointerup`.  `_onPointerMove` already checks
`if (this._activeDragPointerId !== null && e.pointerId !== this._activeDragPointerId) return`
at the top of the handler (line ~3770), which covers the Map mode pointer-move path.

---

### ④ Zone polygon close threshold too small for touch — ✅ Superseded by ADR-031

Mobile Region is now drag-to-rectangle only (ADR-031 §2).  Multi-vertex polygon drawing
on Mobile is deferred to a future control-point editing mode.  The polygon-close tap path
no longer exists on touch, so the threshold issue is moot.

---

## Wasm Geometry Engine — remaining work (ADR-027)

Phases 1–4 are implemented (2026-04-05). See ADR-027 for full design and implementation details.

**Remaining Phase 3 candidates**

| Candidate Task | Description | ADR |
|---------------|-------------|-----|
| `run_monte_carlo(params)` | Simulation engine for urban / spatial analysis | ADR-027 |
| `build_boolean_union(a, b)` | CSG union — could replace server-side BFF round-trip for simple ops | ADR-027, ADR-017 |

**Phase 4 deferred**

| Task | Status | Details |
|------|--------|---------|
| Shared Wasm Memory | ⏸ Deferred | Requires `RUSTFLAGS="-C target-feature=+atomics,+bulk-memory,+mutable-globals"` (nightly Rust); architectural analysis in ADR-027 |
| Remove the one remaining copy | ⏸ Deferred | Blocked by shared Wasm memory above |

---

## BFF Phase D (ADR-015)

Phases A, B, C implemented (2026-03-21 to 2026-03-22). See ADR-015 and ADR-017 for details.

> ~~**Priority to be determined after Phase C completion.**~~
> **満期切れ (2026-08-12 決着)。** Phase C は **2026-04-15** に完了していた。この満期は
> 4 か月間、誰にも判定されないまま過ぎていた — 母集団の外に在ったからである
> (ADR-123 §力学 1)。決着は ADR-015 §Phase D の再評価に書いた。

| Candidate Task | Original Phase | 2026-08-12 の決着 |
|---------------|----------------|------------------|
| ~~Frontend domain entities → cache-only~~ | C | **廃止** — `CLAUDE.md` の「DDD Entity Core = 設計の中心は `src/domain/`」と矛盾 |
| ~~Remove all domain computation from frontend~~ | D | **廃止** — 同上。`src/` は決定的 core (`SynonymQuotient`/`CanonicalForm`) を所有する |
| ~~Frontend unit tests — View / Controller only~~ | D | **廃止** — 現在 `pnpm test` は `src/**/*.test.js` glob で domain・census テストが主力 |
| ~~Independent Geometry Service scaling~~ | D | **廃止** — 3 層 monorepo (BFF + `core/` FastAPI) に置き換わり、契約は ADR-074/076/082 |
| STEP geometry persistence (SceneSerializer extension) | C→D | 生きた残し → **DEF-019** |
| B-rep topology → graph | C | 生きた残し → **DEF-019** |
| GLTF / OBJ export (Geometry Service) | C | 生きた残し → **DEF-019** (frontend backlog の「Export (OBJ/GLTF)」と**同一項目**。二重登録を畳んだ) |
| Node Editor — DAG topology editing UI | C | 生きた残し → **DEF-020** (§Phase S-4 と同一項目。条件つき退役が実行されないままだった) |
| Delta-sync protocol (JSON Patch) | C | 生きた残し → **DEF-019** |

---

## Backlog (frontend features)

| Priority | Item | Complexity | ADR / Notes |
|----------|------|-----------|-------------|
| ~~🔴 High~~ | ~~MeasureLine Edit Mode · 1D — endpoint drag to reposition after placement~~ ✅ 2026-04-17 | ~~Medium~~ | ADR-005 |
| ~~🟡 Medium~~ | ~~**Solid arbitrary rotation (R key)** — R キーで Solid を直接回転（centroid pivot、コーナーベイク、Undo 対応）~~ ✅ 2026-05-02 | ~~Low~~ | ADR-036 |
| ~~🟡 Medium~~ | ~~Right-click context menu (currently: cancel only)~~ ✅ 2026-04-17 | ~~Low~~ | ADR-006 |
| ~~🔴 High~~ | ~~**fastened 拘束 CF チェーン伝播 (ADR-035)**~~ ✅ 2026-05-12 — `_findAncestorChain(sourceId)` で root Solid を特定し corners を `dq × (corner − pivot) + newCFWorldPos` で剛体変換。`bodyRotation.premultiply(dq)` で Solid 姿勢を更新し、中間 CF チェーンを ROS TF 順伝播でインライン再伝播。DFS による cycle 検出 + `constraintCycleDetected` イベントも実装済み。加えて `FrameRotateCommand` が `_updateWorldPoses()` を即時呼び出すよう修正し、N-panel CF 回転ハンドラに `_isFastenedRotationBlocked()` ガードを追加（source chain の混乱を全 UI エントリポイントで防止）。 | Medium | ADR-035; CODE_CONTRACTS "Fastened Constraint Limitations" |
| ~~🔴 High~~ | ~~**fastened 拘束の回転伝播**~~ ✅ 2026-05-06 — `_updateFastenedFrames()` の dq 計算が `prevQuat⁻¹ × worldQuat`（ローカルフレームデルタ）になっていたため混合軸回転で子 Solid の向きが崩れていた。`worldQuat × prevQuat⁻¹`（ワールドフレームデルタ）に修正。 | Medium | ADR-032 §5; CODE_CONTRACTS "Fastened Constraint Limitations" (1) |
| 🟡 Medium | **fastened 拘束: 同一 Solid に複数 source CF** — 現在は `_fastenedTransforms` のイテレーション順で最後の拘束のみが満たされる (last write wins)。複数拘束を同時に充足するには単純な逐次デルタ加算ではなく制約ソルバーが必要。当面は UI 側で「1 Solid につき fastened source CF は 1 つまで」を validation で制限することを推奨。 | High | ADR-032 §5; CODE_CONTRACTS "Fastened Constraint Limitations" (2) |
| 🟡 Medium | Multi-face extrude (Shift+click) | Medium | — |
| 🟡 Medium | Export (OBJ / GLTF) | Low | Phase D via Geometry Service |
| 🟢 Low | CoordinateFrame assembly-mate positioning — `matchedFrameId` field; declare frame coincidence to drive object placement | High | ADR-021 |
| 🟢 Low | Node Editor — expose CoordinateFrame `translation`/`rotation` as editable node parameters | Medium | ADR-016, ADR-018 |
| 🟢 Low | Assembly groups (virtual TransformNode pivot) | Medium | ADR-016 |
| 🟢 Low | Revolute / prismatic constraints in Node Editor | High | ADR-016 |

## Mobile UX backlog

Mobile UX design decisions are formally documented in:
- **ADR-023** — Mobile Input Model (touch gesture model, device detection, OrbitControls strategy, confirmation lifecycle)
- **ADR-024** — Mobile Toolbar Architecture (fixed-slot layout, spacer pattern, mode-specific layouts)

Phases 1 and 2 completed 2026-03-28.

### Phase 3 — Advanced touch controls

| Priority | Item | Complexity | Notes |
|----------|------|-----------|-------|
| 🟢 Low | **Axis constraint buttons (during Grab)** — Switch Grab toolbar to `Confirm \| X \| Y \| Z \| Cancel` 5-button layout. X/Y/Z tap calls `_setGrabAxis()`. | Low | Object mode already uses 5 slots, width already unified |
| 🟢 Low | **Snap mode toggle (during Grab)** — Switch snap target (Vertex / Edge / Face) via toolbar during Grab (equivalent to desktop 1/2/3 keys) | Low | Grab active toolbar needs additional slots |
| 🟢 Low | **Help drawer** — Add "Gesture list / Shortcuts" page to hamburger menu. Mobile shows gestures, desktop shows keybindings. | Medium | Extend OutlinerView drawer or add separate drawer |

## UX Polish backlog

Bug fixes and improvement candidates identified during UX validation (2026-03-26).
Bugs are also tracked on GitHub Issues #69–#73.

### Bug fixes (Issues)

| Priority | Item | Issue | Complexity |
|----------|------|-------|-----------|
| ~~🔴 High~~ | ~~Tab key shows no toast when Edit Mode blocked for read-only objects~~ ✅ 2026-04-17 (MeasureLine now editable; `!activeObj` guard added) | [#69](https://github.com/yuubae215/easy-extrude/issues/69) | ~~Low~~ |
| ~~🔴 High~~ | ~~Stack button incorrectly enabled for ImportedMesh / MeasureLine~~ ✅ 2026-04-17 | [#70](https://github.com/yuubae215/easy-extrude/issues/70) | ~~Low~~ |
| ~~🟡 Medium~~ | ~~No cancel button in mobile toolbar during measure placement~~ ✅ (`_measure.active` branch added to `_updateMobileToolbar()`) | [#71](https://github.com/yuubae215/easy-extrude/issues/71) | ~~Low~~ |
| ~~🟡 Medium~~ | ~~R key (Rotate CoordinateFrame) missing from Object mode status bar hints~~ ✅ (`appendInfoHint('R', 'Rotate')` in `_refreshObjectModeStatus()`) | [#72](https://github.com/yuubae215/easy-extrude/issues/72) | ~~Low~~ |
| 🟢 Low | Modal dialogs lack label associations and keyboard navigation | [#73](https://github.com/yuubae215/easy-extrude/issues/73) | Medium |

### Improvement proposals

| Priority | Item | Complexity | Notes |
|----------|------|-----------|-------|
| ~~🟡 Medium~~ | ~~**A-1: Context-sensitive status bar**~~ ✅ — `R Rotate` hint for CoordinateFrame via `appendInfoHint()` in `_refreshObjectModeStatus()` | Low | — |
| ~~🟡 Medium~~ | ~~**A-2: Live coordinates during Grab**~~ ✅ — `X:${cx} Y:${cy} Z:${cz}` in `_updateGrabStatus()` (lines 5175-5181); already implemented | Low | — |
| 🟢 Low | **A-3: CoordinateFrame rotation arc guide** — Overlay arc in Three.js to indicate rotation axis during R key | Medium | Requires new Three.js geometry |
| 🟢 Low | **B-3: Measure label tap** — Tap on MeasureLine distance label to copy to clipboard or convert units | Low | `MeasureLineView` + click handler |
| 🟢 Low | **C-1: Measure Panel** — List all MeasureLines in N panel with naming and CSV export | High | UIView + OutlinerView extension |
| 🟢 Low | **C-2: Snap grid visualization** — Overlay grid lines during Ctrl+Grab | Medium | Three.js GridHelper subset |
| 🟢 Low | **C-3: CoordinateFrame TF tree visualizer** — Display parent–child frame relationships as arrows in 3D viewport | High | ADR-018, ADR-019 |

---

## 未移管 — GitHub Issues への委譲待ち (2026-08-12)

**この節は凍結の例外ではない。** 下の 14 項目は「設計判断を伴わない機能要望」なので
`docs/DEFERRAL_LEDGER.md` ではなく GitHub Issues が register である (ADR-123 D2)。
ただし Issue 化は**外向きの操作なので未着手**であり、移管が済むまでここに置く。
登録簿の **DEF-021** がこの節を指しており、満期は tracking issue が作られたときである。

| 元の節 | 項目 |
|---|---|
| frontend backlog | Multi-face extrude (Shift+click) |
| frontend backlog | CoordinateFrame assembly-mate positioning (`matchedFrameId`) — **コードに存在せず未着手** |
| frontend backlog | Node Editor — CoordinateFrame `translation`/`rotation` を編集可能パラメータに |
| frontend backlog | Assembly groups (virtual TransformNode pivot) |
| frontend backlog | Revolute / prismatic constraints in Node Editor |
| Mobile UX Phase 3 | Axis constraint buttons (during Grab) |
| Mobile UX Phase 3 | Snap mode toggle (during Grab) |
| Mobile UX Phase 3 | Help drawer (gesture list / shortcuts) |
| UX Polish | A-3: CoordinateFrame rotation arc guide |
| UX Polish | B-3: Measure label tap |
| UX Polish | C-1: Measure Panel |
| UX Polish | C-2: Snap grid visualization |
| UX Polish | C-3: CoordinateFrame TF tree visualizer |
| UX Polish (bug) | Modal dialogs の a11y — **3 つの register が食い違っている**。下記参照 |

### Modal a11y (#73) — register が三様に食い違った実例

2026-08-12 の実測 (ADR-123 §力学 4):

| register | 答え |
|---|---|
| GitHub Issues | `closed / completed` (2026-03-26)。**閉じた PR は 0 件** |
| この文書 | 🟢 Low で生きている |
| コード | **部分的に実装**。#73 が名指しした 3 箇所のうち `aria-haspopup` / `aria-expanded` / `role="option"` / `aria-selected` は在るが、指定された `UIView.js:46` ではなく `src/components/Header/ModeDropdown.jsx` に (React 移行のついで)。`UIView.js` の aria 属性は 0 件 |

冒頭の「Bugs are **also** tracked on GitHub Issues #69–#73」という書き方が二重管理の
自己申告であり、その通りにドリフトした。移管の際は **コードを見て実体を確かめてから**
Issue を開き直すこと (どの register も権威ではない)。

## Completed phases

Full implementation history in git log. Detailed design rationale in the respective ADRs.

| Feature | Completion | ADR / Notes |
|---------|------------|-------------|
| CoordinateFrame Placement Policy (ADR-034) — Phases P-1 to P-3: ghost overlay, pick sub-mode, provenance + console API | 2026-04-20 | ADR-034 |
| Spatial Node Editor Phase S-2 — SpatialLink editing in Node Editor (port drag, edge delete, shared command) | 2026-04-16 | ADR-030, ADR-022 |
| Spatial Node Editor Phase S-1 — unified scene graph + layer filter toggles in Node Editor | 2026-04-16 | ADR-016, ADR-028, ADR-030 |
| Geometric Host Binding (ADR-032) — Phases H-1 to H-6: linkType 拡張・座標変換・Grab 拘束・Mobile/PC 作成 UI | 2026-04-15 | ADR-032 |
| CoordinateFrame Phase C (ADR-033) — Phases C-1 to C-4: Auto-Origin 廃止・作成 UI (PC+Mobile)・ライフサイクル表示 | 2026-04-15 | ADR-033 |
| SpatialLink — Design: Geometric Host Binding vocabulary (ADR-032 Proposed) | 2026-04-13 | ADR-032 |
| Spatial Annotation System — Phases 1 to 3 (Rendering layer, Classification UI, Creation UX) | 2026-04-11 | ADR-029, ADR-031 |
| Map Mode Interaction Model (Phases M-1 to M-5: three-state draw, naming, platform UX, snapping, animations) | 2026-04-11 | ADR-031 |
| Spatial Annotation System refactor (UrbanPolyline→AnnotatedLine etc.) | 2026-04-08 | ADR-029 |
| Coordinate Space Type Safety (Phases 1–3: instanceof hotfix → JSDoc brands → API separation) | 2026-04-07 | PHILOSOPHY #21, CODE_CONTRACTS |
| Wasm Geometry Engine (Phases 1–4: Rust/Wasm + Worker + COOP/COEP) | 2026-04-05 | ADR-027 |
| IFC Semantic Classification | 2026-04-01 | ADR-025 |
| Undo / Redo (Phases 1–4: Command pattern, all entity types) | 2026-03-27 | ADR-022 |
| Mobile UX (Phases 1–2: toolbar, gestures, long-press, onboarding) | 2026-03-28 | ADR-023, ADR-024 |
| BFF + Microservices (Phases A–C: BFF, WebSocket, STEP import, ImportedMesh) | 2026-03-21 to 2026-03-22 | ADR-015, ADR-017 |
| Entity taxonomy redesign (Cuboid→Solid, Sketch→Profile) | 2026-03-26 | ADR-020, ADR-021 |
| CoordinateFrame (Phase A: attach + auto-origin; Phase B: nested hierarchy + rotation) | 2026-03-23 | ADR-018, ADR-019 |
| Anchored Annotations & Scene Graph API | 2026-04-06 | ADR-028 |
| Save / Load Scene UI + SceneSerializer | 2026-03-26 | ADR-015 |
| MeasureLine (1D annotation with snap) | 2026-03-22 | ADR-021 |
| Scene JSON export + import (Ctrl+E / Ctrl+I) | 2026-03-31 to 2026-04-01 | ADR-015 |
| DDD Phases 1–6 (domain entities, events, graph model, sub-element selection) | 2026-03-20 | ADR-009–ADR-014 |
| MVC refactor, ROS world frame, Blender-style UI and controls | 2026-03-17 to 2026-03-19 | ADR-002–ADR-008 |
