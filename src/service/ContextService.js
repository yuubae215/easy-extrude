// @ts-nocheck
/**
 * ContextService — owns the canonical Context DSL document and drives scene
 * regeneration (ADR-050 §3).
 *
 * The product artifact of a context-first project is the Context DSL document
 * (`context/0.3`). The 3D scene is a *derived output projection* obtained by the
 * pure chain `compileContext() → compileLayout() → importFromJson()` (ADR-049
 * invariant 9, ADR-050 §2). Save / load / diff all operate on the document.
 *
 * This service is a side-effect coordinator (PHILOSOPHY #3): it holds **no pure
 * logic** of its own. Validation / compilation / projection are delegated to the
 * pure `src/context/*` layer (94 tests, unchanged), and scene re-rendering to
 * `SceneService.importFromJson`. Every document change produces a **new document**
 * (input-immutable — PHILOSOPHY #6), mirroring the pure `applyAdmissibleEdit`.
 *
 * Ownership contracts (CODE_CONTRACTS / ADR-050 §3):
 *   - `loadContext()` is the single authoritative entry point for adopting a doc
 *     (PHILOSOPHY #1). It validates + compiles + imports + rebuilds the derivation
 *     bookkeeping, then emits `contextLoaded`.
 *   - The accessors `getDoc()/getValidatorResult()/getCompiled()` and the ref-map
 *     getters own their freshness guarantee (PHILOSOPHY #23) — callers never run a
 *     manual "refresh" step.
 *   - Decision approval is a **real document mutation** (`status: proposed →
 *     agreed`), not a transient set — so the conflict-matrix `resolved` state is
 *     doc-derived and the change is undoable via a CommandStack command (§3.5).
 *
 * Emits (ADR-013 lineage, PHILOSOPHY #5): `contextLoaded`, `contextChanged`,
 * `conflictsChanged`, `decisionApproved`.
 *
 * @module service/ContextService
 */
import { CONTEXT_DSL_VERSION } from '../context/ContextDslSchema.js'
import { isWithoutDocument, onScreenPart, splitFile, withOnScreen } from '../context/OnScreenPart.js'
import { canLean, leanOf } from '../context/TrayLean.js'
import { EventEmitter } from '../core/EventEmitter.js'
import { compileContext } from '../context/ContextCompiler.js'
import { CONFLICT_REF_PREFIX } from '../context/ContextDslSchema.js'
import { isScreenMadeRef } from '../context/PositionValue.js'
import { tiedNumbers } from '../context/CheckNumberValue.js'
import { layoutForChecks, predicateForChecks, entitiesUsingDecisions, entitiesUsingVariable, variableValuesInLayout, variablesReadIn } from '../context/LayoutReferences.js'
import { changedThings, trialPlaces, trialThings, withTrial } from '../context/ValueTrial.js'
import { checkPictureOf, kpiPictureOf } from '../context/KpiPicture.js'
import { knobsOf, withValues } from '../context/ManyTrial.js'
import { poseQuestion } from '../context/PoseEvidence.js'
import { cycleAsked } from '../context/CycleTrial.js'
import { holderOf, seedOf } from '../context/LyingPlaces.js'
import { followingNumbers } from '../context/FollowingNumbers.js'
import { jawDrives, machineNumbers } from '../context/MachineNumbers.js'
import { loadProofsOf } from '../context/ProofFunctions.js'
import { checksNaming } from '../context/SensingCheckOffers.js'
import { checksAbout } from '../context/DocBuilder.js'
import { isLookPlace } from '../domain/lookPlace.js'
import { isPutPlace } from '../domain/putPlace.js'
import { resolveHand } from '../domain/robotHand.js'
import { isRobotModelId } from '../domain/robotModel.js'
import { isRobotBaseFrame, isRobotFlangeFrame, isRobotTcpFrame, robotNameOf } from '../domain/robotFrames.js'
import { poseOnFlange, robotHolding, tcpOfRobot } from '../domain/armMounting.js'
import { cameraDeclarationOf } from '../domain/visionCamera.js'
import { carriedFrames } from '../domain/carriedFrames.js'
import { validateContext } from '../context/ContextValidator.js'
import { applyAdmissibleEdit } from '../context/ContextEditModel.js'
import {
  projectConflictMatrix,
  projectResolutionOrder, stepToApprove,
  projectRegionGhosts,
  approvedDecisionRefs,
  isSettled,
} from '../context/PersonaProjection.js'
import { projectForm } from '../context/FormProjection.js'
import {
  addProposal,
  removeProposal,
  withdrawProposal,
  restoreProposalState,
  approveProposal,
  unapproveProposal,
  findProposal,
  approvalGuards,
  rejectionGuards,
  rejectProposal,
  PROPOSAL_STATE,
} from '../context/Proposal.js'
import { projectCriteriaLine, agreementGuards, lineStatus } from '../context/CriteriaLine.js'
import { approvalRecord, approveDecision, unapproveDecision } from '../context/Approvals.js'
import {
  tableConflict,
  removeAgendaItem,
  settleAgendaItem,
  unsettleAgendaItem,
  decisionFor,
  closeAgendaItemUndecided,
  restoreAgendaState,
  settlementGuards,
  raiseGuards,
  projectAgenda,
  agendaCounters,
  findAgendaItem,
  AGENDA_STATE,
} from '../context/Agenda.js'
import { trialScale, yesRanges } from '../context/TrialRange.js'
import { variableWaitedFor } from '../context/SensingPreconditions.js'
import { withUnseenBodies } from '../context/ArmPreconditions.js'
import { judgeInLayout } from '../context/PoseChecks.js'
import { withNearest } from '../context/GripPreconditions.js'
import { discoverySummary, checksSummary } from '../context/DiscoverySummary.js'
import { declareOwner, undeclaredOwners, editPermission } from '../context/Ownership.js'
import { decidedAlong, decideTogether, isDecided, whyNotDecide } from '../context/DecideTogether.js'
import { keyCardinality, signatureFor } from '../context/Keyring.js'
import { buildWhyTree, recoverProvenance, entityRefsConstrainedByVariable } from '../context/ProvenanceTree.js'
import { narrateProvenance, narrateWhyTree } from '../context/ProvenanceNarrative.js'
import { compileLayout, buildRefMap, linkIdForConstraint } from '../layout/LayoutCompiler.js'
import { SCENE_JSON_VERSION } from '../layout/LayoutDslSchema.js'
import { openedDoc } from '../layout/OpenedLayout.js'
import { reportArrangements } from '../layout/ArrangementReport.js'


/**
 * What the screen calls the things of a document whose ref it does not say: those made on the
 * screen, and a robot, whose base and hand both go by the robot's name (Issue 614).
 * @param {object[]} entities
 * @returns {Record<string, string>}
 */
const screenNamesOf = (entities) => Object.fromEntries(entities.flatMap(e => {
  const base = isRobotBaseFrame(e) ? e : isRobotTcpFrame(e) ? entities.find(b => b.ref === robotHolding(entities, e)) : null
  if (base) return [[e.ref, robotNameOf(base)]]
  return e.name && isScreenMadeRef(e.ref) ? [[e.ref, e.name]] : []
}))

/** A document that does not hold together. `errors` = what was found, one line each. @param {string[]} errors */
const invalidDocument = (errors) => Object.assign(new Error(`Context DSL validation failed:\n  - ${errors.join('\n  - ')}`), { errors })

export class ContextService extends EventEmitter {
  /**
   * @param {import('./SceneService.js').SceneService} sceneService — the scene
   *   coordinator whose `importFromJson` regenerates the derived scene. Injected
   *   (not imported) so unit tests can mock it and run THREE-free.
   * @param {object} [reads]  injected for the same reason
   * @param {((modelId: string) => import('../context/ArmPreconditions.js').Arm)|null} [reads.armOf]
   *   the arm's shape, for checks that name a robot (ADR-197 D9); null = those are blocked
   * @param {(obj: object) => {name: string, writable: boolean, corners?: object[]}|null} [reads.bodyOf]
   *   what a scene object is as a thing an arm can touch; null = it is not one
   */
  constructor(sceneService, { armOf = null, bodyOf = () => null } = {}) {
    super()
    this._scene = sceneService
    this._armOf = armOf
    this._bodyOf = bodyOf
    /** @type {WeakMap<object, {key: string, result: object}>} see `_judgedOnScreen` */
    this._onScreen = new WeakMap()

    /** @type {ContextDoc|null} canonical Context DSL document (the project artifact) */
    this._doc = null
    /** @type {object|null} validateContext(_doc) output */
    this._validatorResult = null
    /** @type {object|null} compileContext(_doc) output */
    this._compiled = null

    // ── Compiled-context derivation bookkeeping (was inline in the demo's _start)
    /** @type {Map<string,string>} layout DSL entity ref → scene entity id */
    this._refToId = new Map()
    /** @type {Map<string,string[]>} trace.from → trace.to[] */
    this._traceByFrom = new Map()
    /** @type {Map<string,string>} "constraint:a→b" → SpatialLink id */
    this._constraintToLinkId = new Map()
    /** @type {string[]} all derived SpatialLink ids */
    this._linkIds = []
    /**
     * **投影の footprint** — 直前の再生成がシーンに作った実体 id の集合 (ADR-131)。
     *
     * 「宣言されているか」を実体ごとに問い直すのではなく、**投影が自分で作ったものを
     * 覚えておく**。前者は `ref` を持つ実体だけを見て、派生で生えたもの (Solid の
     * Origin CF、`ensureRobotFrames` の upgrade) を数え落とす — 数え落としたぶんは
     * 「未宣言」として保存され、次の投影が同じ id を作って衝突する。
     *
     * 不変条件: `footprint = 再生成直後の全 id \ 保存した id`。ここから
     * 「未宣言 = いま在るもの ∖ footprint」が引き算 1 回で出る (§1.1 — 判定の源は
     * 1 つで、実体ごとの述語を各所で書き直さない)。
     * @type {Set<string>}
     */
    this._projectedIds = new Set()
  }

