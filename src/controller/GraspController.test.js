/**
 * GraspController.test.js — ADR-057 grasp-search FSM transitions.
 *
 * Run via `pnpm test:context` (node --test). THREE-free: the controller is driven
 * with a fake `ctrl` (fake BffClient + fake ContextService/ContextController) and
 * the real (DOM-free) uiStore, mirroring ContextService.test.js. We assert the
 * terminal states of the discriminated union the FSM produces — the proof that
 * declare→compile→solve→render and its error branches land in legal states only.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { basisFromZ, flangeTargetInBaseFrame } from '../robotics/graspPoseGauge.js'
import { forwardKinematics as urForwardKinematics } from '../robotics/urKinematics.js'
import { renderableEndEffectorFrame } from '../view/GraspGhostMath.js'
import { GraspController } from './GraspController.js'
import { analysisAvailability } from '../view/GraspPhaseMath.js'
import {
  TOOL_LENGTH_M, DEFAULT_TOOL_MOUNT, TOOL_MOUNT_UNDECLARED_REASON, TOOL_MOUNT_NOT_AXIAL_REASON,
} from '../domain/robotTool.js'
import { DEFAULT_HAND_BY_KIND, wireGripperFromHand } from '../domain/robotHand.js'

const HERE = dirname(fileURLToPath(import.meta.url))
import { BffUnavailableError } from '../service/BffClient.js'
import { assertTransferEndpoints } from '../domain/transfer.js'

/**
 * Two entities, exactly one of them graspable (ADR-117). The entity COUNT (2) is
 * what the layout-meta assertions read; the single Solid is what makes the target
 * roster resolve to cardinality 'single', so these runs need no explicit pick.
 * Before ADR-117 the fixture was `[{}, {}]` — two shapeless objects — which is
 * exactly why nothing here noticed that the request carried no target geometry.
 */
const LAYOUT = {
  version:  'layout/1.0',
  entities: [
    { ref: 'widget', type: 'Solid', name: 'Widget',
      position: { x: 600, y: 0, z: 400 }, dimensions: { x: 60, y: 60, z: 40 } },
    { ref: 'tcp_pick', type: 'AnnotatedPoint', name: 'TCP 教示点',
      position: { x: 600, y: 0, z: 500 } },
  ],
}

/**
 * A minimal fake uiStore mirroring the slice + actions GraspController touches.
 * Dependency-free (no zustand) so this runs in the THREE/node_modules-free
 * `test:context` lane. `contextSetGrasp` replaces the slice wholesale, matching
 * the real store's discriminated-union contract.
 */
function fakeStore() {
  const state = {
    context: { grasp: null, inspectorTab: 'matrix' },
    nPanelVisible: false,
    actions: {
      registerCallback() {},
      contextSetGrasp(grasp) { state.context.grasp = grasp },
      contextSetTab(tab)     { state.context.inspectorTab = tab },
      // ADR-106 D3 — the grasp panel's host is the N panel, beside the robot it
      // is about. The entry surfaces that panel instead of selecting a floor tab.
      setNPanelVisible(v)    { state.nPanelVisible = v },
      // ADR-090 — the derived robot roster the panel reads (sole writer: the
      // controller under test, via refreshRobots()).
      contextSetRobots(robots) { state.context.robots = robots },
      // ADR-117 / ADR-119 — the derived target roster, now carrying each target's
      // resolved grasp-location declaration (same sole writer).
      contextSetGraspTargets(t) { state.context.graspTargets = t },
      // ADR-157 D6 — the all-phase analysis, its own slot (same sole writer).
      contextSetGraspAnalysis(a) { state.context.graspAnalysis = a },
      // ADR-158 R2 — the replay's display state (same sole writer).
      contextSetGraspReplay(r) { state.context.graspReplay = r },
      // ADR-197 D10 — the arm check whose pose the arm shows (same sole writer).
      contextSetArmCheck(c) { state.context.armCheck = c },
      // ADR-164 D2 — the derived grasp relations (same sole writer).
      contextSetGraspRelations(r) { state.context.graspRelations = r },
      // ADR-164 D3 — the derived camera roster (same sole writer).
      contextSetCameras(c) { state.context.cameras = c },
    },
  }
  return { getState: () => state, _state: state }
}

/** Contract-v4 diagnostics fixture: candidates present, nothing reach-rejected. */
const DIAG_OK = {
  candidatesGenerated: 4,
  rejectedByReach: 0,
  rejectedByVisibility: 0,
  rejectedByIk: 1,
  rejectedByInterference: 1,
  rejectedByGrasp: 0,
  feasible: 2,
  returned: 2,
  reachNearestMiss: null,
  occlusionNearestMiss: null,
  openingNearestMiss: null,
}

const okBff = {
  async compileLayout() { return { objects: [{}, {}, {}] } },
  async graspSearch() {
    return {
      candidates: [
        { rank: 1, score: { totalScore: 0.9, withinReach: true, ikSolvable: true, interferenceFree: true, objectiveScores: { reach: 0.8, clearance: 0.6 } } },
        { rank: 2, score: { totalScore: 0.7, withinReach: true, ikSolvable: false, interferenceFree: true } },
      ],
      diagnostics: DIAG_OK,
    }
  },
}

/**
 * Fake scene + world-pose service mirroring the robot_base / tcp resolution
 * GraspController now performs (ADR-084 §2, TF tree revised). robot_base is the
 * world-parented root; tcp is its CHILD (parentId f_base). worldPoseOf returns
 * the composed WORLD pose (as SceneService does), so the resolved `robot`
 * payload is deterministic in this THREE-free lane. tcpOrientation is the tcp's
 * world quaternion — here identity, matching the default base + local-identity.
 */
// Positions here are mm (world-units, ADR-136) — GraspController converts to
// meters before they reach the wire, so the expected `base:[-2,2,0]` assertions
// below stay in meters unchanged.
const ROBOT_POSES = {
  robot_base: { position: { x: -2000, y: 2000, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } },
  tcp:        { position: { x: -2000, y: 2000, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } },
}
/**
 * A tcp as ADR-151 stores it: the tool mount (`tool0 → tcp`, mm), declared as
 * measured from the flange. Fresh objects per call so a test can bend one.
 */
function mountFields(mount = DEFAULT_TOOL_MOUNT) {
  return {
    mountedOn:   'flange',
    translation: { ...mount.translation },
    rotation:    { ...mount.rotation },
  }
}
/** The shipped default hands (mm) — declared on the tcp, the source (ADR-152 D3). */
const JAW_HAND = DEFAULT_HAND_BY_KIND.parallelJaw
const CUP_HAND = DEFAULT_HAND_BY_KIND.suction

function fakeRobotScene(hand = undefined) {
  const objects = new Map([
    ['f_base', { id: 'f_base', name: 'robot_base', parentId: null, robotModel: 'ur5e' }],
    ['f_tcp',  { id: 'f_tcp',  name: 'tcp',        parentId: 'f_base', ...mountFields(), ...(hand ? { hand } : {}) }],
  ])
  const poseById = { f_base: ROBOT_POSES.robot_base, f_tcp: ROBOT_POSES.tcp }
  return {
    scene:   { objects },
    service: { worldPoseOf: (id) => poseById[id] ?? null },
  }
}

/**
 * @param {object} opts
 * @param {object|null} [opts.sceneDsl]  live-scene Layout DSL (ADR-132 D1). When
 *   given, the fake SceneService exposes `decompileToLayoutDsl` and the controller
 *   resolves geometry from it — the real production shape. When omitted, the fake
 *   has no decompiler at all, which is the DECLARED `SOURCE.DOCUMENT` outcome
 *   (`resolveSearchLayout`), not a silent degrade: the older tests below keep
 *   asserting the document path on purpose.
 */
function makeCtrl({ bff = null, layoutDsl = LAYOUT, loaded = true, isNegotiation = true, connectSets = undefined, robotScene = true, sceneDsl = null, sceneWarnings = [], sceneRefOf = null, robotHand = undefined } = {}) {
  const robot = robotScene ? fakeRobotScene(robotHand) : { scene: undefined, service: {} }
  return {
    _uiView: {
      toasts: [],
      showToast(msg, opt) { this.toasts.push({ msg, opt }) },
    },
    _scene: robot.scene,
    _service: {
      bff,
      ...robot.service,
      ...(sceneDsl ? { decompileToLayoutDsl: () => ({ dsl: sceneDsl, warnings: sceneWarnings, refOf: sceneRefOf ?? new Map() }) } : {}),
      async connectBff() { if (connectSets !== undefined) this.bff = connectSets },
    },
    _ctxService: {
      loaded,
      getCompiled: () => (layoutDsl ? { layoutDsl } : null),
    },
    _ctxCtrl: {
      isNegotiation,
      enterNegotiation() { this.isNegotiation = true },
    },
  }
}

/**
 * The injected per-model arms (ADR-179 D4) with `kinematics` on the UR5e row —
 * the shape `robotSkeleton.js` `ROBOT_ARMS` has, minus the URDF-derived parts
 * these tests do not read.
 */
const UR5E_DH_DECLARATION = { kind: 'universalRobots', dh: { d1: 0.1625, a2: -0.425, a3: -0.3922, d4: 0.1333, d5: 0.0997, d6: 0.0996 } }

function armsWith(kinematics) {
  return { ur5e: { id: 'ur5e', label: 'UR5e (6-axis)', kinematics, reach: null } }
}

/** Build a controller + fresh fake store; returns both. */
function setup(opts = {}, deps = {}) {
  const store = fakeStore()
  const ctrl  = makeCtrl(opts)
  const gc    = new GraspController(ctrl, store, deps)
  return { gc, ctrl, store, grasp: () => store.getState().context.grasp }
}

/** A camera 1.2 m up, looking straight down (optical +Z = world −Z: half turn about X). */
const LOOK_DOWN_AT_1200 = { position: { x: 0, y: 0, z: 1200 }, quaternion: { x: 1, y: 0, z: 0, w: 0 } }

/** Put a vision camera (a frame carrying `camera` — ADR-164 D3) into the fake scene. */
function addCamera(gc, id, camera, pose) {
  const ctrl = gc._ctrl
  // World-parented: the stored translation / rotation ARE the world pose.
  ctrl._scene.objects.set(id, { id, name: id, parentId: null, camera,
    translation: { ...pose.position }, rotation: { ...pose.quaternion } })
  const prev = ctrl._service.worldPoseOf
  ctrl._service.worldPoseOf = (fid) => (fid === id ? pose : prev(fid))
  gc.refreshCameras()
}

/** A BFF that records the request it was handed (the wiring assertions read it). */
function recordingBff() {
  const rec = { sent: null }
  rec.bff = {
    async compileLayout() { return { objects: [] } },
    async graspSearch(req) { rec.sent = req; return { candidates: [], diagnostics: DIAG_OK } },
  }
  return rec
}

/** LAYOUT with a grasp-location declaration on the one graspable Solid. */
function layoutWithFeature(graspFeature) {
  return {
    ...LAYOUT,
    entities: LAYOUT.entities.map(e => (e.ref === 'widget' ? { ...e, graspFeature } : e)),
  }
}

// ── openGrasp ────────────────────────────────────────────────────────────────

test('openGrasp seeds idle + surfaces the N panel when a layout is renderable', () => {
  const { gc, store, grasp } = setup({})
  gc.openGrasp()
  assert.equal(grasp().status, 'idle')
  // The meta carries WHERE each half came from (ADR-132 D3). This fake service has
  // no decompiler, so the document is both halves — a named outcome, and the fact
  // that it is named here is the point: a silent fallback would read identically.
  assert.deepEqual(grasp().layout, {
    version: 'layout/1.0', entities: 2,
    geometrySource: 'document', declarationSource: 'document', unconvertible: 0,
  })
  // The seeded slice IS the panel's availability; the entry only has to make its
  // host visible (ADR-106 D3). No floor tab is selected — the floor is not the host.
  assert.equal(store.getState().nPanelVisible, true)
  assert.equal(store.getState().context.inspectorTab, 'matrix')
})

test('openGrasp guides (no seed, no panel) when there is no renderable layout', () => {
  const { gc, ctrl, store, grasp } = setup({ layoutDsl: null })
  gc.openGrasp()
  assert.equal(grasp(), null)
  assert.equal(store.getState().nPanelVisible, false)
  assert.equal(ctrl._uiView.toasts.length, 1)
})

test('openGrasp does NOT open the floor when a doc is loaded (ADR-106 D3)', () => {
  // Before ADR-106 this test asserted the opposite — the grasp panel was a tab
  // of the negotiation overlay, so reaching it required entering a negotiation.
  // "Can this robot pick this up" has ONE owner; it never needed the room built
  // for questions with several.
  const { gc, ctrl, grasp } = setup({ isNegotiation: false, loaded: true })
  gc.openGrasp()
  assert.equal(ctrl._ctxCtrl.isNegotiation, false)
  assert.equal(grasp().status, 'idle')
})

test('openGrasp with NO document searches the live scene, and loads nothing (ADR-132 D1/D4)', () => {
  // The reported defect: a user modelled a robot and an object with no Context
  // started, pressed grasp search, and the app loaded `cell_robotics` over the
  // top of it — their scene gone, the starter's 「TCP 教示点 pick / place」 in its
  // place. The entrance now reads the scene it was asked about.
  const { gc, ctrl, store, grasp } = setup({ isNegotiation: false, loaded: false, layoutDsl: null, sceneDsl: LAYOUT })
  // A quick-start the entrance could reach for, if it still reached: calling it
  // fails the test. This is the assertion the old version of this file could not
  // make, because the behaviour it asserted WAS the call.
  let loadAttempts = 0
  ctrl._ctxCtrl.quickStartExample = async () => { loadAttempts += 1; return true }

  gc.openGrasp()

  assert.equal(loadAttempts, 0, 'the entrance must not load a document nobody asked for')
  assert.equal(grasp().status, 'idle')
  assert.equal(grasp().layout.geometrySource, 'scene')
  assert.equal(grasp().layout.declarationSource, 'none', 'no document ⇒ "nobody declared", a state (原則 #31)')
  assert.equal(store.getState().nPanelVisible, true)
})

