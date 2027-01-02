# データの関係図

どのデータがどこにあり、何が何を指すかを 1 枚にまとめたものです。図の言葉と欄の名前が実際のデータと違えば、`src/DataModelDoc.test.js` が落ちます。

欄の全部と意味は、スキーマが正本です: [要件](../schema/context-0.8.schema.json)、[配置](../schema/layout-1.2.schema.json)、[シーン](../schema/scene-1.6.schema.json)。

## 1. どこに何があるか

```mermaid
flowchart TB
  subgraph files_in["取り込めるファイル"]
    stepIn["STEP<br/>.step / .stp"]
    modelIn["モデルだけのファイル<br/>.json"]
  end

  subgraph screen["画面"]
    written["要件に書いた物<br/>箱・台・ロボット・人<br/>場所・通り道<br/>つなぎ・運搬"]
    only["画面だけの物<br/>測った線・STEP の形<br/>要件にしていない箱"]
  end

  doc["要件の文書 (正本)<br/>物の配置・要求<br/>変数・決定"]

  subgraph project["プロジェクトのファイル .ctx.json"]
    docIn["要件の文書<br/>そのまま入る"]
    onScreen["onScreen<br/>画面だけの物"]
  end

  subgraph copies["渡すためのファイル (写し)"]
    modelOut["モデルだけのファイル<br/>.json"]
    stepOut["STEP<br/>.step"]
    bpmn["物の流れ<br/>.bpmn"]
  end

  stepIn -->|"Import STEP"| only
  modelIn -->|"Import a model"| only
  doc -->|"描く"| written
  written -->|"動かすと書き戻す"| doc
  only -->|"要件に加える"| written
  doc <-->|"Save project<br/>Open project"| docIn
  only <-->|"Save project<br/>Open project"| onScreen
  screen -->|"Export model only"| modelOut
  screen -->|"Export as STEP"| stepOut
  screen -->|"Export the flow"| bpmn

  classDef blue fill:#e2efff,stroke:#1c6fd1,color:#101418
  classDef orange fill:#ffeedd,stroke:#c65a00,color:#101418
  classDef grey fill:#f1f3f5,stroke:#5d6670,color:#101418
  class written,doc,docIn blue
  class only,onScreen orange
  class stepIn,modelIn,modelOut,stepOut,bpmn grey
```

- **青は要件の文書が決めます。** 画面で動かすと、値は文書に書き戻されます。
- **橙は画面だけにあります。** どの検査も要件として読みません。保存するときだけ、文書の隣の `onScreen` に入ります。
- **灰色は写しです。** 渡した先で直しても、ここには戻りません。取り込んだ物は、画面だけの物になります。

結果の記録 (`outcomes`) は要件の文書に入り、`Results` の一覧にはブラウザが持つ写しが並びます ([ADR-254](adr/ADR-254-a-project-keeps-how-it-turned-out.md))。写しが消えても、ファイルを開けば戻ります。

要件の文書を開いていないときは、画面の物はすべて画面だけの物です。`Scene to server` と `Scene from server` は、サーバと一緒に動かすときだけ使うので描いていません。

## 2. 要件の文書の中

誰が何を求め、どの値が決まり、それが物の配置にどう使われるかです。型の名前は 5 にあります。