  /**
   * この文書が投影して**いない**実体の id — 再生成を跨いで生き残るもの (ADR-131)。
   *
   * Shift+A で足した箱・複製・輸入メッシュ・計測線がここに入る。これらは欠落ではなく
   * **状態**である (「この物は宣言されていない」)。状態であるからには、宣言を 1 つ
   * 書き換えるたびに黙って消えてはならない。
   *
   * @returns {Set<string>}
   */
  /**
   * シーンに**いま在る**実体 id — 保存判定の唯一の読み口 (§1.1)。
   *
   * `SceneService.scene` は集約 (`SceneModel`) を返す読み取り専用アクセサ。名前が
   * 「scene の scene」で紛らわしいので、この 1 箇所に閉じて呼び出し側から隠す。
   * 集約を持たない stub (THREE-free レーンの fake) では空 — stub のシーンには
   * 実際に実体が 0 個なので、これは既定値ではなく**事実**である。
   *
   * この結合は `src/DeclaredProjectionOwnership.test.js` が問う (アクセサ名が
   * 変わったら黙って「未宣言 0 個」に退化するため — 読まない欄は無い欄と同じ)。
   * @returns {Iterable<string>}
   */
  _sceneObjectIds() {
    return this._scene?.scene?.objects?.keys() ?? []
  }

  /** The one reading of a document this service adopts — with the arms at hand. */
  _validate(doc) { return validateContext(doc, { armOf: this._armOf }) }

  /**
   * Bring the tools that this document's checks are answered by, and read it once more when they are here (ADR-262).
   * Until then those checks cannot tell; nothing else waits. A document without such a check brings none.
   */
  _loadTools() {
    const doc = this._doc, loading = loadProofsOf(doc)
    loading?.then(() => {
      if (this._doc !== doc) return   // whoever put the newer one there asked for its tools
      this._validatorResult = this._validate(doc)
      this.emit('contextChanged', { doc, validatorResult: this._validatorResult, regenerated: false })
    })
  }

  /**
   * The bodies on the screen the document does not hold (ADR-197 D9).
   * @returns {Array<{id: string, name: string, writable: boolean, corners?: object[]}>}
   */
  bodiesOnlyOnScreen() {
    return [...this._undeclaredIds()].flatMap(id => {
      const body = this._bodyOf(this._scene.scene.objects.get(id))
      return body ? [{ id, ...body }] : []
    })
  }

  /** Everything on the screen that the document does not hold, by scene id. */
  idsOnlyOnScreen() { return [...this._undeclaredIds()] }

  _undeclaredIds() {
    const out = new Set()
    for (const id of this._sceneObjectIds()) {
      if (!this._projectedIds.has(id)) out.add(id)
    }
    return out
  }

  /**
   * 再生成の唯一の入口 (原則 #1) — 投影を差し替え、footprint を採り直す。
   *
   * `loadContext` / `applyContextDoc` / `adoptDoc` が別々に `importFromJson` を
   * 呼んでいると、保存の規則を持つ経路と持たない経路が生まれる。ADR-097 が pose で
   * 見つけたのと同じ形 (欠陥は規則を持つ経路ではなく**持たない経路**) なので、
   * 呼びを 1 本に畳む。
   *
   * @param {object} scene compileLayout 出力 (または空シーン)
   * @param {object} viewContext
   * @param {{preserveUndeclared?: boolean}} [opts]
   *   `false` = 全消し (文書の読み込み・破棄。投影が無いので保存する意味も無い)
   *   `onScreen` = ファイルが持っていた、画面だけの物 (ADR-243)。一緒に置き、footprint には入れない
   * @returns {Promise<object>} importFromJson の結果
   */
  async _projectScene(scene, viewContext, { preserveUndeclared = true, onScreen = null } = {}) {
    // Announced BEFORE the scene is cleared (ADR-164 D1): the clear drops every
    // projected entity — and with it the selection — even when the same ids come
    // straight back. Whoever owns the selection hears it here, on the event that
    // drops it, and re-selects after `contextChanged` (原則 #32).
    this.emit('projectionReplacing')
    const preserve = preserveUndeclared ? this._undeclaredIds() : null
    // A link is on the same terms as a thing (ADR-207): one the document did not project
    // stays, though the clear takes it with the end the document re-creates.
    const links = preserveUndeclared ? (this._scene.getLinks?.() ?? []).filter(l => !this._linkIds.includes(l.id)) : []
    const whole = onScreen ? withOnScreen(scene, onScreen) : { scene, ids: [] }
    const result = await this._scene.importFromJson(whole.scene, viewContext, { clear: true, preserve })
    if (links.length > 0) this._scene.restoreLinks(links)
    const live = new Set(this._sceneObjectIds())
    for (const id of [...(preserve ?? []), ...whole.ids]) live.delete(id)
    this._projectedIds = live
    return result
  }

  /**
   * Where the document holds the link `linkId` (`layout.constraints` index), or -1. A link's id
   * counts the constraints that are drawn, and one that names a thing waiting for a value is not
   * (ADR-206), so the place is found by the pair it joins: a pair is left out whole or not at all.
   */
  constraintIndexOfLink(linkId) {
    const drawn = this._compiled?.layoutDsl.constraints ?? []
    const at = drawn.findIndex((c, i) => linkIdForConstraint(i, c) === linkId)
    if (at < 0) return -1
    const samePair = c => c.source === drawn[at].source && c.target === drawn[at].target
    let left = drawn.slice(0, at).filter(samePair).length
    return this._doc.specification.layout.constraints.findIndex(c => samePair(c) && left-- === 0)
  }

  // ── Freshness-owning accessors (PHILOSOPHY #23) ────────────────────────────

  /** True once a context document has been loaded. */
  get loaded() { return this._doc !== null }

  /** @returns {ContextDoc|null} */
  getDoc()             { return this._doc }

  /**
   * The project as a file: the document, and beside it what is on the screen that the
   * document does not hold (ADR-243). Made anew on each call. Without a document it is
   * the screen alone (ADR-244 D3); null when there is nothing at all.
   * @returns {import('../types/context-file').ProjectFile|null}
   */
  getFile() {
    const onScreen = onScreenPart(this._scene.snapshotJson?.() ?? {}, { ids: this._undeclaredIds(), docLinkIds: this._linkIds })
    return onScreen ? { ...(this._doc ?? { version: CONTEXT_DSL_VERSION }), onScreen } : this._doc
  }

  getValidatorResult() { return this._validatorResult }
  getCompiled()        { return this._compiled }
  getRefToId()         { return this._refToId }
  getTraceByFrom()     { return this._traceByFrom }
  getConstraintToLinkId() { return this._constraintToLinkId }
  getLinkIds()         { return this._linkIds }

  // ── Document adoption (the single authoritative entry, PHILOSOPHY #1) ───────