test('openGrasp guides (no load) when the SCENE is empty, not merely undocumented', () => {
  const { gc, ctrl, store, grasp } = setup({ isNegotiation: false, loaded: false, layoutDsl: null })
  let loadAttempts = 0
  ctrl._ctxCtrl.quickStartExample = async () => { loadAttempts += 1; return true }
  gc.openGrasp()
  assert.equal(loadAttempts, 0)
  assert.equal(grasp(), null)
  assert.equal(ctrl._uiView.toasts.at(-1).opt.type, 'warn')
  assert.equal(store.getState().nPanelVisible, false)
})

test('live geometry wins over the document, and the document keeps its declaration (ADR-132 D2)', () => {
  // Same ref in both sources: the scene says where the body IS (it was moved),
  // the document says where to GRASP it. Losing either half is a shipped defect —
  // stale samples (ADR-129) or an ignored declaration (ADR-119 D3).
  const moved = {
    version: 'layout/1.0',
    entities: [{ ref: 'widget', type: 'Solid', name: 'Widget',
      position: { x: 900, y: 0, z: 400 }, dimensions: { x: 60, y: 60, z: 40 } }],
  }
  const declared = layoutWithFeature({ kind: 'faces', faces: [{ face: '+x' }, { face: '-x' }] })
  const { gc, store } = setup({ loaded: true, layoutDsl: declared, sceneDsl: moved })
  gc.openGrasp()
  const targets = store.getState().context.graspTargets
  assert.equal(targets.list.length, 1)
  // A legacy face list is read and migrated (ADR-152 D1) — still the document's.
  assert.equal(targets.feature.state, 'declared-specs', 'the document’s declaration survived the join')

  const target = gc._selectedTarget()
  assert.equal(target.position.x, 900, 'geometry came from the live scene, not the stale document')
})

// ── runGraspSearch: happy path ─────────────────────────────────────────────────

test('runGraspSearch lands in results with the candidates (and selectedRank null)', async () => {
  const { gc, grasp } = setup({ bff: okBff })
  await gc.runGraspSearch({ weights: { reach: 0.6, clearance: 0.4 }, topN: 5 })
  const g = grasp()
  assert.equal(g.status, 'results')
  assert.equal(g.candidates.length, 2)
  assert.equal(g.selectedRank, null)
  assert.equal(g.compiledObjects, 3)
  assert.deepEqual(g.request.layoutVersion, 'layout/1.0')
  assert.deepEqual(g.request.graspSearch.objectiveWeights, { reach: 0.6, clearance: 0.4 })
  assert.equal(g.request.graspSearch.topN, 5)
  // ADR-129 D2: 据付姿勢もワイヤに載る (ベースフレームは常に向きを持つので、
  // 送ることは発明ではない — 同じ事実を worldPoseOf が TCP について既に解いている)。
  assert.deepEqual(g.request.graspSearch.robot,
    { base: [-2, 2, 0], baseOrientation: [0, 0, 0, 1], tcpOrientation: [0, 0, 0, 1], toolLength: TOOL_LENGTH_M })
  // ADR-117 — the object being grasped rides the request. This assertion is the
  // regression itself: without `target.surfaceSamples`, core/ generates zero
  // candidates and every run returns a well-formed, permanently empty answer.
  assert.equal(g.request.graspSearch.target.surfaceSamples.length, 9)
  for (const s of g.request.graspSearch.target.surfaceSamples) {
    assert.deepEqual(s.normal, [0, 0, 1])
    assert.equal(s.point[2], 0.42, 'top face of the 40-tall widget centred at z=400, mm scene → m wire')
  }
  // The only Solid in the fixture is the target, so nothing is left to obstruct
  // it — a DECLARED empty list, not an omitted key.
  assert.deepEqual(g.request.graspSearch.obstacles, [])
})

test('掴む対象が宣言されていない layout では no-target で止まる (ADR-117)', async () => {
  // 対象 0 個。以前はここで request がそのまま出て、core/ が候補 0 件の
  // 「正しい形の答え」を返していた — 検査は緑、探索は死んでいる (ADR-116 と同型)。
  const noSolids = { version: 'layout/1.0', entities: [
    { ref: 'p', type: 'AnnotatedPoint', name: 'point', position: { x: 0, y: 0, z: 0 } },
  ] }
  const { gc, grasp } = setup({ bff: okBff, layoutDsl: noSolids })
  await gc.runGraspSearch({})
  const g = grasp()
  assert.equal(g.status, 'no-target')
  assert.equal(g.targetCount, 0)
  assert.match(g.reason, /no solid in the scene has graspable geometry/i)
})

test('掴める対象が N 個あって未選択なら no-target — 先頭へ既定で倒さない (ADR-117)', async () => {
  const twoSolids = { version: 'layout/1.0', entities: [
    { ref: 'pedestal', type: 'Solid', name: '台座',
      position: { x: 0, y: 0, z: 200 }, dimensions: { x: 220, y: 220, z: 400 } },
    { ref: 'widget', type: 'Solid', name: 'Widget',
      position: { x: 600, y: 0, z: 400 }, dimensions: { x: 60, y: 60, z: 40 } },
  ] }
  const { gc, grasp } = setup({ bff: okBff, layoutDsl: twoSolids })
  await gc.runGraspSearch({})
  assert.equal(grasp().status, 'no-target')
  assert.equal(grasp().targetCount, 2)

  // 明示的に選べば通り、選んだものが対象として載る。
  gc.selectGraspTarget('widget')
  await gc.runGraspSearch({})
  const g = grasp()
  assert.equal(g.status, 'results')
  // Scene dims/positions are mm; the wire's target/obstacles are meters (ADR-136).
  assert.equal(g.request.graspSearch.target.surfaceSamples[0].point[2], 0.42)
  // 選ばなかったほうの実体は障害物として宣言される (自分自身は除外される)。
  assert.equal(g.request.graspSearch.obstacles.length, 1)
  assert.deepEqual(g.request.graspSearch.obstacles[0].center, [0, 0, 0.2])
  // The obstacle keeps its SHAPE on the wire (ADR-133 D5). Until ADR-152 this
  // mapping read every box as a sphere and sent `radius: NaN` (→ JSON null), so
  // core/ never saw a single declared shape — and the hand's interference check
  // (ADR-152 D5) would have had nothing to hit. Values, not presence: a NaN
  // passes `'halfExtents' in o`.
  const [obs] = g.request.graspSearch.obstacles
  assert.equal(obs.kind, 'box')
  assert.ok(!('radius' in obs), 'a box is not a sphere')
  assert.ok(obs.halfExtents.every(Number.isFinite) && obs.halfExtents.every(v => v > 0), JSON.stringify(obs))
})

// ── runGraspSearch: contract-v3 diagnostics (rejection funnel) ─────────────────

test('results carries the wire diagnostics verbatim; first run has no prevDiagnostics', async () => {
  const { gc, grasp } = setup({ bff: okBff })
  await gc.runGraspSearch({})
  const g = grasp()
  assert.equal(g.status, 'results')
  assert.deepEqual(g.diagnostics, DIAG_OK)      // pass-through wire fact, no reshaping
  assert.equal(g.prevDiagnostics, null)
})

test('a second run carries the previous run diagnostics for the delta view', async () => {
  const first  = { ...DIAG_OK }
  const second = { ...DIAG_OK, rejectedByIk: 0, feasible: 3, returned: 3 }
  let call = 0
  const bff = {
    async compileLayout() { return { objects: [{}] } },
    async graspSearch() { call += 1; return { candidates: [], diagnostics: call === 1 ? first : second } },
  }
  const { gc, grasp } = setup({ bff })
  await gc.runGraspSearch({})
  await gc.runGraspSearch({})
  const g = grasp()
  assert.deepEqual(g.diagnostics, second)
  assert.deepEqual(g.prevDiagnostics, first)    // explicit derived carry-over
})

test('zero-candidate response lands in results with the funnel explaining why', async () => {
  const diag = {
    candidatesGenerated: 8, rejectedByReach: 8, rejectedByVisibility: 0, rejectedByIk: 0,
    rejectedByInterference: 0, rejectedByGrasp: 0,
    feasible: 0, returned: 0, reachNearestMiss: 0.12,
    occlusionNearestMiss: null, openingNearestMiss: null,
  }
  const bff = {
    async compileLayout() { return { objects: [{}] } },
    async graspSearch() { return { candidates: [], diagnostics: diag } },
  }
  const { gc, grasp } = setup({ bff })
  await gc.runGraspSearch({})
  const g = grasp()
  assert.equal(g.status, 'results')             // an empty ranking is a legal result
  assert.equal(g.candidates.length, 0)
  assert.deepEqual(g.diagnostics, diag)
  assert.equal(g.diagnostics.reachNearestMiss, 0.12)
})

test('a pre-v3 response without diagnostics degrades to diagnostics:null', async () => {
  const bff = {
    async compileLayout() { return { objects: [{}] } },
    async graspSearch() { return { candidates: [{ rank: 1, score: { totalScore: 0.5, withinReach: true, ikSolvable: true, interferenceFree: true } }] } },
  }
  const { gc, grasp } = setup({ bff })
  await gc.runGraspSearch({})
  const g = grasp()
  assert.equal(g.status, 'results')
  assert.equal(g.diagnostics, null)
  assert.equal(g.prevDiagnostics, null)
})

test('an error run does not leak diagnostics into the error state', async () => {
  // First run succeeds (results + diagnostics), second run fails at solve —
  // the error state must not carry stale funnel facts (illegal-state guard).
  let call = 0
  const bff = {
    async compileLayout() { return { objects: [{}] } },
    async graspSearch() {
      call += 1
      if (call === 1) return { candidates: [], diagnostics: DIAG_OK }
      throw Object.assign(new Error('boom'), { status: 502 })
    },
  }
  const { gc, grasp } = setup({ bff })
  await gc.runGraspSearch({})
  await gc.runGraspSearch({})
  const g = grasp()
  assert.equal(g.status, 'error')
  assert.equal(g.diagnostics, undefined)
  assert.equal(g.prevDiagnostics, undefined)
})

// ── runGraspSearch: error branches (legal error states only) ───────────────────

test('compile failure → error{stage:compile} with httpStatus + details', async () => {
  const err = Object.assign(new Error('bad DSL'), { status: 400, details: ['entities required'] })
  const bff = { async compileLayout() { throw err }, async graspSearch() { return { candidates: [] } } }
  const { gc, grasp } = setup({ bff })
  await gc.runGraspSearch({})
  const g = grasp()
  assert.equal(g.status, 'error')
  assert.equal(g.stage, 'compile')
  assert.equal(g.httpStatus, 400)
  assert.deepEqual(g.details, ['entities required'])
  assert.equal(g.candidates, undefined)   // illegal-state guard: error carries no candidates
})

test('solve failure → error{stage:solve} with upstream status', async () => {
  const err = Object.assign(new Error('upstream drift'), { status: 502, details: ['contractVersion mismatch'] })
  const bff = { async compileLayout() { return { objects: [] } }, async graspSearch() { throw err } }
  const { gc, grasp } = setup({ bff })
  await gc.runGraspSearch({})
  const g = grasp()
  assert.equal(g.status, 'error')
  assert.equal(g.stage, 'solve')
  assert.equal(g.httpStatus, 502)
})

test('BffUnavailableError on any step → error{stage:bff}', async () => {
  const bff = { async compileLayout() { throw new BffUnavailableError(new Error('ECONNREFUSED')) }, async graspSearch() { return { candidates: [] } } }
  const { gc, grasp } = setup({ bff })
  await gc.runGraspSearch({})
  const g = grasp()
  assert.equal(g.status, 'error')
  assert.equal(g.stage, 'bff')
})

test('no BFF (and connectBff cannot reach one) → error{stage:bff}', async () => {
  const { gc, grasp } = setup({ bff: null, connectSets: null })
  await gc.runGraspSearch({})
  assert.equal(grasp().status, 'error')
  assert.equal(grasp().stage, 'bff')
})

test('空のシーン + 開いている要件ファイル → 探索しない。文書の物を相手にしない (ADR-189)', async () => {
  const empty = { version: 'layout/1.0', entities: [] }
  const rec = recordingBff()
  const { gc, ctrl, store, grasp } = setup({ bff: rec.bff, sceneDsl: empty, layoutDsl: LAYOUT })

  gc.openGrasp()
  assert.equal(grasp(), null, '空のシーンで探索の状態を作らない')
  assert.equal(store.getState().nPanelVisible, false, '空のシーンでパネルを開かない')
  assert.match(ctrl._uiView.toasts.at(-1).msg, /the scene is empty/)

  await gc.runGraspSearch({})
  assert.equal(grasp().status, 'no-layout')
  assert.equal(rec.sent, null, '文書の物でリクエストを組まない')
})

test('シーンが空になると、画面の探索の結果は終わる — 空のシーンを解析しない (ADR-189 D6)', () => {
  const { gc, ctrl, store, grasp } = setup({ sceneDsl: LAYOUT })
  store.getState().actions.contextSetGrasp({ status: 'results', layout: { version: 'layout/1.0', entities: 2 }, request: { graspSearch: {} }, candidates: [] })
  gc.refreshGraspTargets()
  assert.equal(grasp().status, 'results', '物が在る間は結果を残す (対照)')

  ctrl._service.decompileToLayoutDsl = () => ({ dsl: { version: 'layout/1.0', entities: [] }, warnings: [], refOf: new Map() })
  gc.refreshGraspTargets()
  assert.equal(grasp().status, 'no-layout', '消えた物についての結果を画面に残さない')
  assert.equal(analysisAvailability({ stubLane: false, bffConnected: true, grasp: grasp(), analysisState: null }).enabled, false,
    '解析は結果の request を再検査する — 結果が終われば解析も出さない')
})

