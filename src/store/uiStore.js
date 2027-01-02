import { outlinerRows, revealRow } from '../view/OutlinerRowMath.js'
import { NO_RELATIONS } from '../view/RowRelations.js'
import { IFC_RECENT_KEY, parseIfcRecent, rememberIfcClass, serializeIfcRecent } from '../domain/IFCClassRegistry.js'
import { create } from 'zustand'
import { LEFT_DOCK, LEFT_DOCK_KEY, clampDockWidth, parseDockWidth } from '../view/EdgeOccupancy.js'
import { FLOOR_TAB, floorTabOrThrow } from '../view/FloorTabs.js'
import { FLOOR_SIZE, floorSizeOrThrow } from '../view/FloorSheet.js'
import { docIntakeTabOrThrow } from '../view/DocIntake.js'
import { NAVIGATOR_SIDE, SCENE_FORM, navigatorSideOrThrow, sceneFormOrThrow } from '../view/NavigatorSides.js'
import { claimStage, releaseStage } from '../view/ScreenClaim.js'

let _toastId = 0
/** When each toast on screen goes, by its id. @type {Map<number, ReturnType<typeof setTimeout>>} */
const _toastTimers = new Map()

/** The recently used IFC classes kept on this device (ADR-186 D5); [] if none or denied. */
function readIfcRecent() {
  try { return parseIfcRecent(localStorage.getItem(IFC_RECENT_KEY)) } catch { return [] }
}

/** The left panel's width kept on this device; the default if none or denied. */
function readDockWidth() {
  try { return parseDockWidth(localStorage.getItem(LEFT_DOCK_KEY)) } catch { return LEFT_DOCK.initial }
}

/**
 * An arm's reach envelope before anyone declared it (ADR-164 D1 / ADR-120):
 * off, blank, untouched. Exported so the readers and the writer start from the
 * same "undeclared", never a seeded default.
 */
export const UNDECLARED_REACH = Object.freeze({
  enabled: false, reachMin: '', reachMax: '', wristConeHalfAngle: '', touched: false,
})

/**
 * Central UI state store — bridges AppController (vanilla JS) and React components.
 *
 * AppController updates state via uiStore.getState().actions.*()
 * React components read state via useUIStore() hook.
 *
 * Why Zustand: works outside the React tree, so AppController needs no React dependency.
 */