  /**
   * Adopt a context document: validate → compile → import → rebuild bookkeeping.
   * Replaces the current scene (`{clear:true}`) — loading a context regenerates
   * the derived scene (ADR-049 invariant 9). Throws on validation / compile /
   * import failure; the caller surfaces it (PHILOSOPHY #11) — the service never
   * shows UI itself (PHILOSOPHY #3).
   *
   * What the file kept from the screen (`onScreen`, ADR-243) is put back beside it, and is
   * no part of the document held from here on.
   *
   * @param {object} source — Context DSL object (context/0.x)
   * @param {object} viewContext — { camera, renderer, container } for importFromJson
   * @returns {Promise<{imported:number, skipped:number}>}
   */
  async loadContext(source, viewContext) {
    // A retired relation word (`above` / `adjacent`) in the layout is read into
    // an unclaimed relation, its trace following it (ADR-168 S2-2), and a robot with no
    // flange gets one (ADR-275). The document held from here on is the moved one, so a
    // save writes the new form.
    const file = splitFile(source)
    if (isWithoutDocument(file)) return this.replaceWithScene(file.onScreen, viewContext, { opened: true })
    const { doc: said, onScreen } = file
    const doc = openedDoc(said)
    const validatorResult = this._validate(doc)
    if (!validatorResult.valid) {
      throw invalidDocument(validatorResult.errors)
    }
    // A document with no layout yet (an empty project, saved) opens as it was.
    const compiled = doc.specification === undefined ? null : compileContext(doc)   // throws on invalid doc

    // A requirements-only doc compiles to a layout with no renderable entities
    // (要求のみの文書の空レイアウト). LayoutValidator rejects
    // an empty `entities` array (a legitimate guard for the CLI layout path,
    // ADR-045), so derive an empty scene here rather than letting compileLayout
    // throw — an empty layout is a valid context, just not a 3-D one.
    const hasEntities = (compiled?.layoutDsl.entities ?? []).length > 0
    const scene = hasEntities ? compileLayout(compiled.layoutDsl) : this._emptyScene()

    // 文書を新しく読み込むのは投影の差し替えではなく**入れ替え**なので、
    // 未宣言の実体も含めて全部消える (ADR-131 — 保存するのは再生成のときだけ)。
    const importResult = await this._projectScene(scene, viewContext, { preserveUndeclared: false, onScreen })

    this._doc             = doc
    this._validatorResult = validatorResult
    this._compiled        = compiled
    this._rebuildDerivation(compiled)

    this.emit('contextLoaded', { doc, validatorResult, compiled, importResult, onScreen: onScreen !== null })
    this._loadTools()
    return importResult
  }

  /**
   * Re-derivation primitive: adopt a new document, re-validate, and (when
   * `regenerate`) re-compile + re-import + rebuild bookkeeping. Compilation runs
   * **before** any state mutation so a compile failure leaves the prior state
   * intact (no half-applied doc). Emits `contextChanged`, plus `conflictsChanged`
   * when the conflict set actually differs.
   *
   * @param {object} newDoc
   * @param {object} viewContext
   * @param {{regenerate?: boolean}} [opts]
   * @returns {Promise<object>} the new validator result
   */
  async applyContextDoc(newDoc, viewContext, { regenerate = false } = {}) {
    const validatorResult = this._validate(newDoc)
    // A decision, its undo, or a changed one can move what a `$variable` places
    // (ADR-206 D1). Asked here, once, so no command has to know it.
    regenerate ||= variableValuesInLayout(newDoc) !== variableValuesInLayout(this._doc)

    let compiled = this._compiled
    let scene    = null
    if (regenerate) {
      // A spec-less / authoring-stage doc (blank doc — ADR-051 Entry A) has no
      // layout to compile; a requirements-only doc compiles to an empty layout
      // (LayoutValidator rejects empty `entities`). Both derive an empty scene
      // here rather than letting compileContext / compileLayout throw — mirrors
      // loadContext / adoptDoc (PHILOSOPHY #11: never crash on a valid doc).
      if (newDoc.specification === undefined) {
        compiled = null
        scene    = this._emptyScene()
      } else {
        compiled = compileContext(newDoc)            // may throw — aborts before commit
        const hasEntities = (compiled.layoutDsl.entities ?? []).length > 0
        scene    = hasEntities ? compileLayout(compiled.layoutDsl) : this._emptyScene()
      }
    }

    const prevConflicts = this._validatorResult?.conflicts ?? []

    if (regenerate) {
      // 再生成 = 投影の差し替え。文書が作っていない実体は残す (ADR-131)。
      await this._projectScene(scene, viewContext)
      this._compiled = compiled
      if (compiled) {
        this._rebuildDerivation(compiled)
      } else {
        // No layout → no derivation bookkeeping (same reset as adoptDoc).
        this._refToId            = new Map()
        this._traceByFrom        = new Map()
        this._constraintToLinkId = new Map()
        this._linkIds            = []
      }
    }

    this._doc             = newDoc
    this._validatorResult = validatorResult

    this.emit('contextChanged', { doc: newDoc, validatorResult, regenerated: regenerate })
    this._loadTools()
    if (!conflictsEqual(prevConflicts, validatorResult.conflicts)) {
      this.emit('conflictsChanged', { conflicts: validatorResult.conflicts })
    }
    return validatorResult
  }

  // ── Screen adoption (ADR-159) ───────────────────────────────────────────────

  /** A copy of the projection footprint — for a snapshot that can restore it. */
  getProjectedIds() { return new Set(this._projectedIds) }

  /**
   * Adopt a document that now ALSO declares objects which were only on the screen
   * (ADR-159 D1). `afterDoc` came from `adoptSceneEntities`; `adoptedIds` are the
   * scene ids of those objects — since ADR-163 the whole connected component, not
   * one object (`planSceneAdoption`). Their old SpatialLinks need no handling here:
   * `_clearScene` drops any link with an end it does not preserve, and the
   * document's constraints project them again under compiled ids.
   *
   * Those ids are moved into the footprint BEFORE regenerating, so the projection
   * replaces them instead of preserving them beside a second copy (ADR-131: what
   * is not in the footprint survives). That is the only difference from an
   * ordinary doc edit, which is why this goes through `applyContextDoc` — the one
   * regeneration path — and works when no document was loaded yet: a first
   * adoption is a `contextChanged`, not a `contextLoaded`, because nothing was
   * swapped (the undo stack, selection and camera are the user's, not a load's).
   *
   * On failure the footprint is restored, so nothing is half-adopted.
   *
   * @param {ContextDoc} afterDoc
   * @param {Iterable<string>} adoptedIds
   * @param {object} viewContext
   * @param {ReadonlyMap<string, string>} [refOf]  scene id → document ref of what enters: a
   *   measurement of it, which stays on the screen, measures it under its new id
   * @returns {Promise<object>} the new validator result
   */
  async adoptFromScene(afterDoc, adoptedIds, viewContext, refOf = new Map()) {
    const before = new Set(this._projectedIds)
    for (const id of adoptedIds) this._projectedIds.add(id)
    try {
      const result = await this.applyContextDoc(afterDoc, viewContext, { regenerate: true })
      this._scene.renameNamed?.(new Map([...adoptedIds].flatMap(id => {
        const now = this._refToId.get(refOf.get(id) ?? '')
        return now && now !== id ? [[id, now]] : []
      })))
      return result
    } catch (err) {
      this._projectedIds = before
      throw err
    }
  }

  /**
   * Put back exactly the state an adoption replaced (ADR-159 D3 — the undo).
   *
   * The adopted objects were re-created under compiled ids, so regenerating the
   * previous document cannot bring the originals back (it never projected them).
   * The snapshot holds the whole serialized scene, so the restore is the scene the
   * user had, with its original ids — and `doc: null` is a legal target (the
   * adoption started the document).
   *
   * @param {{doc: object|null, sceneJson: object, projectedIds: Set<string>}} snapshot
   * @param {object} viewContext
   * @returns {Promise<void>}
   */
  async restoreSnapshot({ doc, sceneJson, projectedIds }, viewContext) {
    const compiled = doc && doc.specification !== undefined ? compileContext(doc) : null
    await this._projectScene(sceneJson, viewContext, { preserveUndeclared: false })
    this._projectedIds    = new Set(projectedIds)
    this._doc             = doc
    this._validatorResult = doc ? this._validate(doc) : null
    this._compiled        = compiled
    if (compiled) {
      this._rebuildDerivation(compiled)
    } else {
      this._refToId            = new Map()
      this._traceByFrom        = new Map()
      this._constraintToLinkId = new Map()
      this._linkIds            = []
    }
    this.emit('contextChanged', { doc, validatorResult: this._validatorResult, regenerated: true })
    this._loadTools()
  }

  // ── Blank-doc adoption (ADR-051 Phase 1) ────────────────────────────────────