test('文書の幾何 (シーンが無い lane) では、探索の結果を終わらせない', () => {
  const { gc, store, grasp } = setup({})
  store.getState().actions.contextSetGrasp({ status: 'results', layout: { version: 'layout/1.0', entities: 2 }, request: { graspSearch: {} }, candidates: [] })
  gc.refreshGraspTargets()
  assert.equal(grasp().status, 'results')
})

test('読めない物だけのシーン → 「空」とは言わず、読めない物があると言う', () => {
  const { gc, ctrl } = setup({
    sceneDsl: { version: 'layout/1.0', entities: [] },
    sceneWarnings: [{ id: 'm1', type: 'ImportedMesh', reason: 'not expressible' }],
  })
  gc.openGrasp()
  const msg = ctrl._uiView.toasts.at(-1).msg
  assert.doesNotMatch(msg, /empty/)
  assert.match(msg, /cannot read the object on the screen/)
})

test('no renderable layout → no-layout state, never compiling', async () => {
  const { gc, grasp } = setup({ bff: okBff, layoutDsl: null })
  await gc.runGraspSearch({})
  assert.equal(grasp().status, 'no-layout')
})

test('Run is a no-op while compiling/solving (no overlapping requests)', async () => {
  const { gc, store, grasp } = setup({ bff: okBff })
  store.getState().actions.contextSetGrasp({ status: 'solving', layout: { version: 'x', entities: 1 }, request: {} })
  await gc.runGraspSearch({})
  assert.equal(grasp().status, 'solving')   // untouched
})

// ── selectCandidate (the deferred-ghost hook seat) ─────────────────────────────

test('selectCandidate sets selectedRank only in results', () => {
  const { gc, store, grasp } = setup({ bff: okBff })
  // not in results yet → no-op
  gc.selectCandidate(2)
  assert.equal(grasp(), null)

  store.getState().actions.contextSetGrasp({
    status: 'results', layout: { version: 'x', entities: 1 }, request: {}, candidates: [{ rank: 1 }, { rank: 2 }], selectedRank: null,
  })
  gc.selectCandidate(2)
  assert.equal(grasp().selectedRank, 2)
  assert.equal(grasp().status, 'results')
})

// ── Stage-1 spatial ghost wiring (ADR-059) ─────────────────────────────────────

/** THREE-free fake GraspGhostView recording the controller's calls. */
function fakeGhost() {
  return {
    calls: [],
    showCandidate(spec) { this.calls.push(['show', spec]) },
    setTargetGeometry(g) { this.calls.push(['target', g]) },
    setWorldCap(cap)     { this.calls.push(['cap', cap]) },
    clear()              { this.calls.push(['clear']) },
    setHandOnArm(onArm)  { this.calls.push(['handOnArm', onArm]) },
    showReplayFrame(f)   { this.calls.push(['replay', f]) },
    tick(...args)        { this.calls.push(['tick', args]) },
    dispose()            { this.calls.push(['dispose']) },
  }
}

const EE_POSE = { kind: 'endEffector', frame: { position: [1, 2, 3], orientation: [0, 0, 0, 1] } }
const JS_POSE = { kind: 'jointSpace', chainRef: 'arm', joints: [0, 0, 0] }

/** Results-state setup with a ghost factory; returns the ghost instance list. */
function ghostSetup(candidates) {
  const store = fakeStore()
  const ctrl  = makeCtrl({})
  const ghosts = []
  const gc = new GraspController(ctrl, store, {
    createGhostView: () => { const g = fakeGhost(); ghosts.push(g); return g },
  })
  store.getState().actions.contextSetGrasp({
    status: 'results', layout: { version: 'x', entities: 1 }, request: {}, candidates, selectedRank: null,
  })
  return { gc, store, ghosts, grasp: () => store.getState().context.grasp }
}

test('selecting a gated endEffector candidate shows a select-mode ghost with the typed frame, converted to the mm scene (ADR-136)', () => {
  const { gc, ghosts } = ghostSetup([{ rank: 1, pose: EE_POSE, score: { totalScore: 0.9 } }])
  gc.selectCandidate(1)
  assert.equal(ghosts.length, 1)
  const show = ghosts[0].calls.find(c => c[0] === 'show')
  assert.ok(show)
  assert.equal(show[1].mode, 'select')
  assert.equal(show[1].rank, 1)
  // EE_POSE.frame.position is [1,2,3] meters, straight off the wire; the ghost
  // is placed in the mm-scale scene, so it arrives ×1000.
  assert.deepEqual(show[1].frame, { position: [1000, 2000, 3000], orientation: [0, 0, 0, 1] })
})

test('selecting a jointSpace candidate never constructs a ghost (capability gate — no heuristics)', () => {
  const { gc, ghosts, grasp } = ghostSetup([{ rank: 1, pose: JS_POSE, score: { totalScore: 0.5 } }])
  gc.selectCandidate(1)
  assert.equal(grasp().selectedRank, 1)   // selection itself still works
  assert.equal(ghosts.length, 0)          // but no ghost is fabricated
})

test('hover previews (mode hover), leaving reverts to the selected candidate (mode select)', () => {
  const { gc, ghosts } = ghostSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9 } },
    { rank: 2, pose: { ...EE_POSE, frame: { position: [4, 5, 6], orientation: [0, 0, 0, 1] } }, score: { totalScore: 0.4 } },
  ])
  gc.selectCandidate(1)
  gc.hoverCandidate(2)
  gc.hoverCandidate(null)
  const shows = ghosts[0].calls.filter(c => c[0] === 'show').map(c => [c[1].mode, c[1].rank])
  assert.deepEqual(shows, [['select', 1], ['hover', 2], ['select', 1]])
})

test('a new run and disposeGhost clean up the ghost (PHILOSOPHY #9)', async () => {
  const { gc, ghosts } = ghostSetup([{ rank: 1, pose: EE_POSE, score: { totalScore: 0.9 } }])
  gc.selectCandidate(1)
  assert.equal(ghosts.length, 1)
  await gc.runGraspSearch({})           // new run clears the stale ghost first
  assert.ok(ghosts[0].calls.some(c => c[0] === 'clear'))
  gc.disposeGhost()
  assert.ok(ghosts[0].calls.some(c => c[0] === 'dispose'))
})

// ── Domain declarations: camera / gripper ride the request (ADR-081 Dec. 5) ────

test('the camera is DERIVED from the camera entity, and the gripper from the tcp hand — params are not sources (ADR-164 D3 / ADR-152 D3)', async () => {
  let sent = null
  const bff = {
    async compileLayout() { return { objects: [] } },
    async graspSearch(req) { sent = req; return { candidates: [], diagnostics: DIAG_OK } },
  }
  const { gc } = setup({ bff, robotHand: JAW_HAND })
  addCamera(gc, 'f_cam', { fovHalfAngle: 0.6 }, LOOK_DOWN_AT_1200)
  // Neither a `camera` nor a `gripper` param is a source any more.
  await gc.runGraspSearch({ weights: { reach: 1 }, topN: 3, camera: { position: [9, 9, 9] }, gripper: { kind: 'suction', cupDiameter: 9 } })
  // A pre-ADR-171 one-number camera rides as the SQUARE that is drawn — never the cone.
  assert.deepEqual(sent.graspSearch.camera, { position: [0, 0, 1.2], viewAxis: [0, 0, -1], fovHalfAngles: { horizontal: 0.6, vertical: 0.6 }, imageUp: [0, 1, 0] })
  assert.deepEqual(sent.graspSearch.gripper, wireGripperFromHand(JAW_HAND))
  assert.equal(sent.graspSearch.gripper.fingers.length + sent.graspSearch.gripper.body.length, TOOL_LENGTH_M)
  assert.deepEqual(sent.graspSearch.robot,
    { base: [-2, 2, 0], baseOrientation: [0, 0, 0, 1], tcpOrientation: [0, 0, 0, 1], toolLength: TOOL_LENGTH_M })
})

// ── The declarations actually REACH the request (ADR-116's lesson) ───────────
//
// Each of the three below was, before this change, a value that existed and was
// never sent: a correct thing nobody read. That failure mode is invisible from
// the producing side — the URDF is right, the panel field is right, the solver is
// right — so the assertion has to be made at the WIRE, on the request the BFF
// was actually handed.

test('URDF 由来の運動学宣言が request に載る — ADR-127 の解析解が初めて画面に届く経路', async () => {
  const kinematics = { kind: 'universalRobots', dh: { d1: 0.1625, a2: -0.425, a3: -0.3922, d4: 0.1333, d5: 0.0997, d6: 0.0996 } }
  const rec = recordingBff()
  const { gc } = setup({ bff: rec.bff }, { robotArms: armsWith(kinematics) })
  await gc.runGraspSearch({})
  assert.deepEqual(rec.sent.graspSearch.robot.kinematics, kinematics)
  // ...and it rides ON the robot it describes, not beside it: the base pose and
  // the structure are two facts about one arm.
  assert.deepEqual(rec.sent.graspSearch.robot.base, [-2, 2, 0])
})

test('運動学の宣言が無ければ鍵ごと落とす — 素朴コーン判定のまま (ADR-127 D3)', async () => {
  const rec = recordingBff()
  const { gc } = setup({ bff: rec.bff })       // no robotKinematics injected
  await gc.runGraspSearch({})
  assert.equal('kinematics' in rec.sent.graspSearch.robot, false)
})

test('宣言されたリーチ範囲が plan{} で載り、未宣言なら鍵ごと落ちる (ADR-120 / 原則 #31)', async () => {
  const rec  = recordingBff()
  const plan = { reachMin: 0.2, reachMax: 0.85, wristConeHalfAngle: 1.05 }
  const { gc } = setup({ bff: rec.bff })
  await gc.runGraspSearch({ plan })
  assert.deepEqual(rec.sent.graspSearch.plan, plan)

  const rec2 = recordingBff()
  const { gc: gc2 } = setup({ bff: rec2.bff })
  await gc2.runGraspSearch({})
  // Omitted, NOT zeroed: a declared-zero envelope and an undeclared one must not
  // produce the same request, or `reach_margin` cannot tell "no margin" from
  // "never measured".
  assert.equal('plan' in rec2.sent.graspSearch, false)
})

// ── Where to grasp: the declaration reaches the wire, and wins (ADR-119 D2/D3) ─

test('宣言された仕様だけが request に載る — 導出面と混ざらない (D3 / ADR-152 D4)', async () => {
  const rec = recordingBff()
  const { gc } = setup({
    bff: rec.bff,
    robotHand: CUP_HAND,
    layoutDsl: layoutWithFeature({
      kind: 'specs',
      specs: [
        { name: 'under', hand: 'suction', approach: { from: '-z' } },
        { name: 'pinch', hand: 'parallelJaw', approach: { from: '+z' }, closing: 'x', depth: 20 },
      ],
    }),
  })
  await gc.runGraspSearch({})
  const target = rec.sent.graspSearch.target
  // Suction derives '+z'; with specs declared and no `fallback: derived`, the
  // derived samples are not sent at all — asserting only that the declared face
  // is present would pass under a merge.
  assert.equal(target.surfaceSamples, undefined)
  // Only the spec this hand can use rides, in order; the jaw spec is excluded.
  assert.deepEqual(target.graspSpecs.map(s => s.id), ['under'])
  for (const s of target.graspSpecs[0].samples) assert.equal(s.normal[2], -1)
  assert.deepEqual(target.strategy, { order: 'priority', fallback: 'none' })
  assert.ok(target.box && target.box.halfExtents.length === 3, 'the target box rides for the closing-axis width')
})

test('ジョーの仕様は閉じ軸を世界で、深さを m で送る (ADR-152 D4 — 単位変換は 1 箇所)', async () => {
  const rec = recordingBff()
  const { gc } = setup({
    bff: rec.bff,
    layoutDsl: layoutWithFeature({
      kind: 'specs',
      specs: [{ name: 'pinch', hand: 'parallelJaw', approach: { from: '+z' }, closing: 'y', depth: 20 }],
      strategy: { order: 'score', fallback: 'derived' },
    }),
    robotHand: JAW_HAND,
  })
  await gc.runGraspSearch({})
  const target = rec.sent.graspSearch.target
  const [spec] = target.graspSpecs
  assert.deepEqual(spec.closingAxis.map(v => Math.round(v * 1e9) / 1e9), [0, 1, 0])
  assert.equal(spec.depth, 0.02)
  // A declared fallback carries the derived samples too.
  assert.ok(target.surfaceSamples.length > 0)
})

test('宣言が無いときは導出のまま — 語彙を足しても既存の答えが動かない', async () => {
  const withNothing = recordingBff()
  const withAnywhere = recordingBff()
  const a = setup({ bff: withNothing.bff, robotHand: CUP_HAND })
  const b = setup({ bff: withAnywhere.bff, robotHand: CUP_HAND, layoutDsl: layoutWithFeature({ kind: 'anywhere' }) })
  await a.gc.runGraspSearch({})
  await b.gc.runGraspSearch({})
  // Same samples on the wire — which is exactly why the DISTINCTION between the
  // two states cannot be evidenced here and is evidenced in the pure layer
  // (graspFeature.test.js) instead. Named so the omission is deliberate.
  assert.deepEqual(
    withAnywhere.sent.graspSearch.target.surfaceSamples,
    withNothing.sent.graspSearch.target.surfaceSamples,
  )
})