export const useUIStore = create((set, get) => ({
  // ── Toolbar ────────────────────────────────────────────────────────────────
  toolbar: [],
  /** 今の列が操作の出口か (Confirm / Cancel / Done) — `toolbarPresence` が読む (Issue #491) */
  toolbarExit: false,
  /** The number the running operation takes from the field above the row (touch), or null: {label, unit, start, onText}. */
  toolbarNumber: null,
  // IFC classes this person used, most recent first (ADR-186). Feeds the
  // one-tap chips under the IFC field. A display SETTING kept on this device
  // (localStorage `ee_ifc_recent`, ADR-186 D5 revised) — not saved with the
  // scene and not on any wire (原則 #29). Read once here; written only by
  // `noteIfcClassUsed`. Storage denied → kept for this tab only.
  ifcRecent: readIfcRecent(),

  // ── Status line ────────────────────────────────────────────────────────────
  statusParts: [],

  // ── Cursor ─────────────────────────────────────────────────────────────────
  cursor: 'default',

  // ── Mode ───────────────────────────────────────────────────────────────────
  mode: 'object',
  editSubtype: null,
  // What the keyboard can act on now (#612): the running operation and what the selection
  // allows. Written by AppController._readKeysNow alone, read by InfoBar.
  keysNow: null,

  // ── Toasts ─────────────────────────────────────────────────────────────────
  toasts: [],

  // ── N-Panel (properties sidebar) ───────────────────────────────────────────
  nPanelVisible: false,
  // Descriptor shapes:
  //   { type: 'generic', centroid, dimensions, name, description, locationEditable,
  //     showIfcClass, ifcClass, showPlaceType, placeType, placeTypeGeometry,
  //     spatialLinks, currentEntityId, onDeleteSpatialLink, getEntityName,
  //     frames, onAddFrame, onSelectFrame, work }
  //   { type: 'frame', pos, eulerDeg, name, locked, parentOptions, currentParentId,
  //     unreferenced, childFrames, onAddChildFrame, onSelectChildFrame,
  //     robotRole, entityId, hand }
  //   `work` / `hand` are the selected entity's OWN declarations (ADR-164 D1).
  //   { type: 'link', link, srcName, tgtName, onDelete }
  //   { type: 'variable', ref, description, unit, summary, claims, hasShape } (ADR-107)
  nPanelData: null,

  // ── 選択の写し (ADR-107) ────────────────────────────────────────────────────
  // { kind: 'empty'|'entities'|'variables', members: string[] }
  // 権威は SelectionManager._sel。ここは**表示用の写し**であって第二の源ではない:
  // 書き手は `_apply()` から降りてくる setSelectionSummary ただ 1 つで、読み手
  // (場の行列の列ヘッダ) は写しを読むだけ (§1.1 / 原則 #5)。名前を権威と変えて
  // あるのは、同名の写しが grep でも規則でも権威と区別できなくなるため。
  selection: { kind: 'empty', members: [] },
  // A request to land on a declaration's editor in Properties: null, or
  // `{ declaration, tick }`. Written by `revealDeclaration` alone (a ▸ link that
  // has just selected the owner); the panel answers it once per tick.
  declarationReveal: null,
  // Backdrop overlay callback — set by showBackdrop(), cleared by hideBackdrop()
  backdropCallback: null,

  // ── Extrusion label ────────────────────────────────────────────────────────
  extrusionLabel: null,

  // ── Header ────────────────────────────────────────────────────────────────
  bffConnected: false,
  nodeEditorOpen: false,
  // NOTE: the robot's placement (ADR-083's `robotBase` raw coords) was removed
  // in ADR-084 §2 — the robot geometry now lives in the scene as the
  // `robot_base` / `tcp` CoordinateFrame entities (single source of truth,
  // §1.1), edited via the CF gizmo / N-panel, not a header input. The former
  // `robotVisible` flag + header toggle were removed in ADR-087: the skeleton's
  // visibility is owned by the `robot_base` entity's Outliner eye (原則 #4).
  undoEnabled: false,
  redoEnabled: false,

  // ── Modal / overlay state ──────────────────────────────────────────────────
  // Shapes:
  //   { type: 'rename',  currentName, callback, title }
  //   { type: 'confirm', message, callback, title, confirmLabel, danger }
  modal: null,

  // ── Callbacks registered by AppController ─────────────────────────────────
  callbacks: {},

  // ── 投影方式 (ADR-103) ──────────────────────────────────────────────────────
  // 'perspective' | 'orthographic' — 基数はちょうど 1 (「投影なし」は無い)。
  // カメラの向き (ギズモ) ともトップレベルモードとも**直交する**。ここは
  // SceneView が持つ権威の *表示用の写し*であって第二の源ではない: 書き手は
  // AppController の onProjectionChange 経由の 1 経路のみ (原則 #4)。
  projection: 'perspective',

  // ── 右端の占有オフセット (原則 #26) ─────────────────────────────────────────
  // 画面端は共有資源。占有量を計算するのは AppController._updateGizmoOffset()
  // ただ 1 箇所で、ギズモ (DOM canvas) と投影トグル (React) の両方がそれを読む。
  // 呼び出し箇所ごとにパッチを当てない。
  gizmoRightOffset: 16,

  // ── ロボットの描画スタイル (ADR-149) ────────────────────────────────────────
  // 'realistic' | 'skeleton' — 権威は `view/RobotStageSet._renderStyle`
  // (ADR-148)。ここは *表示用の写し* であって第二の源ではない (原則 #4)。
  // ADR-164 D5 で常設トグルが撤去され、書き手は `window.__easyExtrude.
  // setRobotAppearance` (e2e とデバッグの入口) が解決したときの AppController
  // ただ 1 つ。既定は RobotStageSet の既定と一致させ 'realistic'。
  robotAppearance: 'realistic',
  // 腕の見た目がまだ描かれていないか (ADR-150 D3)。権威は `RobotStageSet` の
  // `loading` イベントで、ここはその表示用の写し。AppController の購読だけが書く。
  robotAppearanceLoading: false,
  // 既定の見た目を描けず軽量表示へ自動で落ちたロボットの id (ADR-164 D5)。基数 0..N —
  // 0 が既定 (全台が既定の見た目)。書き手は `adoptFailed` を購読する AppController だけ。
  // ロボットのパネルがこれを読み「落ちた」ことを言い続ける (トーストは消えるため)。
  robotMeshFallbacks: [],

  // ── Context Menu ──────────────────────────────────────────────────────────
  // { x, y, items: [{label, onClick, danger?, disabled?, hint?, shortcut?}], note?,
  //   head?: {title, facts}, rowKey?, below?, focus? } | null — `head` / `rowKey` / `below`
  // when it was opened on a row of the left panel (Issue #495)
  contextMenu: null,

  // ── Add Menu (Shift+A) ────────────────────────────────────────────────────
  // { x, y, cbs: { onBox, onSketch, onMeasure, onImportStep, onFrame, onRobot(modelId), onPlace } } | null
  addMenu: null,

  // ── Link Type Picker (L-key) ───────────────────────────────────────────────
  // { x, y, options: [{jointType, semanticType, label}], onSelect } | null
  linkTypePicker: null,

  // ── Offer banner (post-drop — ADR-041, ADR-183) ────────────────────────────
  // Sole writer: OfferBannerController. 0..1.
  // { offers: [{key,kind,label,sourceName,targetName,because}], selected, phase: 'ready'|'needs-speaker',
  //   speaker, speakerChoices: [{ref,label}], onPick, onTake, onDismiss, onChooseSpeaker } | null
  offerBanner: null,

  // ── Drag Suggestion Tooltip (during drag, non-interactive) ────────────────
  // { suggestion, index, count, needsSpeaker } | null — index/count: which of the
  // gesture's offers is selected (Tab steps — ADR-183)
  dragTooltip: null,

  // ── Import Progress ────────────────────────────────────────────────────────
  // { percent: 0–100, status: string } | null
  importProgress: null,

  // ── STEP import (ADR-217) ──────────────────────────────────────────────────
  // {phase: 'reading', filename, startedAt} | {phase: 'checking', filename, up, size}
  // | {phase: 'failed', filename, failure} | null — written by StepImportController only
  stepImport: null,

  // ── Outliner ───────────────────────────────────────────────────────────────
  // Flat array in insertion order; React renders via DFS pre-order traversal.
  // Item shape: { id, name, type, parentId, visible, locked,
  //               ifcClass, placeType, linked:{asSource,asTarget,poseFrom},
  //               robotRole:'base'|'flange'|'tcp'|null }
  outlinerItems: [],
  outlinerActiveId: null,
  outlinerDrawerOpen: false,
  // The width the user chose for the wide layout's left panel. What is on screen is
  // `leftDockWidth` of it (a narrow window takes less). A display SETTING kept on this
  // device; storage denied → this tab only. Sole writer `outlinerSetWidth`.
  outlinerWidth: readDockWidth(),
  // Which rows the user opened or closed, by row key; a row not in it is
  // closed (`foldRows`). Written by the triangle, and by a selection / reparent that
  // would otherwise land on a row out of sight. Session only, never saved.
  outlinerOpenRows: {},
  // The links and supports as ids, which the rows put into words (`RowRelations`) and the graph draws (ADR-205).
  // A display copy of the scene's links and the declared supports; sole writer AppController.
  outlinerRelations: NO_RELATIONS,
  // Who moves what from where to where (`domain/flowGraph`), and what can be named as a place (ADR-248).
  // A display copy of the declared transfers; sole writer AppController.
  outlinerFlow: { lanes: [], places: [], moves: [], endpoints: [] },
  // A link target is being picked: every row is a candidate, so none is folded.
  outlinerPicking: null,
  // ADR-111 — which SIDE of the navigator is showing. The geometry side lists
  // entities with a body; the semantic side lists the context document's shared
  // variables, which are selectable (ADR-107) but have no body and therefore no
  // home in the geometry tree. Cardinality is always exactly 1 — a navigator
  // without a side does not exist — so this is a switch, never an absence.
  // Sole writer `outlinerSetSide` (原則 #4), value域 guarded at the write.
  outlinerSide: NAVIGATOR_SIDE.GEOMETRY,
  // The geometry side as rows or as a graph (ADR-205). Session only. Sole writer `outlinerSetForm`.
  outlinerForm: SCENE_FORM.LIST,

  // ── Onboarding (mobile first-visit gesture hint) ───────────────────────────
  onboardingVisible: false,

  // ── Onboarding tour FSM (desktop, ADR-065 Phase 6) ─────────────────────────
  // Discriminated union, replaced wholesale; sole writer AppController via the
  // pure TourMath transitions (same discipline as context.grasp/wizard):
  //   null                            — not shown (mobile, or persisted done/dismissed)
  //   { status:'active', step }       — the open quest (step = an id of TOUR_TRAILS)
  //   { status:'done' }               — trail finished (completion banner)
  // This is user-visible APP state (which quest is open), NOT presentation
  // history — the uiStore placement is the ADR-065 §2 carve-out from ADR-062.
  // The done/dismissed flag persists to localStorage as a display SETTING
  // (Widening 3); the progression itself persists nowhere.
  tour: null,
  // The scene facts the open quest is worded against (TourMath.TourFacts) — a
  // display copy, written by the same sole writer in the same call as `tour`,
  // so the card's detour ("press Tab to go back to Object Mode first") follows
  // the scene without a second reader of the scene (Issue #482 / #479 / #498).
  // null until the controller has written one.
  tourFacts: null,

  // ── The STAGE claim — who owns the whole screen (ADR-113) ─────────────────
  // ONE slot, so "two full-screen starting points at once" is unrepresentable:
  //   null              — nothing claims the stage (the editor is visible)
  //   { claim }         — that SCREEN_CLAIM owns it (view/ScreenClaim.js)
  // This replaced two independent flags (`home` from ADR-089, `templateGalleryOpen`
  // from ADR-051) that both rendered at z-index 300, so when both were set the
  // winner was decided by mount order in UIShell.jsx — a fact written in neither
  // component (ADR-113 §力学 2). Cardinality had no field of its own, which is
  // exactly the shape 原則 #31 names.
  // The Home skip preference is a persisted display SETTING (localStorage.ee_home),
  // NOT part of this state (§1.1 — settings never smuggled into the state).
  stage: null,

  // ── Context DSL demo (ADR-046/047) ─────────────────────────────────────────
  // Populated by ContextDemoController at demoStart; null-equivalent when inactive.
  demo: {
    active: false,
    step: 0,
    steps: [],              // [{ title, narration }]
    facts: [],              // Context DSL given[]
    intents: [],
    decisions: [],
    obligations: [],
    acceptance: [],
    openQuestions: [],      // [{ ref, raisedBy, about, summary }]
    blockedChecks: [],      // [{ check, blockedBy[] }]
    trace: [],              // [{ from, to, kind }]
    conflicts: [],          // [{ ref, variable, between[], gap, ... }] — live R6 output
    approvedDecisions: {},  // ref → true
    inspectorTab: null,     // 'facts'|'openQuestions'|'decisions'|'trace'|'acceptance'|'conflicts'|'matrix'|'cluster'|null
    selectedItemRef: null,
    // ── ADR-049 Phase 4: persona projections (read-only) ─────────────────────
    negotiationClusters: [], // [{ ref, requirements[], variables[], actors[], resolvedBy? }] — R7 output
    conflictMatrix: null,    // projectConflictMatrix() result | null
    resolutionOrder: [],     // projectResolutionOrder() result — DSM meeting order
    personaFilter: null,     // actorRef | null — persona projection highlight
  },

  // ── 文書の入口 (ADR-106 D3 / 恒久住所は ADR-112) ────────────────────────────
  // `null` = 閉じている / `{ tab, focus }` = 開いている (`focus` = 着く欄 / 無ければ null)。Wizard と Intake は「入力」で
  // あって「解消」ではないので場のタブではなく、最終的な住所は ADR-112 (Phase 5.2)
  // が決める。基数は 0..1 で、0 は既定値ではなく「まだ入口を開いていない」。
  docIntake: null,
  // How it stands on a narrow layout (ADR-202): the height picked, and whether the
  // requirements panel is in front of it. A wide layout reads neither.
  docIntakeSheet: { size: FLOOR_SIZE.HALF, behind: false },

  // ── Context-first project (ADR-050) ────────────────────────────────────────
  // Persistent slice (parallel to `demo`, never auto-reset on a new payload).
  // Populated by ContextController; reads the canonical doc through ContextService.
  // The `demo` slice above stays untouched — tutorial story vs. production are
  // decoupled (ADR-050 §4.1/§4.3).
  context: {
    // **The floor is open.** That is all this means (ADR-106 D4). It used to sit
    // beside a `loaded` mirror ("a document has been adopted"), and the two only
    // ever moved together — but the authority for "is there a document" is
    // `ContextService.loaded`, which is what every reader already read. The mirror
    // had 1 writer and 0 readers: a second source that had not been used *yet*,
    // which is the only moment it is cheap to delete. "The document exists and the
    // floor is closed" is legitimate — and after ADR-105 it is the normal case.
    active: false,           // the bottom floor is open (negotiate / author / ghost)
    // The height picked for the panel on a narrow layout (ADR-200). What is on
    // screen is derived (`floorStance`): a wide layout and an open drawer override
    // it without writing it. Every opening starts at half.
    floorSize: FLOOR_SIZE.HALF,
    mode: null,              // 'negotiate' | 'author' | 'ghost' | null (ADR-050 §4.3)
    docMeta: null,           // { name, version, layoutCount } of the loaded doc (layoutCount — ADR-194 D3)
    decisions: [],           // doc.decisions (for detail lookups)
    actors: [],              // doc.actors (for actorRef form widgets — Phase 4)
    conflicts: [],           // validatorResult.conflicts (R6 output)
    negotiationClusters: [], // validatorResult.negotiationClusters (R7 output)
    conflictMatrix: null,    // ContextService.projectMatrix() | null
    resolutionOrder: [],     // ContextService.projectOrder() — DSM meeting order
    // Where each shared variable stands (ADR-193 — `view/VariableStanding.js`),
    // keyed by ref. On the DOCUMENT edge, not the floor's: the Document tab and
    // Properties read it while the requirements panel is closed. `null` = no
    // document. Written with `variables` (`contextSetVars`), whose sole caller is
    // `ContextController._refreshDocReadModels`.
    variableStandings: null,
    // A request to bring a variable's Matrix row into view (ADR-193 D3):
    // `{ ref, tick }` — the tick makes a second request for the same ref land
    // again. Sole writer `ContextController.openVariableInRequirements`.
    variableFocus: null,
    // A request to open the per-check verdicts under the checks HUD (ADR-194 D4):
    // `{ tick }`. "Not clear" pressed anywhere lands there — the one place the
    // failing check and its reason are drawn. Sole writer
    // `ContextController.showFailingChecks`; the HUD keeps its open/closed itself.
    checksReveal: null,
    // A request to choose which box to check: a tick (ADR-201 D2). The HUD keeps
    // the list's open/closed itself.
    checkPartAsk: null,
    personaFilter: null,     // actorRef | null
    // ── ADR-104: ownership / proposals / agenda ──────────────────────────────
    // `keyring` is SESSION state, not document state: which actors you may write
    // as. Cardinality 0..N and **0 is not filled in** — an empty keyring means
    // every owned claim is propose-only, which is the honest third answer
    // between "everyone writes" and "nobody writes" (PHILOSOPHY #31 / D1).
    // It is a set, not a choice, so holding two keys needs no switch — that is
    // what keeps permissions from becoming a mode.
    keyring: [],             // actorRef[] — written only by contextGrantKey / contextRevokeKey
    // Read-only projections of the document (like `conflicts` above). The doc is
    // the authority; these are what the panel renders. Deliberately NOT named
    // `proposals` / `agenda`: those names belong to the document's arrays, and
    // a same-named mirror here is how a view copy grows into a second source.
    trial: null,             // the value tried on the Floor tab or in the try bar, and what it does in 3D: {conflict, variable, nominal, words, drawn, later, checks} | null (ADR-206)
    kpiShown: null,          // the KPI whose picture is in the 3D view: `KpiShown` of KpiPictureController | null (ADR-226)
    lookDrawing: false,      // a place to look at is being drawn on a part (ADR-210) — written by LookAreaDrawHandler only
    drawnBox: null,          // the box a thing may stand in, while values are tried: `DrawnBox` of DrawnBoxController | null (ADR-270)
    cycle: null,             // a cycle played on the arm for the values in the `many` bar (ADR-221), or null; never saved
    valueBar: null,          // the bar under the 3D view: {kind: 'try', …ContextService.trialOf()} (ADR-209) | {kind: 'approve', …approvalOf()} (ADR-211) | {kind: 'many', …} = `ManyBar` of ManyTrialController (ADR-215) | null; never together with `active`
    valuesToTry: 0,   // how many values of the document the bar would move (ADR-215); 0 = the bar is not offered
    valueToDecide: null,     // {conflict, nominal} the try bar hands to the Floor row, taken once by that row | null (ADR-209)
    agendaRows: [],          // ContextService.projectAgenda() — tabled conflicts ∪ live proposals
    approvals: [],           // ContextService.approvalRecord() — what was approved, by whom and when (ADR-256)
    criteriaLine: null,      // ContextService.criteriaLine() — the line's status, version, history (ADR-165 D4/D5)
    // ── ADR-105: the discovery aggregate, which lives OUTSIDE the floor ───────
    // A `kind`-discriminated union, not three numbers (ADR-105 D2): the reader
    // has to say which of the three zeroes they are looking at before they can
    // print one. The initial value is `unexamined` — the honest state at boot,
    // and NOT a default filling in for "nobody wired this up" (PHILOSOPHY #31).
    //   { kind: 'unexamined' }
    //   { kind: 'examined', conflicts, agenda, unowned }   ← never summed (ADR-104 D4)
    discovery: { kind: 'unexamined' },
    // Shared-KPI aggregate, same discipline (ADR-105 D3): 'unexamined' /
    // 'none-declared' / 'all-pass' / 'failing'. "No checks declared" and
    // "everything passed" are different facts with different next moves.
    checksSummary: { kind: 'unexamined' },
    // ADR-168 S1b: the declared relations read against the layout, as the
    // Relations section's model (`ArrangementStatusMath.arrangementPanel`). A
    // `kind`-discriminated union like the two above — 'no-document' /
    // 'none-declared' / 'invalid' / 'listed' — so "nobody declared a relation"
    // never reads as "every relation holds". Sole writer ArrangementController.
    arrangements: { kind: 'no-document', focusRefs: [], rows: [], conflicts: [], errors: [], summary: null, speaker: null, unclaimed: null },
    // ADR-165 D3: the slice of the document the criteria hearing reads —
    // `{actors, requirements, criteriaAgreement, criteriaHearing}` — projected
    // on the DOCUMENT edge (the hearing lives in the document intake, outside
    // the floor — ADR-106 D3). The panel asks the same pure gates on it that the
    // controller asks on the canonical doc (one predicate, two projections).
    // `null` = no document. Sole writer `_refreshDocReadModels`.
    criteriaDoc: null,
    // ADR-165 D6 (PR4): core/'s answer about the line that is NOT stored in the
    // document — the interest per end user × category (the candidates seen are
    // stored on the trial; this slot never holds a second copy of them).
    // `{status: 'loading'|'results'|'unavailable'|'error', respondent, interest?,
    //   omitted, message?}` | null (never asked). Sole writer
    // `ContextController._openTrial`; an answer to a line the document no longer
    // states is dropped there (`isAnswerForLine`), never written here.
    criteriaIndicator: null,
    // A gesture on someone else's claim, captured and waiting for its reason.
    // NOT a proposal yet — a proposal must carry a rationale (D3), and there is
    // no honest default for "why do you want this?", so the draft exists rather
    // than a placeholder being invented. `null` = nothing pending.
    proposalDraft: null,     // { target, from, to, reason } | null
    // The domain lives in ONE place (view/FloorTabs.js) and is enforced at the
    // write (contextSetTab). A JSDoc union is prose — it cannot be counted, and a
    // value that has been retired for three releases still reads as legal in it.
    inspectorTab: FLOOR_TAB.MATRIX,
    form: [],                // projectForm() output — open intake questions (Phase 4)
    quantityDraft: null,     // {questionRef, value} — a size being decided on its slider, not yet answered (ADR-195 D2). Writer: ContextController.previewQuantity
    checks: [],              // ContextService.projectChecks() — acceptance verdicts + baked predicates (ADR-062 Phase 4)
    variables: [],           // doc.variables — for IntakePanel requirement constrains dropdown (Phase 1)
    given: [],               // doc.given — the facts a requirement's KPI formula reads (the Floor tab's range picture)
    requirements: [],        // doc.requirements — ref-uniqueness live check + Why-first trail (ADR-058 UX) + click-to-edit cards (ADR-058 Phase 2)
    provenance: null,        // ContextService.recoverProvenance(selectedSceneId) | null (ADR-052 Phase 2)
    whyTree: null,           // ContextService.whyTree() — full Why-rooted 5W1H tree overview (ADR-052 Phase 3)
    authorSeed: null,        // ADR-058 — read-only seed doc when a project was forked from an example (anchors for "fork & tweak"); null otherwise
    // ADR-057 grasp-search FSM — a discriminated union on `status` (replaced
    // wholesale by GraspController, never patched), so illegal states (candidates
    // while `error`, results while `solving`) are unrepresentable. null = the
    // grasp tab is not seeded (no renderable layout / never opened). Shapes:
    //   { status:'idle',      layout }
    //   { status:'no-layout' }
    //   { status:'no-robot',  layout, reason, robotCount }   — ADR-090 Decision 4
    //   { status:'no-target', layout, reason, targetCount }  — ADR-117
    //   { status:'no-camera', layout, reason, cameraCount }  — ADR-164 D3 (N cameras, none picked / unreadable)
    //   { status:'compiling', layout }
    //   { status:'solving',   layout, request }
    //   { status:'results',   layout, request, candidates, compiledObjects, selectedRank }
    //   { status:'error',     stage:'compile'|'solve'|'bff', httpStatus, message, details }
    grasp: null,
    // ADR-157 D6 — the all-phase interference analysis, a SEPARATE slot from
    // `grasp` so running it in the background never touches the search, its
    // candidates, the ghost or the selection. Replaced wholesale by
    // GraspController (sole writer). `request` is the very object of the search
    // it re-checks; fresh/stale is DERIVED from its identity with
    // `grasp.request` (GraspPhaseMath.analysisFreshness — never stored). Shapes:
    //   null                                            — never run (0 is legitimate)
    //   { status:'running', request }
    //   { status:'done',    request, analysis, obstacleLabels }
    //   { status:'failed',  request, message }
    graspAnalysis: null,
    // ADR-158 R2 — the replay of ONE returned candidate's judged samples, a
    // display state on top of `graspAnalysis` (sole writer GraspController).
    // Never saved and never on the wire (D4); its freshness is the analysis's.
    //   null                        — no replay open (0 is legitimate: no analysis,
    //                                 stub lane, nothing selected — the card says why)
    //   { rank, at, playing }       — `at` is the position on `phaseTimeline`'s axis
    graspReplay: null,
    // ADR-197 D10 — the arm check whose pose the arm shows (sole writer
    // GraspController). null = none, the usual state; else { ref, hiddenRobotId }
    // (`hiddenRobotId` = its arm is hidden, so there is nothing to see). Never saved.
    armCheck: null,
    // ADR-090 — the scene's robot roster as a DERIVED read-model for the grasp
    // panel's selector. Sole writer GraspController.refreshRobots() (原則 #4);
    // the SCENE stays the authority on which robots exist (§1.1 — nothing writes
    // back through here). Shape:
    //   { list: [{ id, label, hasTcp }], selectedId, cardinality:'none'|'single'|'multi',
    //     model:{ id, label, reach }|null }
    // `cardinality` names the 0 / 1 / N state so the panel can be honest about
    // zero instead of rendering an empty dropdown (原則 #31).
    // `model` (ADR-141) is WHICH ARM these robots are — the shipped URDF's own
    // label and the reach envelope DERIVED from it, so the panel's reach card
    // cannot offer an envelope belonging to a robot that is not on screen. null
    // with an empty roster: with no robot there is no arm to describe.
    robots: { list: [], selectedId: null, cardinality: 'none', model: null },
    // ADR-117 — DERIVED roster of graspable solids in the loaded layout:
    //   { list: [{ ref, label }], selectedRef, cardinality:'none'|'single'|'multi' }
    // The twin of `robots`: same 0/1/N discipline (原則 #31), same read-model
    // rules (the layout DSL is the authority; nothing writes back here).
    graspTargets: { list: [], selectedRef: null, cardinality: 'none' },
    // ADR-164 D3 — DERIVED vision-camera roster (a camera is a frame carrying a
    // `camera` declaration; the scene is the authority). Sole writer
    // GraspController.refreshCameras(). Same 0/1/N discipline as `robots`:
    //   { list: [{ id, label, state }], selectedId, cardinality, selected: <cameraDeclarationsOf>|null }
    // 0 = visibility is not asked (a state, not a gap).
    cameras: { list: [], selectedId: null, cardinality: 'none', selected: null },
    // ADR-164 D2 — DERIVED grasp relations (object × tcp), one per document grasp
    // declaration, judged against the live scene:
    //   { list: [{ objectRef, tcpRef, state, objectLabel, tcpLabel, objectSceneId, tcpSceneId }],
    //     total, broken, tcps: [{ ref, label, sceneId }], targetHandGap }
    // `total`/`broken` are carried so 0 is a number somebody counted (原則 #31).
    // Sole writer GraspController; the document + scene are the authorities.
    graspRelations: { list: [], total: 0, broken: 0, tcps: [], targetHandGap: null },
    // ADR-164 D1 — the reach envelope declared for each arm (the ARM domain),
    // keyed by robot id (the base frame's entity id). Edited on that robot's own
    // N panel and read by the grasp panel's Run for the search subject. Sole
    // writer: `contextSetReachDeclaration`, called only from `ArmDeclarations`
    // (原則 #4). It still has NO address in the document — it moved from the grasp
    // panel's React state to here so two panels can share it, not because it
    // became a document fact (that is DEF-033's question).
    //   { [robotId]: { enabled, reachMin, reachMax, wristConeHalfAngle (form text),
    //                  touched (the user edited a number: never re-seed) } }
    // A robot with no row has an UNDECLARED envelope (ADR-120) — `{}` is the
    // honest start, and N robots never share one declaration.
    reachDeclarations: {},
    // ADR-063 Phase 3 wizard FSM — sole writer ContextController via the pure
    // WizardCatalog transition functions; the panel only reads + fires callbacks.
    // null = inactive (the wizard tab shows its start screen). Shapes:
    //   { defId, status:'step', index }
    //   { defId, status:'review' }
    //   (+ the criteria hearing's `respondent` — the end user answering Steps
    //   2–4, kept across transitions; ADR-165 D3)
    // Step drafts stay component-local (transient, never a second source — §1.1).
    wizard: null,
    // ADR-063 Phase 4 parametric asset viewer — sole writer ContextController
    // (same discipline as grasp/wizard); the panel only reads + fires callbacks.
    // null = closed. Shape: { assetId, values: {key: number} } — values are the
    // CLAMPED live slider state (a display projection of the pure clampParams;
    // the doc is only touched by an explicit commit).
    assetViewer: null,
  },

  // ── Template gallery (ADR-051 Phase 2, Entry B) ────────────────────────────
  // Whether the picker is up is NOT a flag here — it is the `stage` claim
  // (ADR-113). Only the catalog's derived previews live in this block.
  // ADR-062 Phase 5 — per-example structure previews for the gallery cards,
  // keyed by `source.file`. Derived by ContextController from the bundled docs
  // via canonicalForm → structurePreview (a fact projection, computed once);
  // null until the gallery is first opened. Cards without an entry render no
  // preview (blank template, or a doc whose derivation failed — #11 degrade).
  templateGalleryPreviews: null,

  // ── Launch Home (ADR-089) ──────────────────────────────────────────────────
  // ADR-166 M4c — per-template floor plans for the Home cards, keyed by
  // `source.file`. Derived by AppController from its bundled Layout DSL map via
  // compileLayout → LayoutPlanMath.layoutPlan (computed once, on first open);
  // null until then. A card with no entry draws no plan (the Empty card, or a
  // template whose derivation failed — #11 degrade, never a guessed plan).
  launchHomePlans: null,

  // Recording a result, and the list of them (ADR-254): {face: 'record', draft, told, project, docKey, …} |
  // {face: 'list', results, inFile, kept, …} | null = closed. The one writer is OutcomeController.
  outcome: null,

  // The equipment list (ADR-258): `rows` of the list, `project` = the arms, hands and cameras of the open document
  // against it, `open` = the face shown ({face: 'list' | 'take' | 'edit', …}) or null. The one writer is EquipmentController.
  equipment: { rows: [], project: [], open: null },

  // ══ Actions ════════════════════════════════════════════════════════════════

  actions: {
    setToolbar: (buttons, { exit = false, number = null } = {}) => set({ toolbar: buttons, toolbarExit: exit, toolbarNumber: number }),
    noteIfcClassUsed: (cls) => set(st => {
      const ifcRecent = rememberIfcClass(st.ifcRecent, cls)
      try { localStorage.setItem(IFC_RECENT_KEY, serializeIfcRecent(ifcRecent)) } catch { /* session only */ }
      return { ifcRecent }
    }),

    setStatus: (text) => set({ statusParts: text ? [{ text }] : [] }),
    setStatusRich: (parts) => set({ statusParts: parts }),

    setCursor: (style) => set({ cursor: style }),

    updateMode: (mode, editSubtype = null) => set({ mode, editSubtype }),
    setKeysNow: (keysNow) => set({ keysNow }),

    // `action` = one thing the toast lets you do, `{label, run}`. A toast with an
    // action stays longer: it has to be read AND reached. Returns the id so the
    // owner can take it back when the action stops being true.
    pushToast: (msg, type = 'info', { action = null, duration = action ? 7000 : 3000 } = {}) => {
      // The same sentence again stays longer instead of standing there twice.
      const same = action ? null : get().toasts.find(t => t.msg === msg && t.type === type && !t.action)
      const id = same?.id ?? ++_toastId
      if (!same) set(state => ({ toasts: [...state.toasts, { id, msg, type, action }] }))
      clearTimeout(_toastTimers.get(id))
      _toastTimers.set(id, setTimeout(() => {
        _toastTimers.delete(id)
        set(state => ({ toasts: state.toasts.filter(t => t.id !== id) }))
      }, duration))
      return id
    },
    dismissToast: (id) => set(state => ({ toasts: state.toasts.filter(t => t.id !== id) })),

    setNPanelVisible: (val) => set({ nPanelVisible: val }),
    toggleNPanel: () => set(state => ({ nPanelVisible: !state.nPanelVisible })),
    setNPanelData: (descriptor) => set({ nPanelData: descriptor }),
    setSelectionSummary: (summary) => set({ selection: summary }),
    revealDeclaration: (declaration) => set(state => ({
      declarationReveal: { declaration, tick: (state.declarationReveal?.tick ?? 0) + 1 },
    })),
    /** Open one group of Properties and scroll to it (`onAddCheck` lands on Checks). */
    revealPropertiesGroup: (group) => set(state => ({
      declarationReveal: { group, tick: (state.declarationReveal?.tick ?? 0) + 1 },
    })),
    setBackdrop: (cb) => set({ backdropCallback: cb }),

    setExtrusionLabel: (text, x, y) => set({ extrusionLabel: text != null ? { text, x, y } : null }),

    setBffConnected: (val) => set({ bffConnected: val }),
    setNodeEditorOpen: (val) => set({ nodeEditorOpen: val }),
    setUndoRedoEnabled: (canUndo, canRedo) => set({ undoEnabled: canUndo, redoEnabled: canRedo }),

    showModal: (config) => set({ modal: config }),
    closeModal: () => set({ modal: null }),

    registerCallback: (name, fn) => set(state => ({
      callbacks: { ...state.callbacks, [name]: fn },
    })),
    unregisterCallback: (name) => set(state => {
      const { [name]: _, ...rest } = state.callbacks
      return { callbacks: rest }
    }),

    setProjection: (kind) => set({ projection: kind }),
    setRobotAppearance: (style) => set({ robotAppearance: style }),
    setRobotAppearanceLoading: (loading) => set({ robotAppearanceLoading: loading }),
    // ADR-164 D5 — the robots whose realistic look could not be adopted.
    setRobotMeshFallbacks: (ids) => set({ robotMeshFallbacks: ids }),

    setGizmoRightOffset: (px) => set({ gizmoRightOffset: px }),

    showContextMenu:   (cfg) => set({ contextMenu: cfg }),
    hideContextMenu:   ()    => set({ contextMenu: null }),

    showAddMenu:       (cfg) => set({ addMenu: cfg }),
    hideAddMenu:       ()    => set({ addMenu: null }),

    showLinkTypePicker:  (cfg) => set({ linkTypePicker: cfg }),
    hideLinkTypePicker:  ()    => set({ linkTypePicker: null }),

    showOfferBanner: (model) => set({ offerBanner: model }),
    hideOfferBanner: ()      => set({ offerBanner: null }),

    showDragTooltip:   (cfg) => set({ dragTooltip: cfg }),
    hideDragTooltip:   ()    => set({ dragTooltip: null }),

    showImportProgress: (cfg) => set({ importProgress: cfg }),
    hideImportProgress: ()    => set({ importProgress: null }),
    setStepImport: (stepImport) => set({ stepImport }),
    // ImportModal uses existing showModal({ type:'import', filename, resolve }) / closeModal()

    // ── Outliner ──────────────────────────────────────────────────────────────
    // `visible` is the entity's `explicit` visibility axis (ADR-096), DECLARED by
    // the caller — it used to be a hardcoded `true` the row had derived from
    // nothing, which is why a freshly booted `tcp` row showed an open eye over a
    // viewport that drew no axes (原則 #31 — a default nobody chose is
    // indistinguishable from a stated value).
    outlinerAddItem: (id, name, type, parentId, visible) => set(state => ({
      outlinerItems: [...state.outlinerItems, {
        id, name, type, parentId: parentId ?? null,
        visible, locked: false,
        ifcClass: null, placeType: null,
        robotRole: null,   // ADR-090 — declared robot TF role; drives the row's tooltip (the ROBOT row comes from `context.robots.list`)
        linked: { asSource: false, asTarget: false, poseFrom: [] },
      }],
    })),

    outlinerRemoveItem: (id) => set(state => {
      const toRemove = new Set()
      const collect = (pid) => {
        toRemove.add(pid)
        state.outlinerItems.filter(i => i.parentId === pid).forEach(i => collect(i.id))
      }
      collect(id)
      return {
        outlinerItems: state.outlinerItems.filter(i => !toRemove.has(i.id)),
        outlinerOpenRows: Object.fromEntries(Object.entries(state.outlinerOpenRows)
          .filter(([key]) => !toRemove.has(key.replace(/^robot:/, '')))),
        outlinerActiveId: toRemove.has(state.outlinerActiveId) ? null : state.outlinerActiveId,
      }
    }),

    // A selection made elsewhere (3D, Properties) opens the way to its row.
    outlinerSetActive: (id) => set(state => ({
      outlinerActiveId: id,
      outlinerOpenRows: id === state.outlinerActiveId ? state.outlinerOpenRows
        : revealRow(outlinerRows(state.outlinerItems, state.context.robots.list), state.outlinerOpenRows, id),
    })),
    // A row that went away took its open/closed with it; the rows that are back get it again.
    outlinerRestoreOpenRows: (kept) => set(state => {
      const here = new Set(state.outlinerItems.map(i => i.id))
      const back = Object.entries(kept).filter(([key]) => here.has(key.replace(/^robot:/, '')))
      return { outlinerOpenRows: { ...Object.fromEntries(back), ...state.outlinerOpenRows } }
    }),
    outlinerToggleRow:  (key, open) => set(state => ({ outlinerOpenRows: { ...state.outlinerOpenRows, [key]: open } })),
    outlinerSetWidth: (px) => {
      const outlinerWidth = clampDockWidth(px)
      try { localStorage.setItem(LEFT_DOCK_KEY, String(outlinerWidth)) } catch { /* session only */ }
      set({ outlinerWidth })
    },
    outlinerSetFlow: (outlinerFlow) => set({ outlinerFlow }),
    outlinerSetRelations: (outlinerRelations) => set({ outlinerRelations }),
    outlinerSetPicking: (sourceId)  => set({ outlinerPicking: sourceId }),
    outlinerClearActive:  ()           => set({ outlinerActiveId: null }),
    outlinerUpdateItem:   (id, patch)  => set(state => {
      const outlinerItems = state.outlinerItems.map(i => i.id === id ? { ...i, ...patch } : i)
      // Fixing the selected thing to another moves its row there: keep it in sight.
      const moved = patch.linked && String(patch.linked.poseFrom) !== String(state.outlinerItems.find(i => i.id === id)?.linked.poseFrom)
      return moved
        ? { outlinerItems, outlinerOpenRows: revealRow(outlinerRows(outlinerItems, state.context.robots.list), state.outlinerOpenRows, state.outlinerActiveId) }
        : { outlinerItems }
    }),
    outlinerReparentItem: (id, newParentId) => set(state => {
      const outlinerItems = state.outlinerItems.map(i => i.id === id ? { ...i, parentId: newParentId ?? null } : i)
      return { outlinerItems, outlinerOpenRows: revealRow(outlinerRows(outlinerItems, state.context.robots.list), state.outlinerOpenRows, id) }
    }),
    outlinerSetDrawerOpen: (open) => set({ outlinerDrawerOpen: open }),
    // The domain lives in ONE place (view/NavigatorSides.js) and is enforced at
    // the write, exactly like `contextSetTab` / `setDocIntake` — a JSDoc union is
    // prose, and prose cannot be counted (ADR-106 D5 の先例)。
    outlinerSetForm: (form) => set({ outlinerForm: sceneFormOrThrow(form) }),
    outlinerSetSide: (side) => set({ outlinerSide: navigatorSideOrThrow(side) }),

    // ── Onboarding ───────────────────────────────────────────────────────────
    showOnboarding: () => set({ onboardingVisible: true }),
    hideOnboarding: () => set({ onboardingVisible: false }),
    // ADR-065 Phase 6 — tour FSM state, replaced wholesale (sole writer
    // AppController; transitions computed by the pure TourMath functions).
    setTour: (tour) => set({ tour }),
    setTourFacts: (tourFacts) => set({ tourFacts }),

    // ADR-113 — the stage claim. ONE entry point for taking the screen and one
    // for giving it back (原則 #1). `releaseStage` names WHICH claim is letting
    // go, so a late close cannot clear a claim someone else has since taken.
    claimStage:   (claim) => set({ stage: claimStage(claim) }),
    releaseStage: (claim) => set(state => ({ stage: releaseStage(state.stage, claim) })),

    // ── Context DSL demo ─────────────────────────────────────────────────────
    demoStart: (payload) => set(state => ({
      demo: {
        ...state.demo,
        // Reset Phase 4 projections unless the payload overrides them.
        negotiationClusters: [],
        conflictMatrix: null,
        resolutionOrder: [],
        personaFilter: null,
        ...payload,
        active: true,
        step: 0,
        approvedDecisions: {},
        inspectorTab: null,
        selectedItemRef: null,
      },
    })),
    demoSetStep: (step, inspectorTab) => set(state => ({
      demo: { ...state.demo, step, inspectorTab },
    })),
    demoSetTab: (inspectorTab) => set(state => ({
      demo: { ...state.demo, inspectorTab },
    })),
    demoApproveDecision: (ref) => set(state => ({
      demo: {
        ...state.demo,
        approvedDecisions: { ...state.demo.approvedDecisions, [ref]: true },
      },
    })),
    demoSelectItem: (ref) => set(state => ({
      demo: { ...state.demo, selectedItemRef: ref },
    })),
    demoSetConflicts: (conflicts) => set(state => ({
      demo: { ...state.demo, conflicts },
    })),
    // ADR-049 Phase 4 — push persona projections; clear by passing (null, [], []).
    demoSetMatrix: (conflictMatrix, negotiationClusters, resolutionOrder) => set(state => ({
      demo: { ...state.demo, conflictMatrix, negotiationClusters, resolutionOrder },
    })),
    demoSetPersonaFilter: (personaFilter) => set(state => ({
      demo: { ...state.demo, personaFilter },
    })),
    demoEnd: () => set(state => ({
      demo: { ...state.demo, active: false, inspectorTab: null },
    })),

    // ── Context-first project (ADR-050) ──────────────────────────────────────
    // Unlike demoStart, contextStart does NOT wipe the slice on every call —
    // the context overlay is persistent (a loaded project, not a transient
    // tutorial). It merges the payload and marks the overlay active.
    contextStart: (payload) => set(state => ({
      // `assetViewer` is NOT reset here (ADR-106 D3): the parametric viewer is
      // entered from `+ Add` and lives in the N panel, so its lifetime is owned
      // by openAssetViewer / closeAssetViewer alone (原則 #9). Blanking it from a
      // floor lifecycle reducer is what forced two extra `_disposeAssetPreview()`
      // calls to exist — the asymmetry was the container's, not the asset's.
      context: { ...state.context, provenance: null, grasp: null, graspAnalysis: null, graspReplay: null, authorSeed: null, floorSize: FLOOR_SIZE.HALF, ...payload, active: true },
    })),
    contextSetMatrix: (conflictMatrix, negotiationClusters, resolutionOrder) => set(state => ({
      context: { ...state.context, conflictMatrix, negotiationClusters, resolutionOrder },
    })),
    contextSetConflicts: (conflicts) => set(state => ({
      context: { ...state.context, conflicts },
    })),
    contextSetPersonaFilter: (personaFilter) => set(state => ({
      context: { ...state.context, personaFilter },
    })),
    // ── ADR-104 ───────────────────────────────────────────────────────────────
    // The keyring's only two writers (PHILOSOPHY #1 / #4). Both are idempotent
    // because a set has no "already there" failure to report, and neither can
    // express "switch to acting as X" — there is nothing to switch.
    contextGrantKey: (actorRef) => set(state => ({
      context: { ...state.context, keyring: [...new Set([...state.context.keyring, actorRef])] },
    })),
    contextRevokeKey: (actorRef) => set(state => ({
      context: { ...state.context, keyring: state.context.keyring.filter(k => k !== actorRef) },
    })),
    contextSetCriteriaLine: (criteriaLine) => set(state => ({
      context: { ...state.context, criteriaLine },
    })),
    contextSetApprovals: (approvals) => set(state => ({
      context: { ...state.context, approvals },
    })),
    contextSetLookDrawing: (lookDrawing) => set(state => ({
      context: { ...state.context, lookDrawing },
    })),
    // The cycle played for the values in the bar (ADR-221): `CycleShown` of CyclePlayer, sole writer ManyTrialController.
    contextSetCycle: (cycle) => set(state => ({
      context: { ...state.context, cycle },
    })),
    contextSetValueBar: (valueBar) => set(state => ({
      context: { ...state.context, valueBar },
    })),
    contextSetValuesToTry: (valuesToTry) => set(state => ({
      context: { ...state.context, valuesToTry },
    })),
    contextSetValueToDecide: (valueToDecide) => set(state => ({
      context: { ...state.context, valueToDecide },
    })),
    contextSetTrial: (trial) => set(state => ({
      context: { ...state.context, trial },
    })),
    contextSetDrawnBox: (drawnBox) => set(state => ({
      context: { ...state.context, drawnBox },
    })),
    contextSetKpiShown: (kpiShown) => set(state => ({
      context: { ...state.context, kpiShown },
    })),
    contextSetAgenda: (agendaRows) => set(state => ({
      context: { ...state.context, agendaRows },
    })),
    // ── ADR-105 D4: the derived aggregate has exactly ONE writer ──────────────
    // Before ADR-105 there were two: this reducer and `contextEnd`, which reset
    // the counters to `{0,0,0}` along with fourteen other slices. That made the
    // zero on screen ambiguous at the source — a domain-counted zero and a
    // UI-lifecycle-written zero are the same three characters.
    //
    // "The user left the Context overlay" is **not a reason for the aggregate to
    // change** — the conflicts are still three. So the only writer is the one
    // that re-derives from ContextService (PHILOSOPHY #4 / #24).
    contextSetDiscovery: (discovery, checksSummary) => set(state => ({
      context: { ...state.context, discovery, checksSummary },
    })),
    contextSetCriteriaDoc: (criteriaDoc) => set(state => ({
      context: { ...state.context, criteriaDoc },
    })),
    contextSetCriteriaIndicator: (criteriaIndicator) => set(state => ({
      context: { ...state.context, criteriaIndicator },
    })),
    contextSetProposalDraft: (proposalDraft) => set(state => ({
      context: { ...state.context, proposalDraft },
    })),
    // 文書の入口の開閉 (ADR-106 D3)。`null` で閉じる。未宣言の面では throw する
    // ので、面を増やすには宣言表に足すしかない (原則 #31)。
    // 開く・面を替えるのどちらでも、中身が見える形で手前に出る (ADR-202 D2)。
    setDocIntake: (tab, focus = null) => set(state => {
      if (tab === null) return { docIntake: null }
      const keep = state.docIntake && state.docIntakeSheet.size !== FLOOR_SIZE.FOLDED
      return {
        docIntake:      { tab: docIntakeTabOrThrow(tab), focus },
        docIntakeSheet: { size: keep ? state.docIntakeSheet.size : FLOOR_SIZE.HALF, behind: false },
      }
    }),
    docIntakeSetSize: (size) => set(state => ({
      docIntakeSheet: { ...state.docIntakeSheet, size: floorSizeOrThrow(size) },
    })),
    docIntakePutBehind: () => set(state => ({
      docIntakeSheet: { ...state.docIntakeSheet, behind: true },
    })),

    // The floor's tab domain is a bounded declaration now (ADR-106 D5): an
    // undeclared value throws instead of being stored, so a retired tab cannot
    // come back through a caller nobody re-read. Retiring a value silently is the
    // corruption that shows GREEN (ADR-103's `DS_PENDING`), so the guard is at the
    // write, not in a comment.
    contextSetTab: (inspectorTab) => set(state => ({
      context: { ...state.context, inspectorTab: floorTabOrThrow(inspectorTab) },
    })),
    contextSetFloorSize: (floorSize) => set(state => ({
      context: { ...state.context, floorSize: floorSizeOrThrow(floorSize) },
    })),
    contextSetForm: (form) => set(state => ({
      context: { ...state.context, form },
    })),
    // Acceptance-check verdicts + baked predicates (ADR-062 Phase 4). Sole writer
    // `ContextController._refreshDocReadModels`, on the document edge (ADR-194 D4);
    // ChecksPanel only reads (transition history stays component-local — ADR-062 §2).
    contextSetQuantityDraft: (quantityDraft) => set(state => ({
      context: { ...state.context, quantityDraft },
    })),
    contextSetChecks: (checks) => set(state => ({
      context: { ...state.context, checks },
    })),
    contextSetActors: (actors) => set(state => ({
      context: { ...state.context, actors },
    })),
    // The variables and where each stands are written together, so a render
    // never sees a variable list from one document and standings from another.
    contextSetVars: (variables, variableStandings = null) => set(state => ({
      context: { ...state.context, variables, variableStandings },
    })),
    contextRevealChecks: () => set(state => ({
      context: { ...state.context, checksReveal: { tick: (state.context.checksReveal?.tick ?? 0) + 1 } },
    })),
    contextAskCheckPart: () => set(state => ({
      context: { ...state.context, checkPartAsk: { tick: (state.context.checkPartAsk?.tick ?? 0) + 1 } },
    })),
    contextFocusVariable: (ref) => set(state => ({
      context: { ...state.context, variableFocus: { ref, tick: (state.context.variableFocus?.tick ?? 0) + 1 } },
    })),
    // Full requirement objects — written on the document edge
    // (`ContextController._refreshDocReadModels`); used
    // for the ref-uniqueness check + Why-first trail and the click-to-edit cards.
    // The facts travel with them: an answered question can fill a number a KPI
    // formula reads, so neither is refreshed without the other (#483).
    contextSetRequirements: (requirements, given) => set(state => ({
      context: { ...state.context, requirements, given },
    })),
    // φ⁻¹ provenance of the currently-selected scene entity (ADR-052 Phase 2).
    // Selection-transient: pushed by ContextController.showProvenance on select,
    // null on deselect.
    contextSetProvenance: (provenance) => set(state => ({
      context: { ...state.context, provenance },
    })),
    // Full Why-rooted 5W1H tree overview (ADR-052 Phase 3). Pushed by
    // ContextController on negotiate enter + re-projected on every doc mutation.
    contextSetWhyTree: (whyTree) => set(state => ({
      context: { ...state.context, whyTree },
    })),
    // ADR-057 — replace context.grasp wholesale with one discriminated-union
    // state. GraspController is the sole writer (PHILOSOPHY #5); the panel reads.
    // A full replace (not a merge) keeps the union clean — no leftover fields
    // from a prior status survive a transition.
    contextSetGrasp: (grasp) => set(state => ({
      context: { ...state.context, grasp },
    })),
    // ADR-157 D6 — replace the analysis slot wholesale (sole writer GraspController).
    contextSetGraspAnalysis: (graspAnalysis) => set(state => ({
      context: { ...state.context, graspAnalysis },
    })),
    // ADR-158 R2 — the replay's display state `null | {rank, at, playing}`
    // (sole writer GraspController). Never saved, never on the wire (D4).
    contextSetGraspReplay: (graspReplay) => set(state => ({
      context: { ...state.context, graspReplay },
    })),
    contextSetArmCheck: (armCheck) => set(state => ({
      context: { ...state.context, armCheck },
    })),
    // ADR-090 — replace the derived robot roster wholesale (sole writer
    // GraspController; the scene is the authority, this is the panel's read-model).
    contextSetRobots: (robots) => set(state => ({
      context: { ...state.context, robots },
    })),
    // ADR-164 D3 — replace the derived camera roster wholesale (sole writer GraspController).
    contextSetCameras: (cameras) => set(state => ({
      context: { ...state.context, cameras },
    })),
    // ADR-117 — replace the derived grasp-target roster wholesale (sole writer
    // GraspController; the layout DSL is the authority, this is the read-model).
    contextSetGraspTargets: (graspTargets) => set(state => ({
      context: { ...state.context, graspTargets },
    })),
    // ADR-164 D2 — replace the derived grasp-relation projection wholesale (sole
    // writer GraspController).
    contextSetGraspRelations: (graspRelations) => set(state => ({
      context: { ...state.context, graspRelations },
    })),
    // ADR-168 S1b — replace the Relations section's model wholesale (sole writer
    // ArrangementController; the document is the authority, this is the read-model).
    contextSetArrangements: (arrangements) => set(state => ({
      context: { ...state.context, arrangements },
    })),
    // ADR-164 D1 — merge a patch into one arm's reach declaration (sole writer).
    contextSetReachDeclaration: (robotId, patch) => set(state => ({
      context: {
        ...state.context,
        reachDeclarations: {
          ...state.context.reachDeclarations,
          [robotId]: { ...UNDECLARED_REACH, ...state.context.reachDeclarations[robotId], ...patch },
        },
      },
    })),
    setTemplateGalleryPreviews: (previews) => set({ templateGalleryPreviews: previews }),
    setOutcome: (outcome) => set({ outcome }),
    setEquipment: (patch) => set(state => ({ equipment: { ...state.equipment, ...patch } })),
    setLaunchHomePlans: (plans) => set({ launchHomePlans: plans }),

    // ADR-058 — read-only seed doc retained when a project is forked from an
    // example, so the intake forms can show the example's filled values as
    // anchors ("fork & tweak"). Set by ContextController.forkExample after
    // _startNegotiation; reset by contextStart / contextEnd. It is NOT a second
    // source of truth — the working doc stays owned by ContextService (§1.1).
    contextSetSeed: (authorSeed) => set(state => ({
      context: { ...state.context, authorSeed },
    })),

    // ADR-063 Phase 3 — wizard FSM state, replaced wholesale (same discipline as
    // contextSetGrasp: sole writer ContextController, transitions computed by the
    // pure WizardCatalog functions, illegal states unrepresentable).
    contextSetWizard: (wizard) => set(state => ({
      context: { ...state.context, wizard },
    })),

    // ADR-063 Phase 4 — parametric asset viewer state, replaced wholesale (sole
    // writer ContextController; values are already clamped by the pure layer).
    contextSetAssetViewer: (assetViewer) => set(state => ({
      context: { ...state.context, assetViewer },
    })),

    contextEnd: () => set(state => ({
      // `keyring` is deliberately NOT cleared here: which keys you hold is about
      // the person at the keyboard, not about the document that was closed
      // (ADR-104 D1/D6). The projections are cleared because they mirror a doc
      // that is gone.
      //
      // `discovery` / `checksSummary` are NOT cleared either, and for a different
      // reason (ADR-105 D4): they are not "the floor's contents" but the derived
      // fact about the document, which is still adopted after the overlay closes.
      // Writing `{0,0,0}` here was the second writer that made an honest zero
      // indistinguishable from a lifecycle-written one. If the document itself is
      // dropped, the aggregate transitions to `unexamined` through its one writer
      // — never by being blanked from a lifecycle reducer.
      //
      // **`variables` joined that exemption in ADR-111.** It was cleared here
      // while its only reader was a panel inside the floor, so "the floor closed"
      // and "the document has no variables" were indistinguishable — harmless
      // until the navigator's semantic side became a reader from OUTSIDE. Then
      // closing the floor emptied the semantic side, which is the exact shape
      // ADR-105 D4 named: a lifecycle reducer writing a derived fact it does not
      // own. The e2e ("場を閉じたまま意味側から変数を選べる") is what caught it.
      //
      // **`checks` joined it in ADR-194**, the same shape a third time: the checks
      // HUD reads the verdicts from outside the floor, and blanking them here made
      // its drawer say "declares no checks" under a headline of "Not clear".
      //
      // **`requirements` and `given` joined it in #480**: Document intake stays
      // open when the floor closes, and lists them.
      context: { ...state.context, active: false, mode: null, personaFilter: null, form: [], provenance: null, whyTree: null, grasp: null, graspAnalysis: null, graspReplay: null, authorSeed: null, agendaRows: [], trial: null, valueToDecide: null, criteriaLine: null, quantityDraft: null },
    })),
  },
}))