  /**
   * Adopt a blank (no specification.layout) context document: validate → clear
   * the scene → set state → emit `contextLoaded`. Unlike `loadContext`, this
   * skips the compile / layout / import-from-layout pipeline because the doc has
   * no layout spec yet. The scene is cleared with an empty scene JSON so the user
   * starts from a clean 3-D view. Throws on validation failure.
   *
   * Called by `ContextController.selectTemplate('blank')` (the New Project gallery's
   * Empty Project card) for Entry A (ADR-051 §3).
   *
   * @param {ContextDoc} doc — blank Context DSL doc (createBlankDoc() output)
   * @param {object} viewContext — { camera, renderer, container }
   * @returns {Promise<{imported:number, skipped:number}>}
   */
  async adoptDoc(doc, viewContext) {
    const validatorResult = this._validate(doc)
    if (!validatorResult.valid) {
      throw invalidDocument(validatorResult.errors)
    }

    // Clear the scene without a layout compile step.
    const importResult = await this._projectScene(this._emptyScene(), viewContext, { preserveUndeclared: false })

    this._doc             = doc
    this._validatorResult = validatorResult
    this._compiled        = null
    this._refToId         = new Map()
    this._traceByFrom     = new Map()
    this._constraintToLinkId = new Map()
    this._linkIds         = []

    this.emit('contextLoaded', { doc, validatorResult, compiled: null, importResult })
    this._loadTools()
    return importResult
  }

  /**
   * Put a scene that came from no document in place of everything (ADR-242 D3): the
   * open document described the scene that goes, so it goes with it. Left open, its next
   * regeneration would set its own things among the new ones.
   *
   * Emits `contextLoaded` with `doc: null` — a project was opened, and it has no
   * requirements yet. A scene that cannot be read throws before anything is changed.
   *
   * @param {object} sceneJson  what `parseImportJson` returned
   * @param {object} viewContext
   * @param {{opened?: boolean}} [opts]  `opened`: a saved project nobody has written requirements for (ADR-244 D3)
   * @returns {Promise<{imported:number, skipped:number}>}
   */
  async replaceWithScene(sceneJson, viewContext, { opened = false } = {}) {
    const importResult = await this._projectScene(sceneJson, viewContext, { preserveUndeclared: false })
    this._projectedIds       = new Set()   // no document put any of it there
    this._doc                = null
    this._validatorResult    = null
    this._compiled           = null
    this._refToId            = new Map()
    this._traceByFrom        = new Map()
    this._constraintToLinkId = new Map()
    this._linkIds            = []
    this.emit('contextLoaded', { doc: null, validatorResult: null, compiled: null, importResult, onScreen: opened })
    return importResult
  }

  /** Does the open document say anything yet? False for none, and for the blank one of an empty project. */
  get saysSomething() {
    return Object.entries(this._doc ?? {}).some(([key, said]) =>
      key !== 'version' && key !== 'meta' && (Array.isArray(said) ? said.length > 0 : said != null))
  }

  // ── Authoring mutations (each yields a new doc — PHILOSOPHY #6) ─────────────

  /**
   * Apply a finished admissible edit (region / interval) to a requirement and
   * regenerate the scene. The pure `applyAdmissibleEdit` returns a new document;
   * this service performs the re-derivation side effects.
   *
   * @param {string} reqRef
   * @param {object} admissible — `{interval}` | `{region}` (ADR-050 §4.5 future: `{pose}`)
   * @param {object} viewContext
   * @param {{regenerate?: boolean}} [opts]  defaults to regenerating (geometry changed)
   * @returns {Promise<object>} the new validator result
   */
  applyAdmissible(reqRef, admissible, viewContext, { regenerate = true } = {}) {
    const newDoc = applyAdmissibleEdit(this._doc, reqRef, admissible)
    return this.applyContextDoc(newDoc, viewContext, { regenerate })
  }

  /**
   * Approve a Decision: mutate its status `proposed → agreed` in a new document.
   * The compiled layout is **invariant under this flip** — `$decision` markers
   * resolve to `decision.nominal` verbatim regardless of status — so the scene is
   * not regenerated (avoids the §7 full-recompile cost for a pure status change).
   * The conflict-matrix transition to `resolved` follows from the doc-derived
   * `approvedRefs` (ADR-049 Phase 4 backward-compat seam). Undoable via
   * `unapproveDecision` (§3.5).
   *
   * @param {string} ref — the Decision ref to approve
   * @param {{by: string|null, at: string, condition?: string}} said — one row of `approvals[]` (ADR-256)
   * @param {object} viewContext
   * @returns {Promise<object>}
   */
  approveDecision(ref, said, viewContext) {
    const p = this.applyContextDoc(approveDecision(this._doc, ref, said), viewContext)
    this.emit('decisionApproved', { ref })
    return p
  }

  /** Reverse of `approveDecision` (`agreed → proposed`) — the undo path (§3.5). */
  unapproveDecision(ref, at, viewContext) {
    return this.applyContextDoc(unapproveDecision(this._doc, ref, at), viewContext)
  }

  // ── Ownership / proposals / agenda (ADR-104) ────────────────────────────────
  //
  // These are the document's **single writer** for the ownership model: every
  // state transition in `docs/STATE_TRANSITIONS.md` §提案 / §議題 passes through
  // exactly one method here (PHILOSOPHY #1), and each is paired with its undo so
  // the CommandStack can hold it. The rules themselves live in the pure layer —
  // this service only sequences the side effects (PHILOSOPHY #3).

  /**
   * Declare (or clear) who owns a claim. Answers R10.
   * @param {string} reqRef
   * @param {string|null} owner — actor ref, `OWNER_NONE_DECLARED`, or null to un-declare
   */
  declareOwner(reqRef, owner, viewContext) {
    return this.applyContextDoc(declareOwner(this._doc, reqRef, owner), viewContext)
  }

  /**
   * Put a proposal on the table. No regeneration: a proposal changes no claim,
   * which is exactly why it is safe to make without anyone's key (ADR-104 D3).
   * @param {object} proposal — built by `makeProposal()`
   */
  proposeChange(proposal, viewContext) {
    const p = this.applyContextDoc(addProposal(this._doc, proposal), viewContext)
    this.emit('proposalRaised', { ref: proposal.ref })
    return p
  }

  /** Undo of `proposeChange` — history rewind, not withdrawal (which is kept). */
  unproposeChange(ref, viewContext) {
    return this.applyContextDoc(removeProposal(this._doc, ref), viewContext)
  }

  /** The proposer takes it back. Terminal, and kept in the record (D4). */
  withdrawProposal(ref, viewContext) {
    return this.applyContextDoc(withdrawProposal(this._doc, ref), viewContext)
  }

  /** Undo of `withdrawProposal`. */
  unwithdrawProposal(ref, viewContext) {
    return this.applyContextDoc(
      restoreProposalState(this._doc, ref, PROPOSAL_STATE.PROPOSED), viewContext)
  }

  /**
   * **Approve — claim + receipt in one document transform** (ADR-104 U1).
   *
   * Regenerates, because unlike a Decision status flip this moves a claim and
   * the claim drives geometry. `signature` comes from `signatureForProposal()`,
   * which derives it from the keyring — callers cannot hand in a `decidedBy`
   * they do not hold (U4).
   *
   * @param {string} ref
   * @param {{decidedBy: string[], keyCardinality: number, at: string, condition?: string}} signature
   */
  approveProposal(ref, signature, viewContext) {
    const p = this.applyContextDoc(
      approveProposal(this._doc, ref, signature), viewContext, { regenerate: true })
    this.emit('proposalApproved', { ref })
    return p
  }

  /**
   * Undo of `approveProposal` — unwinds claim, state and receipt together. A
   * line proposal also needs the approvers that approval added (ADR-165 D5),
   * so the command hands its signature back.
   */
  unapproveProposal(ref, viewContext, signature) {
    return this.applyContextDoc(unapproveProposal(this._doc, ref, signature), viewContext, { regenerate: true })
  }

  /**
   * Reject a proposal — terminal and kept. The claim does not move, so no
   * regeneration (ADR-165 §PR2 の俯瞰 C / D).
   * @param {string} ref @param {string[]} rejectedBy — from `rejectionGuards().by`
   */
  rejectProposal(ref, rejectedBy, viewContext) {
    const p = this.applyContextDoc(rejectProposal(this._doc, ref, rejectedBy), viewContext)
    this.emit('proposalRejected', { ref })
    return p
  }

  /** Undo of `rejectProposal`. */
  unrejectProposal(ref, viewContext) {
    return this.applyContextDoc(
      restoreProposalState(this._doc, ref, PROPOSAL_STATE.PROPOSED), viewContext)
  }

  /** Table a conflict — the human act that starts the record (D4). */
  tableConflict(ref, conflictRef, by, opts, viewContext) {
    const p = this.applyContextDoc(
      tableConflict(this._doc, ref, conflictRef, by, opts), viewContext)
    this.emit('conflictTabled', { ref, conflict: conflictRef })
    return p
  }

  /** Undo of `tableConflict`. */
  untableConflict(ref, viewContext) {
    return this.applyContextDoc(removeAgendaItem(this._doc, ref), viewContext)
  }

