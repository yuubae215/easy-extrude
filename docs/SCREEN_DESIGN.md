# Screen Information Architecture

Defines the structure and content of information displayed on each screen of easy-extrude.

> **When to update this document**
> - When adding a new mode or sub-state
> - When the toolbar, status bar, or N panel content changes in an existing mode
> - When adding a new entity type that changes the N panel or Outliner display
> - When a difference arises between mobile and desktop

---

## Screen List

| Screen ID | Name | Transition Condition |
|-----------|------|---------------------|
| `S-01` | Object Mode (no selection) | On startup / Escape / Tab |
| `S-02` | Object Mode (object selected) | Click on object |
| `S-03` | Object Mode (CoordinateFrame selected) | Click on CoordinateFrame |
| `S-04` | Edit Mode · 2D Sketch | Select Profile + Tab |
| `S-05` | Edit Mode · 2D Extrude | Confirm Sketch → Enter |
| `S-06` | Edit Mode · 3D (Solid editing) | Select Solid + Tab |
| `S-06b` | Edit Mode · 1D (MeasureLine endpoint drag) | Select MeasureLine + Tab |
| `S-07` | Grab in progress | G key / long press |
| `S-08` | Face Extrude in progress | Edit 3D + select face + E key |
| `S-09` | Measure placement in progress | M key |
| `S-10` | Rect selection in progress (desktop only) | Drag on empty space |
| `S-17` | Context DSL Demo overlay (ADR-047) | **Start ▾ → Guided story (tutorial)** / `?demo=context` / `window.__easyExtrude.demoContext()` |
| `S-18` | Onboarding tour quest card (ADR-065 Phase 6) | First run on a fine pointer (no `ee_tour` localStorage flag); on any device from **Start ▾ → Quest tour** and the empty-scene card (Issue #490); advances from scene facts; suppressed while any Context/demo/gallery overlay is active, and on a phone while a side drawer is open |
| `S-19` | Home / Launch screen (ADR-089) | On startup when no `ee_home='skip'` flag; reopened via **Start ▾ → From a layout template** |
| `S-22` | 起動できなかった案内 (Issue #482) | 起動の同期区間が投げた (起動ゲート `src/main.js`)。3D を描けない (`NO_3D`) とアプリの不具合 (`EDITOR_ERROR`) で文言を分ける。editor shell の**代わり**に出る |
| `S-23` | 空のシーンの案内 (ADR-189 / Issue #482) | 物が 0 個 (最後の物を消した) で、ホーム・テンプレートの一覧・要件パネル・案内ストーリーのどれも出ていない。400 ms 空のままのとき画面の中央に出る |
| `S-24` | STEP の取り込み (ADR-217) | 追加メニューの `Import STEP` でファイルを選ぶと、3D の下のバーに出る。`Import` か `Cancel` で閉じる |
| `S-25` | ヘルプ (ADR-249) | ヘッダの `Help`、スマホは `More → Help`、キーは `?`。`✕`、外側、`Escape` で閉じる |
| `S-26` | 結果の記録と一覧 (ADR-254) | 記録: 要件パネル (`Resolve conflicts`) の `Record result`。一覧: 起動ホームの `Results`、または記録を保存した後。`✕` か `Escape` で閉じ、ホームから来たならホームへ戻る |
| `S-27` | 機器の台帳 (ADR-258) | 起動ホームの `Equipment`、`Help` の「Open the equipment list」、または腕・手・カメラの Properties (`Declarations`) の `Equipment list…`。`✕` か `Escape` で閉じ、ホームから来たならホームへ戻る |
| `S-21` | 共有変数を選んでいる (ADR-107) | 場の行列の変数見出しセルをクリック (選択の種が `variables` になる。同じセルの再クリックで `empty` へ) |

---

## Information Area Definitions

Each screen is composed of the following information areas.

```mermaid
block-beta
  columns 3
  A["[A] Header"]:3
  B["[B]\nOutliner"] C["[C] 3D Viewport\n(Canvas)"] D["[D]\nN Panel\n(Properties)"]
  E["[E] Status Bar / Footer"]:3
  F["[F] Mobile Toolbar\n(mobile only)"]:3
```

**Disabled controls (all screens, ADR-065 Phase 3 "disabled-as-quest")**: a
`disabled` toolbar/header button renders as a stylized *locked* state (dashed
border, legible label, `cursor:help`) instead of the former mute
`opacity:0.35`. Tapping/clicking a locked control shows the unmet gate
condition as an info toast (e.g. "Select an object first", "The Origin frame
is fixed to its Solid") — the reason and the disable flag derive from the
SAME gate-predicate return value (`src/view/ChromeGates.js`); a silent
disabled tap is unrepresentable (PHILOSOPHY #11/#25). The per-screen toolbar
tables below list *which* slots are disabled; the reason wording lives in the
gate module.

---

## Per-Screen Information Definitions

### S-01: Object Mode (no selection)

#### [A] Header
| Element | Content |
|---------|---------|
| Mode selector | `Object Mode ▾` |
| Status | (empty) |
| Header actions | **動詞ごとに 1 入口** (ADR-108): desktop = `Nodes` (作業面トグル) / `Start ▾` / `Save ▾` / `Open ▾` / 発見カウンタ / `Context ▾` / `Help`、mobile = `⋯` が同じ 4 動詞を畳む。**対象は入口ではなく引数** — プロジェクト / モデルだけ / STEP / 工程の流れ (書き出しだけ) / サーバは `Save ▾` `Open ▾` の中、レイアウトテンプレ / Context テンプレ / 物語 / クエスト / 誘導フォームは `Start ▾` の中。BFF 未接続でも**消えず**理由つき disabled (原則 #15 / #11) |

#### [B] Outliner
- **Two SIDES, one dock** (ADR-111): `Scene Collection` (geometry — entities with a
  body) and `Document` (semantic — the context document's shared design variables).
  The switch is the title bar. Cardinality is always exactly 1 — a navigator
  without a side does not exist — and the default is geometry (initial frequency).
  - **Why two sides rather than one tree:** a shared variable is *selectable*
    (ADR-107) but has no body. Mixing it into the geometry tree would change that
    tree's meaning from "the structure of what exists" to "a list of what can be
    selected" — two meanings on one widget (§1.1).
  - **A variable row says what the number is** (Issue #495): its description first, then the ref the other
    panels use and where it stands. With a mouse each is one line and the tooltip has both whole, with the
    unit; on touch the description wraps and everything pressed is 44px. No description → the ref comes first.
  - **The button at the bottom adds what the side lists** (`navigatorAdd`): a box in `Scene Collection`,
    a variable in `Document` — it opens the document intake on the new variable's first field. With no
    requirements file there is nothing to add to, so there is no button; `Start from a template` is the way.
    `Shift+A` adds a 3D thing on either side. On touch, which has no Shift+A, the button opens that
    menu (Box, Robot, Camera …) instead of making a box at once (Issue #490).
  - Semantic rows are **windows**, not entrances: clicking one goes through the
    same `onSelectVariable` window the floor's matrix header uses, so the five
    selection verbs stay five (ADR-099 D1).
  - The semantic side is **never removed** when a document is absent (原則 #15).
    Its zero is declared in **two kinds** — "no context document yet" and "this
    document declares no shared variables" — because the next move differs.
  - Which side hosts which selectable kind is a declaration table
    (`view/NavigatorSides.js`); an undeclared kind throws, and
    `src/NavigatorAddressCensus.test.js` counts selectable kinds with no address (0).
- Geometry side lists all objects in the scene
- Each row: mark + name + badges + menu (⋮) + visibility toggle (eye)
- **The name comes first** (Issue #495): it is not shortened for a badge. With a mouse a row is one line: a word
  badge (robot, camera, IFC class, place type) that does not fit beside the name is not shown, and a name longer
  than the panel ends in `…`. On touch, where there is no tooltip, the badge goes to the next line and the name
  wraps, up to four lines. ⋮ and eye revealed by hover lie over the row's end and take no width at rest
  (a hidden row, and touch, keep a place for them), so a row's size never changes on hover. The row's
  tooltip is the full name and what each badge means.
- **The panel's right edge changes its width** (wide layout): 240px at first, 160–480px, never more than half the
  window; double-click resets it, ←/→ move it when focused. What sits beside the panel moves with it
  (`EdgeOccupancy.leftDockWidth`). Kept on the device, not in the scene. The narrow layout's drawer stays 260px.
- **A robot is one row, and what it carries is under it** (ADR-274 D7, ADR-275): `Robot  ROBOT` → `Flange` → `Hand · Robotiq 2F-140`
  and `Hand camera  CAMERA` side by side. The flange is where the two are mounted: it is selected from its row (a press on it in 3D
  means the hand or the arm), and is not moved or deleted by itself. The scene has no robot entity (ADR-090), so the row of the base frame is the robot's: selecting,
  hiding or deleting it does that to the robot. Its name is the base frame's when somebody gave one, else the arm's model
  (`Robot` while undeclared); the model and the frame's own name stand small under it where they differ. A robot, a flange, a hand and a
  camera have their own marks (`markOf`), not the frame's.
- Marks are drawn, never emoji or typed characters. (On every screen, emoji are out: a sign beside a word is a
  `<Mark name>` from `components/Chrome/Mark.jsx`, in the text's colour and size — `src/EmojiCensus.test.js`.)
- **`List` / `Graph`** (ADR-205) — two buttons under the side tabs, on the geometry side only. `Graph` draws what hangs from
  what from top to bottom (solid = part of, dashed = fixed to, dotted = resting on now — ADR-225, violet = in that zone — ADR-170 S5), links as coloured bows over it. It is folded to the
  panel's width: siblings side by side while they fit, leaves down a rail when they do not, then branches wrap to the next
  row — so it scrolls down, not sideways. A press selects;
  what is selected keeps its partners bright and is scrolled into view. The key below the graph stays put. A thing's
  own parts (its frames, a robot's `tcp`) are drawn too, on a row before what rests on it when the row wraps. What has no
  partner at all stands under the tree by name (`Not linked to anything`). During the guided story the rows are shown.
- **The Graph's strip** (ADR-207, `GraphStrip`), between the graph and its key, works on what is pressed. A name: its relations,
  one line each, with `Disconnect` on a link, a name to press on what it stands on, and `set in Properties` on a declaration; `Connect to…`; `Change parent…` on a frame
  that can move. A line: that link and its `Disconnect`. While a target is picked: `Press what to connect “X” to` and `Cancel`.
  With a mouse one name can also be dragged onto another; a finger's drag scrolls. The kinds are chosen in the same picker
  as with `L`, headed `X → Y`; what would make a loop is left out, with the reason.
- **A row names its thing's partners under its name** (ADR-205, `RowRelations`): `on Workbench` for what it stands on now, read from
  where it is (ADR-225 — pressing the name selects that thing in 3D, clear of the panel; `said to be on X, but is not` when a
  declaration differs), and at a link's
  two ends `connects → Workbench` / `connects ← Power inlet (100V)`. An `Origin`'s links are on its object's row. A link the
  nesting says is not repeated; two lines at most, then `+N more` (all are in the tooltip and the menu's head). Not during
  the guided story, which reveals the links at its own step.
- **One chain means "linked"** (`LINK_MARK`), whichever way the links run; the direction is in Properties →
  Relations → Spatial Links (`Links to` / `Linked from`), for frames too. "Not linked" has no mark.
- **On touch a row is 44px high and the eye and the triangle are 44px squares** at its two ends; the drawer is 260px wide so the
  name keeps its room (`rowMetrics`).
- **A row's mark tells its kind without colour** (`OutlinerRowMath.ROW_MARKS`, Issue #495): box = cube,
  sketch = pencil, coordinate frame = three axes, robot = an arm, each place type its own (`PLACE_MARKS`), imported shape = triangulated mesh, zone = dashed plate; no two kinds share a mark and
  each has a title.
- **What moves together is nested** (`carriedUnder`): a thing fixed to a frame (`jointType: fixed`) or mounted on it
  sits under that frame, so `Supply bin` → `Origin` → `inner floor` → `Workpiece 1`. A link that carries no position
  (`connects`, `references` …) and a thing merely resting on another do not nest. Fixed in two places, or in a
  loop, a thing has no one parent and stays at the top. Derived from the links; `parentId` is untouched.
- **Rows open and close with a triangle** (`foldRows`, Issue #495). Every row starts closed: inside an
  object is mostly its `Origin`, which every object has. A row that holds nothing has no
  triangle. A closed row wears the chain when something inside it is linked, and a small struck-through eye when
  an object or a robot inside it is hidden (not for a frame, which is undrawn until asked for). A selection made elsewhere, or a
  reparent, opens the way to its row; while a link target is picked every row is shown. Session only, not saved.
- **Nothing in a row takes a press while it cannot be seen** (Issue #495, `menuAffordance`): ⋮ is pressable only
  on hover / keyboard focus. On touch the selected row has it, 44px, and the eye is always shown.
- **A row has a menu** (Issue #495) — right-click, its ⋮, or on touch holding it (400 ms, < 8 px). It is the 3D view's
  menu (one list, `ContextMenuHandler._itemsFor`), opened under the row, and it selects the row's object first.
  - Its head says what the row's marks mean (`rowFacts`, the same words as the tooltip): a finger has no tooltip.
  - It lists only what works on the thing. A line in the head says why a usual entry is missing: `Origin` goes with
    its object; a frame fixed to another cannot change parent until unfastened.
  - `Rename` edits the name in the row (in the 3D view: a dialog; `F2` too). `Change parent…` (frames) lists the
    possible parents; `Origin` is named with its object. What goes on in the 3D view (`Grab`, `Link to…`,
    `Duplicate`, `Mount on frame`) closes the phone's drawer. Delete is here, not on the row.
  - None while a link target is picked, or during any other operation (a toast says to finish it).
- **What a row refuses, it answers**: dragging anything but a frame, dragging or double-clicking `Origin` — a toast with why, and what does it instead.
- **A deletion says so and offers the way back**, from every entrance (a row's menu / X / toolbar / long-press):
  toast `Deleted "<name>"  [Undo]`, 7 s. The Undo is the history's own step, so the toast leaves as soon
  as the deletion is no longer the newest entry.
- Active row: highlighted
- CoordinateFrames displayed indented under their parent object
- **Hidden rows announce themselves without hover** (`OutlinerRowMath`): the eye
  becomes a *closed* eye and stays at full opacity (on a visible row it is
  hover-revealed), and the row greys out — name dimmed + italic, icon/badges at
  40% opacity. Three independent channels (glyph / colour / slant) so the state
  survives low contrast and colour-vision differences. The active row keeps its
  selection colour while hidden. This is the surface where the robot skeleton is
  shown/hidden (ADR-087) and it ships hidden on the default scene, so it is the
  first hidden entity a user meets.

#### [C] 3D Viewport
- Shows the ground grid plane (Z=0)
- Displays all object meshes (no selection)
- Top-right: Axis gizmo (mini-axis with X/Y/Z labels)
- Entity identity labels (ADR-070): Solid/Profile/ImportedMesh carry a floating
  HTML name label, disclosed on **selection/hover** (staged — never always-on);
  an assigned IFC class adds a `· Class` badge, colours the accent bar, and
  tints the mesh base colour. CF labels show `⌖ name` (+ RPY readout while
  selected). Shared `EntityLabel` helper; screen-space sizing (#27).
  Names at one place stand apart: the selected one keeps its spot, the others move,
  and none stands under the gizmo or the PERSP button (`view/LabelPlaces.js`).

#### [D] N Panel
- Empty (no object selected; hidden or blank)
- **On screen it is called `Properties`** — the one name (ADR-190 / Issue #496; the
  glossary row `TERM.PROPERTIES_PANEL`, census `GlossaryCensus.test.js`). The heading
  reads `Properties ⓘ` with a `▸` close button.
- **Closed (desktop):** a `◂ Properties` tab stays on the right edge, under the axis
  gizmo and the `PERSP` toggle (the corner's stack is `RIGHT_CORNER_STACK` in
  `src/view/EdgeOccupancy.js`). With something selected, the tab's second line names
  it (`Cube` / `2 objects` / a variable's ref / `Grasp: <object>` (word from `TERM.GRASP_RELATION`, same as the panel's section heading) —
  `src/view/PropertiesTab.js`). Click or N opens the panel; selecting does **not**
  open it. Narrow layout: no tab — the header's properties button opens it.
- **Numbers and words (ADR-191 / Issue #496):** positions and sizes keep up to 3
  decimals with trailing zeros dropped (`panelNumber()` in `src/view/PanelNumbers.js`);
  the unit is stated once in the heading — `Location (World, mm)`, `Rotation (Local · RPY, °)`
  — and is not uppercased with it. The size boxes of a solid take a typed number (#621): the face on the `+` side moves. Below them stands how to
  pull a face instead, in the device's words (`sizeChangeNote`). A tray takes both its outer and its
  inner size: a typed outer size keeps the walls and the floor as thick as they are, a typed inner size leaves the outside. A
  drawn sketch takes its width and depth, and its middle stays.
  Under Location, `A move takes along what stands on it (n)` is there while something stands on the thing (ADR-170 S6). A variable's ranges, firmness and conflict gap
  are words from `src/view/RangeWords.js`: `200–350 mm (350 excluded) · flexible`,
  `No overlap: 30 mm apart (350–380 mm)`; firmness is `firm` / `flexible` on screen
  (glossary `TERM.FIRM` / `TERM.FLEXIBLE`) while the file keeps `must` / `should`.
- **Groups (ADR-192 / Issue #496):** under the name, an object's panel is four
  foldable groups — `Shape & position` → `Checks` → `Relations` (zone owner and
  overlaps, links, frames, declared relations) → `Declarations` (IFC class, place
  type, mass, flow node, description). A robot or a camera folds the same way
  (ADR-203): position → Checks → parent, child frames, links → arm, hand and
  camera; a fixed frame has no Declarations. Links, variables and relations keep
  their body on top and show the two permanent groups, Checks and
  Relations. Shape and Checks start open; a closed header lists what it holds, and
  the Declarations header shows ⚠ when something inside needs an answer; the
  folded state is remembered (`localStorage.ee_properties_groups`). Table:
  `src/view/PropertiesGroups.js`. A choice among more than 8 opens as a searchable
  list (`src/view/ChoiceList.js`). A `▸` link from the grasp search to a declaration
  selects its owner, opens the group the editor is in and scrolls to the editor; a
  group opened by a link stays open until its header is pressed, and is not remembered.
- **No dead ends (ADR-192):** a variable in conflict shows `Resolve conflicts ▸`
  (opens the requirements panel on it). With no checks in the file, Checks says
  how to add the kinds below, and that others are written into the saved file
  by hand; its button saves the file.
- **Trying a value (ADR-209):** a check that waits for an undecided value has a filled button `Try a distance`
  (`Try a value` when it is not in mm) next to its answer, in the checks card on the 3D view and in Properties → Checks. It opens
  the try bar in the requirements panel's place, 3D view above it: the value as a number in its title with `not saved`,
  each check's answer with its reason, a slider that is green where every check says yes with that range in words, and `Ask for a decision`.  Asking for a decision raises the conflict (it asks who asks when no single approval right is
  held) and lands on the Floor row's value field with the tried value in it. On a phone every press is 44px; a drawer over
  the bar folds it to its title row.
- **Whole part or one place (ADR-210):** above the answers, `Look at` has two buttons, `Whole part` and `One place`. With no place drawn
  yet `One place` turns the view square to the face the camera sees and waits for a stroke across it; on a phone the bar folds to
  `Drag across the place to look at` with `Cancel` below, and the rectangle and its size in mm follow the finger. Two fingers turn the
  view. Then the view goes back and the answers are about that place. `Draw again` draws the same place anew.
- **Trying values together (ADR-215):** with two or more values that have a range, the checks card has `Try values together` (`Try the value` where one alone moves a thing, ADR-238); the template
  `Robot Cell — Decide Together` opens on it. The bar's title counts the answers (`5 of 8 say yes`, `not saved`, `Start again`). Below, one
  place for words that keeps its height: `Change 2 values and every answer is yes`, the changes, `Try these`; or that nothing has to
  change; or, with an answer pressed, why, and `Back`. Then a button per group of answers, `Camera ✓ 3/3`, `Hand`, `Arm`, `Cell`, and `Parts` for the tray; pressed, its answers open
  in the place for words, all of them on the screen, and pressed again they close (ADR-215 D7). An answer pressed says why, and the arm takes that pose; `Back` leads
  to its group. On a wide screen the groups stand side by side with their answers, and nothing has to be opened. Neither a group nor an answer
  changes place. Then one row per value: its name (pressed: what the
  value is and what it moves, in the place for words; the names there show their things in 3D) and where it
  works, a slider with that part green, the number, and a lock: with it on, the value is grey, nothing moves it and no proposal names it (ADR-227 D4). A range still being asked is pale. What the values move is drawn see-through in
  place of the thing itself, the hand in its tried size. The checks card is away while the bar is open.
- **Plans that pass (ADR-273):** `Plans`, after `Keep`, puts a list where the sliders are; pressed again, they are back. One line per plan: `2 changes`, `room 0 %`, `5.69 s`; three stand on a
  phone without scrolling. In place of the kept sets stand `Fewest changes`, `Most room` and `Fastest`; the order is kept in the file. A press tries the plan, and the place for words says what it changes
  and which value has the least room. More plans come in while it looks. After a decision on a plan another order puts first, the place for words asks whether to list them so from now on.
- **Keeping values to compare (ADR-218):** between the words and the answers of that bar, `Keep`, then the kept sets as `A 8 / 8`, `B 5 / 8`
  on a line that slides sideways. A set pressed turns the sliders, the 3D view and the answers to its values, and the place for words
  shows a note to write, what differs from the decided values, `Remove` and `Back`. The title says `kept as A` while its values stand.
- **Where a thing may stand (ADR-270):** `Properties` of a thing that stands on another has `Draw where it may stand on Bench`, or why that cannot be. The view goes above, a rectangle is drawn, and the bar opens with the box in the 3D view, seen from well above. Two arrows pull its height: one on its top, one under its nearest corner; they are away while an answer is read about. Large green marks: all answers yes; small amber ones: one says no. A mark pressed tries the thing there and says why not. First under the answers of the bar: how many of the places asked say yes, `Shrink to where all say yes` (`Shrink around the yeses` where those are too thin for a box), `Draw it again`, how much room its middle has, and where that is as the robot sees it (`590 to 710 mm ahead, 80 mm to its right to 60 mm to its left`); no axis is named.
- **A real tray (ADR-271):** under the sizes of a tray in `Properties`, `Enter measured sizes and stops`. Opened, `Outside` / `Inside` and W, D, H choose one size; a picture of the tray shows the three places it is measured at as lines ①②③, and the fields under it have the same numbers, how far each is from the drawing, and which one is `used`. A place pressed on the picture goes to its field. The picture bends as the numbers say, larger than it is. Under `Pushed against` a second picture: a side is pressed to put the stops at it, and pressed again to take them off. No axis is named: the robot is drawn where it stands, and a side is called by it (`the side next to the robot`). On the tray in the 3D view stand the lines with the same numbers while a size is looked at, and small balls where it is held: three under it, two at the long side, one at the short. From the first number on, the sizes above only show what the checks use.
- **Which pose the arm is in (ADR-215):** one line on the 3D view right above the bar, `The arm shows a pose that takes the picture`. It takes no room in the bar. The answers are raised buttons, and the ones with a pose carry a small arm, bright on the one the arm is in.
- **Playing one cycle (ADR-221):** left of that line, `Cycle` where the document says where a part is put down. Pressed, the arm goes through
  picture, pick and place with the values in the bar, the part in its hand, over and over; the line becomes the words for the moment, a line
  to pull, and `3.1 of 5.8 s · at the robot's set speed` (`cycle time, not robot speed` where the robot says no speed, ADR-228). The same button holds it and lets it go on; `✕` or an answer pressed gives the arm back.
  The view stays the person's. Where something is touched it stops there and names it. With reduced motion a press goes one step on.
- **What follows a value (ADR-227):** under a slider, one small line that starts with `↳` names the numbers a formula makes of that value
  (`TCP finger length 85 · Hand camera z -135`); it has nothing to pull. The value's name, pressed, shows the formulas. After a value is moved, the
  words read `Leave v_robot_distance at 525, change one value …`, or `The others alone do not do it. Change …`. Nothing moves before `Try these`.
- **Numbers of the real machine (ADR-228):** below the sliders, what nobody decides: the mass, the friction, the speed on straight ways, the drive of
  the fingers. No slider; a field, its unit, and a button that says `Provisional`; a number typed is only tried and stays so, pressed it is
  `Measured`. `What closes the fingers` is `Air` or `Motor`. An answer that stands on a number nobody has measured has a dashed
  line around its button and, pressed, names the numbers. A cycle time that cannot be told yet keeps the place of its number (`–`).
- **Staying in the hand (ADR-228):** `stays in hand` stands after `can carry`. Pressed, it says how hard each finger presses, how hard it has to,
  and which move asks for the most. Where it slips it says first which it is, not lifted by its weight or dropped on the way by the acceleration,
  with the friction at which each begins; the cycle, played, leaves the part or lets it fall there and stops. The cycle time, pressed, says what the turning, the straight ways, the fingers and the picture take.
- **Joints keep up (ADR-255):** `joints keep up` stands after `stays in hand`. Pressed, it says which joint is asked for the most of what it can do, on which move, and
  whether the elbow or the wrist is nearly straight there. In the 3D view the arm stands there; top left six bars, J1 to J6, against a dashed line that is all a joint can do,
  what is over it in the colour of a no; on the way a ring with `J3 needs 306 °/s², limit 286`. Two lines under the bars say what is asked and why; the list keeps its size.
- **How the ways to hold end (ADR-255 D7):** `can pick up` or `can put down`, pressed, puts five lines top left: `works`, `out of reach`, `joint limit`, `singularity`, `touches`, each with
  how many of the ways end so. On a no, the straight way is drawn as far as the arm gets and dashed from there, with a ring and `singularity 181 mm from the part`, and the arm stands
  there; where no way gets that far, the ring stands where the hand would be, with `6 mm out of reach`. The line of the list it belongs to has the same ring, and under the list
  stands `came nearest, shown in 3D`, for that line need not be the longest; on a yes `one that works is enough`. Where ways only touch something, the arm stands in
  the one that lacks the least room, the ring stands where it touches, with `2 mm more room needed`, and the line `touches` has the ring (D8). `can carry` shows the same where it already fails at one of the two.
- **The arm against itself (ADR-260):** where nothing around is in the way and the arm would touch itself, the reasons say `the wrist 1 link touches the arm's own shoulder link`, without the marks a
  thing of the cell is named in; the 3D view shows that pose with the ring where the two meet. Such an answer has no `Check pose`, for that asks only about what stands around.
- **The pose looked at by another tool (ADR-259):** an answer about touching, pressed, has `Check pose` beside `Back`. Pressed, the gap comes first, whose word it is
  second and what was not looked at third, a line each, so a phone shows all three before anything is scrolled, where the names are short: `Gap 30 mm: finger to “tray”`, `Rapier agrees on this pose.`,
  `Not looked at: …`. `Rapier disagrees, …` and `Not checked: …` stand in the colour of caution. Under them the reasons as before. Nothing changes place, the count stays, and the words go when a value moves. An answer that says nothing about touching has no such button.
- **The hand (ADR-264 D7):** a housing, fingers with pads or a cup with folds, made for the numbers declared, and the shape that is judged over it in the same faint way.
- **The things of a cell (ADR-264):** a box that wears a look is drawn as a bench, a conveyor, a tray; the box that is judged stays over it, its faces at 10 % and its edges as before. Pressed, both light up. With another size, or without the shape, the plain box is drawn.
- **Room between two things (ADR-262):** the Checks of a box in Properties end with `How much room is there to another box?` and one list of the other boxes. Choosing one adds the
  check: `Is “Bench” far enough from it?`, a place for the number, then `220 mm between them, 235 mm needed`, `measured by Rapier` and what was not looked at. The other box shows the same
  check. In the bar it is `gap ✕ 220 mm` under `Cell`; its number keeps its place, `–`, while the tool comes. A tool that is missing leaves `cannot tell` with its name, and is not counted.
- **How the parts lie (ADR-229):** `Every part 2 of 4` stands first among the answers and is no check: pressed, it says how many parts of the tray can be
  taken as they lie, the fastest and slowest time, what stops the others, and what is not looked at. Below the sliders, `In rows` / `Flat, loose` /
  `In a heap` and the tray from above, every part in it with its number, green where it can be taken in time; round it stands on which side the robot and the
  place to put down are. Under it a button for each part, for one under others cannot be hit in the picture. The 3D view has the same parts in
  the same colours. Pressed, the arm goes for that part and the others go faint: it plays its cycle, or stands where it is stopped, with the reason. Pressed
  again, or `✕`, the arm is let go. `Cycle` with no part pressed empties a tray
  of loose parts from the top, one after another (`Part 5 · Taking hold`); what was put down is gone before the next. At the end it says how many were taken in what time, and
  what keeps the rest. In rows `Cycle` is the drawn part's, alone, and `Take one after another, from the top` above the picture empties the tray. How many lie loose is typed among the numbers of the real machine.
- **Tried again a little beside, and the seed (ADR-230):** under the time on each part's button stands how often it works, of 200 picks that each miss by a
  little. Pressed, the part says what stops the others, and how many may be put down crooked and by how much. How far the hand misses is typed among the
  numbers of the real machine. Under `In rows` / `Flat, loose` / `In a heap` stands the `Seed`: typed, or `Next`, it draws another heap and other misses; the same number gives the same ones again.
- **A number to decide (ADR-238):** under the three numbers of a position in Properties stands `Make one of these a value to decide`: the axis, a new
  value with its range or one of the document's, and where the value is 0. It says that the thing stays. A number that a value decides is not typed: under it stand what decides
  it and `Let go`, and below them the way to try it.
- **A size, an angle, a number of a check (ADR-240, ADR-241):** the same form stands under the size (it also asks what stays: the bottom, the middle or the top),
  under the rotation (about which of its own axes, and what the angle of today is called) and under each number of a check that has one. What is fastened to the
  thing is named: it goes along (ADR-239). A place that only keeps a side where it is says `follows its size`.
- **Placed from (ADR-231):** under a thing's location in Properties stands the frame it is placed from (`Tray floor`, `Middle of Conveyor`, or
  `The world`) and where it is from there. Moved, turned or tilted, that frame takes the thing along; picking another leaves it where it stands. In the
  list the thing stands under its frame. Only a thing of the document has the row, and a robot's frames are not among the choices.
- **Why a part is not taken (ADR-232):** a part of the tray map that says no, pressed, says in the bar's one place for words what stops it most and what
  is enough. `All of it` brings the whole under the map: how many ways to hold it end in what, the number there is and the number asked, which part to
  take out first, and the values of which one alone would do, each a button with what it costs. It stands under the map, so no part moves from the finger.
- **What the camera finds (ADR-233):** a dashed line on the tray map is what one picture covers. The words under the count say how many parts it has in it, how
  many need a picture of their own and how many are found in none. A part that is not found says so beside what stops the arm, with what is before it.
- **The cup comes off (ADR-234):** on a suction cup the words of the cycle and of a part tell sliding from the edge coming off, and how much suction is missing.
- **Tray leans (ADR-235):** degrees and the side that is low, as the map shows it, under the arrangement and the seed. Parts that slide or fall over are a no, and pressed they
  say the slope, the friction there is and the one that would hold them.
- **In all the same (ADR-236):** where only the others are in the way, the reasons under the map say if the hand would touch nothing, push them aside and how far, or not get in.
- **Friction from (ADR-237):** under each friction of the machine's numbers stand a list of material pairs with their ranges and a field for the slope at which it slid.
  Once a pair is taken, its range and a link to its source stand under it.
- **Carrying, beside the other answers (ADR-222):** `can carry` stands after `can put down`. A "no" names what is met on the way across, the arm
  shows the pose, and `Cycle` plays up to it. In Properties each place to put a part down has a row for it, with `no joint turns more than, in one move (°)`; the
  limit holds for the ways to the part and back as well (ADR-223). Empty = no limit: the arm keeps its form on every move in any case, and
  the answer says so (ADR-224).
- **What a KPI counts (ADR-226):** a KPI's number pressed in that bar, or its name in the requirements panel (`Overview`, and under each range on `Floor`),
  is shown in the 3D view: the camera's rays and what it sees at the part, `sees 186 mm` with `needs at least 160` beside it and dashed sides at the needed width; or
  `1 mm of the part` magnified top left, with the pixels it has next to the pixels it needs, and a line to the part. The arm takes the pose that takes the picture. Finger bending is one finger in the
  same place top left: as long as it is, its bend enlarged, and a dashed line at the bend that is allowed.
  A cycle time that is measured is the way the hand goes, numbered 1 to 6, and top left a list with the same numbers: a bar and the seconds for each part.
  Bars and way have the colour of the move: straight, joints, hand. Two lines under the list say what takes most of the time and the variable a straight way's length comes from; the list keeps its size. The way is
  framed clear of the list, under it on a phone.
  `hand opens enough`, a check and no KPI, is shown the same way: top left the three sides of the part between the open jaws, what does not go in sticking out in the colour of a no, and the same numbers on the part's edges. A KPI without a
  picture has a blue outline around what its values move, with their names in the words. One at a time; pressed again, it goes. The place for words
  and `Overview` also say why the number is asked for (the requirement's note).
- **Deciding on what the bar shows (ADR-219):** `Decide` stands last in that row. Pressed, the place for words asks who decides when nobody is
  known to act, then why, and names what says no; its own `Decide` works once a reason is written. The bar stays, its title says
  `decided`, `Save file` stands in the place for words (nothing is saved by itself), and the values before are a kept set noted `Before deciding`. Opened on values nobody approved, it says `not decided`.
- **Where a part is put down (ADR-214):** a plain frame's Declarations have `a part is put down here`; ticked, they list 90° / 180° / 270° as
  directions that are fine too. A selected part then has one question per place, `Can “…” put it down at “…” without changing its hold?`,
  next to `Can “…” take hold of it where it is?`. The answer says in how many ways, how far the hand leans, what stopped the others and
  what was not looked at; `Show this pose` puts the arm there. A camera on the arm asks for `picture taken from (mm)`.
- **Approving a value (ADR-211):** `awaiting approval ▸` in the Document tab and `Review and approve ▸` in Properties open a bar in the
  same place: the value, what the variable is, `Places` with the names of the things it places (pressed, they are shown in 3D), the
  checks' answers, who proposed it and why, `Approve`, and `All steps ▸` to the Cluster tab. A step that has to be settled first comes
  first; `then 1 more` in the title counts what is left, and after the last one the bar closes.
- **Who approved, when, on what condition (ADR-256):** a file that names people is approved by one of them: `Who approves?` comes before
  `Approve as …`, once while the bar is open, and `On what condition? (optional)` stands above the button. The Cluster tab asks the same above
  its steps, and every other place that approves or agrees has the condition. `Approvals on record` at the end of the Floor tab lists every
  approval with its time; one given for a value that changed says so, one from before dates were kept says it has no date, and
  `Add an approval` adds one more person to an approved value.
- **Places to look at (ADR-208):** under the camera's rows a part lists its places (name,
  the answers about it, `▸` selects it) and offers `+ Add a place to look at`. The view closes in on
  the part and waits for a stroke across the place, or a tap on its middle (on a phone the Properties drawer steps aside);
  a press beside the part says so and keeps waiting, `Cancel` ends it. The new frame is selected, its own Properties
  open on `Place to look at` (two sizes in mm), and its Checks ask the cameras. On the 3D view the
  rectangle is drawn on the face while the part or the place is selected, with a dashed one for the margin.
  While a value is tried on the Floor tab, the places its checks ask about are drawn in the colour of the answer.
- **Checks asked of the selected part (ADR-197 D7):** one row per camera ("Can … see
  it?") and three per robot ("Can … reach it?", "Can … get there without touching
  anything?", "Can the hand of … grip it?") — a button that adds the
  check, then the same row with the verdict (`yes` / `no` / `cannot tell yet`),
  what it needs, its optional number and `remove this check`
  (`src/components/NPanel/SensingChecks.jsx`). A robot's rows also say from how many
  of the 100 directions it works, what was asked, and — on a "no" — what touches what
  (ADR-197 D9). "Without touching anything" brings what else is on the screen into the
  document with it; a thing put down later turns its "yes" into "cannot tell yet" with a
  button that takes it in, here and in the checks list. An imported shape is looked at
  as the box around it: clear of the box is a "yes" that says so, in it is "cannot tell yet".
  An answer that has a pose offers `Show this pose` (D10): the robot the check names goes
  there, drawn solid like the arm at rest, and the row says what it shows and offers `Put the arm back`.
  A Route's `What passes here` (D11, under Shape & position) says people or things and the
  width; where people walk is a strip on the floor, and the same check keeps the arm out of it. The camera and the hand offer real
  devices as chips; the active one prints its source and what it leaves empty
  (`src/context/DevicePresets.js`).
- **A variable reads the same everywhere (ADR-193 / #483):** the Document tab,
  Properties and the Matrix say where a shared variable stands in one set of
  words (`✕ in conflict` / `◐ awaiting approval` / `✓ resolved` / `· no
  conflict` — `src/view/VariableStanding.js`). The Document tab says
  the word without its mark. Its headline
  counts what is left to decide with the Matrix badge's own count ("1 variable
  to decide"); the requirements panel's top line counts resolution steps and
  adds the same variable count in the same words. The open
  words and `Resolve conflicts ▸` take a variable in conflict to its Matrix row (opened,
  switched to Matrix, scrolled into view), and one whose value waits for approval to the approval bar (ADR-211). The Properties header is sticky. On a
  phone, the header's Properties button carries a dot while a selection waits.
- **Answers where the press lands (ADR-194):** `Not clear` → `Show what did not
  pass` (in the checks HUD and in Properties) opens the HUD's drawer, where each
  failing check shows its reason; a blocked check's `Answer it on the Questions
  tab ▸` opens the requirements panel there. The drawer keeps its verdicts when
  the panel closes. Each template card says what it puts in 3D (`No 3D layout —
  requirements only` / `3D: 8 things to show`), and a loaded file with no layout
  says `Nothing to show in 3D` over the empty view.
- **A size decided by looking (ADR-195):** a quantity question whose fact
  declares what it is read against (`given[].against`) gets a slider in its
  card. Moving it draws two jaw plates on either side of that 3D thing (blue when
  wider, amber when as wide or narrower) and the card says the difference in mm.
  The first move frames the camera on the thing once. Nothing is written until
  Answer; the number box stays beside it as `or type it`.
  If that thing is not in 3D (deleted), the card shows no slider: it says so in
  one line and keeps only the number box.
- **Criteria set by feel (ADR-196):** in the criteria hearing, Step 2 shows a
  D/Q/C/S radar (D up, Q right, C down, S left, 0–100). Pulling near an axis moves
  that axis only; each axis says `value · share %`. Step 3 gives every element an
  expectation slider (ranges from `CriteriaScale`) and a weight slider (0–10);
  a typed value past the slider rests the thumb at its end with `past →` /
  `← past`. Both steps say `Provisional` while the line is in hearing; the line
  status reads `Provisional — …` / `Final — …`. Nothing is written until Save.
- The empty-3D note (`Nothing to show in 3D`) is hidden while the Document intake
  drawer is open.

#### Document intake on a phone (ADR-202)
- A bottom sheet in the requirements panel's place, with the same three heights and the
  same title row, so the 3D view that its sliders draw in stays in sight.
- One sheet is in front. A press that leads to the other brings that one forward; the one
  behind keeps what was typed and is there again when the front one closes.
- While the phone's keyboard is up, the bottom sheets and the drawers end at its top
  edge and are never taller than what is still visible; the field being typed in is
  scrolled into view. The picked height comes back with the keyboard gone.

#### Requirements panel on a phone (ADR-194, ADR-200)
- Three heights: the title row only, half (where it opens), and large (up to just
  below the view gizmo). Tap the title row, drag it, or press ▾ / ▴. The sheet's edge goes
  with the finger and settles at the nearest height; a flick goes one height. Folding hides
  the contents without dropping a half-typed answer.
- Opening Properties or the left list folds the panel; closing it gives the picked
  height back. A press that leads to the panel closes the drawer and shows the contents.
- Its buttons, tabs and selects are at least 44px tall. The status line scrolls with
  the contents, and the counters' legend comes after them: above, it pushed the
  Matrix tab's raise button out of the half-height panel.
- While the contents show, the Mobile Toolbar (below) yields its 60px to the
  panel (220 → 280px); it comes back when the panel is folded or closed. An exit row
  (Confirm / Cancel) never yields.
- The tab row scrolls sideways; the file name takes one line (full name in its
  title). Example files are named as their template cards.

#### [E] Status Bar
```
G = Grab   M = Measure   Shift+A = Add   Ctrl+Z = Undo
```
The keys are for a mouse-and-keyboard device. On touch the bar names gestures
instead (Issue #490), and on the narrow layout it also carries the status text,
because the narrow header has no room for it:

| Touch, now | Bar |
|---|---|
| Nothing selected | `Tap` Select · `Drag` Orbit · `2 fingers` Zoom / pan |
| Something selected | (narrow: its name) · `Hold it` Menu · `Drag` Orbit |
| Edit Mode | (narrow: `Edit · Face · Drag a face to pull it out`) · `Back` Done editing |
| An operation runs | its status only — e.g. `Rotate · 0.0° · Drag, then Confirm` |

The first-run gesture overlay (touch, once) waits until the Home screen is closed.

#### [F] Mobile Toolbar (six slots — ADR-204)
Add enabled · the other five locked with "Select an object first"

---

### S-02: Object Mode (object selected)

#### [A] Header
| Element | Content |
|---------|---------|
| Mode selector | `Object Mode ▾` |
| Status | Object name (desktop: in header center; mobile: `visibility:hidden` to preserve spacer) |

#### [B] Outliner
- Selected object row highlighted

#### [C] 3D Viewport
- Selected body lit in the accent colour, with its own edges drawn (a box) or without them (a shape from a file — ADR-217). No bounding box
- Selected object's CoordinateFrames shown, dimmed, through the body (X-ray)

#### [D] N Panel
| Field | Content |
|-------|---------|
| Name | Text input |
| Location (World, mm) | X / Y / Z, typed (trailing zeros dropped — ADR-191) |
| Size (W × D × H, mm) | Typed for a solid; a tray has an outer and an inner size; a sketch has width and depth. Other kinds show `Dimensions`, read-only |
| Rotation (°) | X / Y / Z, typed (a solid or an imported shape) |
| Description | Textarea, in the Declarations group |

The fields stand in the four groups described under S-01 [D] (ADR-192).

#### [E] Status Bar
```
R = Rotate   G = Grab   Tab = Edit   Shift+D = Duplicate   X = Delete   M = Measure
```

#### [F] Mobile Toolbar (six slots — ADR-204)
Add · Grab · Rotate · Delete · Stack · Edit

---

### S-03: Object Mode (CoordinateFrame selected)

#### [D] N Panel
| Field | Content |
|-------|---------|
| Name | Text input |
| Location (Local, mm) | X / Y / Z, typed. An `Origin` shows `Location (World)`, read-only |
| Rotation (Local · RPY, °) | X / Y / Z, typed (ZYX Euler order); read-only on an `Origin` |
| Parent | A choice of frames and objects (not on an `Origin`) |

#### [E] Status Bar
```
R = Rotate   G = Grab   X = Delete   Shift+A = Add
```

#### [F] Mobile Toolbar (six slots — ADR-204)
+ Frame · Grab · Rotate · Delete · Stack (locked) · Edit (locked). On the Origin, Grab / Rotate / Delete are locked too

---

### S-04: Edit Mode · 2D Sketch

#### [C] 3D Viewport
- Shows rectangle preview on the ground plane (while dragging)
- Yellow marker shown when a snap point is available

#### [D] N Panel
| Field | Content |
|-------|---------|
| Name | Object name |
| Size (W × D, mm) | Width and depth, typed, once a rectangle is drawn |

#### [E] Status Bar
```
Drag to draw a rectangle. Enter to extrude.
```

#### [F] Mobile Toolbar (six slots — ADR-204)
Back · — · — · — · — · Extrude (locked until the rectangle has an area)

---

### S-05: Edit Mode · 2D Extrude

#### [C] 3D Viewport
- Sketch rectangle locked at the base
- Preview cuboid shown at current height
- Extrusion distance label overlaid in 3D space

#### [D] N Panel
| Field | Content |
|-------|---------|
| Name | Object name |
| Size (W × D, mm) | Width and depth of the sketch |

The height is not in the panel: it stands on the 3D label and in the status bar, and is typed there (0-9).

#### [E] Status Bar
```
Extrude · H: 100.000   0-9 = Type height   Enter = Confirm   Esc = Back to sketch
```

#### [F] Mobile Toolbar (six slots — ADR-204)
Cancel · — · — · — · — · Confirm

---

### S-06: Edit Mode · 3D (Solid editing)

#### [C] 3D Viewport
- Sub-elements (vertices / edges / faces) change color on hover and selection:
  - Hovered face: light cyan highlight
  - Selected face: deep cyan
  - Vertex: yellow sphere
  - Edge: yellow line
- What can be picked now is marked all the time (ADR-203 D4): faces get a faint blue
  tint, edges a yellow line with a dot at the middle (where to press), corners a dot

#### [D] N Panel
| Field | Content |
|-------|---------|
| (as S-02) | The solid's name, place and size. The kind being picked and what is selected are in the status bar |

#### [E] Status Bar
```
Edit · Face · Click a face, then E to pull it out
```

#### [F] Mobile Toolbar (six slots — ADR-204)
Back · Vertex · Edge · Face · — · — (the current kind is lit)

---

### S-06b: Edit Mode · 1D (MeasureLine endpoint drag)

#### [C] 3D Viewport
- Endpoint spheres turn **green** (`#69f0ae`) on hover
- Dragging snaps to a camera-facing plane through the dragged endpoint

#### [E] Status Bar
```
Tab = Object Mode   Drag endpoint = Reposition   Esc = Object Mode
```
Hover text: `Endpoint 1 — Drag to reposition`

#### [F] Mobile Toolbar (six slots — ADR-204)
Back alone, in slot 1

---

### S-07: Grab in progress

#### [C] 3D Viewport
- Object follows cursor movement
- Axis lock active: red/green/blue line along the constrained axis
- Stack assist (default ON, ADR-071): object rests on the surface below — another
  object or the ground plane (Z=0); an explicit Z-axis lock suspends the assist
- Ctrl held: the move goes in grid steps; the wheel changes the step

#### What is on (status bar)
| Field | Content |
|-------|---------|
| Axis | X / Y / Z / Free |
| Snap | Off / Geometry / Face (`Snap: side of <partner>` + `Alt: no snap` — ADR-185: a hand-driven move that approaches a partner's side face within 12 px, capped at 50 mm, is laid flat on it; `No snap (Alt)` while Alt is held) |
| Stack | On (default) / Off |
| Delta | Δx, Δy, Δz (current displacement) |

#### [E] Status Bar
```
X/Y/Z = Axis lock   V = Pivot select   Ctrl = Grid steps   Alt (hold) = No face snap   S = Free place (stack off)   Enter = Confirm
```
Stack-off shows `Free (S: stack)`; dragging below grade fires a one-shot warning
toast (never a clamp — footings/piles stay possible, ADR-071).

#### [F] Mobile Toolbar (six slots — ADR-204)
Cancel · Along X · Along Y · Along Z · Snap / No snap (a Solid only — ADR-185 D1) · Confirm

---

### S-08: Face Extrude in progress

#### [C] 3D Viewport
- Preview of selected face extruding along its normal
- Extrusion distance label overlaid
- Ctrl snap: yellow marker on snap target

#### [D] N Panel
| Field | Content |
|-------|---------|
| (as S-02) | The solid's place and size. The distance stands on the 3D label and in the status bar, in mm |

#### [E] Status Bar
```
Extrude Face · D: 50.000   0-9 = Type how far   Enter = Confirm   Esc = Cancel
```

#### [F] Mobile Toolbar (six slots — ADR-204)
Cancel · — · — · — · — · Confirm while a tapped face is held, with a field for how far (#621). A dragged face is finished by lifting the finger

---

### S-09: Measuring (the tool stays open — ADR-216)

#### [C] 3D Viewport
**While picking (ADR-213 D5)**
- What a click or a lifted finger would take is lit in the measurement's one colour: a dot (corner), a thick line (edge), a filled and outlined face, with a soft glow
- Tried in this order: corner, edge, face, then the ground. The Vertex / Edge / Face filter leaves one kind
- What was picked stays lit, solid with a white rim; a second pick is of the same kind. An edge is measured by one pick
- Right-drag (mouse) or a one-finger drag (touch) turns the view; a tap picks
- A finger held for 0.3 s opens a round magnifier beside it, with what is under the finger and the length below it; sliding moves it, lifting picks. No menu opens (ADR-220 D7)
- Beside each measured point stands what it is on: `Corner`, `Center · ⌀ 10 mm`, `Edge middle`, `Face center`, `Frame origin · Camera`, `Robot base · Robot`, `Flange · Robot`, `TCP · Robot`, `Ground` (ADR-220 D9)
- The origin of a frame that is on the screen (a robot's base, its TCP, a camera) is a point too, and so is the flange of an arm in its rest pose (ADR-220 D11, D12)
- The two ends of a point-to-point line can be dragged. Where nothing can be taken, the end stays at the last place
- An imported shape has the same three (ADR-220). A round edge reads its diameter (`⌀ 15 mm`), an arc its radius (`R 5 mm`);
  under Vertex, or as the second point, a round edge means its centre. A measured circle has a dot on its centre: pressing it
  measures from there. Without a filter the centre can also be pointed at (ADR-220 D8). A face that is not flat says `This face is not flat: pick its round edge`
- The next pick after a finished one starts the next measurement. A press where nothing is takes the line away

**The number**
- On the line's label and in the status bar the length in mm (`100 mm` — `lengthText()`); a distance adds its sum along the axes
  (`Manhattan 200 mm`) on the label. The label never covers an end of the line. While the sum is
  shown, its way is drawn too: X, then Y, then Z, in the axis colours, and each leg has its own
  number on or beside it (`Y 100`). A number with no room on its leg goes to the label. A distance
  along one axis has no sum: its label reads `100 mm` and `Y 100`. The status bar adds
  how far apart the points are along each axis (`X 0 · Y 100 · Z 0`)

**After Keep (ADR-213)** — only a kept line is a thing of the scene; a toast says its name
- The label reads the length; a distance adds the legs with their numbers, `Manhattan 200 mm` (their sum) and what its ends are on while it is selected
- A gap whose faces are no longer parallel reads `Not parallel (3.2°)`; a length or gap whose edge or face was
  deleted reads `Measured edge was deleted` / `Measured face was deleted`. Undo brings the number back
- The line of a length or a gap cannot be grabbed or edited by itself; the button says why

#### [E] Status Bar
```
Measure · [Edge only] · [100 mm | No edge here] · Click a corner, an edge or a face · ESC done
```

#### [F] Mobile Toolbar
`— | Vertex | Edge | Face | Keep | Done`. Keep is locked until something is measured. The filter in force is lit; one that does not fit the first pick is locked and says why.

---

### S-10: Rect selection in progress (desktop only)

#### [C] 3D Viewport
- Semi-transparent blue rectangle overlay (follows drag)
- Objects inside the rectangle are highlighted

#### [E] Status Bar
```
Drag to multi-select
```

---

## Information Priority Definitions

Priority of information in each area (highest user attention → lowest):

1. **3D Viewport** — real-time feedback (highest priority)
2. **Status Bar / Header Status** — operation guidance
3. **Toolbar** — available actions
4. **N Panel** — precise numeric information
5. **Outliner** — scene structure overview

---

## Mobile Information Differences

| Information Area | Desktop | Mobile |
|-----------------|---------|--------|
| Start / Save / Open / Context | Header menus | behind `⋯ More` |
| Header status | Center of header | Not in the header (an empty spacer keeps its place) |
| Status string | In header | Info bar (`InfoBar.jsx`) |
| Outliner | Always visible (left sidebar) | Drawer opened by the `Scene` button at the top left (a branching-list icon) |
| N Panel | Right sidebar; closed, a `◂ Properties` tab stays on the edge | Drawer opened with the `Properties` button at the top right |
| Toolbar | Hidden with a mouse; on touch shown while an operation needs its exit row | Fixed above the info bar, 60px tall (with the info bar's 26px, 86px) |
| Context menu (3D view and left-panel rows) | Right-click; a row's ⋮ | Long press (400ms+, movement < 8px); the selected row's ⋮ |

---

---

## Place Object Screens (ADR-026, as built since ADR-029 / ADR-103)

The three annotation entities (`AnnotatedLine`, `AnnotatedRegion`, `AnnotatedPoint` — planned as
`UrbanPolyline` / `UrbanPolygon` / `UrbanMarker`) follow the same Object Mode screen structure as
other entities. This section says what differs from S-02 (Object Mode, object selected). What such
a thing is, is its **place type** (`src/domain/PlaceTypeRegistry.js`), which took the place of the
planned Lynch class. They are drawn with the place tools (S-15, S-16).

---

### S-11: Object Mode (AnnotatedLine selected)

#### [B] Outliner
- The place type's own mark (`PLACE_MARKS`), and its name as a badge (same position as the IFC badge)

#### [C] 3D Viewport
- The line in its place type's colour; without a place type, grey

#### [D] N Panel

| Field | Content |
|-------|---------|
| Name | Text input |
| Location (World, mm) | X / Y / Z |
| Dimensions (mm) | X / Y / Z (read-only) |
| What passes here | A Route only: people or things, and the width (ADR-197 D11) |
| **Place Type** | Coloured badge (`Route` / `Boundary`) or "Not set" |
|  | `Set / Change` button → opens the picker (place types for `line`) |
|  | `✕` button → clears it |
| Description | Textarea |

#### [E] Status Bar
```
<name> · selected
```

#### [F] Mobile Toolbar (six slots — ADR-204)
the Object row of S-02; what this kind cannot do is locked with its reason

---

### S-12: Object Mode (AnnotatedRegion selected)

#### [B] Outliner
- The place type's own mark (a dashed plate for `Zone`), and its name as a badge

#### [C] 3D Viewport
- A closed outline and a translucent fill in the place type's colour; without a place type, grey

#### [D] N Panel

| Field | Content |
|-------|---------|
| Name | Text input |
| Location (World, mm) | X / Y / Z |
| Dimensions (mm) | X / Y / Z (read-only) |
| **Place Type** | Coloured badge (`Zone`) or "Not set" |
|  | `Set / Change` button → opens the picker (place types for `region`) |
|  | `✕` button → clears it |
| Description | Textarea |

**Zone section (ADR-170 S3 — placeType が Zone のときだけ):**

| Field | Content |
|-------|---------|
| Owner | `ann` / `nobody (declared)` / `not declared`。未宣言のときだけ `Own as 〈話している人〉` と `No owner` のボタン。出せないときは理由 (文書が無い・地区が文書に無い・話している人が居ない・宣言済みの変更は未決 — DEF-077) |
| Overlaps | 同じ高さで面積をもって重なる地区ごとに 1 行 — 所有者の組で読む。衝突だけ `cautionTone`、他は二次色。件数の行は衝突と未宣言を**別々に**言う (合算しない) |

[C] 3D Viewport: 衝突している 2 枚の板は輪郭と塗りが `cautionTone` に灯る (contains の違反の赤が優先)。

#### [E] Status Bar
```
<name> · selected
```

#### [F] Mobile Toolbar (six slots — ADR-204)
the Object row of S-02; what this kind cannot do is locked with its reason

---

### S-13: Object Mode (AnnotatedPoint selected)

#### [B] Outliner
- The place type's own mark, and its name as a badge

#### [C] 3D Viewport
- A marker with its label in the place type's colour; without a place type, grey

#### [D] N Panel

| Field | Content |
|-------|---------|
| Name | Text input |
| Location (World, mm) | X / Y / Z |
| **Place Type** | Coloured badge (`Hub` / `Anchor`) or "Not set" |
|  | `Set / Change` button → opens the picker (place types for `point`) |
|  | `✕` button → clears it |
| Description | Textarea |

#### [E] Status Bar
```
<name> · selected
```

#### [F] Mobile Toolbar (six slots — ADR-204)
the Object row of S-02; what this kind cannot do is locked with its reason

---

### S-14: Projection toggle (ADR-103 — 旧 2D Map Mode の視点)

**画面ではない。** ADR-103 が Map モードを解体したので、かつての S-14〜S-16 は
「モードの中の 3 画面」ではなく **既存画面の上の視点 + ツール状態**になった。
モードが消えたので、Object / Edit のどちらに居ても以下は等しく使える。

#### [B] 投影トグル (ギズモの直下・右端)
| 表示 | 状態 | 押すと |
|------|------|--------|
| `PERSP` (地味) | 透視投影 (既定) | 正射へ |
| `ORTHO` (accent 枠) | 正射投影 | 透視へ |

- 位置: `top` は `rightCornerTop('projection')` (182px — 起点はヘッダーの真下 `belowHeaderOffset()` 46px、ギズモ 128px + 8px。積み順の正本は `RIGHT_CORNER_STACK`、ADR-190 D4)、`right` は
  `AppController._updateGizmoOffset()` が計算した**同一のオフセット**を読む
  (画面端は共有資源 — 原則 #26)。
- **カメラを動かさない。** 向きの入口は従来どおり**軸ギズモ** (Z 軸クリックで
  真上、ADR-068 の eased flight)。投影と向きは直交する。
- 正射カメラは透視カメラからの**毎フレームの導出**なので、orbit / dolly / pan /
  ピンチはどちらの投影でも OrbitControls がそのまま担当する。

---

### S-15: Place tool 武装中 (Route / Boundary / Zone)

`+ Add ▸ Place` から Route / Boundary / Zone を選ぶと武装する。**モードには入らない**
(`viewState().mode` は `object` のまま)。真上から見たほうが描きやすいので、必要なら
ユーザーが自分でギズモの Z 軸を押す — ツールが視点を倒すことはしない
(倒すと裏口から復活したモードになる — ADR-103 §未解決)。

#### [C] Viewport
- カーソルドット (place type の色) がポインタを追う
- 確定済み頂点からカーソルまでプレビュー線
- 端点スナップ (PC・20 px) でリングとスナップフラッシュ

#### [E] Status Bar
```
[Type]  N pts  click to add vertex   Enter / RMB = done   ESC cancel
```

#### [F] Mobile Toolbar (six slots — ADR-204)
Done alone, in slot 6 (what was drawn stays)

#### Interaction
| Input | Action |
|-------|--------|
| Left-click | 頂点追加 (PC 折れ線) / Region はドラッグ |
| Enter / RMB (≥ 2 pts) | 確定して即生成 (ADR-073 — 命名フォーム無し) |
| ESC | ツール解除 (抜けるモードは無い) |
| Middle-drag / wheel / 2 本指 | OrbitControls (ツールは奪わない — 原則 #14) |
| RMB / 1 本指ドラッグ | ツールが消費するので orbit は一時停止 |

確定後も同じツールが武装したままなので連続配置できる ("ポンポン")。

---

### S-16: Place tool 武装中 (Hub / Anchor)

`+ Add ▸ Place` から Hub / Anchor を選んだ状態。

#### [C] Viewport
- カーソルドットのみ

#### [E] Status Bar
```
[Type]  Click to place.   ESC cancel
```

#### Interaction
シングルクリックで即座に配置。ツールは武装したまま。

---

## Context DSL Demo Screens (ADR-047)

### S-17: Context DSL Demo overlay

Entered from **Start ▾ → Guided story (tutorial)** (`⋯ → Start` on mobile) /
`?demo=context` / `window.__easyExtrude.demoContext()`. A confirm dialog replaces
the current scene with the compiled `examples/factory_context.json`.
Not an FSM mode — orbit / select / grab stay fully active; only entity visibility
is staged per story step. Exiting (✕) leaves the scene as a normal editable scene.

#### [C] 3D Viewport
- Step ②+: outlet AnnotatedPoint + cell AnnotatedRegion + **UncertaintyGhostView**
  (amber translucent band sweeping the interval [2700, 3000] mm, wireframes at both
  extremes, HTML label `2700–3000 mm · 未確定`, opacity pulse)
- Step ④: blue nominal wireframe at 2800; on approval the band collapses (0.8 s)
  onto the nominal box, a blue ripple fires, and the workbench Solid appears
- Step ⑤: base_plate → robot → container_a/b staggered reveal (150 ms apart,
  green ripple each) followed by all SpatialLink views

#### [G] Story panel (bottom, #611)

The story (dots, title, words, Back / Next, ✕) and the tabs Overview / Questions / Floor / Why / Checks stand in **one**
bottom panel, so nothing lies over the 3D view. Below: what each view holds. The tabs carry the names the working
screen uses, read from the same tables (`src/view/StoryTabs.js`).

#### [G] Context Inspector (inside the story panel)

住所は **production の場と同じ下部の器** (ADR-106 D2)。かつては右端 280px の縦
ストリップで、`_updateGizmoOffset()` の `+280` 項の**出所**でもあった — production の場を
移すだけでは項は消えず、Phase 3 の完了条件は閉じない。教える画面と使う画面の不一致は
UI における §1.1 違反でもある (「場はどこにあるか」が 2 箇所に書かれ、片方が古い)。
| Tab | Content |
|-----|---------|
| Overview | facts with status badges (measured 緑 / asserted 青 / assumed 琥珀 / unknown 赤点滅), interval display |
| Questions | validator-generated OpenQuestions (count badge) + blocked checks |
| Floor | resolves/nominal/rationale/decidedBy; status flips proposed → agreed on approval |
| Why | from —kind→ to rows; click highlights the derived 3D entity |
| Checks | acceptance checks; blocked rows show the `blockedBy` chain in red |
| Conflict (not in the story — author mode, [M]) | live R6 output (ADR-049): per shared variable, the gap in words (`200 mm apart (600–800 mm)`, per axis for a region — `RangeWords.gapWords`, ADR-191), the conflicting requirements, and `resolved`/`conflict` badge. Unresolved-count badge on the tab. Populated live during region authoring. |
| Matrix (not in the story — [M]) | (ADR-049 Phase 4) actor × variable grid. Cell mark/colour by state: ✕赤=未解決衝突 / ◐琥珀=承認待ち(Decision 提案済) / ✓緑=確定済 / ●緑=主張あり / 空=関与なし、↔=多変数結合。**列ヘッダクリック → ペルソナ射影**(`personaFilter`: 選択 actor 以外を減光)。下部に変数ごとの衝突サマリ(gap・between・resolvedBy + `conflict`/`proposed`/`resolved` バッジ)。バッジ=未承認衝突変数数。 |
| Cluster (not in the story — [M]) | (ADR-049 Phase 4) 交渉クラスター解消順序(DSM partitioning)。番号付き縦リストで single/n-ary バッジ・変数・関与 actor・`← after`(dependsOn)。各 step の解消行は **承認ボタン**(single=「確定」、n-ary=「合同確定」)/ 承認済は `resolved · d_ref ✓`。n-ary 合同確定は上流の単一衝突がすべて承認済みのときのみ有効(無効時「← 先に X を確定」)。全承認で上部に完了バナー。バッジ=未承認 step 数。 決定案のある段は、その値が 3D で置いている物 (押すと選ばれる。タブは Cluster のまま、パネルや画面の外に隠れていれば 3D の視点が見える所まで平行に動く — #499) とその物の検査の答えを言い、無ければ `Nothing in the 3D view uses this value.` (ADR-201 D5) |

Row click → `onDemoItemSelect` → trace resolution → real selection highlight
(`SelectionManager.selectOnly`), link flash + toast for constraint-only targets, or a
"appears in a later step" toast for not-yet-revealed entities (never silent).

#### [H] Decision Card (floating, step ④+)
Subject, interval → nominal, rationale, decidedBy, status pill, and the
**「承認して確定」** button. After approval: green border + agreed state.

#### [I] Story Bar (the head of the story panel, #611)
Step dots ①–⑥, title + 1–2 line narration, Back / Next, ✕ exit.
**Next is disabled at step ④ until the interval Decision is approved.**

#### [J] Region Authoring sub-mode (ADR-049 Phase 3) — retired
Gone since ADR-050 Phase 5; the working screen's `author` mode does this ([M], `ContextLayer`). As it was:

A separate single-step overlay (`enterAuthoring()`, loads `cell_region_context`). Each
engineer's設置許容ゾーン is a draggable AABB widget on the ground plane — 4 corner handles
(resize) + center handle (translate). Dragging runs R6 live: widgets are **green** when clear
and **red** when their shared variable is in conflict; the Inspector **Conflict** tab updates
each frame. The text DSL stays the contract — a dragged region is written back as a `stated`
admissible (invariant 9). Exit via Story Bar ✕ (disposes widgets).

#### [K] Negotiation sub-mode (ADR-049 Phase 4) — retired
Gone since ADR-050 Phase 5; the working screen's `negotiate` mode does this ([M]). As it was:

A data-only overlay (`enterNegotiation()`, loads `cell_conflict_context` — **scene is not
replaced**). The Inspector opens on the **Matrix** tab; Matrix and Cluster tabs read the
persona projections (`projectConflictMatrix` / `projectResolutionOrder`). On open nothing is
approved → every conflict/cluster reads `proposed`; the Cluster tab is an **approval flow** —
walk the resolution-order DAG top-down, approving each Decision (n-ary 合同確定 gated behind its
upstream single conflicts), and the Matrix cells flip ◐→✓ live. Single-step Story Bar; no 3D
widgets/ghost. **Mobile**: because this overlay has no 3D dependency, the Inspector renders
full-width below 768px (the only Inspector context that does); reachable via the ⋯ MoreMenu **交渉**.
Exit via Story Bar ✕ (clears projections + approvals).

#### [L] Region ghost overlay (ADR-049 §5.3) — retired
Gone since ADR-050 Phase 5; the working screen's `ghost` mode does this ([M]). As it was:

A single-step overlay (`enterRegionGhost()`, loads `cell_region_context`, **scene replaced** like
authoring; compiled zone meshes hidden). Each actor's設置許容フットプリント is drawn as a
**persona-coloured** translucent ghost (fill + edge) overlaid on the ground plane; the common
intersection is filled bright as the「合意領域」when non-empty, or — when empty — the binding axis's
no-man's-land is drawn as a **red gap band** labelled「✕ 共通部分なし = 衝突」, so the conflict is
visible in 3D (the output-projection twin of the editable authoring widgets). The **conflict matrix**
is shown alongside (Inspector Matrix tab); clicking an actor column sets `personaFilter`, which the
controller mirrors into the 3D ghosts — the other personas' footprints dim, leaving the selected
actor's region. Read-only (no handles, no drag); the text DSL stays the contract (invariant 9).
**Mobile**: the matrix renders full-width below 768px (same `conflictMatrix`-present rule as
negotiation); reachable via the ⋯ MoreMenu **ゴースト**. Exit via Story Bar ✕ (disposes ghosts,
clears projections, restores the hidden scene).

#### [M] Context-first Negotiation overlay (ADR-050 Phase 2, production)
The production counterpart of [K], rendered by `ContextLayer` from the persistent **`context`**
slice (not the tutorial `demo` slice). A **bottom expanding panel** (ADR-106 D1: `left:0; right:0`,
height 260px desktop / 220px mobile, above the InfoBar, `z:85`) with **Matrix** / **Cluster** tabs
reusing the same prop-driven components. The container's shape follows its contents': the matrix is
an `actor × variable` **table**, and a 280px vertical strip is the worst possible frame for one —
the unreadable tab labels were the symptom, not the defect. It does **not** cover the 3-D view
(`d_ref` is a spatial quantity; a negotiation whose subject is hidden is what this move fixes),
and it does not delete the N panel, the gizmo or the projection toggle
— they step up, because the bottom edge has one occupancy owner (`view/EdgeOccupancy.js`). Opened via Header **Context ▾ → Resolve conflicts** (`enterNegotiation()`): it
operates on the **already-loaded** document and never replaces the scene — if no doc is loaded it
shows a guiding warn toast instead of bootstrapping an example (2026-06-18; the cell examples are
reachable as **New Project** templates). The Cluster tab's approve buttons
fire `onApproveContextDecision(ref, {by, condition})` → `createApproveDecisionCommand` (**undoable** on the single
CommandStack — Ctrl+Z reverts the approval and the Matrix cell flips ✓→◐). Panel header shows the
doc name + a live "N unresolved conflicts" line; ✕ closes the overlay (`onContextExit`). Distinct from
[K]: [K] was a tutorial story (transient approvals), [M] mutates the canonical document.

Once every step is approved, the panel's top line adds one next step (#483): the open questions, the checks
that do not pass, or saving the requirements file.

**Raising a conflict for a decision** (#483): each open conflict's card under the Matrix carries, right under
its heading, `Who raises it` + `Raise for a decision` (`RaiseConflict.jsx`, negotiate mode only), then the variable's
description from the file (the Floor row shows it too). How to read the table comes last, so that the first
button is in view on a phone. Once raised, the
control becomes `awaiting decision — open Floor ▸`; after the item is closed it reads `Raise again for a
decision`. The empty Floor tab leads there (`Raise a conflict from the Matrix tab ▸`) and lands on the
button. The Floor badge counts only items awaiting decision, the same items the header counts. 
**Deciding a raised conflict** (ADR-199): the Floor row shows the proposed value and its reason, then the
range picture, then — when no decision is proposed yet — a value field (one per axis for a region) and a reason
field, then `Decide`. The **range picture** (`RangePicture`, #483) draws every party's range on one scale, one
picture per axis. As the value is typed a line marks it across the ranges, each range turns green (`✓ inside`)
or yellow (`✕ outside`), and a requirement with a computable formula says what the value gives it (`resolution
would be 8.75 px/mm — needs at least 10`). The scale stays put; a value past its ends stands at the edge with
an arrow. **The value in 3D** (`TrialIn3D` + `TrialView`, ADR-206): the things the value places appear see-through in
yellow, with a line as long as the value labelled `v_working_distance = 400 mm`, and the line right above the value field says what the checks on them
answer (`If 100 mm: Can … see …? ✕ no`), so it stays on screen while typing on a phone, without counting it top left. Before a value the row says what typing one will
show; a value nothing in 3D uses says so. The view moves only when what is shown is out of sight or a dot. Leaving the
row without deciding takes it away. While `Decide` is disabled the row says why; a requirement
nobody owns yet is asked about on the same row (`Owner of …`), so the Questions tab is not needed. After it, the row keeps the value and the reason, and
every panel reads the conflict as resolved. On a phone the fields are 16px and `Decide` is 44px tall.

The **Why** tab (`WhyBreadcrumb`, ADR-052 Phase 2) is the φ⁻¹ provenance readout. Selecting a
derived entity in 3D (e.g. a 設置許容ゾーン) climbs the canonical document's derived→source edges
and shows, top-down in 5W1H order, the **Why** the placement exists (KPI / クライテリア / Intent),
the **Gap** (R6 measured-vs-target — red when live, green when Decision-settled), and the **How**
(Decision / Obligation / Constraint) reached. The tab auto-activates on selection and carries a
badge of unresolved Gaps; deselecting (or selecting a non-context entity) clears it to an empty
state that nudges the user to click a derived entity. This reverses the scene's lossy What/How
projection (invariant 9) — the breadcrumb is the user-facing witness that NL ⇄ data stays Mutual
on the data side (ADR-052 §2.2).

The **俯瞰** tab (`WhyTreeView`, ADR-052 Phase 3) is the bird's-eye complement to the Why
breadcrumb: instead of the upward climb from one selected entity, it renders the **whole** canonical
document as the single Why-rooted 5W1H tree (`buildWhyTree`), grouped into the three layers Why
(KPI / クライテリア / Acceptance / Intent) → How (Decision / Obligation / Constraint) → What (Entity /
Fact / Variable). The **Why roots** (the apexes nothing climbs above) are surfaced first with a
`▲ root` badge so the reader sees what every placement ultimately serves; a footer counts nodes /
edges / roots. It refreshes on every doc mutation (add / answer / region-edit / undo / redo), so the
overview always matches the live document. Empty before any actors/variables/requirements exist.

The **Checks** tab (`ChecksPanel`, ADR-062 Phase 4) surfaces the validator's acceptance verdicts
(`checkResults` — pass 緑 / fail 赤 / blocked 琥珀) joined with each check's baked measurement
operands (`ContextService.projectChecks()`). It appears only when the loaded doc declares
acceptance checks; the tab badge counts non-passing checks. Each card shows the verdict badge,
the predicate kind, the violation records verbatim (fail), or the blocking question refs with a
pointer to the Questions tab (blocked). Robotics predicates (`robot_reach` / `collision_free`)
additionally render a **worst-margin near-miss meter**: the fill is the shared ADR-061 curve over
the shortfall (one curve across the grasp funnel and this panel), and the raw worst / required
numbers (geometry length unit) are always printed beside it. Proof-feedback wiring: a run-over-run
unsettled-count delta chip, and a green landing flash on any check whose status just flipped to
pass — e.g. answering the blocking fact on the Questions tab flips a blocked robotics check to
pass right here (the ADR-053 measurement loop closing in the UI). The previous snapshot is
component-local (`usePrevOnChange` over status-aware keys); the panel derives, never re-judges.
The **Robot Cell — Robotics Checks** template ships one check per verdict so the loop is
demonstrable out of the box.

The **Wizard** tab (`WizardPanel`, ADR-063 Phase 3) is the guided-intake route — the canonical
entry for a user who cannot yet fill the blank forms (recognition over recall). Inactive it shows a
start screen (▶ Start guided intake → `onWizardStart`); active it renders a progress trail
(actors → variables → requirements → review, done/current/todo chips derived by the pure
`wizardTrail`), the current step's title + prompt from the `CELL_INTAKE_WIZARD` definition asset
(`wizard/1.0`, `WizardCatalog.js`), the committed entries of that step's kind as read-only cards,
and **the same intake form** the Intake tab uses (shared components — same submit predicate, same
seed chips / KPI asset chips / dual-range slider / live 3-D band, same `onAddDocEntry` commit
path). **Next** is disabled iff the pure step gate `wizardStepGaps` (committed-entry count) is
non-empty, and the same reason list is printed above it (no silent disabled — PHILOSOPHY #11);
**Back** is always allowed; **Exit** leaves at any point with all committed steps intact (each
addition was an undoable command — partial progress is the deliverable). The **Review** screen
lists everything committed and **✓ Finish** (`onWizardFinish`) closes the wizard onto the Matrix
tab — a view transition, not a commit. A blank doc (no actors) now opens on this tab instead of
Intake; the expert Intake tab stays one tab away (progressive disclosure — ADR-063 Goal 3).
**Each step starts from examples, not from a blank form** (Issue #480, `GuidedEntry` over
`src/context/IntakeExamples.js`): a list of ready entries (label + one line). Picking one opens the
form with every field filled and says the values are examples; **✎ Write my own** opens it blank, and
**Cancel** (pinned beside Add) returns to the list with nothing added. Every added entry has a **🗑** on
its row, here and in the Expert form (undoable). Examples already in the file are not offered again, and the
requirements step offers only those about a variable that is in the file. A forked template opens on
the form, whose seed chips are its examples. In the Expert form, Cancel closes the section and drops
what was typed.
The **variables** step additionally embeds the parametric asset viewer (declared by the
definition asset's `assetSource` flag — ADR-063 Phase 5), so the step gate can be satisfied by
shaping an asset in 3-D instead of typing.

The **Assets** tab (`ParametricAssetPanel`, ADR-063 Phase 4) is the parametric 3-D asset viewer.
A catalog screen lists the `PARAMETRIC_CATALOG` assets (robot pedestal / conveyor / cell
footprint) as cards; opening one shows a slider per parameter (range + unit + live value) that
drives a pulsing blue ghost preview in 3-D (`ParametricPreviewView` — never `importFromJson`; the
canonical scene and undo stack are untouched by a live drag). An honest commit-preview block
prints exactly the variables (ref / unit / domain = slider range) and the one asserted fact a
commit will write; **✓ Commit as variables + fact** folds them into the doc as one undoable
command (recommit overwrites by ref, never duplicates). The 3-D state itself is never committed —
the numbers are the artifact (ADR-063 Goal 2).

The **Intake** tab (`IntakePanel`, ADR-051 Phase 1) adds Actors / Variables / Requirements directly
to a blank or loaded doc. A 「自然言語から取り込み」 section (ADR-051 Phase 4 — Entry C) accepts a
free-text utterance and shows a live preview of the Facts the deterministic `extractFacts` bridge
recognises (asserted vs 未確定); committing folds them into the doc as one undoable batch. Vague
values become `unknown` Facts that surface in the Questions tab. While the user types a requirement's **admissible interval** the
RequirementForm drives a live 3-D uncertainty band (ADR-051 Phase 3 — Entry D): an amber swept
volume between `lo` and `hi` with a blue nominal wireframe (`UncertaintyGhostView`), reflecting how
much of the acceptance band is still unfixed. The ghost clears when the form is left or the
requirement is committed (committing records an interval, not a Decision — no collapse animation).

The intake forms carry the ADR-058 "playful input surface" layer (all client-side derivation via
the pure `IntakeAssist` module; the commit boundary — `onAddDocEntry` → DocBuilder → command —
is untouched): a **Why-first trail** (actors → variables → requirements chips that light up as
counts grow, with a pulsing section badge on each addition); **seed chip hover mini-cards** (browse
an example entry's full filled values before flooding the form); a **flood flash + seed-diff tint**
(fields still holding the seed's value keep a dashed amber underline that disappears when
overridden); a **ref live-uniqueness check** (green ✓ free / red ● taken, never blocking) with a
one-click free-number suggestion (`r_reach_2`); **KPI expression asset chips** (ADR-063 Phase 1 —
read-only projection of `RoleKpiCatalog` `role-kpi/2.0`, discipline-grouped; hovering pops a
mini-card listing what the asset fills and which parameters stay the user's to tweak, and one
click fills KPI name / unit / expr / suggested operator — the user then only parameterises:
threshold and target variable. While the expr is still the pristine instantiation, selecting a
variable auto-completes the `{var}` placeholder; a leftover `{…}` placeholder is a named submit
gap, never a silent commit); and a **dual-handle
admissible slider** railed on the constrained variable's domain, writing the same lo/hi state as
the numeric inputs so stroking it drives the 3-D uncertainty band live. On the rigid side
(ADR-058 §B) a disabled submit button is never silent: the missing-reason line above it prints the
same gap list that disables it, and interval checks call the validator's own `isInterval`
predicate (same function reference — no looser UI re-implementation). Selection vocabularies
(roles, disciplines, negotiability, criterion ops, unit datalist suggestions) come from the pure
`IntakeVocabulary` module (ADR-063 Phase 2 — schema enums by reference, disciplines derived from
the KPI catalog keys); no intake field confronts the user as a blank canvas, while unit fields
stay free-text underneath the suggestions (expert escape hatch).

`ContextLayer` is the single panel for all three production overlay **modes** (ADR-050 §4.3),
distinguished by `context.mode`:
- **`negotiate`** (above) — **6 tabs, two duties only** (ADR-106 D3): 解消 = Matrix + Cluster +
  Floor (+ Questions when the doc has open ones), 記録 = **Why** + **Overview** (俯瞰). Undoable
  approval. The other four duties left: 発見 (Checks → 3-D HUD, Grasp → N panel) and 入力
  (Assets → AddMenu, Wizard / Intake → document intake). The vocabulary is `src/view/FloorTabs.js`
  and `contextSetTab` throws on a retired value.
- **`author`** (Phase 3) — opened via **Context ▾ → Adjust ranges in 3D** (`enterAuthoring()`). No
  tabs; the panel lists the live R6 conflicts (green when clear) while the **3D**
  `RegionAuthoringWidget`s are the editing surface — drag a handle to resize/move a footprint;
  release commits an **undoable** region edit to the document (`createEditAdmissibleCommand`).
- **`ghost`** (Phase 3) — opened via **Context ▾ → Undecided ranges** (`enterRegionGhost()`). Matrix
  tab only; each actor's admissible footprint is overlaid in 3D in its persona colour
  (`RegionGhostView`), and clicking an actor column dims the other personas' ghosts.

#### [N] Template Gallery (ADR-051 Phase 2, Entry B)
A transient full-screen modal (`TemplateGallery.jsx`, z-index 300 — above all edge panels,
PHILOSOPHY #26) opened via Header **Start ▾ → From a requirements template (New Project)** (`openTemplateGallery()`). This is the
single "create new" entry — the former **New Context** direct item was removed (its Empty Project
card here is the blank path). Lists the static `TEMPLATE_CATALOG` as category-grouped cards (Starter:
**Guided Intake (Wizard)** — a blank doc that auto-starts the wizard FSM, ADR-063 Phase 5; Robot
Cell: Simple / Multi-party Conflict / Regions / Robotics Checks; Expert: Empty Project — the blank
sheet shelved as the expert escape hatch, ADR-063 Goal 3). Each example
card carries a **structure preview** (ADR-062 Phase 5): a Why/How/What stacked bar + per-layer node
counts + the `⌗` doc-signature prefix, derived client-side from the ADR-056 canonical form
(`canonicalForm` → pure `structurePreview`; previews computed once by the controller and pushed as
`templateGalleryPreviews`). Layer colours match WhyTreeView; a doc whose derivation fails simply
shows no preview (PHILOSOPHY #11). Clicking a card fires
`onSelectTemplate(id)` → `selectTemplate(id)`, which loads the chosen doc through the single
authoritative path (`adoptDoc` for blank, `loadContext` for examples) and opens the negotiate overlay
[M]. The header, above the cards, says that picking one replaces the current scene (#499). When an
edit or an import is at stake, loading and forking both ask first (ADR-134, `confirmReplaceScene`) — the
Home screen's cards [S-19] and Open ▾ → Open project ask the same question. ✕ / backdrop click closes (`onCloseTemplateGallery`).

Each example card carries a secondary **✎ Use as a starting point (fork & edit)** action
(ADR-058 Phase 1) → `onForkTemplate(id)` → `forkExample(id)`: it clones the example as the working
doc (regenerating the scene like Open) but **retains the original example as a read-only seed** and
opens the **document intake** container on its Expert-form face (ADR-106 D3 — input is not a floor
tab; the provisional address is `DocIntakeLayer`, until ADR-108 consolidates the entrances). There the RequirementForm shows the seed's filled requirements as amber
**seed-anchor chips** — clicking one floods the form with the example's real KPI / criterion /
admissible values (an editable anchor; the `ref` is suffixed `_copy`) so the user tweaks a filled
example instead of facing a blank schema. The blank (Empty Project) card has no fork action.

#### [O] Grasp Search panel (ADR-057 placement, ADR-054 thread; opened from the Checks group of Properties)
A **section inside the N panel**, beside the robot it is about (ADR-105 D5 / ADR-106 D3) — no
longer a central modal (ADR-057 §B) and no longer a tab of the floor. `onOpenGrasp` →
`GraspController.openGrasp()` seeds `context.grasp` (which *is* the section's availability) and
makes the N panel visible; the former top-level `graspPanelOpen` flag is gone, and so is the
requirement to open a negotiation first. "Can this robot pick this up" has a **single owner** —
the solver answers it — so routing it through the room built for questions with several owners
was an artefact of the old address. It rides the existing 200px right dock, so it adds
**no new screen-edge footprint** (PHILOSOPHY #26). Shows the source-layout summary (`version`,
entity count from `ContextService.getCompiled().layoutDsl`), then **three domain declaration
cards** (ADR-081 Decision 5) — **Seen** (vision camera: preset chips, a **📷 use current view**
button that copies the live viewport camera (`onCopyViewToCamera` — on the camera's own panel since ADR-164 D3), position / view axis /
FOV fields), **Reached** (always on: the **robot picker** (ADR-090) in a fixed slot that
reports the roster's cardinality honestly — `none` names the way out ("add one with Shift+A →
Robot"), `single` shows the implied robot read-only, `multi` is a `<select>` that starts UNSET
("— pick one of N —") so no arm is solved for by default (`onSelectRobot`); then a note that
placement follows that robot's `base` / `tcp` CoordinateFrame entities — edited via the CF gizmo /
N-panel, not a header input (ADR-084 §2) — + the **owner links** under the object picker
(ADR-164 D1/D2: `how to grasp: … ▸ grasp: Workpiece 1 × tcp` / `object mass: 0.12 kg ▸ Workpiece 1` /
`hand: parallel jaw ▸ robot_base tcp` / `reach envelope: not declared (reach margin NOT MEASURED) ▸ robot_base`
— each line READS a declaration's state and `▸` selects the entity (or the grasp relation) that owns it;
the editors are on that owner's own N panel, see below. The grasp-spec editor and the lift line moved to
the grasp relation's panel in ADR-164 D2)) +
reach / clearance / stability / **hold** objective weights (the hold slot is fixed and disabled
unless the hand is a cup)). The Seen card has a `declare` toggle; off keeps the card slot and states
the vacuously-true consequence (PHILOSOPHY #15/#11). Presets come from the pure
`GraspDeclarationCatalog` (fork & tweak — the active chip is derived by value equality, editing
forks to "custom"); each enabled card's gap list disables **Run** and prints its reasons — and the
robot roster contributes to that same gap list (0 robots / N-with-no-pick), so Run is never
enabled for a search that has no robot to solve for.
**Declarations live on their owners' panels (ADR-164 D1).** The table `DECLARATION_OWNERS`
(`src/view/DeclarationOwnership.js`) decides which N panel body carries which declaration; the census
`src/components/NPanel/DeclarationOwnership.test.js` fails on an editor anywhere else.
- **Object (Solid)** — `Declarations (object)`: mass kg, centre of mass `not declared` /
  `assumed (centroid)` / measured x y z in the object frame mm, each a document declaration with a
  clear chip; under a suction hand it lists what suction hold still needs ("suction hold NOT MEASURED —
  needs …"). Absent on things a grasp cannot be for.
- **Robot tcp** — `Declarations (hand)`: `declare the hand on this tcp`, kind (parallel jaw / suction),
  preset chips, max opening / finger clearance or cup diameter / seal tilt; a cup adds its **hold**
  bundle — force N + pad friction μ, declared together or not at all; the hand's shape. The tcp you
  selected is the one edited (not the search subject's).
- **Grasp relation (object × tcp)** (ADR-164 D2) — selected from the Outliner's **Document** side
  (section `Grasp relations (N, k broken)` under the shared variables; one row `✋ <object> × <tcp>`
  per grasp the document declares, a broken one as `⚠` in the caution hue that stays instead of
  vanishing) or by `▸` from the grasp check / the object's panel. Selecting it outlines the object and
  the named tcp together. Panel `Grasp (object × hand)`: the title, the state in words
  (`which hand is not declared …` / `the object … is not in the scene` / `the hand this grasp names is
  not a robot tcp in the scene — re-point it`), `▸ object` / `▸ tcp`, the **hand** row (`name <tcp>`
  as one press when the scene has one tcp — never filled in for you; a `<select>` of the scene's tcps
  otherwise; `clear`), then the **grasp-spec editor** (specs, strategy, `anywhere`, `clear` — moved
  verbatim from the grasp panel) and the **lift line** (ADR-157 D5). A relation whose object is gone has
  no editor — only `remove this grasp declaration`. Reached for an object with no declaration yet, the
  panel says `no grasp declared on this object yet` and the first declaration makes it a row. The
  object's own panel links here: `grasp: ▸ <object> × <tcp>` / `▸ how to grasp: not declared`.
  Run is gated when the grasp names another robot's hand than the search subject's.
- **Robot base** — `Declarations (arm)`: `declare reach envelope` (per robot; seeded from the URDF the
  viewport draws, never re-seeded once edited; a different arm than the one on screen is stated), and
  the **appearance statement** (ADR-164 D5): `realistic — <model> built from primitive shapes (an approximation; the checks judge these same shapes)` (every model, ADR-261 D5) /
  `⚠ lightweight skeleton — the realistic look could not be drawn`. There is no realistic / lightweight
  toggle any more; under `ProjectionToggle` a `LOADING…` notice exists only while
  the look is being built, which is shorter than a frame.
A doc edit re-projects the scene; the selection is restored by identity afterwards (id, else layout
ref), so the owner's panel shows the value just declared.
Below the cards: `topN` + the **Run** button (`onRunGraspSearch`, now carrying the optional
`camera`/`gripper` declarations), a status line driven by the discriminated-union `status`
(idle → compiling → solving → results / error, plus the **`no-robot`** gate that carries its own
reason — ADR-090 Decision 4: with no resolvable robot nothing is sent to the BFF, because an
omitted `robot` would let `core/` solve for an infinite-reach ghost at the origin), the rejection funnel, then
**clearance by motion phase** (ADR-157 D2 — six rows in motion order; an evaluated phase shows the count it
was the FIRST collision of, an unjudged one shows its reason and no number) and the **interference analysis
card** (ADR-157 D6 — "Analyse all phases" re-sends the results' own request with `allPhases` in the
background; its state is `context.graspAnalysis`, separate from the search, so the panel stays usable; hits
read `part × obstacle — n`; a result for an earlier search is kept and captioned **stale**; the button keeps
its slot and is disabled with the reason in the stub lane / without a backend / before a search), and the ranked candidate list.
All text in the panel inherits `overflow-wrap: anywhere` and toasts wrap inside a 16px gutter (ADR-157 D8 —
a reason ran off both edges of a phone). Each candidate shows the `totalScore` and **labelled `objectiveScores` bars**
(the per-candidate stage chips left with contract v13 — every returned candidate passed every stage, ADR-172 D5;
the funnel above says per stage what was judged, and a stage nobody asked reads "not asked — no camera / hand
declared" instead of "−0"; the per-source rows list where each spec's candidates fell out) (the order-
explaining signal — ADR-057 §F/G2) with **client-side sort** chips (total / per-objective, never
re-runs the query); clicking a card sets `selectedRank` (`onSelectGraspCandidate`). **Stage-1
spatial ghost (ADR-059)**: a candidate whose typed `pose.kind === 'endEffector'` frame passes
the pure capability gate gets a 3-D ghost — row hover fades in a preview (40%,
`onHoverGraspCandidate`), click commits it (90%) and plays the approach animation (a stylised
two-finger gripper glyph slides in along the −Z frame convention and closes on landing), with a
`frame: world (assumed)` caption and an edges outline on the nearest target solid. Candidates
that fail the gate (`jointSpace` / malformed) show an honest "spatial view unavailable" caption
instead — poses are never heuristically interpreted (a raw `jointSpace.joints` shows as
reference text only). On failure the error state shows the stage + HTTP status +
`details` (400 contract mismatch / 502 upstream drift / 503 service unreachable / BFF down). The
UI only declares the request and displays candidates — solving is the external service's job.

#### [A] Header
Desktop (ADR-108 — 入口は動詞、対象は引数): **`Start ▾`** (レイアウトテンプレ / Context テンプレ /
物語 / クエスト / 誘導フォーム / 判定基準の聞き取り) · **`Save ▾`** · **`Open ▾`** (プロジェクト / モデル /
STEP / サーバ、`Save ▾` には工程の流れも) · **`Context ▾`** (Resolve conflicts / Adjust ranges in 3D / Undecided ranges)。
Mobile: `⋯` が**動詞を先に**見せ、選んだ動詞の対象を次の段で出す (同じ宣言表
`src/view/HeaderEntrances.js` から出るので 2 レイアウトはズレない)。

`Start ▾` の 6 行は 3 つの見出しの下に並ぶ (Issue #480): **Start a project** (layout / requirements
テンプレ) · **Learn how it works** (guided story / quest tour) · **Fill in the open requirements file**
(guided intake / collect the criteria)。各行はラベルの下に「選ぶと何が手に入るか」の 1 文
(対訳表の `explain`) を出し、選べない行はその下に理由を `cautionTone` で出す — hover も押下も要らない。
面は幅 340px まで・画面の高さまでで、収まらなければ中でスクロールする。

---

### S-18: Onboarding tour quest card (ADR-065 Phase 6)

A small fixed card in the bottom-left corner (offset past the Outliner and the InfoBar; PHILOSOPHY #26) that renders the **open quest** of the onboarding tour: label
`GETTING STARTED · n/N`, quest title + one-line instruction (with `kbd` chips for keys),
progress dots, and a ✕ **Skip tour** button. In a scene without a robot the trail is the core-modeling loop:
**add → select → move (G) → Edit Mode (Tab) → face extrude**. With a robot whose arm is chosen it is the
question of this app (Issue #617): **add → select → move it out of reach → ask `Can … reach it?` (no) →
bring it back (yes) → `Show this pose`**; the last card names what else can be asked there. Step eligibility derives
from committed scene facts via the pure `TourMath` (object count, selection, mode, last
CommandStack landing) — a step the user already satisfied is skipped, progress never
regresses, and malformed facts render nothing (#11: no hint beats a wrong hint).
**The words follow the scene as it is now** (Issue #482 / #479 / #498): the add quest reads
"Add a box" on an empty scene and "Add another box" when boxes exist, and is completed only by
the user's own add (a loaded layout does not count); select / move / edit act on a *box*
(a selected robot does not satisfy them). When the open quest cannot be done in the current
state — an Object Mode step while in Edit Mode, extrude outside Edit Mode, a box step with no
box (or not a box) selected — the card shows the detour instead ("You are in Edit Mode. Go back
to Object Mode first — press Tab"), keeps `n/N`, and nothing pulses. While the
open quest is **add**, the Outliner "+ Add" button breathes (`activeGlow` — Tier A
affordance motion pointing at the same anchor the card names). Completing the last quest
shows the green `TOUR COMPLETE` banner (✕ **Close tour**). The card never blocks input
(corner placement, no backdrop); any Context / demo / template-gallery overlay hides it
without resetting progress. Done/dismissed persists to localStorage (`ee_tour`) as a
display **setting** (Widening 3). On touch the first visit shows the S-01 gesture
overlay instead, and the tour starts only when asked for.

**On touch** (Issue #490) every step and every detour has a second wording that names the
buttons and gestures of a finger, with no key chips ("Hold the box and choose Grab. Drag
anywhere to move it, then tap Confirm."). **On the narrow layout** the card is a strip across
the screen, 8px in from both sides, standing on the operation toolbar so Confirm stays free;
an open side drawer hides it. The ✕ takes a 44px touch.

---

### S-19: Home / Launch screen (ADR-089)

The app's launch entry — a full-screen overlay (z-index above all edge panels,
PHILOSOPHY #26) shown **on startup** unless the `ee_home='skip'` localStorage flag
is set. Its job is to lower the first-contact "what do I even start with?" barrier
by turning the first move from *recall* (filling a blank canvas / blank Context)
into *recognition* (picking a process layout from a gallery). It is the **Layout DSL**
entry, distinct from the **Context DSL** `New Project` gallery (S-17 [N], ADR-051).

#### [C] Background (Viewport)
- The BootReveal camera fly-in (ADR-067, Tier D) plays **behind** the overlay so
  the launch screen sits over a living stage rather than a dead splash. The scene
  behind it is the default boot scene until a template replaces it.

#### [P] Home overlay
| Element | Content |
|---------|---------|
| Title | App name and the line under it (`APP_NAME`, `APP_TAGLINE` — same file; the page title and the README's heading are checked copies), then **what the tool is for** — the `APP_PURPOSE` sentence (`src/view/AppPurpose.js`; the README's tagline is a copy checked by `AppPurpose.test.js` — #479), then how to start ("Start from a process layout — pick the closest setup, then adjust") |
| Layout template cards | One card per `examples/layout_*.json` (Starter: **Pick & Place Cell** / **Conveyor Line** / **Palletizing** / **Factory Cell**) + an **Empty Project** card (escape hatch). Each card: name + one-line description; hover = Tier B affordance. |
| Selecting a layout card | `onSelectLayoutTemplate(id)` → `compileLayout(dsl)` → `SceneService.importFromJson(scene, {clear:true})` (the single authoritative load path — PHILOSOPHY #1) → close overlay → land in **S-01**. |
| Empty Project card | `onStartEmptyProject()` → close overlay onto the default boot scene → **S-01** (no scene replacement). The default boot scene is a tidy starter: one 1 m Cube resting on the ground plane, with the robot skeleton hidden by default (frames kept for grasp; revealed via the `robot_base` Outliner eye — ADR-089 follow-up). |
| "起動時に表示しない" checkbox | `onToggleHomeSkip(bool)` → persists `ee_home='skip'` (a display **setting**, same流儀 as `ee_tour` — ADR-065 Widening 3). Blender-style. |
| ✕ close | `onCloseHome()` → close onto whatever scene is loaded (equivalent to Empty when nothing was picked). |

The scene-replacement consequence is stated in the footer up front (same
transparency rule as S-17 [N], ADR-051 §7) so no second confirm dialog is shown.

#### [A] Header (reopen affordance)
`Start ▾ → From a layout template` reopens the Home overlay after it has been
skipped — desktop and mobile alike (ADR-108 folded the former standalone
`Layouts` button into the single `Start` verb; the argument is never hidden and
never removed — PHILOSOPHY #15 fixed slots / #11 no silent gate). The **launch
path itself is unchanged** (ADR-108 D5): what folded is the re-entrance.

#### Motion (ADR-089 §5, PHILOSOPHY #30)
Overlay entrance = **Tier D (delight)**, spawned via the MotionGovernor; under
`prefers-reduced-motion` the final state is the whole show. The single motion
reduction boundary stays in `src/theme/motion.js`.

FSM: `uiStore.home` (`null | { status:'open' }`), sole writer `AppController` —
see `docs/STATE_TRANSITIONS.md` § `home`.

### S-20: 発見の集約 — 常設カウンタと KPI HUD (ADR-105)

**画面ではなく、全画面に常在する 2 つの読み取り。** ADR-105 以前、この 2 つは
`ContextLayer` の中 (S-17) にしか存在せず、そこは `if (!ctx.active) return null` の
内側だった — **場に入る必要があるかを教えるものが、場に入らないと存在しなかった**。
本節が定義するのは、その循環を切ったあとの常設要素である。

#### [A] Header — 発見カウンタ (`DiscoveryCounters`)

| 状態 (`context.discovery.kind`) | 表示 | クリックの行き先 |
|---|---|---|
| `unexamined` | `◌ Not checked yet` (mobile: `◌` のみ — 語は aria-label / title に在る) | Template Gallery (要求の文書を選ぶ) |
| `examined` | `Unresolved n` — 言葉 1 つと数字 1 つ (`99+` で止まる)。パソコンもスマホも同じ (ADR-272) | 押すと内訳の行が出る: `n conflicts` → Matrix、`n changes awaiting decision` → Floor、`n questions to answer` → Questions。説明は行の下に印刷する。0 の行も残り、押せない。aria-label `Unresolved n — show what they are` |

行を足すとヘッダーの数になる。決定に上げた衝突は衝突の行だけで数える (`src/view/OpenItems.js`)。
**0 は印字する** — 0 で消えるカウンタは、
誰も配線していないカウンタと区別がつかない (原則 #31)。文書が無いときに `0 0 0` と
出さないのが `unexamined` を第一級の枝にした理由で、これが却下案 A との差である。

#### [C] 3D ビュー左上 — 共有 KPI HUD (`SceneChecksHud`)

| 状態 (`context.checksSummary.kind`) | 表示 | 次の一手 |
|---|---|---|
| `unexamined` | `◌ Not checked yet` — 「エラーではない」と本文で言う (#479) | 画面に物が在れば 1 つ目に `Write requirements for this scene` (今の物を残して文書を始める — ADR-201 D1)。続けて `New project from a requirements template` (テンプレートの一覧を開く。選ぶとシーンが置き換わるので、名前が「新しく始める」と言う — #499) |
| `none-declared` | `◌ No checks yet` — 本文で、ワークを選んで Properties → Checks から「見えるか・届くか・掴めるか」を足せると言い、残りはファイルに書くと言う (ADR-197 D7) | ボタン `Add a check` — 箱を選んでいればその Properties → Checks へ。いなければこの欄の下に箱の一覧を出して尋ねる (ADR-201 D2) |
| `all-pass` | `✓ All pass · n checks` | **無し** (出口を持たない唯一の種) |
| `failing` | `! Not clear · n failed · n blocked · n/n pass` | ボタン `Show what did not pass` (この欄の下に開く — ADR-194 D4) |

`✓` を名乗れるのは `all-pass` だけである。検査 0 件で「全部パス」と出すのは嘘であり、
何も出さないのは原則 #15 (Fixed Slots) 違反 — スロットは常に在り、変わるのは中の文である。
未検証は**失敗ではない**ので警告色で出さない (起動直後の通常状態 — ADR-089 のホーム画面は
文書を持たないことが正規)。

占有は `src/view/EdgeOccupancy.js` が計算する (LAYOUT_DESIGN §左端の占有)。

#### [P] N Panel — entity-scope の検証 (`EntityChecks`, ADR-105 D5)

選択された実体の隣に出る「Checks (this entity)」節。可用性の軸は**選択**だけで、
`ctx.active` も文書の有無も読まない — `置く → 届くか見る → 置き直す` のループは
場への往復を挟むと閉じないからである。

| 選択 | `◇ Grasp candidates…` | 添えられる文 |
|---|---|---|
| ロボットフレーム (`robotRole` が宣言済み) | 有効 — 1 クリックで grasp へ (無フォーム, ADR-085) | — |
| その他の実体 / リンク / 未選択 | 無効だが**消えない**。理由を運ぶ (原則 #11 / #15) | 「なぜ使えないか」 |

リーチ / 干渉は文書の `acceptance` 由来なので、同じ節で `checksSummary` の 4 種として
述べる — 「誰も宣言していない」が「問題が無い」に読めないことがこの節の要点である。

---

### S-21: 共有変数を選んでいる (ADR-107)

**選べるものが 2 種になったので、画面の状態も種で分かれる。** S-02 / S-03 が
「実体を選んでいる」画面なら、これは「文書の共有変数を選んでいる」画面である。
選択モデルは**1 つ**で (`empty` / `entities` / `variables` の kind 判別 union)、
全ゾーンはその**ビュー** — 混在は表現不能なので「Robot と d_ref を同時に選んでいる」
画面は存在しない。

#### 入口 (窓であって入口ではない)

場の行列 (Matrix タブ) の**変数の見出しセル**。同じセルをもう一度押すと選択が落ちる。
窓は `SelectionManager` の 5 verb を通る — 窓が増えても選択を書く入口は増えない
(ADR-099 / ADR-107 D2)。実装では変数が*行*・actor が*列*なので、v8 が「列ヘッダ」と
呼んだものは行の見出しセルにあたる (向きは器の都合、窓は同じ)。

#### [C] 3D ビュー — 種ごとに**宣言された**姿 (D4)

| 変数の種類 | 3D の答え | 宣言の所在 |
|---|---|---|
| 領域 Variable (footprint を持つ) | **未確定帯** — actor ごとの許容領域と、共通部分が空なら gap 帯 (ADR-050 の系譜) | `SELECTION_SHAPE_BY_KIND.variables` |
| スカラー Variable (区間) | 帯は無い。**束縛している実体が DIMMED** で残る | 同上 |
| どちらも無い変数 | 3D は何も描かない。**N パネルがそう述べる** — 無言にはしない (原則 #11) | `NPanelVariable` の shape 行 |

3 種目の選択可能種を足す人は、この表に行を足さなければ `shapeForKind()` が throw する。
「今の 2 種は姿を持つ」は事実であって規則ではない。

#### [D] N Panel — 中身が種で入れ替わる (D6 / v8 注釈⑤)

| 節 | 中身 |
|---|---|
| Shared variable | `ref` / 単位 / 説明 / **3D の答えの宣言行** |
| Claims (n) | 誰が (actor) どの区間を主張しているか — 区間は言葉と単位 (`200–350 mm (350 excluded)`)、譲れる度合いは `firm` / `flexible` (ADR-191)。0 件なら「誰も主張を置いていない」と述べる |
| Conflict | 共通部分が空なら隙間を言葉で (`No overlap: 30 mm apart (350–380 mm)`)・between・決着の状態 (`◐ 承認待ち` / `✓ resolved`) |
| Constrains (n) | この変数が束縛している実体。クリックで**実体の選択へ戻る** (種が入れ替わる、混ざらない) |

`Checks (this entity)` の grasp 入口は**消えず**、「変数は身体ではない」という理由を運ぶ
(原則 #15 / #17 — 多態的な入口は全種に在る)。

#### [B] Outliner

変わらない。実体の選択は 0 個になり、**active 実体はそのまま**である
(`clearSelection` と同じ契約 — 変数は active になれる種ではない)。v8 注釈②の
「意味側に共有変数を並べる」は Phase 3 の器と同時に入れる (本 ADR では未着手)。

---

---

### S-22: 起動できなかった案内 (Issue #482)

**editor shell の代わりに出る唯一の画面。** 起動の同期区間が投げたとき、起動ゲート (`src/main.js`) が
`BootFailureNotice.jsx` (`role="alert"`) を出す。shell を出すと見た目だけのメニューが残り、押しても何も起きない —
#482 が報告した「黙っている」状態そのもの。結末と遷移は STATE_TRANSITIONS §起動の結末、文言の正本は
`bootFailureCopy()` (`src/view/BootFailure.js`)。

| 欄 | `NO_3D` (3D を描けない) | `EDITOR_ERROR` (3D は描けるが起動が投げた) |
|----|------|------|
| 見出し | "This browser can’t show 3D right now" | "The editor couldn’t open" |
| 本文 | 3D で描くアプリであること、開けなかったこと、何も失われていないこと | アプリ側の問題でブラウザのせいではないこと、何も失われていないこと |
| 取れる行動 | デスクトップ: ハードウェアアクセラレーション (Chrome/Edge の設定の場所) / 別のブラウザ / 社内 PC・VM なら管理者。タッチ端末: ブラウザと OS の更新 / 別のブラウザ / 可能ならコンピュータで | 再読み込み / 繰り返すなら報告 |
| 補足 | 検索用の技術名 "WebGL 2" (淡色) | — |
| ボタン | Reload | Reload · Report a problem (GitHub Issues) |

例外の文や内部名は出さない (#481。例外はコンソールへ)。タッチ端末かどうかは `hasFinePointer()` で決める
(デスクトップの描画設定はタッチ端末に無い)。

**範囲 (意図して狭い):** 文書・交渉パネルなど 3D 以外の部分はこの状態では出さない。それらは
`AppController` 経由で配線され、`AppController` は `SceneView` を必須とする。3D なしで動く版は
アプリ全体に「シーンなし」状態を持ち込むことになり、#482 の「黙らない」を直す範囲を超える。
演出なし (静的な事実 — 原則 #30 の削減対象を持たない)。

### S-23: 空のシーンの案内 (ADR-189 / Issue #482)

最後の物を消すと、画面の中央 (上から 38%) に 1 枚のカードが出る。カード自身だけが押下を受け、周りの 3D は
回せる。

| 要素 | 内容 |
|------|------|
| 見出し | The scene is empty |
| 本文 | アプリの目的の 1 文 (`APP_PURPOSE`) + "Start with one of these:" |
| 一手 | Add a box (`outlinerOnAdd`) · Start from a layout template (`onOpenHome`) · Take the quest tour (`onTourRestart` — ツアーが動いている間は出さない) |
| 補足 (マウスのとき) | Shift+A lists everything you can add. (例は書かない — 種類の一覧は追加メニューが持つ) |

物が 1 つでも置かれる、または何かが開くと消える。入場は `enterMotion` (Affordance — ツアーカードと同じ)。

### S-24: STEP の取り込み (ADR-217)

値を試すバーと同じ場所に出る。ほかのバー・要件パネル・ツアーのカードは、その間出ない。上半分以上は 3D のまま。

| 段 | バー | 3D |
|------|------|------|
| 読んでいる | `Reading… 3 s` · `Large files can take a minute or more.` · `Cancel` | 今までのシーン。視点を回せる |
| 確かめている | `84 mm high, 200 × 150 mm across` · `Which way is up in this file?` · `Z is up` (初めから選ばれている) / `Y is up` · `Cancel` · `Import` | 半透明の青い形が入る場所に立ち、全体が見える所へ視点が動く |
| 読めなかった | 理由の 1 文 · `Close` · `Choose another file` | 今までのシーン |

どの段でも `STEP reader: Open CASCADE (LGPL-2.1 licence)` からライセンスが開く。

### S-25: ヘルプ (ADR-249)

スマホでは画面の全部、広い画面では中央に出る。上から、見出し `What do you want to do?`、検索欄、やりたいことの一覧。

| 段 | 出る物 |
|------|------|
| 何も打っていない | 全部の行を、束ごとに |
| 打った | 合う行を、近い順に。1 行だけなら開いて出る |
| 無い | `Nothing here says that.` と、全部を見るボタン |
| 行を押した | 手順と、その場所を開くボタン |

閉じても、打った語と開いた行は残る。中身の正本は `src/view/HelpTopics.js`。

### S-26: 結果の記録と一覧 (ADR-254)

1 つの面の 2 つの顔。スマホでは画面の全部、広い画面では中央に出る。

| 顔 | 上から出る物 |
|------|------|
| `Record result` | 案件の名前、`When decided` / `After running`、似た案件の件数と `Show` (ほかの案件の記録が在るとき)、誰の基準か (比重が無い人には、型のボタン 4 つと D・Q・C・S の欄。形が横に出る)、7 つの要素とほかの要件 (期待・実際の欄。検査で分かる数字は薄く入っている)、理由、`Save this result` |
| `Results` | 保存した直後は `Save project`、職能の絞り込み、1 件ごとに案件名・時点・日付・比重の言葉と形 (無ければ無いと言葉で)・届いた数。`Closest to` を選ぶと、この案件・似た案件・それ以外の順 (ADR-257)。開くと期待と実際の表、決めた値、理由、`Remove…`。ほかの案件は、いまの案件と横に並ぶ |

入口の `Record result` は、決着の行の隣に在る。スマホで未決着が残るあいだだけ、する事の後 (パネルの中身の最後) に出る。
保存できない理由は、ボタンの隣にいつも出る。打った数字は、保存するか別の文書を開くまで、閉じても残る。

### S-27: 機器の台帳 (ADR-258)

1 つの面の 3 つの顔。スマホでは画面の全部、広い画面では中央に出る。

| 顔 | 上から出る物 |
|------|------|
| `Equipment` | 直前にしたことの結果、`In this project` (腕・手・カメラごとに、型番と版、台帳との違い、`See what differs`、`Choose from the list…`、`Put its numbers in the list…`)、`The list` (型番ごと。開くと版ごとの数字・出どころ・わけと、`New version…`・`Remove…`)、`New equipment…`・`Open a list…`・`Save the list`。`Choose from the list…` を押すと、型番の行だけになる (ADR-274): ハンドは `Can hold the part` / `Cannot hold the part` / `Cannot tell` に分かれ (検査の無い案件では分けない)、行を押すと見比べへ行く。版ごとの数字をまとめて読むのは全部の一覧。見比べは、掴めないわけ、案件の値で変わる行 (上)、ほかの行、出どころと注意書き、前の版へのボタン、`Use this hand` (アームとカメラは `Take these numbers`)。`Back to the list` は選んでいた一覧へ戻る。ハンドは、ここでも Scene の一覧でも下の選択の行でも `Hand` (と型番) が名前で、`TCP` はその指先の点として小さく添える |
| `Compare with the list` | 違う数字だけを「ここ / 台帳」で並べる。案件が決めている値は「そのまま」、案件で測った値はそう言う。`Take these numbers` を押すまで何も変わらない |
| `Add to the list` | 型番 (次の版なら型番と版の番号)、数字の欄 (空欄は空欄のまま)、どう知ったか、どこからか、何を変えたか、`Save version N` |

新しい版が台帳にある案件を開くと、そう知らせる。数字は変わらない。要件に書いた手とカメラでは、Properties の機器のボタンの列の代わりに、この台帳への行が出る。

## 画面の言葉 — 用語の対訳 (Issue #481)

設計の語彙 (場 = the floor・鍵・receipt・criteria line・context document・Region ghosts …) は
コードと docs に残し、**画面には出さない**。対訳 (内部名 → 画面の言い方 → 一行の説明) の正本は
`src/view/Glossary.js` で、この文書には写さない (§1.1)。画面が守ること:

- **ラベルは `label`、tooltip は `explain`** を使う。`Context ▾` の各項目は説明を**ラベルの下の 2 行目**に
  出す — タッチには hover が無い (原則 #13)。
- **記号だけで言わない。** ヘッダーの件数は `Unresolved n` と言葉で言い、押すと内訳の行が説明つきで出る
  (ADR-272)。前は `≈ ⚑ ◇` に凡例を付けていたが、読まれなかった。未検査の `◌` は隣に言葉があり、
  テンプレート一覧の 1 行も同じ UNEXAMINED の宣言 (`DiscoverySummary.js`) から意味を述べる (S-20)。
- **内部の識別子を行に出さない。** Questions の行は規則 id (`R12:no-end-user`) と質問 ref (`oq_…`) ではなく、
  答えの種の言い方 (`end user` / `criteria` / `owner` …) を出す。
- **実装の言葉を出さない。** ADR 番号・`BFF`・ポート番号・`pnpm` は画面に出さない。サーバが要る機能は
  「server version でのみ使える — オンラインデモでは使えない」と利用者が取れる行動で書く。
- **例外の文はトーストにそのまま出さない。** `toastReason(err)` を通す: ADR 番号を落とし、開発者の言語
  (日本語) の文は平易な代わりの文にしてコンソールへ送る。
- **メニューの行は行ごとのアイコンを持つ。** `Start ▾` は 6 行すべてが引金と同じグリッド、`Context ▾` は
  3 行すべてが ▷ で、アイコンが行を見分けていなかった。今は各行が対訳表の語 (`term`) を名指し、図は
  **語の側**に置く (`src/view/Glossary.js` の `TERM_ICON`) — 配置の縮図・クリップボード・本・旗・手順・人 /
  天秤・範囲のつまみ・点線の範囲 / JSON・サーバ・要求ファイル。同じ物はどの画面でも同じ図になり、1 つの
  図は 1 つの語だけを表す。1 つのメニューの中で同じ図を 2 行に使わず、引金の図も借りない。
- **キー名やカーソルで操作を言う文は、タッチの言い方と対で持つ** (Issue #490)。正本は `src/view/InputWords.js`、問い所は `src/InputWordsCensus.test.js`。
- **説明を hover だけに置かない。** 用語の説明は、語の隣にタップで開く ⓘ (`TermHint`) を置く。押せる範囲はタッチで 44px 角。
- **`title` はタッチでも読める** (Issue #490)。押しても何も起きない所 (灰色のボタン・説明つきの文字) はタップで、
  押せるボタンは長押しで、同じ文が吹き出しで出る (`TouchTip`)。長押しではボタンは押されない。絵だけのボタンは名前が出る。
  次に画面に触れると消える。初回のジェスチャの案内に "Hold a button → What it does" と書く。
- ロボット分野の語 (TCP・reach envelope・parallel jaw・frustum …) は対象ユーザーの語なので**残し**、ⓘ で補う。
- README の「What it's for」も同じ言葉で書く (census が数える)。

問い所: `src/GlossaryCensus.test.js` (退役語・ADR 番号が UI に出うる文字列に残っていない /
`showToast` が `err.message` を直接出さない / label を変えたら旧 label が退役語に入っている / 説明が title だけに無い)、
`src/HeaderEntranceCensus.test.js` (メニューの行ごとのアイコン — 語から読む)。初出時の説明は ADR-188: Context ▾ の 3 語 (Requirements panel / Adjust ranges in 3D / Undecided ranges) を、その場を初めて開いたときに 1 度だけ、画面を暗くして**実物を照らし** (要件パネル / 3D の範囲 — 範囲は毎フレーム投影するのでカメラに追従)、隣のカードに対訳の 1 行を出す (`src/components/Onboarding/TermCoach.jsx`、COACH 段を初回のヒントと分け合いヒントが先)。見直しは Context パネル見出しの ⓘ。

## Related Documents

- `docs/STATE_TRANSITIONS.md` — state transition details
- `docs/LAYOUT_DESIGN.md` — layout dimensions and placement
- `docs/EVENTS.md` — event reference
- `docs/adr/ADR-008-mode-transition-state-machine.md` — mode transition ADR
- `docs/adr/ADR-023-mobile-input-model.md` — mobile input model
- `docs/adr/ADR-024-mobile-toolbar-architecture.md` — mobile toolbar