```mermaid
erDiagram
  actors["人"] {
    string ref
    string discipline "担当"
    boolean endUser "使う人か"
  }
  sources["出どころ"] {
    string ref
    string kind "聞き取り・図面など"
  }
  given["事実"] {
    string ref
    string status "測った・仮定など"
    object attrs "値"
  }
  requirements["要求"] {
    string ref
    object kpi "何の数か"
    object criterion "合格の線"
    object admissible "許せる範囲"
  }
  variables["変数"] {
    string ref
    string unit "単位"
    object domain "動ける範囲"
  }
  decisions["決定"] {
    string ref
    any nominal "決めた値"
    string rationale "理由"
    string status
  }
  approvals["承認"] {
    string ref
    string by "誰が"
    string at "いつ (UTC)"
    object values "そのときの値"
    string condition "どんな条件で"
  }
  acceptance["検査"] {
    string ref
    object predicate "確かめること"
  }
  entities["配置の中の物"] {
    string ref
    string type
    object position
    object dimensions
  }

  actors ||--o{ sources : "話した (by)"
  sources }o--o{ given : "根拠になる (evidence)"
  actors ||--o{ requirements : "求めた (by)"
  requirements }o--o{ variables : "範囲を絞る (constrains)"
  decisions }o--o{ variables : "値を決める (resolves)"
  actors }|--o{ decisions : "決めた (decidedBy)"
  decisions ||--o{ approvals : "認められた (of)"
  actors |o--o{ approvals : "認めた (by)"
  given ||--o{ entities : "値を渡す ($fact)"
  variables ||--o{ entities : "値を渡す ($variable)"
  decisions ||--o{ entities : "値を渡す ($decision)"
  acceptance }o--o{ entities : "確かめる (predicate)"
  requirements }o--o{ acceptance : "数を測る (kpi)"
```

配置の中の数は、そのまま書くほかに、事実・変数・決定を指して書けます。指していれば、値が変わったときに物も動きます。

## 3. 配置と物の流れ

`specification.layout` の中です。型の名前は 4 にあります。

```mermaid
erDiagram
  Solid["箱"] {
    string ref
    object dimensions "大きさ"
    object flowNode "パレット・コンベヤなど"
  }
  CoordinateFrame["台・ロボット・カメラ・人"] {
    string ref
    string robotRole "ロボットの根元・フランジ・手先のどれか"
    string frameRole "人の立ち位置か"
    object camera "カメラなら"
    object hand "手先の道具"
  }
  AnnotatedPoint["Hub・Anchor"] {
    string ref
    string placeType "Hub など"
  }
  AnnotatedLine["通り道・境目"] {
    string ref
    string placeType "Route か Boundary"
    object traffic "人か物か、幅"
  }
  AnnotatedRegion["区画"] {
    string ref
    string placeType "Zone"
  }
  transfers["運搬"] {
    string from "取る置き場"
    string to "置く置き場"
    array steps "途中の検査・加工"
  }
  constraints["つなぎ"] {
    string source
    string target
    string semanticType "固定・載せる・含むなど"
  }

  CoordinateFrame ||--o{ transfers : "ロボットか人が運ぶ (transfers)"
  transfers }o--|| Solid : "置き場にする (from, to)"
  transfers }o--|| AnnotatedPoint : "置き場にする (from, to)"
  CoordinateFrame }o--o| CoordinateFrame : "ここから測る (parentRef)"
  Solid }o--o| CoordinateFrame : "ここから測る (parentRef)"
  constraints }o--|| Solid : "つなぐ (source, target)"
  constraints }o--|| CoordinateFrame : "つなぐ (source, target)"
  constraints }o--|| AnnotatedRegion : "つなぐ (source, target)"
  constraints }o--|| AnnotatedLine : "つなぐ (source, target)"
```

置き場は、物の持ち手が変わる所、または流れの始まりと終わりです ([ADR-250](adr/ADR-250-a-place-is-where-things-change-hands.md))。専用のデータは無く、運搬の `from` と `to` に名指しされた物が置き場になります。箱と Hub のほか、区画や通り道も名指しできます。

### 機器の台帳

腕・手・カメラは、どの機器かを型番と版で名乗れます (`equipment` の `model` と `rev`、[ADR-258](adr/ADR-258-a-project-names-its-equipment-and-keeps-the-numbers.md))。台帳は案件の外に 1 つあり、ブラウザが持ち、`.equipment.json` のファイルで渡します。

```mermaid
flowchart LR
  subgraph list["機器の台帳 (案件の外に 1 つ)"]
    v1["型番 A 版 1<br/>書き換えない"]
    v2["型番 A 版 2<br/>直した数字と、わけ"]
  end
  subgraph cell1["案件 1 のファイル"]
    hand1["手<br/>equipment: 型番 A 版 1<br/>版 1 の数字の写し"]
  end
  subgraph cell2["案件 2 のファイル"]
    hand2["手<br/>equipment: 型番 A 版 2<br/>版 2 の数字の写し"]
  end
  v1 -->|"取り込んだ"| hand1
  v2 -->|"取り込んだ"| hand2
  v2 -.->|"新しい版があると知らせるだけ"| hand1
```