  /** The Decision that resolves this item's conflict, or null (0..1 — ADR-199). */
  decisionForItem(ref) {
    return decisionFor(this._doc, findAgendaItem(this._doc, ref)?.conflict)
  }

  /**
   * Settle a tabled conflict with every involved party's key, and its Decision
   * with it (ADR-199 D1). Terminal. Not regenerated: `$decision` markers read the
   * nominal whatever the status, and no marker can name a Decision written here.
   */
  settleAgendaItem(ref, signature, outcome, viewContext) {
    const p = this.applyContextDoc(settleAgendaItem(this._doc, ref, signature, outcome), viewContext)
    this.emit('agendaSettled', { ref })
    return p
  }

  /** Close a tabled conflict without a conclusion — also a receipt (D4). */
  closeAgendaItemUndecided(ref, closer, viewContext) {
    const p = this.applyContextDoc(closeAgendaItemUndecided(this._doc, ref, closer), viewContext)
    this.emit('agendaClosed', { ref })
    return p
  }

  /** Undo of `settleAgendaItem` — the item and its Decision together. */
  unsettleAgendaItem(ref, priorDecision, at, viewContext) {
    return this.applyContextDoc(unsettleAgendaItem(this._doc, ref, priorDecision, at), viewContext)
  }

  /** Undo of `closeAgendaItemUndecided`. */
  restoreAgendaItem(ref, viewContext) {
    return this.applyContextDoc(restoreAgendaState(this._doc, ref, AGENDA_STATE.OPEN), viewContext)
  }

  // ── Ownership reads (gates and projections) ─────────────────────────────────

  /**
   * May this keyring write this claim, and why (ADR-104 D3). One call returns
   * both — a caller that disables an affordance always has the reason to show
   * (PHILOSOPHY #11).
   */
  editPermission(keyring, target) {
    return editPermission(keyring, this._doc, target)
  }

  /** Every reason approving this proposal would be refused (G0 / G1 / G2). */
  approvalGuards(ref, keyring) {
    const proposal = findProposal(this._doc, ref)
    if (!proposal) return { ok: false, reasons: [`No proposal "${ref}".`], owner: undefined }
    return approvalGuards(this._doc, proposal, keyring)
  }

  /**
   * The signature for approving a proposal: the held keys intersected with the
   * claim's owner, plus the keyring's size at this moment (U4). Returns `null`
   * when the guards refuse — the same predicate decides both, so an approval
   * cannot be signed past its own gate.
   */
  signatureForProposal(ref, keyring) {
    const guards = this.approvalGuards(ref, keyring)
    if (!guards.ok) return null
    if (guards.line) {
      // ADR-165 D5: the approvers are the held keys among the end users still
      // missing; none required at all is "no approvers — recorded only".
      return {
        decidedBy: guards.approvers,
        keyCardinality: keyCardinality(keyring),
        noApproversRequired: guards.required.length === 0,
      }
    }
    return {
      decidedBy: signatureFor(keyring, [guards.owner]),
      keyCardinality: keyCardinality(keyring),
    }
  }

  /** Every reason rejecting this proposal would be refused, and who would reject. */
  rejectionGuards(ref, keyring) {
    const proposal = findProposal(this._doc, ref)
    if (!proposal) return { ok: false, reasons: [`No proposal "${ref}".`], by: [] }
    return rejectionGuards(this._doc, proposal, keyring)
  }

  /** Every reason `actorRef` cannot agree to the criteria line now (ADR-165 D5). */
  agreementGuards(actorRef, keyring) {
    return agreementGuards(this._doc ?? {}, actorRef, keyring)
  }

  /** The criteria line as the floor reads it: status, version, history, menu (ADR-165 D4 / D5). */
  criteriaLine() {
    return projectCriteriaLine(this._doc ?? {})
  }

  /** Every approval on record, by what was approved (ADR-256). @returns {import('../context/Approvals.js').ApprovalEntry[]} */
  approvalRecord() {
    return this._doc ? approvalRecord(this._doc, lineStatus(this._doc).agreedBy) : []
  }

  /** Every reason settling this agenda item would be refused. */
  settlementGuards(ref, keyring) {
    const item = findAgendaItem(this._doc, ref)
    if (!item) return { ok: false, reasons: [`No agenda item "${ref}".`], required: [], held: [], conflict: null, decision: null, undeclared: [] }
    const conflict = (this._validatorResult?.conflicts ?? []).find(c => c.ref === item.conflict)
    return settlementGuards(this._doc, item, conflict, keyring)
  }

  /** Whether this conflict can be raised for a decision, why not, and what it follows (#483). */
  raiseGuards(conflictRef) {
    const summary = Object.values(this.projectMatrix()?.variableSummary ?? {}).find(s => s.conflictRef === conflictRef)
    return raiseGuards(this._doc, conflictRef, { inConflict: !!summary, settled: !!summary && isSettled(summary) })
  }

  /** The signature for settling — every involved owner's key, or `null`. */
  signatureForSettlement(ref, keyring) {
    const guards = this.settlementGuards(ref, keyring)
    if (!guards.ok) return null
    return { decidedBy: guards.required, keyCardinality: keyCardinality(keyring) }
  }

  /** The agenda as a person sees it: tabled conflicts ∪ live proposals (D4). */
  projectAgenda() {
    return projectAgenda(this._doc ?? {}, this._validatorResult ?? {})
  }

  /**
   * What is left to resolve, by kind (ADR-104 D4). The header sums it in the view
   * (`view/OpenItems.js`, ADR-272); here the kinds stay apart.
   */
  agendaCounters() {
    return agendaCounters(this._doc ?? {}, this._validatorResult ?? {}, {
      openConflicts: this._doc ? this.projectOrder().filter(s => s.kind === 'conflict' && !isSettled(s)).map(s => s.ref) : [],
      questions: this._doc ? this.projectForm().length : 0,
      undeclaredOwners: undeclaredOwners(this._doc ?? {}).length,
    })
  }

  /**
   * The discovery aggregate as a `kind`-discriminated union (ADR-105 D2).
   *
   * The three counters above answer "how many"; this answers the question that
   * comes **first** — whether anything was counted at all. The axis is `loaded`
   * (a document was adopted), never `ctx.active` (the floor is open): closing the
   * overlay is not a reason for conflicts to stop existing (D4).
   *
   * Service glue only — `agendaCounters()` is untouched (ADR-104 D4 got the
   * contents right; what was missing was an address and a word for "not yet").
   */
  discoverySummary() {
    return discoverySummary({
      loaded:   this.loaded,
      counters: this.loaded ? this.agendaCounters() : null,
    })
  }

  /**
   * The shared-KPI aggregate as a `kind`-discriminated union (ADR-105 D3).
   *
   * Splits the two honest zeroes that `projectChecks()` returns as the same empty
   * array: **no checks declared** (the doc never asked) and **all pass** (it asked
   * and everything held). Printing "✓ all pass" for the former is a lie; printing
   * nothing is a Fixed-Slots violation (PHILOSOPHY #15).
   */
  checksSummary() {
    return checksSummary({
      loaded: this.loaded,
      checks: this.loaded ? this.projectChecks() : null,
      awaiting: (this._doc?.decisions ?? []).filter(d => d.status === 'proposed').length,
    })
  }

  /** Claims nobody has claimed ownership of — the counted case (D2). */
  undeclaredOwners() {
    return undeclaredOwners(this._doc ?? {})
  }

  // ── Pure-projection wrappers (approvedRefs derived from the doc) ────────────

  projectMatrix() {
    return projectConflictMatrix(this._doc, this._validatorResult, { approvedRefs: this._approvedRefs() })
  }
  /**
   * The resolution steps, each with the 3D things its decided value places
   * (ADR-201 D5). `placed` is always there: empty says nothing in 3D uses the
   * value; absent would say nobody looked.
   */
  projectOrder() {
    const uses = entitiesUsingDecisions(this._doc)
    const nameOf = new Map((this._doc?.specification?.layout?.entities ?? []).map(e => [e.ref, e.name ?? e.ref]))
    return projectResolutionOrder(this._doc, this._validatorResult, { approvedRefs: this._approvedRefs() })
      .map(step => ({
        ...step,
        placed: (uses.get(step.resolvedBy) ?? [])
          .map(ref => ({ ref, name: nameOf.get(ref), sceneId: this.sceneIdForRef(ref) })),
      }))
  }
  projectGhosts() {
    return projectRegionGhosts(this._doc, this._validatorResult, { approvedRefs: this._approvedRefs() })
  }
  projectForm() {
    return projectForm(this._validatorResult, this._doc)
  }