test('平行ジョーに 1 面だけの宣言は BFF へ行く前に止まり、理由が出る (ADR-118 の再演を防ぐ)', async () => {
  let reached = 0
  const bff = {
    async compileLayout() { reached += 1; return { objects: [] } },
    async graspSearch()   { reached += 1; return { candidates: [], diagnostics: DIAG_OK } },
  }
  const { gc, ctrl, grasp } = setup({
    bff, robotHand: JAW_HAND, layoutDsl: layoutWithFeature({ kind: 'faces', faces: [{ face: '+x' }] }),
  })
  await gc.runGraspSearch({})
  assert.equal(reached, 0, '幅が測れない要求を投げてはならない')
  assert.equal(grasp().status, 'no-target')
  assert.match(grasp().reason, /closing axis/)
  assert.ok(ctrl._uiView.toasts.length > 0, '無言で止まるのが最悪の失敗 (原則 #11)')
})

test('読めない宣言は導出へ落ちず停止する — 「宣言したのに無視された」を作らない', async () => {
  let reached = 0
  const bff = {
    async compileLayout() { reached += 1; return { objects: [] } },
    async graspSearch()   { reached += 1; return { candidates: [], diagnostics: DIAG_OK } },
  }
  const { gc, grasp } = setup({ bff, layoutDsl: layoutWithFeature({ kind: 'somewhere' }) })
  await gc.runGraspSearch({})
  assert.equal(reached, 0)
  assert.equal(grasp().status, 'no-target')
})

test('setGraspFeature は文書編集の唯一の入口へ委譲し、投影を読み直す (§1.1)', async () => {
  const { gc, ctrl, store } = setup({})
  const calls = []
  ctrl._ctxCtrl.setGraspFeature = (ref, feature) => {
    calls.push({ ref, feature })
    // The document is the authority: emulate the recompile the real doc-edit does.
    ctrl._ctxService.getCompiled = () => ({ layoutDsl: layoutWithFeature(feature) })
    return Promise.resolve()
  }
  gc.openGrasp()
  await gc.setGraspFeature('widget', {
    kind: 'specs',
    specs: [{ name: 'side', hand: 'parallelJaw', approach: { from: '+y' }, closing: 'x' }],
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].ref, 'widget')
  // The projection reflects what the DOCUMENT now says — not what we sent.
  assert.equal(store.getState().context.graspTargets.feature.state, 'declared-specs')
  assert.deepEqual(
    store.getState().context.graspTargets.feature.specs.map(sp => [sp.name, sp.approach.from, sp.closing]),
    [['side', '+y', 'x']],
  )
})

test('宣言を消すと「宣言していない」へ戻る — anywhere ではない', async () => {
  const { gc, ctrl, store } = setup({ layoutDsl: layoutWithFeature({ kind: 'anywhere' }) })
  ctrl._ctxCtrl.setGraspFeature = (ref, feature) => {
    ctrl._ctxService.getCompiled = () => ({ layoutDsl: feature ? layoutWithFeature(feature) : LAYOUT })
    return Promise.resolve()
  }
  gc.openGrasp()
  assert.equal(store.getState().context.graspTargets.feature.state, 'declared-anywhere')
  await gc.setGraspFeature('widget', null)
  assert.equal(store.getState().context.graspTargets.feature.state, 'derived')
})

// ── 0 / 1 / N robots: the gate and the selection (ADR-090) ───────────────────

test('a robot-less scene lands in no-robot and never reaches the BFF (ADR-090 Dec. 4)', async () => {
  let calls = 0
  const bff = {
    async compileLayout() { calls += 1; return { objects: [] } },
    async graspSearch()    { calls += 1; return { candidates: [], diagnostics: DIAG_OK } },
  }
  const { gc, ctrl, grasp } = setup({ bff, robotScene: false })
  await gc.runGraspSearch({})
  // The old behaviour omitted `robot` and let core/ substitute an infinite-reach
  // ghost at the origin (§力学(3)) — plausible candidates, none executable.
  assert.equal(grasp().status, 'no-robot')
  assert.equal(calls, 0)                                   // nothing was solved
  assert.match(grasp().reason, /No robot in the scene/)
  assert.equal(ctrl._uiView.toasts.length, 1)              // the reason is surfaced (#11)
})

/** Two robots, each a base + tcp pair carrying declared roles (ADR-090). */
function fakeTwoRobotScene() {
  const objects = new Map([
    ['f_base', { id: 'f_base', name: 'robot_base',   parentId: null,    robotRole: 'base', robotModel: 'ur5e' }],
    ['f_tcp',  { id: 'f_tcp',  name: 'tcp',          parentId: 'f_base', robotRole: 'tcp', ...mountFields() }],
    ['g_base', { id: 'g_base', name: 'robot_base_2', parentId: null,    robotRole: 'base', robotModel: 'ur20' }],
    ['g_tcp',  { id: 'g_tcp',  name: 'tcp_2',        parentId: 'g_base', robotRole: 'tcp', ...mountFields() }],
  ])
  // mm (world-units, ADR-136) — see ROBOT_POSES above.
  const poseById = {
    f_base: { position: { x: -2000, y: 2000, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } },
    f_tcp:  { position: { x: -2000, y: 2000, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } },
    g_base: { position: { x: -2000, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } },
    g_tcp:  { position: { x: -2000, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 1, w: 0 } },
  }
  return { objects, worldPoseOf: (id) => poseById[id] ?? null }
}

/** Attach a two-robot scene to an existing fake ctrl, keeping bff / connectBff. */
function useTwoRobots(gc) {
  const two = fakeTwoRobotScene()
  gc._ctrl._scene = { objects: two.objects }
  gc._ctrl._service.worldPoseOf = two.worldPoseOf
  gc.refreshRobots()
}

test('N robots with no pick refuse to run — "which one" is never guessed', async () => {
  let calls = 0
  const bff = {
    async compileLayout() { calls += 1; return { objects: [] } },
    async graspSearch()    { calls += 1; return { candidates: [], diagnostics: DIAG_OK } },
  }
  const { gc, store, grasp } = setup({ bff })
  useTwoRobots(gc)
  assert.equal(store.getState().context.robots.cardinality, 'multi')
  assert.equal(store.getState().context.robots.selectedId, null)

  await gc.runGraspSearch({})
  assert.equal(grasp().status, 'no-robot')
  assert.equal(calls, 0)
  assert.match(grasp().reason, /2 robots/)
})

test('the picked robot is the one solved for — its own base / tcp ride the wire', async () => {
  let sent = null
  const bff = {
    async compileLayout() { return { objects: [] } },
    async graspSearch(req) { sent = req; return { candidates: [], diagnostics: DIAG_OK } },
  }
  const { gc, store } = setup({ bff })
  useTwoRobots(gc)
  gc.selectRobot('g_base')
  assert.equal(store.getState().context.robots.selectedId, 'g_base')

  await gc.runGraspSearch({})
  // The SECOND robot's geometry, and still the singular ADR-084 wire shape: no id,
  // no array — identity stayed on the front, so the contract never moved.
  assert.deepEqual(sent.graspSearch.robot,
    { base: [-2, 0, 0], baseOrientation: [0, 0, 0, 1], tcpOrientation: [0, 0, 1, 0], toolLength: TOOL_LENGTH_M })
  assert.ok(!('robots' in sent.graspSearch))
  assert.ok(!('robotId' in sent.graspSearch.robot))
})

test('a selection whose robot left the scene is dropped, not silently reused', async () => {
  const { gc, store, grasp } = setup({})
  useTwoRobots(gc)
  gc.selectRobot('g_base')
  // The second robot is deleted (its frames leave the scene).
  gc._ctrl._scene.objects.delete('g_base')
  gc._ctrl._scene.objects.delete('g_tcp')
  gc.refreshRobots()

  // One robot left → implicit selection resolves to it (no UI needed, 原則 #15).
  assert.equal(store.getState().context.robots.cardinality, 'single')
  assert.equal(store.getState().context.robots.selectedId, 'f_base')
  assert.equal(grasp(), null)                       // no run was attempted
})

test('refreshRobots publishes the roster as a labelled read-model', () => {
  const { gc, store } = setup({})
  gc.refreshRobots()
  const robots = store.getState().context.robots
  assert.equal(robots.cardinality, 'single')
  assert.deepEqual(robots.list, [{
    id: 'f_base', label: 'robot_base', hasTcp: true, tcpId: 'f_tcp',
    // WHICH ARM, per row (ADR-179 D4). No arms injected here, so no envelope.
    model: { state: 'declared', id: 'ur5e', label: 'UR5e (6-axis)', reach: null },
    // WHAT it moves, from where to where, per row (ADR-178 S2) — none declared,
    // and nothing but the robot's own frames in this scene to offer as an end.
    transfers: { list: [], endpoints: [] },
  }])
})

// ── ADR-178 S2: what a robot moves, from where to where ─────────────────────

function withPlaces(ctrl) {
  ctrl._scene.objects.set('conv', { id: 'conv', name: 'conveyor', parentId: null })
  ctrl._scene.objects.set('pal', { id: 'pal', name: 'pallet', parentId: null })
  ctrl._scene.objects.set('cam', { id: 'cam', name: 'wrist cam', parentId: 'f_tcp', camera: {} })
}

test('搬送の候補は置かれた物だけ — ロボットの座標系と、ロボットと一緒に動く物は出さない (ADR-178 S2)', () => {
  const { gc, ctrl, store } = setup({})
  withPlaces(ctrl)
  gc.refreshRobots()
  const row = store.getState().context.robots.list[0]
  assert.deepEqual(row.transfers.endpoints.map(e => e.id).sort(), ['conv', 'pal'])
})

test('scene-only robot: transfers are written through the scene writer as ONE undoable command (ADR-178 S2)', () => {
  const { gc, ctrl, store } = setup({})
  withPlaces(ctrl)
  const calls = []
  ctrl._service.setRobotTransfers = (id, list) => {
    calls.push([id, list])
    ctrl._scene.objects.get(id).transfers = list && list.length ? list.map(t => ({ ...t })) : null
    return true
  }
  ctrl._commandStack = { pushed: [], push(c) { this.pushed.push(c) } }
  assert.equal(gc.setRobotTransfers('f_base', [{ from: 'conv', to: 'pal', steps: [] }]), true)
  assert.equal(ctrl._commandStack.pushed.length, 1)
  const row = store.getState().context.robots.list[0]
  assert.deepEqual(row.transfers.list.map(t => [t.key, t.state, [...t.steps], t.fromLabel, t.toLabel]),
    [['conv→pal', 'ok', [], 'conveyor', 'pallet']])
  assert.equal('task' in row.transfers.list[0], false, 'ADR-181 S4: no task on the row')
  ctrl._commandStack.pushed[0].undo()
  assert.deepEqual(calls.at(-1), ['f_base', null])
})

test('a writer\'s refusal of an end is said, and nothing is recorded — the controller itself checks nothing (ADR-178 S2, PR #475 review)', () => {
  const { gc, ctrl } = setup({})
  withPlaces(ctrl)
  ctrl._commandStack = { pushed: [], push(c) { this.pushed.push(c) } }
  // The real writer refuses through the domain's one check (assertTransferEndpoints).
  ctrl._service.setRobotTransfers = (id, list) => {
    assertTransferEndpoints(list, { baseFrame: { id } }, ctrl._scene.objects.values())
    return true
  }
  assert.equal(gc.setRobotTransfers('f_base', [{ from: 'cam', to: 'pal' }]), false)
  assert.equal(ctrl._commandStack.pushed.length, 0)
  assert.match(ctrl._uiView.toasts.at(-1).msg, /Transfer not set — "wrist cam" cannot be an end — it moves with this robot/)
  const src = readFileSync(new URL('./GraspController.js', import.meta.url), 'utf8')
  const body = src.slice(src.indexOf('  setRobotTransfers(robotId, transfers) {'), src.indexOf('\n  }\n', src.indexOf('  setRobotTransfers(robotId, transfers) {')))
  assert.doesNotMatch(body, /transferEndpointRefusal/, 'the refusal lives in the domain, run by both writers — not here')
})

test('a deleted end keeps its transfer as a broken row that says which end (ADR-178 S2)', () => {
  const { gc, ctrl, store } = setup({})
  withPlaces(ctrl)
  ctrl._scene.objects.get('f_base').transfers = [{ from: 'conv', to: 'pal' }]
  ctrl._scene.objects.delete('pal')
  gc.refreshRobots()
  const [t] = store.getState().context.robots.list[0].transfers.list
  assert.equal(t.state, 'broken')
  assert.deepEqual(t.missing, ['to'])
  assert.equal(t.toLabel, 'pal')
})

test('a document-known robot declares its transfers on the document (ADR-178 S2)', () => {
  const { gc, ctrl } = setup({})
  withPlaces(ctrl)
  const seen = []
  ctrl._ctxCtrl.declareRobotTransfers = (id, list) => { seen.push([id, list]); return Promise.resolve() }
  ctrl._service.setRobotTransfers = () => { throw new Error('the scene writer must not run for a document-known robot') }
  assert.equal(gc.setRobotTransfers('f_base', [{ from: 'conv', to: 'pal' }]), true)
  assert.deepEqual(seen, [['f_base', [{ from: 'conv', to: 'pal' }]]])
})

// ── ADR-178 S3a: each transfer carries its throughput estimate, worded ──────

/** Place `conv` / `pal` at the given base-frame azimuths, 1 m out, and give the robot a UR20. */
function placeAround(ctrl, convDeg, palDeg) {
  const base = ctrl._service.worldPoseOf('f_base').position
  const at = (deg) => ({ x: base.x + Math.cos(deg * Math.PI / 180) * 1000, y: base.y + Math.sin(deg * Math.PI / 180) * 1000, z: 0 })
  const where = { conv: at(convDeg), pal: at(palDeg) }
  ctrl._service.entityWorldPosition = (id) => where[id] ?? null
  ctrl._scene.objects.get('f_base').robotModel = 'ur20'
  // ADR-181 S4: the nodes and the steps are declared as the measured rows were taken
  ctrl._scene.objects.get('conv').flowNode = { kind: 'conveyor', arrangement: 'arranged', moving: false }
  ctrl._scene.objects.get('pal').flowNode = { kind: 'pallet', arrangement: 'stacked', moving: false }
  ctrl._scene.objects.get('f_base').transfers = [{ from: 'conv', to: 'pal', steps: [] }]
}