数字は案件にも残るので、台帳が無くても案件は開けて、検査もできます。案件が自分で決めている値 (変数や決定) は、取り込んでも変わりません。

## 4. 画面の物とデータの型

画面の物は、種類ごとに型があります。要件に書くと、どれも `HydratedEntity` という 1 つの型になり、`type` の欄が種類を言います。

| 画面の物 | シーンでの型 | 要件に書けるか |
|---|---|---|
| 箱 | `Solid` | 書ける |
| 台・ロボット・カメラ・人の立ち位置 | `CoordinateFrame` | 書ける |
| 通り道・境目 | `AnnotatedLine` | 書ける |
| 区画 | `AnnotatedRegion` | 書ける |
| Hub・Anchor | `AnnotatedPoint` | 書ける |
| 測った線 | `MeasureLine` | 画面だけ |
| STEP で取り込んだ形 | `ImportedMesh` | 画面だけ |
| 高さを付ける前の下描き | `Profile` | 画面だけ |

つなぎは、シーンでは `Link`、要件では `HydratedConstraint` です。

## 5. 要件の文書の欄と型

欄の名前と、その中身の型の名前は別です。たとえば事実は、`given` という欄に `Fact` という型の物が並びます。

| 欄 | 型 | 何か |
|---|---|---|
| `actors` | `Actor[]` | 人 |
| `sources` | `Source[]` | 出どころ |
| `given` | `Fact[]` | 事実 |
| `requirements` | `Requirement[]` | 要求 |
| `variables` | `Variable[]` | 変数 |
| `decisions` | `Decision[]` | 決定 |
| `approvals` | `Approval[]` | 誰が・いつ・どの値を・どんな条件で認めたか。1 件 1 行で、足すだけ |
| `acceptance` | `Acceptance[]` | 検査 |
| `specification` | `Specification` | 配置 (`layout`) と、要求から物までのたどり方 (`trace`) |
| `version` | 決まった文字列 | 書き方の版 |
| `meta` | `Meta` | 名前と説明 |
| `intents` | `Intent[]` | 何のためのセルか |
| `obligations` | `Obligation[]` | 誰が何を納めるか |
| `arrangements` | `Arrangement[]` | 誰が言った、物どうしの位置の関係か |
| `owners` | `EntityOwner[]` | 区画を直せる人 |
| `valueSets` | `ValueSet[]` | 比べるために取っておいた値の組 |
| `planOrder` | 名前の無い型 | 通る案を並べる順 (`few` / `room` / `fast`)。無ければ `few`、変更の少ない順 |
| `proposals` | `Proposal[]` | 直せる人への提案 |
| `agenda` | `AgendaItem[]` | 話し合いに出した食い違い |
| `outcomes` | `Outcome[]` | 案件がどう落ち着いたか。記録した日の写しで、文書のほかの欄を指さない |
| `kpiCatalog` | 名前の無い型 | 担当ごとに答える数の一覧 |
| `criteriaAgreement` | 名前の無い型 | 使う人たちが合意した線 |
| `criteriaHearing` | 名前の無い型 | 合意の前に試した線 |
| `onScreen` | 名前の無い型 | 画面だけの物。1 つ 1 つの形はシーンのスキーマが決め、この型では中身を問わない |

「名前の無い型」も形は決まっていて、文書の型 `ContextDSL` の中に直に書かれています。

## 6. 型の作り方

3 つのスキーマから `pnpm gen:types` が型を作ります ([ADR-245](adr/ADR-245-the-types-of-the-data-come-from-its-schema.md))。手では書きません。

| ファイル | 中身 |
|---|---|
| `src/types/context-doc.d.ts` | 要件の文書 |
| `src/types/layout-doc.d.ts` | 値を全部決めた後の配置 |
| `src/types/scene-file.d.ts` | シーン |
| `src/types/context-file.d.ts` | 手で書いた入口。メモリの中の文書 `ContextDoc` と、`onScreen` を足したファイル `ProjectFile` |