  /**
   * Acceptance-check display projection (ADR-062 Phase 4): the validator's
   * `checkResults` (pass / fail / blocked — the decided facts, ADR-053 §9)
   * joined with each check's predicate from the canonical doc so the panel can
   * derive the worst-margin meter from the baked measurement operands. Like the
   * provenance Gap join, the join is service glue — the validator owns the
   * verdicts, the doc owns the operands, and this is the one place holding both.
   * Presentation (meter curve, transition flash) stays client-derived
   * (CheckFeedbackMath); nothing here re-judges a predicate.
   */
  projectChecks() {
    const checks = this._checksOf(this._doc, this._validatorResult)
    if (!checks.some(c => c.status === 'blocked')) return checks.map(c => ({ ...c, waitsFor: null }))
    const layout = layoutForChecks(this._doc)
    return checks.map(c => ({ ...c, waitsFor: c.status === 'blocked' ? this._variableToTry(variableWaitedFor(c.predicate, layout)) : null }))
  }

  /**
   * The variable as something a slider can try (ADR-209), or null: a region has a value per
   * axis and is decided on the Floor tab only.
   * @param {string|null} ref
   * @returns {{ref: string, unit?: string}|null}
   */
  _variableToTry(ref) {
    const variable = (this._doc?.variables ?? []).find(v => v.ref === ref)
    const isRegion = !variable || variable.region
      || (this._doc.requirements ?? []).some(r => r.constrains?.includes(ref) && r.admissible?.region)
    return isRegion ? null : { ref, unit: variable.unit }
  }

  /**
   * What the try bar works on for one undecided variable (ADR-209): the scale of its slider and
   * where on it the checks waiting for it say yes. Null when the value is decided, nothing in 3D
   * waits for it, or it is a region.
   * @param {string} ref
   */
  trialOf(ref) {
    const variable = this._variableToTry(ref) && this._doc.variables.find(v => v.ref === ref)
    const conflict = { ref: `${CONFLICT_REF_PREFIX}${ref}`, variable: ref }
    if (!variable || this.conflictIsDecided(conflict.ref) || entitiesUsingVariable(this._doc, ref).length === 0) return null
    const checks = this.projectChecks()
    const waiting = checks.filter(c => c.waitsFor?.ref === ref)
    const scale = trialScale(this._doc, variable)
    const disagreeing = (this._validatorResult?.conflicts ?? []).find(c => c.ref === conflict.ref)
    return {
      conflict, unit: variable.unit, description: variable.description ?? null, scale,
      yes: scale && yesRanges(this._doc, conflict, waiting.map(c => c.predicate), scale),
      disputed: disagreeing !== undefined,
      wanted: Object.entries(disagreeing?.admissibleSets ?? {}).map(([requirement, set]) => (
        { requirement, by: this._doc.requirements.find(r => r.ref === requirement)?.by ?? requirement, set })),
      looks: waiting.flatMap(c => this._lookOf(c, checks) ?? []),
    }
  }

  /**
   * What the bar under the 3D view shows of the proposed value that is approved next on the way
   * to settling this variable (ADR-211), or null when none waits for approval.
   * @param {string} variable
   */
  approvalOf(variable) {
    const next = this._doc && stepToApprove(this.projectOrder(), variable)
    if (!next) return null
    const { step, left } = next
    const decision = this._doc.decisions.find(d => d.ref === step.resolvedBy)
    const nominals = decision.nominals ?? { [step.variables[0]]: decision.nominal }
    return {
      variable, left, decision: decision.ref, rationale: decision.rationale ?? null, by: decision.decidedBy ?? [], placed: step.placed,
      values: Object.entries(nominals).map(([ref, nominal]) => {
        const known = (this._doc.variables ?? []).find(v => v.ref === ref)
        return { ref, nominal, unit: known?.unit ?? null, description: known?.description ?? null }
      }),
    }
  }

  /**
   * What a camera's check looks at and what it could look at instead (ADR-210): the whole part
   * or one place on it. Null when there is no such choice: another kind of check, a part that
   * is not a box on the screen, or a camera already asked about both, one check each.
   * @param {object} check   a row of `projectChecks()`
   * @param {object[]} checks  all of them
   * @returns {{check: string, camera: string, partRef: string, partId: string, isPlace: boolean, placeRef: string|null}|null}
   *   `placeRef` — the place asked about, or one drawn before that can be asked about again
   */
  _lookOf(check, checks) {
    if (check.kind !== 'camera_sees') return null
    const places = this.lookPlaces()
    const partOf = ({ predicate }) => places.find(p => p.ref === predicate.target)?.partRef ?? predicate.target
    const { camera, target } = check.predicate
    const partRef = partOf(check)
    if (checks.filter(c => c.kind === 'camera_sees' && c.predicate.camera === camera && partOf(c) === partRef).length > 1) return null
    const partId = this.sceneIdForRef(partRef)
    const isBox = this._doc.specification.layout.entities.find(e => e.ref === partRef)?.type === 'Solid'
    if (partId === null || !isBox) return null
    const isPlace = target !== partRef
    return { check: check.ref, camera, partRef, partId, isPlace, placeRef: isPlace ? target : places.findLast(p => p.partRef === partRef && p.size)?.ref ?? null }
  }

  /**
   * What a value would do in the 3D view before it is decided (ADR-206 D2 / D3):
   * the things it places and the checks about them, judged in the document as if
   * the value were decided. The verdicts go nowhere but the row being decided —
   * the check counts stay those of the document.
   *
   * @param {object} conflict  live conflict
   * @param {number|object} nominal  a complete value
   * @returns {{things: import('../context/ValueTrial.js').TrialThing[], checks: object[], places: ReturnType<typeof trialPlaces>}}
   */
  tryValue(conflict, nominal) {
    const things = trialThings(this._doc, conflict, nominal)
    if (!things.some(t => !t.nowhere)) return { things, checks: [], places: [] }
    const doc = withTrial(this._doc, conflict, nominal)
    const judged = this._checksOf(doc, this._validate(doc))
    const checks = checksNaming(judged, things.map(t => t.ref))
    return { things, checks, places: trialPlaces(doc, judged.filter(j => checks.some(c => c.ref === j.ref))) }
  }

  /**
   * What stands for a requirement's KPI in the 3D view (ADR-226), with the values that are being tried, else
   * with the decided ones. Null = no such requirement.
   * One of the `checks` rows has a picture too, where it is one that can be drawn (`checkPictureOf`).
   * @param {string} ref
   * @param {{values?: import('../context/ManyTrial.js').Values|null, checks?: object[]|null, trial?: {conflict: object, nominal: number|Record<string, number>}|null}} tried
   *   `values` with the `checks` rows about them, or `trial` = the one value typed for a conflict
   * @returns {import('../context/KpiPicture.js').KpiPicture|null}
   */
  kpiPicture(ref, { values = null, checks = null, trial = null }) {
    const requirement = (this._doc?.requirements ?? []).find(r => r.ref === ref)
    const check = requirement ? null : checks?.find(c => c.ref === ref)
    if (!requirement && !check) return null
    const doc = values ? withValues(this._doc, values) : trial ? withTrial(this._doc, trial.conflict, trial.nominal) : this._doc
    if (check) return checkPictureOf(doc, check, checks, this._armOf)
    return kpiPictureOf(doc, requirement, checks ?? this._checksOf(doc, trial ? this._validate(doc) : this._validatorResult), this._armOf)
  }

  /**
   * How the values in the bar stand to being decided (ADR-219).
   * @param {import('../context/ManyTrial.js').Values} start  the decided ones, where there are any
   * @param {import('../context/ManyTrial.js').Values} values
   */
  standingOf(start, values) {
    return { decided: isDecided(this._doc, start), refusal: whyNotDecide(this._doc, values), along: decidedAlong(this._doc, values) }
  }

  /** The document with these values decided (ADR-219); it is not applied here. */
  decidedWith(values, { rationale, by, keyring, at, condition }) {
    return decideTogether(this._doc, values, { rationale, by, at, condition, keys: keyCardinality(keyring), conflicts: this._validatorResult.conflicts.map(c => c.ref) })
  }

  /** The sets of values kept to be compared (ADR-218), in the order they were kept. @returns {import('../context/ValueSets.js').ValueSet[]} */
  valueSets() { return this._doc?.valueSets ?? [] }

  /**
   * What the bar that tries several values at once works on (ADR-215), or null when the
   * document has none that can be moved. One alone is enough where it moves something (ADR-238) or a check asks with it (ADR-240):
   * what two requirements want of one value that does neither is decided on the Floor tab. `request` is what the worker is opened with.
   * `places` — by variable, the things whose place or shape it decides.
   * @returns {{knobs: import('../context/ManyTrial.js').Knob[], places: Record<string, {ref: string, name: string}[]>, request: object}|null}
   */
  manyTrialOf() {
    if (!this._doc) return null
    const knobs = knobsOf(this._doc)
    if (knobs.length === 0) return null
    if (knobs.length === 1 && (this._validatorResult.conflicts.some(c => c.ref === `${CONFLICT_REF_PREFIX}${knobs[0].ref}`) || !this._changesAnything(knobs[0].ref))) return null
    const places = Object.fromEntries(knobs.map(k => [k.ref, entitiesUsingVariable(this._doc, k.ref).map(e => ({ ref: e.ref, name: e.name ?? e.ref }))]))
    return { knobs, places, request: this.askingRequest() }
  }