test('a transfer row carries its estimate — and a re-read after a move gives the new one (ADR-178 S3a)', () => {
  const { gc, ctrl, store } = setup({})
  withPlaces(ctrl)                    // 'cam' rides the tcp → hand camera
  placeAround(ctrl, 0, 90)
  gc.refreshRobots()
  let [t] = store.getState().context.robots.list[0].transfers.list
  assert.equal(t.estimate.tone, 'estimate')
  assert.match(t.estimate.text, /≈ 200 cases\/h \(estimated\).*swing 90°/)
  assert.match(t.estimate.basis, /^measured at 90°/)

  placeAround(ctrl, 0, 180)           // what a landed move of the pallet does
  gc.refreshRobots()
  ;[t] = store.getState().context.robots.list[0].transfers.list
  assert.match(t.estimate.text, /≈ 160–170 cases\/h \(estimated\).*swing 180°/)
})

test('a transfer whose conditions have no measured row says which one (ADR-178 S3a)', () => {
  const { gc, ctrl, store } = setup({})
  withPlaces(ctrl)
  placeAround(ctrl, 0, 90)
  ctrl._scene.objects.get('f_base').robotModel = 'ur5e'
  gc.refreshRobots()
  const [t] = store.getState().context.robots.list[0].transfers.list
  assert.equal(t.estimate.tone, 'gap')
  assert.match(t.estimate.text, /robot model UR5e \(6-axis\) \(rows exist for: UR20 \(6-axis\)\)/)
})

// ── ADR-179 S2: which arm is a property of each robot ───────────────────────

test('機種が宣言されていないロボットは探索を止め、理由を言う — UR5e として解かない (ADR-179 D2)', async () => {
  const rec = recordingBff()
  const { gc, ctrl, grasp } = setup({ bff: rec.bff }, { robotArms: armsWith(UR5E_DH_DECLARATION) })
  delete ctrl._scene.objects.get('f_base').robotModel   // an older document: no model written
  await gc.runGraspSearch({})
  assert.equal(rec.sent, null, 'an undeclared arm must not reach the BFF')
  assert.equal(grasp().status, 'no-robot')
  assert.match(grasp().reason, /model is not declared/)
  assert.match(ctrl._uiView.toasts.at(-1).msg, /model is not declared/)
  gc.refreshRobots()
  const row = gc._store.getState().context.robots.list[0]
  assert.equal(row.model.state, 'undeclared')
  assert.match(row.model.reason, /choose this robot's model/)
})

test('機種の違う 2 台 — 探索に載る運動学と、行ごとの包絡は、それぞれの機種の行 (ADR-179 D4 — 原則 #31: 1 台では区別できない)', async () => {
  const UR20 = { kind: 'universalRobots', dh: { d1: 0.2363, a2: -0.862, a3: -0.7287, d4: 0.201, d5: 0.1593, d6: 0.1543 } }
  const arms = {
    ur5e: { id: 'ur5e', label: 'UR5e (6-axis)', kinematics: UR5E_DH_DECLARATION, reach: { reachMin: 0.2, reachMax: 0.85, wristConeHalfAngle: 1.05 } },
    ur20: { id: 'ur20', label: 'UR20 (6-axis)', kinematics: UR20, reach: { reachMin: 0.2, reachMax: 1.75, wristConeHalfAngle: 1.05 } },
  }
  const rec = recordingBff()
  const { gc, store } = setup({ bff: rec.bff }, { robotArms: arms })
  useTwoRobots(gc)
  const byId = Object.fromEntries(store.getState().context.robots.list.map(r => [r.id, r.model]))
  assert.equal(byId.f_base.reach.reachMax, 0.85)
  assert.equal(byId.g_base.reach.reachMax, 1.75)

  gc.selectRobot('g_base')
  await gc.runGraspSearch({})
  assert.deepEqual(rec.sent.graspSearch.robot.kinematics, UR20, 'the UR20 subject was sent another arm')
  gc.selectRobot('f_base')
  await gc.runGraspSearch({})
  assert.deepEqual(rec.sent.graspSearch.robot.kinematics, UR5E_DH_DECLARATION)
})

test('a pre-ADR-151 tcp (no mount declared) never reaches the wire — the upgrade is what makes it usable', async () => {
  let sent = null
  const bff = {
    async compileLayout() { return { objects: [] } },
    async graspSearch(req) { sent = req; return { candidates: [], diagnostics: DIAG_OK } },
  }
  // A tcp that predates both the TF-tree revision (world-parented) and ADR-151
  // (its transform is a base-relative rest pose, not a tool mount). The robot
  // still RESOLVES through the legacy name path — but its tool length cannot be
  // read off a value that was never a mount, so the request is refused rather
  // than sent with an invented 150 mm (原則 #31). In the app the scene-entry
  // upgrade has already replaced it by the time anyone searches.
  const objects = new Map([
    ['f_base', { id: 'f_base', name: 'robot_base', parentId: null, robotModel: 'ur5e' }],
    ['f_tcp',  { id: 'f_tcp',  name: 'tcp',        parentId: null }],
  ])
  const poseById = { f_base: ROBOT_POSES.robot_base, f_tcp: ROBOT_POSES.tcp }
  const { gc, grasp } = setup({ bff, robotScene: false })
  gc._ctrl._scene = { objects }
  gc._ctrl._service.worldPoseOf = (id) => poseById[id] ?? null   // keep bff / connectBff
  await gc.runGraspSearch({})
  assert.equal(sent, null)
  assert.equal(grasp().status, 'no-robot')
  assert.equal(grasp().reason, TOOL_MOUNT_UNDECLARED_REASON)
})

test('the tool length on the wire IS the robot\'s own mount, not the default (ADR-151 D1)', async () => {
  const rec = recordingBff()
  const { gc } = setup({ bff: rec.bff })
  const tcp = gc._ctrl._scene.objects.get('f_tcp')
  tcp.translation.z = 212.5          // a 212.5 mm tool, declared on the tcp
  await gc.runGraspSearch({})
  assert.equal(rec.sent.graspSearch.robot.toolLength, 0.2125)
})

test('a robot with no tcp is refused with a reason — no default tool is sent (ADR-151 D7)', async () => {
  const rec = recordingBff()
  const { gc, grasp } = setup({ bff: rec.bff })
  gc._ctrl._scene.objects.delete('f_tcp')
  await gc.runGraspSearch({})
  assert.equal(rec.sent, null)
  assert.equal(grasp().status, 'no-robot')
  assert.equal(grasp().reason, TOOL_MOUNT_UNDECLARED_REASON)
})

test('a mount that is not straight along the flange +Z is refused until stage 2 (DEF-045)', async () => {
  for (const bend of [
    (t) => { t.translation.x = 30 },                                  // offset TCP
    (t) => { t.rotation.z = Math.SQRT1_2; t.rotation.w = Math.SQRT1_2 },  // rotated TCP
  ]) {
    const rec = recordingBff()
    const { gc, grasp } = setup({ bff: rec.bff })
    bend(gc._ctrl._scene.objects.get('f_tcp'))
    await gc.runGraspSearch({})
    assert.equal(rec.sent, null)
    assert.equal(grasp().reason, TOOL_MOUNT_NOT_AXIAL_REASON)
  }
})

test('an undeclared camera / gripper omits the key entirely (vacuously-true gate)', async () => {
  let sent = null
  const bff = {
    async compileLayout() { return { objects: [] } },
    async graspSearch(req) { sent = req; return { candidates: [], diagnostics: DIAG_OK } },
  }
  const { gc } = setup({ bff })
  await gc.runGraspSearch({ camera: null, gripper: undefined })
  assert.ok(!('camera' in sent.graspSearch))
  assert.ok(!('gripper' in sent.graspSearch))
})

// ── The camera is a scene entity (ADR-164 D3) ─────────────────────────────────

test('0 cameras: visibility is not asked — the wire omits camera, Run is not stopped', async () => {
  const rec = recordingBff()
  const { gc, store } = setup({ bff: rec.bff })
  gc.refreshCameras()
  assert.equal(store.getState().context.cameras.cardinality, 'none')
  await gc.runGraspSearch({})
  assert.ok(rec.sent)
  assert.ok(!('camera' in rec.sent.graspSearch))
})

test('N cameras and none picked stops with no-camera — never "first one wins"; the pick then rides', async () => {
  const rec = recordingBff()
  const { gc, grasp, store } = setup({ bff: rec.bff })
  addCamera(gc, 'f_cam_a', { fovHalfAngle: 0.5 }, LOOK_DOWN_AT_1200)
  addCamera(gc, 'f_cam_b', {}, { position: { x: 1000, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } })
  await gc.runGraspSearch({})
  assert.equal(rec.sent, null)
  assert.equal(grasp().status, 'no-camera')
  assert.match(grasp().reason, /2 cameras/)
  gc.selectCamera('f_cam_b')
  assert.equal(store.getState().context.cameras.selectedId, 'f_cam_b')
  await gc.runGraspSearch({})
  // identity rotation: optical +Z = world +Z; no fov declared → no field-of-view keys
  assert.deepEqual(rec.sent.graspSearch.camera, { position: [1, 0, 0], viewAxis: [0, 0, 1] })
})

test('an unreadable camera declaration stops with its reason (never dropped to "not asked")', async () => {
  const rec = recordingBff()
  const { gc, grasp } = setup({ bff: rec.bff })
  addCamera(gc, 'f_cam', { fovHalfAngle: 3 }, LOOK_DOWN_AT_1200)
  await gc.runGraspSearch({})
  assert.equal(rec.sent, null)
  assert.equal(grasp().status, 'no-camera')
  assert.match(grasp().reason, /cannot be read/)
})

test('a picked camera that leaves the scene is dropped from the pick', () => {
  const { gc, store } = setup({})
  addCamera(gc, 'f_cam_a', {}, LOOK_DOWN_AT_1200)
  addCamera(gc, 'f_cam_b', {}, LOOK_DOWN_AT_1200)
  gc.selectCamera('f_cam_a')
  gc._ctrl._scene.objects.delete('f_cam_a')
  gc.refreshCameras()
  // one camera left → implicit, and the stale id is gone
  assert.equal(store.getState().context.cameras.selectedId, 'f_cam_b')
  assert.equal(store.getState().context.cameras.cardinality, 'single')
})

test('copyViewToCamera writes the viewport pose + fov through ONE undoable command (scene-only camera)', () => {
  const { gc, ctrl } = setup({})
  const calls = []
  ctrl._service.setFrameCamera = (id, cam) => { calls.push(['camera', id, cam]); ctrl._scene.objects.get(id).camera = cam; return true }
  ctrl._service.setCameraWorldPose = (id, pose) => { calls.push(['pose', id, pose]); return true }
  ctrl._commandStack = { pushed: [], push(c) { this.pushed.push(c) } }
  addCamera(gc, 'f_cam', { fovHalfAngle: 0.6 }, LOOK_DOWN_AT_1200)
  ctrl._sceneView = {
    activeCamera: {
      position: { x: 0, y: 0, z: 3000 },
      matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 3000, 1] },
      fov: 60,
      aspect: 1.5,
      updateMatrixWorld() {},
    },
  }
  assert.equal(gc.copyViewToCamera('f_cam'), true)
  assert.equal(ctrl._commandStack.pushed.length, 1)
  const pose = calls.find(c => c[0] === 'pose')[2]
  assert.deepEqual(pose.position, { x: 0, y: 0, z: 3000 })
  // The viewport's rectangle: vertical = half of THREE's fov, horizontal from the aspect.
  const written = calls.find(c => c[0] === 'camera')[2]
  assert.ok(Math.abs(written.fovHalfAngles.vertical - Math.PI / 6) < 1e-3)
  assert.ok(Math.abs(written.fovHalfAngles.horizontal - Math.atan(1.5 * Math.tan(Math.PI / 6))) < 1e-3)
  assert.equal('fovHalfAngle' in written, false, 'the pre-ADR-171 key is not kept beside the new one')
  // undo puts the old camera back through the same writers
  ctrl._commandStack.pushed[0].undo()
  assert.deepEqual(calls.at(-1), ['camera', 'f_cam', { fovHalfAngle: 0.6 }])
})

test('copyViewToCamera refuses (and says so) for a parented camera or an unreadable viewport', () => {
  const { gc, ctrl } = setup({})
  addCamera(gc, 'f_cam', {}, LOOK_DOWN_AT_1200)
  assert.equal(gc.copyViewToCamera('f_cam'), false)          // no viewport camera in this lane
  assert.match(ctrl._uiView.toasts.at(-1).msg, /cannot be read/)
  ctrl._scene.objects.get('f_cam').parentId = 'f_tcp'
  assert.equal(gc.copyViewToCamera('f_cam'), false)
  assert.match(ctrl._uiView.toasts.at(-1).msg, /hangs from another frame/)
})

// ── ADR-135: 到達可否を腕の形で示す (reachSolution → RobotStageSet) ─────────────

/** THREE-free fake RobotStageSet recording every previewSolution call. */
function fakeStages() {
  return {
    calls: [],
    hidden: new Set(),
    previewSolution(id, preview) { this.calls.push([id, preview]) },
    isVisible(id) { return !this.hidden.has(id) },
  }
}

/** The payload shape ADR-144 D4 widened the entry point to (authority + joints). */
const drawn = (joints) => ({ authority: 'solved', joints })