  /** What a `ManyTrialSession` is opened with to be asked about this document. */
  askingRequest() {
    const models = new Set((this._doc.specification?.layout?.entities ?? []).flatMap(e => e.robotModel ?? []).filter(isRobotModelId))
    const arms = Object.fromEntries(this._armOf ? [...models].map(id => [id, this._armOf(id)]) : [])
    return { kind: 'open', doc: this._doc, arms, waiting: this._validatorResult.blockedChecks.map(b => b.check), unseen: this.bodiesOnlyOnScreen() }
  }

  /** Does a value move something, or does a check ask with it? @param {string} variable */
  _changesAnything(variable) {
    return entitiesUsingVariable(this._doc, variable).length > 0 || (this._doc.acceptance ?? []).some(c => variablesReadIn(c.predicate, this._doc).has(variable))
  }

  /**
   * What these values would do in the 3D view: the things that move, and the tools that change.
   * Nothing is judged here and nothing is written.
   * @param {import('../context/ManyTrial.js').Values} values
   * @returns {{things: import('../context/ValueTrial.js').TrialThing[], tools: {ref: string, mount: object, hand: object|null, carried: Map<string, import('../domain/carriedFrames.js').Pose>}[]}}
   *   `carried` — what hangs on the flange, the hand and a hand camera, by ref, measured from it
   */
  drawnWith(values) {
    const tried = withValues(this._doc, values)
    const entities = layoutForChecks(tried)?.entities ?? []
    const frames = entities.map(e => ({ id: e.ref, parentId: e.parentRef ?? null, position: e.position, rotation: e.rotation }))
    const tools = entities.filter(isRobotFlangeFrame).flatMap(flange => {
      const tcp = tcpOfRobot(entities, flange.parentRef), on = tcp && poseOnFlange(entities, tcp)
      return on ? [{ ref: tcp.ref, mount: { translation: on.position, rotation: on.rotation }, hand: resolveHand(tcp.hand).hand ?? null, carried: carriedFrames(flange.ref, frames) }] : []
    })
    return { things: changedThings(this._doc, tried), tools }
  }

  /** What only the real machine can tell, and which answers stand on it (ADR-228 D4). */
  machineNumbersOf() { return machineNumbers(this._doc) }

  /** The tray the carried part lies in, and how the parts lie there (ADR-229), or null. @returns {{ref: string, name: string, arrangement: string|null}|null} */
  holderOfCarried() {
    const carry = this._doc && cycleAsked(this._doc)?.carry
    const holder = carry && holderOf(layoutForChecks(this._doc), carry.predicate.target)
    const written = holder && this._doc.specification.layout.entities.find(e => e.ref === holder.ref)
    return holder ? { ref: holder.ref, name: holder.name ?? holder.ref, arrangement: holder.flowNode?.arrangement ?? null, seed: seedOf(holder.flowNode), lean: canLean(written, holder) ? leanOf(written.rotation) : null } : null
  }

  /** What closes each jaw, air or a motor (ADR-228 D3). */
  jawDrivesOf() { return jawDrives(this._doc) }

  /** The numbers these values decide without a slider of their own (ADR-227 D1). @param {import('../context/ManyTrial.js').Values} values */
  followingOf(values) { return followingNumbers(this._doc, values) }

  /**
   * The answers to these values as the bar shows them, in the document's order: a requirement
   * with what its number comes to, a check as every panel shows one.
   * @param {import('../context/ManyTrial.js').Values} values
   * @param {[string, import('../context/ManyTrial.js').Answer][]} answers
   */
  rowsOfMany(values, answers) {
    const byId = new Map(answers), tried = withValues(this._doc, values)
    return {
      requirements: (this._doc.requirements ?? []).filter(r => byId.has(r.ref)).map(requirement => ({ ref: requirement.ref, requirement, ...byId.get(requirement.ref) })),
      checks: (this._doc.acceptance ?? []).filter(c => byId.has(c.ref)).map(c => this._checkRow({ check: c.ref, ...byId.get(c.ref) }, tried)),
    }
  }

  /**
   * The pose an answer is shown with, as a question for a proof function (ADR-259).
   * @param {object} check  a row of `rowsOfMany(values, …)` for which `poseClaimOf` is not null
   * @param {import('../context/ManyTrial.js').Values} values
   */
  poseQuestionOf(check, values) {
    return poseQuestion(check, layoutForChecks(withValues(this._doc, values)), this._armOf, this.bodiesOnlyOnScreen())
  }

  /**
   * The cameras the document knows and the screen does not have yet, because where they
   * stand waits for a value (ADR-206 D1). A check can name one before that value is decided.
   * @returns {{ref: string, label: string}[]}
   */
  camerasNotDrawn() {
    return (this._doc?.specification?.layout?.entities ?? [])
      .filter(e => cameraDeclarationOf(e) !== null && this.sceneIdForRef(e.ref) === null)
      .map(e => ({ ref: e.ref, label: e.name ?? e.ref }))
  }

  /**
   * The document's places to look at (ADR-208): the scene id of each, the part it is on
   * (however many frames lie between), and the widest margin a check asks for it.
   * @returns {{ref: string, id: string|null, partRef: string|null, name: string, size: number[]|null, margin: number|null}[]}
   */
  lookPlaces() {
    const entities = this._doc?.specification?.layout?.entities ?? []
    const byRef = new Map(entities.map(e => [e.ref, e]))
    const partOf = e => {
      const parent = byRef.get(e.parentRef)
      return parent?.type === 'CoordinateFrame' ? partOf(parent) : parent?.ref ?? null
    }
    return entities.filter(isLookPlace).map(e => ({
      ref: e.ref, id: this.sceneIdForRef(e.ref), partRef: partOf(e), name: e.name, size: e.lookArea.size ?? null,
      margin: Math.max(0, ...checksAbout(this._doc, e.ref).map(c => c.predicate.margin ?? 0)) || null,
    }))
  }

  /**
   * The document's places to put a part down (ADR-214), by scene id, with the other
   * directions each accepts (`null` = nobody said).
   * @returns {{ref: string, id: string|null, name: string, turns: number[]|null}[]}
   */
  putPlaces() {
    return (this._doc?.specification?.layout?.entities ?? []).filter(isPutPlace)
      .map(e => ({ ref: e.ref, id: this.sceneIdForRef(e.ref), name: e.name, turns: e.putPlace.turns ?? null }))
  }

  /** Whether a decision already carries this conflict's value. */
  conflictIsDecided(conflictRef) { return decisionFor(this._doc, conflictRef) !== null }

  /** The names of the 3D things a variable's value places; empty says nothing uses it (ADR-206). */
  namesPlacedBy(variable) {
    return entitiesUsingVariable(this._doc, variable).map(e => e.name ?? e.ref)
  }

  _checksOf(doc, validatorResult) {
    const unseen = this.bodiesOnlyOnScreen(), found = new Map()
    return (validatorResult?.checkResults ?? []).map(judged => this._checkRow(this._judgedOnScreen(judged, unseen, doc, found), doc))
  }

  /** One check of a document with its answer, as every panel reads it. */
  _checkRow(r, doc) {
    const predicate = this._predicateOf(r.check, doc)
    const named = (ref, is) => doc.specification?.layout?.entities?.find(e => e.ref === ref && is(e))?.name ?? null
    return {
      ref:        r.check,
      status:     r.status,
      violations: r.violations ?? [],
      blockedBy:  r.blockedBy ?? [],
      needs:      r.needs ?? [],      // ADR-197 D4 — declarations to set on the thing, not questions
      takeIn:     r.takeIn ?? false,  // ADR-197 D9 — a press can bring what is unseen into the document
      detail:     r.detail ?? null,
      kind:       predicate?.kind ?? null,
      placeName:  named(predicate?.target, isLookPlace),   // ADR-208 — null = not about a place to look at
      putName:    named(predicate?.place, isPutPlace),     // ADR-214 — null = not about a place to put down
      screenNames: screenNamesOf(doc.specification?.layout?.entities ?? []),   // ADR-238
      predicate,
      tied:       tiedNumbers((doc.acceptance ?? []).find(c => c.ref === r.check)?.predicate),   // ADR-240 — the numbers it asks with that a value decides
    }
  }