const SOLVED_A = [0.1, -1.0, 1.2, -1.8, -1.5708, 0.0]
const SOLVED_B = [0.9, -0.6, 0.4, -1.1, -1.5708, 0.3]

const solved = (joints) => ({ kind: 'solved', joints })
const UNDECLARED = { kind: 'undeclared' }

/** ghostSetup + a fake stage set hung off `_sceneView` (the production seat). */
function armSetup(candidates, deps = {}) {
  const store = fakeStore()
  const ctrl  = makeCtrl({})
  const stages = fakeStages()
  ctrl._sceneView = { robotStages: stages }
  const ghosts = []
  const gc = new GraspController(ctrl, store, {
    createGhostView: () => { const g = fakeGhost(); ghosts.push(g); return g }, ...deps,
  })
  store.getState().actions.contextSetGrasp({
    status: 'results', layout: { version: 'x', entities: 1 }, request: {}, candidates, selectedRank: null,
  })
  return { gc, stages, store, ghosts }
}

// ── ADR-150 D4: the hand is the tool on the flange, not a floating glyph ─────

const handOnArm = (ghosts) => ghosts.at(-1).calls.filter(c => c[0] === 'handOnArm').at(-1)?.[1]

test('a posed, visible arm holds the hand — the ghost stops drawing its own gripper', () => {
  const { gc, ghosts } = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9, reachSolution: solved(SOLVED_A) } },
  ])
  gc.selectCandidate(1)
  assert.equal(handOnArm(ghosts), true)
})

test('no arm solution → the ghost keeps its gripper (never zero hands on screen)', () => {
  const { gc, ghosts } = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9, ikSolvable: true, reachSolution: UNDECLARED } },
  ])
  gc.selectCandidate(1)
  assert.equal(handOnArm(ghosts), false)
})

test('a solved arm whose eye is OFF does not hold the hand — the glyph draws it', () => {
  const { gc, ghosts, stages } = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9, reachSolution: solved(SOLVED_A) } },
  ])
  stages.hidden.add('f_base')
  gc.selectCandidate(1)
  assert.equal(handOnArm(ghosts), false)
})

test('solved → unsolved → solved: the hand follows every change, not just the first', () => {
  // Two requests at least (ADR-098/101): a flag written once is green for the
  // first candidate even when it never updates afterwards.
  const { gc, ghosts } = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9, reachSolution: solved(SOLVED_A) } },
    { rank: 2, pose: EE_POSE, score: { totalScore: 0.4, ikSolvable: true, reachSolution: UNDECLARED } },
  ])
  gc.selectCandidate(1)
  assert.equal(handOnArm(ghosts), true)
  gc.hoverCandidate(2)
  assert.equal(handOnArm(ghosts), false)
  gc.hoverCandidate(null)
  assert.equal(handOnArm(ghosts), true)
})

test('a solved candidate poses the subject arm with the joints the solver decided', () => {
  const { gc, stages } = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9, reachSolution: solved(SOLVED_A) } },
  ])
  gc.selectCandidate(1)
  assert.deepEqual(stages.calls.at(-1), ['f_base', drawn(SOLVED_A)])
})

test('an undeclared candidate rests the arm instead of inventing a configuration', () => {
  // `robot.kinematics` を送っていないクライアントの既定経路。到達可否の bool は
  // true なので、bool だけを見て描くと**誰も決めていない腕**が出る。
  const { gc, stages } = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9, ikSolvable: true, reachSolution: UNDECLARED } },
  ])
  gc.selectCandidate(1)
  assert.deepEqual(stages.calls.at(-1), ['f_base', null])
})

test('A → B → cleared: the arm never keeps a previous candidate solution', () => {
  // ADR-135 が実装時の必須項目として名指しした遷移列。**同じ要求を 2 回以上通す**
  // 形でなければ「1 フレーム古い状態」は出てこない (ADR-098/101 の e2e が数値
  // Grab で書かれていたため緑のまま振動を出荷したのと同じ理由)。
  const { gc, stages } = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9, reachSolution: solved(SOLVED_A) } },
    { rank: 2, pose: EE_POSE, score: { totalScore: 0.4, reachSolution: solved(SOLVED_B) } },
  ])
  gc.selectCandidate(1)
  gc.hoverCandidate(2)
  gc.hoverCandidate(null)

  const drawnAt = stages.calls.map(c => c[1])
  assert.deepEqual(drawnAt.at(-3), drawn(SOLVED_A), 'A を選んだ時点で A の解')
  assert.deepEqual(drawnAt.at(-2), drawn(SOLVED_B), 'B をホバーしたら B の解に**差し替わる**')
  assert.deepEqual(drawnAt.at(-1), drawn(SOLVED_A), 'ホバーを解いたら選択中の A へ戻る')
})

test('a candidate the ghost declines to draw still rests the arm (no early return past it)', () => {
  // jointSpace の pose は capability gate で ghost を作らない。腕の更新がその
  // 早期 return の**後ろ**にあると、前の候補の解が残って「解けない候補なのに
  // 腕は届いている」という嘘の画面になる。
  const { gc, stages } = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9, reachSolution: solved(SOLVED_A) } },
    { rank: 2, pose: JS_POSE, score: { totalScore: 0.4, reachSolution: UNDECLARED } },
  ])
  gc.selectCandidate(1)
  assert.deepEqual(stages.calls.at(-1), ['f_base', drawn(SOLVED_A)])
  gc.hoverCandidate(2)
  assert.deepEqual(stages.calls.at(-1), ['f_base', null],
    'ghost を描かない候補で腕の更新が飛ばされている')
})

test('disposing the overlay rests the arm (the exit event owns the obligation)', () => {
  // 原則 #32: 「overlay を出たらプレビューを消す」は**出る側**に書く。ghost は
  // dispose され二度と走らないので、あとから腕を休める者は誰もいない。
  const { gc, stages } = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9, reachSolution: solved(SOLVED_A) } },
  ])
  gc.selectCandidate(1)
  assert.deepEqual(stages.calls.at(-1), ['f_base', drawn(SOLVED_A)])
  gc.disposeGhost()
  assert.deepEqual(stages.calls.at(-1), ['f_base', null])
})

test('a score with no reachSolution at all rests the arm (old server, pre-v6)', () => {
  const { gc, stages } = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9 } },
  ])
  gc.selectCandidate(1)
  assert.deepEqual(stages.calls.at(-1), ['f_base', null])
})

// ── ADR-144: core/ が決めていないときだけ、クライアントが近似を描く ─────────────

/**
 * 本物の FK 鎖を、**触られたかどうか数える** ラッパで包む。
 *
 * D3 の主張は「solved のときは近似探索が*走らない*」で、走らなかったことは
 * 出力に痕跡を残さない (どちらの場合も payload は在る) — 在るものを辿る検査では
 * 原理的に見えないので、*呼ばれた回数* のほうを数える (原則 #31)。
 */
/**
 * ワイヤの候補 frame を (position, approach, roll) から組む — `pose_codec` の
 * FRAME_CONVENTION (+Z = −approach) と同じ向き。
 *
 * **テスト専用の encode である。** 製品コードが要るのは decode (ワイヤ → フランジ
 * 目標) だけなので、encode を `src/` に置くと誰も使わない 3 つ目の gauge が増える。
 * ここで `basisFromZ` を共有しているので、規約そのものの源は 1 つのまま。
 */
function wireFrameFor(position, approach, roll) {
  const z = [-approach[0], -approach[1], -approach[2]]
  const [bx, by] = basisFromZ(z)
  const c = Math.cos(roll), s = Math.sin(roll)
  const x = [bx[0] * c + by[0] * s, bx[1] * c + by[1] * s, bx[2] * c + by[2] * s]
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]
  return { kind: 'endEffector', frame: { position, orientation: quatFromColumns(x, y, z) } }
}

function quatFromColumns(x, y, z) {
  const m = [[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]]
  const tr = m[0][0] + m[1][1] + m[2][2]
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2
    return [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, 0.25 * s]
  }
  if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2
    return [0.25 * s, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s, (m[2][1] - m[1][2]) / s]
  }
  if (m[1][1] > m[2][2]) {
    const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2
    return [(m[0][1] + m[1][0]) / s, 0.25 * s, (m[1][2] + m[2][1]) / s, (m[0][2] - m[2][0]) / s]
  }
  const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2
  return [(m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, 0.25 * s, (m[1][0] - m[0][1]) / s]
}

/** 台座 (-2, 2, 0) m の腕が実際に届く世界姿勢 (真下から進入)。 */
function reachableWirePose(localOffset, roll = 0) {
  return wireFrameFor(
    [-2 + localOffset[0], 2 + localOffset[1], localOffset[2]], [0, 0, -1], roll,
  )
}

/** 宣言そのもの — 製品と同じ 1 つの源から DH と限界を読ませる (ADR-147)。 */
const UR5E_DECLARATION = {
  kind: 'universalRobots',
  dh: JSON.parse(readFileSync(
    join(HERE, '..', '..', 'fixtures', 'cross-language', 'ur5e-forward-kinematics.json'), 'utf8',
  )).dh,
}

/**
 * `_clientSolvedArmPose` が**呼ばれた回数**を数える。
 *
 * ADR-144 が残した規律をそのまま引き継ぐ: 「呼ばれなかった」は出力に痕跡を残さない
 * (どちらの枝でも payload は在る) ので、在るものを辿る検査では原理的に見えない。
 * 数えるのは呼び出しのほう (原則 #31)。
 */
function countingSolve(gc) {
  const counter = { calls: 0 }
  const real = gc._clientSolvedArmPose.bind(gc)
  gc._clientSolvedArmPose = (...args) => { counter.calls += 1; return real(...args) }
  return counter
}

test('undeclared + 運動学の宣言が在る: 腕はクライアントの解を描き、権威は unverified', () => {
  const { gc, stages } = armSetup([
    { rank: 1, pose: reachableWirePose([0.4, 0.0, 0.2]),
      score: { totalScore: 0.9, ikSolvable: true, reachSolution: UNDECLARED } },
  ], { robotArms: armsWith(UR5E_DECLARATION) })
  gc.selectCandidate(1)

  const [id, preview] = stages.calls.at(-1)
  assert.equal(id, 'f_base')
  // `solved` を名乗らないことが要点。`unverified` は「粗い」ではなく
  // 「**誰も検証していない**」— 姿勢そのものは閉形式なので厳密である (ADR-147)。
  assert.equal(preview.authority, 'unverified')
  assert.equal(preview.joints.length, 6)
})

test('クライアントの解は候補の姿勢を**厳密に**実現する (近似ではない)', () => {
  // ADR-144 の近似は許容差 10mm の位置合わせで、姿勢は一致させていなかった。
  // 閉形式にした以上、位置も姿勢も機械精度で一致する — そこが変わったことを焼く。
  const pose = reachableWirePose([0.3, 0.2, 0.3], 0.5)
  const { gc, stages } = armSetup([
    { rank: 1, pose, score: { totalScore: 0.9, reachSolution: UNDECLARED } },
  ], { robotArms: armsWith(UR5E_DECLARATION) })
  gc.selectCandidate(1)

  const [, preview] = stages.calls.at(-1)
  assert.ok(preview, '届く姿勢で解が出ない')
  assert.equal(preview.authority, 'unverified')

  // ADR-150 D4: the candidate is the TCP; the flange stops TOOL_LENGTH_M short.
  const target = flangeTargetInBaseFrame(
    renderableEndEffectorFrame(pose), [-2, 2, 0], null, TOOL_LENGTH_M,
  )
  const back = urForwardKinematics(UR5E_DECLARATION.dh, preview.joints)
  for (let i = 0; i < 16; i++) {
    assert.ok(Math.abs(back[i] - target[i]) < 1e-9, `姿勢の要素 ${i} が一致しない`)
  }
  // …and the TOOL TIP (flange origin + L · flange +Z) is exactly on the
  // candidate position, both in the base frame (base [-2,2,0], unrotated).
  const base = [-2, 2, 0]
  const want = renderableEndEffectorFrame(pose).position
  for (const [k, [t, z]] of [[3, 2], [7, 6], [11, 10]].entries()) {
    const tip = back[t] + back[z] * TOOL_LENGTH_M
    assert.ok(Math.abs(tip - (want[k] - base[k])) < 1e-9, `ツール先端の成分 ${k} が候補に一致しない`)
  }
})

test('solved のときはクライアントが一度も解かない — ゲートは既存の事実ひとつ (ADR-144 D3)', () => {
  const { gc, stages } = armSetup([
    { rank: 1, pose: reachableWirePose([0.4, 0.0, 0.2]),
      score: { totalScore: 0.9, reachSolution: solved(SOLVED_A) } },
  ], { robotArms: armsWith(UR5E_DECLARATION) })
  const counter = countingSolve(gc)
  gc.selectCandidate(1)

  assert.deepEqual(stages.calls.at(-1), ['f_base', drawn(SOLVED_A)])
  assert.equal(counter.calls, 0, 'core/ が決めた候補でクライアントが解き始めている')
})

test('届かない候補は解が無い — 宣言が在っても rest のまま (原則 #11)', () => {
  // EE_POSE は (1,2,3) m。台座 (-2,2,0) m から 3.7 m 先で、0.9 m の腕には
  // どうやっても届かない。「一番近い配置」を出さないことがここの主張。
  const { gc, stages } = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9, reachSolution: UNDECLARED } },
  ], { robotArms: armsWith(UR5E_DECLARATION) })
  const counter = countingSolve(gc)
  gc.selectCandidate(1)

  assert.deepEqual(stages.calls.at(-1), ['f_base', null])
  assert.equal(counter.calls, 1, '解こうとした上で「無い」と答えていること')
})

test('運動学が宣言されていないレーンは ADR-135 のまま — 解は既定で生えない', () => {
  const { gc, stages } = armSetup([
    { rank: 1, pose: reachableWirePose([0.4, 0.0, 0.2]),
      score: { totalScore: 0.9, reachSolution: UNDECLARED } },
  ])
  gc.selectCandidate(1)
  assert.deepEqual(stages.calls.at(-1), ['f_base', null])
})

// ── ADR-152 D3: the hand is the tcp's, and a contradiction stops the search ────

test('手と取付けが矛盾すると BFF へ行く前に止まり、理由が出る (直さない)', async () => {
  let reached = 0
  const bff = {
    async compileLayout() { reached += 1; return { objects: [] } },
    async graspSearch()   { reached += 1; return { candidates: [], diagnostics: DIAG_OK } },
  }
  const shortFingers = { ...JAW_HAND, fingers: { ...JAW_HAND.fingers, length: 30 } }  // tip 108 < mount 150
  const { gc, ctrl, grasp } = setup({ bff, robotHand: shortFingers })
  await gc.runGraspSearch({})
  assert.equal(reached, 0)
  assert.equal(grasp().status, 'no-robot')
  assert.match(grasp().reason, /off the fingers/)
  assert.ok(ctrl._uiView.toasts.length > 0)
})

test('読めない手は無視せず止まる — 「宣言したのに無かった」を作らない', async () => {
  const { gc, grasp } = setup({ bff: recordingBff().bff, robotHand: { kind: 'parallelJaw' } })
  await gc.runGraspSearch({})
  assert.equal(grasp().status, 'no-robot')
  assert.match(grasp().reason, /cannot be read/)
})

test('ロボット投影は選んだロボットの手を運ぶ — パネルは写しを持たない', () => {
  const { gc, store } = setup({ robotHand: JAW_HAND })
  gc.refreshRobots()
  const p = store.getState().context.robots
  assert.equal(p.hand.state, 'declared')
  assert.deepEqual(p.hand.hand, JAW_HAND)
  assert.equal(p.hand.mountGap, null)
})

test('setRobotHand は唯一の書き手へ委譲し、1 つの undo 記録になる', () => {
  const { gc, ctrl } = setup({ robotHand: JAW_HAND })
  const writes = []
  const pushed = []
  ctrl._service.setTcpHand = (id, hand) => { writes.push({ id, hand }); ctrl._scene.objects.get(id).hand = hand; return true }
  ctrl._commandStack = { push: (c) => pushed.push(c) }
  assert.equal(gc.setRobotHand(null, CUP_HAND), true)
  assert.deepEqual(writes, [{ id: 'f_tcp', hand: CUP_HAND }])
  assert.equal(pushed.length, 1)
  pushed[0].undo()
  assert.deepEqual(writes[1], { id: 'f_tcp', hand: JAW_HAND }, 'undo restores the hand that was there')
})

test('文書が無くても宣言は文書の唯一の書き手へ渡る — 取り込みはそちらが決める (ADR-159)', async () => {
  // DEF-049 の壁 (「先に文書を採れ」で止まる) は退役した。GraspController は
  // 文書の有無を問わず 1 経路へ委譲し、画面の物を文書へ取り込むかは
  // ContextController._declareAbout ただ 1 箇所が決める。
  const { gc, ctrl } = setup({ loaded: false })
  const wrote = []
  ctrl._ctxCtrl.setGraspFeature = (ref, f) => { wrote.push([ref, f]) }
  ctrl._ctxCtrl.setMassDeclaration = (ref, k, v) => { wrote.push([ref, k, v]) }
  await gc.setGraspFeature('widget', { kind: 'anywhere' })
  await gc.setMassDeclaration('widget', 'mass', 1)
  assert.deepEqual(wrote, [['widget', { kind: 'anywhere' }], ['widget', 'mass', 1]])
  assert.ok(!ctrl._uiView.toasts.some(t => /context document/.test(t.msg)),
    '「先に文書を採れ」は退役した (ADR-159)')
})

// ── ADR-157: the lift declaration and the background all-phase analysis ─────

test('a declared lift rides the request in metres; an undeclared one does not ride at all', async () => {
  const lifted = { ...LAYOUT, entities: LAYOUT.entities.map(e => (e.ref === 'widget' ? { ...e, lift: { along: 'worldUp', distance: 50 } } : e)) }
  const rec = recordingBff()
  const { gc } = setup({ bff: rec.bff, layoutDsl: lifted })
  await gc.runGraspSearch({})
  assert.deepEqual(rec.sent.graspSearch.target.lift, { along: 'worldUp', distance: 0.05 })

  const rec2 = recordingBff()
  const plain = setup({ bff: rec2.bff })
  await plain.gc.runGraspSearch({})
  assert.equal('lift' in rec2.sent.graspSearch.target, false, 'never a default lift (原則 #31)')
})

test('ADR-164 D4: the relation\'s lift and a legacy lift on the object put the same value on the wire', async () => {
  const at = (extra) => ({ ...LAYOUT, entities: LAYOUT.entities.map(e => (e.ref === 'widget' ? { ...e, ...extra } : e)) })
  const sent = []
  for (const layoutDsl of [
    at({ graspFeature: { lift: { along: 'reverseApproach', distance: 40 } } }),
    at({ lift: { along: 'reverseApproach', distance: 40 } }),
  ]) {
    const rec = recordingBff()
    const { gc } = setup({ bff: rec.bff, layoutDsl })
    await gc.runGraspSearch({})
    sent.push(rec.sent.graspSearch.target.lift)
  }
  assert.deepEqual(sent[0], { along: 'reverseApproach', distance: 0.04 })
  assert.deepEqual(sent[1], sent[0], 'the migration is lossless on the wire')
})

test('ADR-164 D4: the lift and the relation removal go to the document\'s one writer', async () => {
  const { gc, ctrl } = setup({ loaded: false })
  const wrote = []
  ctrl._ctxCtrl.setGraspLift = (ref, l) => { wrote.push(['lift', ref, l]) }
  ctrl._ctxCtrl.removeGraspRelation = (ref) => { wrote.push(['remove', ref]) }
  await gc.setGraspLift('widget', { along: 'worldUp', distance: 50 })
  await gc.removeGraspRelation('widget')
  assert.deepEqual(wrote, [['lift', 'widget', { along: 'worldUp', distance: 50 }], ['remove', 'widget']])
})

test('a malformed lift stops the run with the reason — it is not dropped', async () => {
  const broken = { ...LAYOUT, entities: LAYOUT.entities.map(e => (e.ref === 'widget' ? { ...e, lift: { along: 'sideways', distance: 50 } } : e)) }
  const rec = recordingBff()
  const { gc, grasp } = setup({ bff: rec.bff, layoutDsl: broken })
  await gc.runGraspSearch({})
  assert.equal(rec.sent, null)
  assert.equal(grasp().status, 'no-target')
  assert.match(grasp().reason, /lift\.along/)
})

test('the results carry obstacle names index-aligned with the wire obstacles', async () => {
  const rec = recordingBff()
  const { gc, grasp } = setup({ bff: rec.bff })
  await gc.runGraspSearch({})
  assert.equal(grasp().obstacleLabels.length, rec.sent.graspSearch.obstacles.length)
})

/** A BFF whose analysis request can be held open, so the test can act meanwhile. */
function analysingBff() {
  const rec = { sent: [], release: null }
  rec.bff = {
    async compileLayout() { return { objects: [] } },
    graspSearch(req) {
      rec.sent.push(req)
      if (req.graspSearch.interferenceAnalysis !== 'allPhases') {
        return Promise.resolve({ candidates: [], diagnostics: DIAG_OK })
      }
      return new Promise(resolve => {
        rec.release = () => resolve({ candidates: [], diagnostics: { ...DIAG_OK,
          interferenceAnalysis: { kind: 'allPhases', candidatesAnalysed: 1, phases: [] } } })
      })
    },
  }
  return rec
}

test('the analysis runs in its own slot: the search is untouched and can be re-run meanwhile', async () => {
  const rec = analysingBff()
  const { gc, store, grasp } = setup({ bff: rec.bff })
  store.getState().bffConnected = true
  await gc.runGraspSearch({})
  const searched = grasp()
  const pending = gc.runInterferenceAnalysis()
  assert.equal(store.getState().context.graspAnalysis.status, 'running')
  assert.equal(grasp(), searched, 'starting the analysis does not touch the search slot')
  assert.equal(rec.sent.at(-1).graspSearch.interferenceAnalysis, 'allPhases')
  assert.equal(rec.sent.at(-1).graspSearch.target, searched.request.graspSearch.target, 'it re-checks THAT search')

  await gc.runGraspSearch({})   // the user keeps working
  assert.notEqual(grasp().request, searched.request)

  rec.release()
  await pending
  const a = store.getState().context.graspAnalysis
  assert.equal(a.status, 'done')
  assert.equal(a.request, searched.request, 'the result stays tied to the search it analysed (stale is derived)')
  assert.notEqual(a.request, grasp().request)
})

test('the analysis is refused in the stub lane and without a backend — with the reason', async () => {
  const rec = analysingBff()
  const stub = setup({ bff: rec.bff }, { stubLane: true })
  stub.store.getState().bffConnected = true
  await stub.gc.runGraspSearch({})
  await stub.gc.runInterferenceAnalysis()
  assert.equal(stub.store.getState().context.graspAnalysis, undefined)
  assert.match(stub.ctrl._uiView.toasts.at(-1).msg, /real backend/)

  const offline = setup({ bff: rec.bff })
  await offline.gc.runGraspSearch({})
  await offline.gc.runInterferenceAnalysis()
  assert.match(offline.ctrl._uiView.toasts.at(-1).msg, /server version/)
})

test('a backend that ignores the ask is a failure, not "no hits"', async () => {
  const { gc, store } = setup({ bff: okBff })
  store.getState().bffConnected = true
  await gc.runGraspSearch({})
  await gc.runInterferenceAnalysis()
  assert.equal(store.getState().context.graspAnalysis.status, 'failed')
})

// ── Declarations by owner (ADR-164 D1) ───────────────────────────────────────

const SCENE_REF_OF = new Map([['solid_widget', 'widget'], ['pt_1', 'tcp_pick']])

test('workDeclarationsOf: the selected Solid answers with ITS mass, read from the document', () => {
  const doc = { ...LAYOUT, entities: LAYOUT.entities.map(e => (e.ref === 'widget' ? { ...e, mass: 1.5 } : e)) }
  const { gc } = setup({ sceneDsl: LAYOUT, sceneRefOf: SCENE_REF_OF, layoutDsl: doc })
  const work = gc.workDeclarationsOf('solid_widget')
  assert.equal(work.ref, 'widget')
  assert.equal(work.massProperties.mass.state, 'declared')
  assert.equal(work.massProperties.mass.kg, 1.5)
})

test('workDeclarationsOf: undeclared is a state, not a missing section', () => {
  const { gc } = setup({ sceneDsl: LAYOUT, sceneRefOf: SCENE_REF_OF })
  assert.equal(gc.workDeclarationsOf('solid_widget').massProperties.mass.state, 'undeclared')
})

test('workDeclarationsOf: null for what a grasp cannot be for (not a Solid / unknown / no scene reading)', () => {
  const { gc } = setup({ sceneDsl: LAYOUT, sceneRefOf: SCENE_REF_OF })
  assert.equal(gc.workDeclarationsOf('pt_1'), null)        // an AnnotatedPoint
  assert.equal(gc.workDeclarationsOf('nope'), null)        // not in the scene's reading
  assert.equal(gc.workDeclarationsOf(null), null)
  // Geometry from the document (no decompiler): there is no scene id to join on.
  const { gc: docOnly } = setup({})
  assert.equal(docOnly.workDeclarationsOf('solid_widget'), null)
})

test('handDeclarationsOf: the selected tcp answers with its own robot, not the search subject', () => {
  const { gc } = setup({ robotHand: JAW_HAND })
  const hand = gc.handDeclarationsOf('f_tcp')
  assert.equal(hand.robotId, 'f_base')
  assert.equal(hand.state, 'declared')
  assert.equal(hand.hand.kind, 'parallelJaw')
  // The base frame owns the ARM, not the hand.
  assert.equal(gc.handDeclarationsOf('f_base'), null)
  assert.equal(gc.handDeclarationsOf('nope'), null)
})

test('the target roster rows carry their scene id so the grasp panel can link to the object (ADR-164 D1)', () => {
  const { gc, store } = setup({ sceneDsl: LAYOUT, sceneRefOf: SCENE_REF_OF })
  gc.refreshGraspTargets()
  const t = store.getState().context.graspTargets
  assert.deepEqual(t.list.map(r => [r.ref, r.sceneId]), [['widget', 'solid_widget']])
  assert.equal(t.selectedSceneId, 'solid_widget')
})

// ── ADR-164 D2: the grasp names its hand — a run with another hand stops ────────

/** Live scene: the widget + the subject's tcp (`tcp_a`) + another robot's tcp (`tcp_b`). */
function relationScene(tcp) {
  const widget = { ...LAYOUT.entities[0] }
  const sceneDsl = { version: 'layout/1.0', entities: [
    widget,
    { ref: 'ra', type: 'CoordinateFrame', name: 'robot_base', robotRole: 'base', position: { x: 0, y: 0, z: 0 } },
    { ref: 'tcp_a', type: 'CoordinateFrame', name: 'tcp', robotRole: 'tcp', parent: 'ra', position: { x: 0, y: 0, z: 0 } },
    { ref: 'tcp_b', type: 'CoordinateFrame', name: 'other tcp', robotRole: 'tcp', position: { x: 0, y: 0, z: 0 } },
  ] }
  return {
    sceneDsl,
    sceneRefOf: new Map([['s_widget', 'widget'], ['f_base', 'ra'], ['f_tcp', 'tcp_a']]),
    layoutDsl: layoutWithFeature({ kind: 'anywhere', ...(tcp ? { tcp } : {}) }),
  }
}