  /** What a check asks, its numbers read from the document's values (ADR-215 D3). */
  _predicateOf(checkRef, doc) {
    const predicate = (doc?.acceptance ?? []).find(c => c.ref === checkRef)?.predicate ?? null
    return predicate && typeof predicate === 'object' ? predicateForChecks(predicate, doc) : predicate
  }

  /**
   * `withUnseenBodies`, and `withNearest` (`found` is shared by the checks of one document), kept while neither the verdict nor what is on the screen
   * changed: the panel and the summary both read it, and judging again costs a survey.
   */
  _judgedOnScreen(judged, unseen, doc, found) {
    const key = JSON.stringify(unseen)
    const kept = this._onScreen.get(judged)
    if (kept?.key === key) return kept.result
    const predicate = this._predicateOf(judged.check, doc)
    const layout = layoutForChecks(doc)
    const result = withUnseenBodies(withNearest(predicate, layout, this._armOf, found, judged), unseen, more => judgeInLayout(predicate, layout, this._armOf, more))
    this._onScreen.set(judged, { key, result })
    return result
  }

  /**
   * The document's declared relations read against its own layout (ADR-168 S1b):
   * per side the state, the per-axis status and the looked-up mobility, the
   * claim conflicts, and the poses they were read from. `null` until a document
   * is loaded — "no document" and "no relations" are different answers (原則 #31).
   *
   * Read from the COMPILED layout, the same one the scene was projected from, so
   * the status and its picture agree with the document; a mesh moved on screen
   * afterwards is not re-read here (the document is the authority — ADR-050).
   */
  arrangementReport() {
    if (!this._doc) return null
    return reportArrangements(
      this._compiled?.layoutDsl ?? { entities: [] },
      this._doc.arrangements ?? [],
      this._doc.actors ?? [],
    )
  }

  // ── Why-rooted 5W1H tree / φ⁻¹ provenance recovery (ADR-052) ────────────────

  /**
   * The Why-rooted 5W1H tree of the loaded document (ADR-052 §2.1). Pure
   * projection over the canonical doc — `null` until a doc is loaded.
   */
  whyTree() {
    return this._doc ? buildWhyTree(this._doc) : null
  }

  /**
   * A one-line natural-language overview of the whole Why tree (ADR-052 Phase 4 —
   * the doc → NL return leg). `null` until a doc is loaded.
   * @param {{lang?:'ja'|'en'}} [opts]
   * @returns {string|null}
   */
  whyTreeNarrative(opts = { lang: 'en' }) {
    return this._doc ? narrateWhyTree(this.whyTree(), opts) : null
  }

  /**
   * φ⁻¹ — recover the Why provenance of a derived scene entity from its scene
   * entity id (ADR-052 §2.2). Reverses the `_refToId` map to obtain the canonical
   * layout ref, then delegates to the pure `recoverProvenance`. Returns `null`
   * when no doc is loaded; the recovery result's `found:false` when the id is not
   * a context-derived entity.
   *
   * The returned object additionally carries a `gaps` array: the measured-vs-target
   * **Gap** is an R6 output owned by `validateContext` (keyed `conflict_<variable>`),
   * which the pure `recoverProvenance` deliberately does NOT re-implement (it returns
   * the constrained `variables` instead — PHILOSOPHY #3 / ProvenanceTree contract).
   * The service holds the validator result, so it joins the gap in here by variable
   * ref — the one place that owns both halves.
   *
   * @param {string} sceneId — a scene entity id (as held by SceneService)
   * @param {{lang?:'ja'|'en'}} [opts]  narration language (default en)
   * @returns {object|null}
   */
  recoverProvenance(sceneId, opts = { lang: 'en' }) {
    if (!this._doc) return null
    const ref  = this._refForSceneId(sceneId)
    const prov = recoverProvenance(this._doc, ref ?? sceneId)

    // Join the R6 Gap by variable ref (validateContext owns the gap; this is glue,
    // not pure logic). Whether it is settled is read as the floor reads it — a
    // Decision that is only proposed is waiting, not done (#483 / #499).
    const byVar = new Map((this._validatorResult?.conflicts ?? []).map(c => [c.variable, c]))
    const stepOf = new Map(
      projectResolutionOrder(this._doc, this._validatorResult, { approvedRefs: this._approvedRefs() }).map(s => [s.ref, s]))
    const gaps = prov.variables
      .map(v => byVar.get(v))
      .filter(Boolean)
      .map(c => {
        const step = stepOf.get(c.ref)
        return { variable: c.variable, gap: c.gap, resolution: step.resolution, resolved: isSettled(step) }
      })

    // doc → NL: render the recovered Why (with the joined gaps) as prose. This is
    // the visible φ⁻¹ return leg of the NL ⇄ doc round-trip (ADR-052 Phase 4).
    const withGaps = { ...prov, gaps }
    return { ...withGaps, narrative: narrateProvenance(withGaps, opts) }
  }

  /**
   * Public read of the reverse map: **is this scene entity declared, and under
   * what name?** (ADR-129 D1)
   *
   * Exposed because the write side needs the same answer the read side has had
   * since ADR-047 — a pose write-back has to know whether the thing being moved
   * is the document's or the session's. Kept as a delegation to the private
   * reverse lookup so there is still exactly one implementation (§1.1).
   *
   * @param {string} sceneId
   * @returns {string|null} layout ref, or null when the entity is undeclared
   */
  refForSceneId(sceneId) {
    return this._refForSceneId(sceneId)
  }

  /**
   * Forward read of the same map: the scene id the current projection gave a
   * layout ref, or null. A ref outlives the instance (ADR-129) — this is how a
   * caller finds "the same object" again after a re-projection gave it a new id
   * (ADR-159's adoption re-creates screen objects under compiled ids).
   * @param {string} ref
   * @returns {string|null}
   */
  sceneIdForRef(ref) {
    return this._refToId.get(ref) ?? null
  }

  /** Reverse `_refToId` (scene entity id → canonical layout ref). */
  _refForSceneId(sceneId) {
    for (const [ref, id] of this._refToId) if (id === sceneId) return ref
    return null
  }

  /**
   * The SCENE entities a shared design variable constrains (ADR-107 D5) — the
   * chain a variable selection claims at DIMMED so the entities the number is
   * about do not vanish while it is being inspected.
   *
   * The reachability half is pure (`entityRefsConstrainedByVariable`); this
   * method owns only the ref → scene-id half, which is the same `_refToId`
   * bookkeeping φ⁻¹ uses. Refs with no derived entity (a doc whose layout was
   * never compiled) are dropped rather than guessed.
   *
   * @param {string} varRef — a `variables[].ref`
   * @returns {string[]} scene entity ids, deterministic order
   */
  entitiesConstrainedBy(varRef) {
    if (!this._doc) return []
    return entityRefsConstrainedByVariable(this._doc, varRef)
      .map(ref => this._refToId.get(ref))
      .filter(Boolean)
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  /** Rebuild the ref / trace / link bookkeeping from a compiled context. */
  /** An empty scene-JSON payload (no objects/links) — a context with no
   *  renderable layout (blank doc or requirements-only doc) imports this. */
  _emptyScene() {
    return {
      version:        SCENE_JSON_VERSION,
      objects:        [],
      links:          [],
      transformGraph: { nodes: [], edges: [] },
    }
  }

  _rebuildDerivation(compiled) {
    const layoutDsl = compiled?.layoutDsl ?? { entities: [] }   // no layout: nothing is derived
    this._refToId = buildRefMap(layoutDsl.entities)

    this._constraintToLinkId = new Map()
    ;(layoutDsl.constraints ?? []).forEach((c, i) => {
      this._constraintToLinkId.set(`constraint:${c.source}→${c.target}`, linkIdForConstraint(i, c))
    })
    this._linkIds = (layoutDsl.constraints ?? []).map((c, i) => linkIdForConstraint(i, c))

    this._traceByFrom = new Map()
    for (const link of compiled?.trace ?? []) {
      if (!this._traceByFrom.has(link.from)) this._traceByFrom.set(link.from, [])
      this._traceByFrom.get(link.from).push(link.to)
    }
  }

  /** A new document with `ref`'s Decision status set to `status` (immutable). */
  /** Refs of Decisions currently approved (agreed/signed) — the projection gate. */
  _approvedRefs() {
    return approvedDecisionRefs(this._doc)
  }
}

/** Structural equality of two conflict arrays (by variable + gap signature). */
function conflictsEqual(a, b) {
  if (a.length !== b.length) return false
  const sig = c => `${c.variable}|${JSON.stringify(c.gap ?? null)}|${c.resolvedBy ?? ''}`
  const sa = a.map(sig).sort()
  const sb = b.map(sig).sort()
  return sa.every((s, i) => s === sb[i])
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