test('ADR-164 D2: a grasp declared for another robot\'s hand stops the run with the reason (no silent swap)', async () => {
  const rec = recordingBff()
  const { gc, store, grasp, ctrl } = setup({ bff: rec.bff, ...relationScene('tcp_b') })
  await gc.runGraspSearch({})
  assert.equal(rec.sent, null, 'nothing was sent')
  assert.equal(grasp().status, 'no-target')
  assert.match(grasp().reason, /declared for other tcp/)
  assert.match(ctrl._uiView.toasts.at(-1).msg, /declared for other tcp/)
  assert.match(store.getState().context.graspRelations.targetHandGap, /declared for other tcp/,
    'the panel reads the same gap the gate used')
})

test('ADR-164 D2: declared for the subject\'s own hand, or not declared at all — the run proceeds', async () => {
  for (const tcp of ['tcp_a', null]) {
    const rec = recordingBff()
    const { gc, store } = setup({ bff: rec.bff, ...relationScene(tcp) })
    await gc.runGraspSearch({})
    assert.ok(rec.sent, `sent with tcp=${tcp}`)
    assert.equal(store.getState().context.graspRelations.targetHandGap, null)
  }
})

test('ADR-164 D2: the relation projection lists it with both scene ids, and its pair is what gets lit', () => {
  const { gc, store } = setup(relationScene('tcp_a'))
  gc.refreshGraspTargets()
  const rel = store.getState().context.graspRelations
  assert.deepEqual(rel.list.map(r => [r.objectRef, r.tcpRef, r.state, r.objectSceneId, r.tcpSceneId]),
    [['widget', 'tcp_a', 'ok', 's_widget', 'f_tcp']])
  assert.deepEqual([rel.total, rel.broken], [1, 0])
  assert.deepEqual(rel.tcps.map(t => t.ref), ['tcp_a', 'tcp_b'])
  assert.deepEqual(gc.relationSceneIds('widget'), ['s_widget', 'f_tcp'])
})

test('ADR-164 D2: a relation whose hand left the scene is counted broken and lights only its object', () => {
  const { gc, store } = setup(relationScene('tcp_gone'))
  gc.refreshGraspTargets()
  const rel = store.getState().context.graspRelations
  assert.equal(rel.list[0].state, 'broken-tcp')
  assert.equal(rel.broken, 1)
  assert.deepEqual(gc.relationSceneIds('widget'), ['s_widget'])
})


// ── ADR-158 R2: the replay drives the arm and the ghost from the judged samples ─

const PICK = [0.1, -1.0, 1.2, -1.8, -1.5708, 0.0]
const PRE  = PICK.map(q => q + 0.2)
const REPLAY_ROWS = [
  { phase: 'transit', kind: 'unevaluated', reason: 'notYetDecided' },
  { phase: 'approach', kind: 'evaluated', rejected: 0 },
  { phase: 'close', kind: 'evaluated', rejected: 0 },
  { phase: 'lift', kind: 'unevaluated', reason: 'liftUndeclared' },
  { phase: 'transport', kind: 'unevaluated', reason: 'notYetDecided' },
  { phase: 'place', kind: 'unevaluated', reason: 'notYetDecided' },
]
const replayOf = (rank) => ({ rank, phases: [
  { phase: 'approach', samples: [
    { s: 0, tcp: [1, 2, 3.1], hits: [], arm: { kind: 'measured', joints: PRE, obstacles: [0] } },
    { s: 1, tcp: [1, 2, 3], hits: [], arm: { kind: 'judged', joints: PICK, obstacles: [] } },
  ] },
  { phase: 'close', hits: [] },
] })

function replaySetup() {
  const r = armSetup([
    { rank: 1, pose: EE_POSE, score: { totalScore: 0.9, reachSolution: solved(SOLVED_A) } },
    { rank: 2, pose: EE_POSE, score: { totalScore: 0.8, reachSolution: solved(SOLVED_B) } },
  ])
  const { store } = r
  const grasp = { ...store.getState().context.grasp,
    request: { graspSearch: { obstacles: [{ kind: 'box', center: [0, 0, 0], halfExtents: [0.1, 0.1, 0.1], orientation: [0, 0, 0, 1] }] } },
    diagnostics: { interferencePhases: REPLAY_ROWS } }
  store.getState().actions.contextSetGrasp(grasp)
  store.getState().actions.contextSetGraspAnalysis({ status: 'done', request: grasp.request,
    analysis: { kind: 'allPhases', replays: [replayOf(1), replayOf(2)] }, obstacleLabels: ['pedestal'] })
  r.gc.selectCandidate(1)
  return r
}

const lastReplayFrame = (ghosts) => ghosts.at(-1).calls.filter(c => c[0] === 'replay').at(-1)?.[1]

test('replay: stepping draws the judged sample — the measured arm is translucent, the judged pick pose solid', () => {
  const { gc, stages, store, ghosts } = replaySetup()
  gc.stepReplay(1)                                    // opens on the first sample
  assert.deepEqual(store.getState().context.graspReplay.subject, { kind: 'returned', rank: 1 })
  assert.deepEqual(stages.calls.at(-1), ['f_base', { authority: 'measured', joints: PRE }])
  const f0 = lastReplayFrame(ghosts)
  assert.equal(f0.kind, 'sample')
  assert.deepEqual(f0.position, [1000, 2000, 3100], 'wire metres → scene mm, once')
  assert.equal(f0.struck.length, 1, 'the measured arm hit outlines the request box')
  assert.equal(f0.struck[0].judged, false)
  assert.deepEqual(f0.struck[0].shape.halfExtents, [100, 100, 100])
  gc.stepReplay(1)
  assert.deepEqual(stages.calls.at(-1), ['f_base', { authority: 'solved', joints: PICK }])
  assert.equal(lastReplayFrame(ghosts).kind, 'sample', 'the s = 1 sample on the boundary, not the next segment')
  assert.equal(lastReplayFrame(ghosts).struck.length, 0)
})

test('replay R3: a rejected representative replays from its own pose, keeps its subject, and selecting a candidate ends it', () => {
  const { gc, store, ghosts } = replaySetup()
  const analysis = store.getState().context.graspAnalysis
  const item = { phase: 'approach', obstacleIndex: 0, rejected: 4, totalScore: 0.7, pose: EE_POSE,
    reachSolution: solved(SOLVED_B), phases: replayOf(1).phases }
  store.getState().actions.contextSetGraspAnalysis({ ...analysis,
    analysis: { ...analysis.analysis, rejectedReplays: { items: [item], omitted: 0 } } })
  gc.openRejectedReplay('approach', 0)
  const state = store.getState().context.graspReplay
  assert.deepEqual(state.subject, { kind: 'rejected', phase: 'approach', obstacleIndex: 0 })
  // stepping stays on the rejected subject even though candidate #1 is selected
  gc.stepReplay(1)
  assert.deepEqual(store.getState().context.graspReplay.subject, state.subject)
  assert.match(lastReplayFrame(ghosts).caption, /^rejected · Approach × pedestal · /i)
  // selecting a returned candidate ends the rejected replay (#32)
  gc.selectCandidate(2)
  assert.equal(store.getState().context.graspReplay ?? null, null)
  // a group the analysis did not return is refused, never opened empty
  gc.openRejectedReplay('lift', 0)
  assert.equal(store.getState().context.graspReplay ?? null, null)
})

test('replay: a scrub between samples draws a derived frame that strikes nothing', () => {
  const { gc, ghosts } = replaySetup()
  gc.scrubReplay(0.25 + 0.5)                           // transit (0.25) + half the approach
  const f = lastReplayFrame(ghosts)
  assert.equal(f.kind, 'between')
  assert.deepEqual(f.struck, [])
})

test('replay: selecting another candidate ends it — twice in a row, never one frame stale (原則 #32)', () => {
  const { gc, stages, store } = replaySetup()
  for (const [from, to, joints] of [[1, 2, SOLVED_B], [2, 1, SOLVED_A]]) {
    if (store.getState().context.grasp.selectedRank !== from) gc.selectCandidate(from)
    gc.stepReplay(1)
    assert.deepEqual(store.getState().context.graspReplay.subject, { kind: 'returned', rank: from })
    gc.selectCandidate(to)
    assert.equal(store.getState().context.graspReplay, null)
    assert.deepEqual(stages.calls.at(-1), ['f_base', drawn(joints)], 'the arm goes back to the candidate')
  }
})

test('replay: hovering another row while it is open does not pull the arm away (one writer)', () => {
  const { gc, stages } = replaySetup()
  gc.stepReplay(1)
  gc.hoverCandidate(2)
  assert.deepEqual(stages.calls.at(-1), ['f_base', { authority: 'measured', joints: PRE }])
})

test('replay: a stale analysis ends the replay on the next tick (freshness is derived)', () => {
  const { gc, store } = replaySetup()
  gc.stepReplay(1)
  const g = store.getState().context.grasp
  store.getState().actions.contextSetGrasp({ ...g, request: { graspSearch: { obstacles: [] } } })   // re-searched
  gc.tick(1)
  assert.equal(store.getState().context.graspReplay, null)
})

test('replay: play advances from the clock and stops at the end', () => {
  const { gc, store } = replaySetup()
  gc.tick(10)
  gc.playReplay()
  assert.equal(store.getState().context.graspReplay.playing, true)
  gc.tick(10.6)
  const at = store.getState().context.graspReplay.at
  assert.ok(at > 0.4 && at < 0.6, `at ${at}`)
  gc.tick(100)
  const end = store.getState().context.graspReplay
  assert.equal(end.playing, false)
  assert.equal(end.at, 0.25 + 1 + 1 + 0.25 * 3)
})

test('replay: without an analysis the step says why instead of doing nothing (原則 #11)', () => {
  const { gc, store, ctrl } = replaySetup()
  store.getState().actions.contextSetGraspAnalysis(null)
  const toasts = []
  gc._ctrl._uiView = { showToast: (m) => toasts.push(m) }
  gc.stepReplay(1)
  assert.equal(store.getState().context.graspReplay ?? null, null)
  assert.match(toasts.at(-1), /Analyse all phases/)
  void ctrl
})

// ── ADR-197 D10: 検査の答えの姿勢を腕で見せる ─────────────────────────────────

const armCheckOf = (ref, robot, joints, status = 'pass') => ({ ref, status, predicate: { kind: 'robot_reach', robot, target: 'part' },
  detail: { directions: 100, ok: 1, reached: 1, example: { joints }, stopped: [], asked: ['atPart'] } })

function checkSetup() {
  const s = armSetup([{ rank: 1, pose: EE_POSE, score: { totalScore: 0.9, reachSolution: solved(SOLVED_A) } }])
  useTwoRobots(s.gc)
  s.gc.selectRobot('f_base')
  s.gc._ctrl._ctxService.sceneIdForRef = ref => ({ rb1: 'f_base', rb2: 'g_base' })[ref] ?? null
  const context = s.store.getState().context
  context.checks = [armCheckOf('c1', 'rb2', SOLVED_B)]
  return { ...s, context, last: () => s.stages.calls.at(-1) }
}
const asChecked = joints => ({ authority: 'checked', joints })

test('検査が名指すロボットの腕を動かす — 探索で選んでいるロボットではない (N=2)', () => {
  const { gc, last } = checkSetup()
  gc.showArmCheck('c1')
  assert.deepEqual(last(), ['g_base', asChecked(SOLVED_B)])
})

test('最後に求めたものが腕を持つ: 検査 → 候補 → 検査 → 戻す', () => {
  const { gc, last, context } = checkSetup()
  gc.selectCandidate(1)
  assert.deepEqual(last(), ['f_base', drawn(SOLVED_A)])
  gc.showArmCheck('c1')
  assert.deepEqual(last(), ['g_base', asChecked(SOLVED_B)])
  gc.hoverCandidate(null)
  assert.ok(context.armCheck, '候補から離れただけでは終わらない')
  gc.hoverCandidate(1)
  assert.equal(context.armCheck, null)
  assert.deepEqual(last(), ['f_base', drawn(SOLVED_A)])
  gc.showArmCheck('c1')
  gc.showArmCheck(null)
  assert.deepEqual(last(), ['f_base', drawn(SOLVED_A)], '選んでいた候補の姿勢へ戻る')
})

test('答えが変われば腕も変わる (2 回)。姿勢の無い答えでは休み、検査が消えれば終わる', () => {
  const { gc, last, context } = checkSetup()
  gc.showArmCheck('c1')
  for (const joints of [SOLVED_A, SOLVED_B]) {
    context.checks = [armCheckOf('c1', 'rb2', joints)]
    gc.syncArmCheck()
    assert.deepEqual(last(), ['g_base', asChecked(joints)])
  }
  context.checks = [armCheckOf('c1', 'rb2', SOLVED_B, 'blocked')]
  gc.syncArmCheck()
  assert.equal(last()[1], null)
  assert.ok(context.armCheck)
  context.checks = []
  gc.syncArmCheck()
  assert.equal(context.armCheck, null)
})

test('腕が隠れていれば、どのロボットかを言う。別の物を選べば終わる', () => {
  const { gc, stages, context, last } = checkSetup()
  stages.hidden.add('g_base')
  gc.showArmCheck('c1')
  assert.equal(context.armCheck.hiddenRobotId, 'g_base')
  stages.hidden.clear()
  gc.syncArmCheck()
  assert.equal(context.armCheck.hiddenRobotId, null)
  gc.endArmCheckUnless(['part'])
  assert.ok(context.armCheck, '同じ物の選び直しでは終わらない')
  gc.endArmCheckUnless(['shelf'])
  assert.equal(context.armCheck, null)
  assert.equal(last()[1], null)
})
