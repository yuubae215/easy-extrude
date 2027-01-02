// @ts-nocheck
/**
 * ContextController — production Context-first overlay coordinator (ADR-050 §4).
 *
 * Where ContextDemoController drives the hard-coded tutorial story, this
 * controller operates on the **canonical document owned by ContextService** and
 * persists its edits through it. Like PlaceToolController it is a persistent
 * overlay coordinator, NOT a `setMode()` FSM state (ADR-050 §4.2 / ADR-047 §2.1):
 * orbit / select / grab stay live underneath, and the overlay carries requirement
 * state that would tangle uselessly with geometry-edit sub-states.
 *
 * Scope:
 *   - Phase 2 — Negotiation (data only): `enterNegotiation()` projects the conflict
 *     matrix + resolution order; `approveDecision(ref)` is undoable through
 *     `createApproveDecisionCommand` (doc mutation `status: proposed → agreed`).
 *   - Phase 3 — Authoring + region ghosts (3D, ADR-050 §6/§4.5):
 *       · `enterAuthoring()` drives `RegionAuthoringWidget`s over the loaded doc's
 *         single-variable region requirements. A live drag recolours only
 *         (optimistic — PHILOSOPHY #7) against a cloned edit context; on pointer-up
 *         the finished edit is committed once through `createEditAdmissibleCommand`
 *         so the whole drag is a single **undoable** doc mutation that regenerates
 *         the derived scene (ADR-050 §3.5, §7 — full regen deferred to drag end).
 *       · `enterRegionGhost()` overlays each actor's admissible footprint in its
 *         persona colour (`RegionGhostView`, the read-only output projection) and
 *         mirrors the conflict-matrix persona filter into 3-D ghost dimming.
 *
 * Re-projection is event-driven: the controller subscribes to ContextService's
 * `contextChanged` (emitted by approval / region edit / undo / redo) and repaints
 * from there — approve / undo / redo all flow through one path (PHILOSOPHY #5).
 *
 * All side effects live here (PHILOSOPHY #3); projection / validation stay in the
 * pure `src/context/*` layer, reached through ContextService (or directly for the
 * live-drag recolour, which must not mutate the canonical doc). The widgets and
 * ghost views are solely owned here (PHILOSOPHY #4/#9): created on enter, disposed
 * on exit.
 */
import * as THREE from 'three'
import { useUIStore } from '../store/uiStore.js'
import { SCREEN_CLAIM } from '../view/ScreenClaim.js'
import { ANSWER_KIND } from '../context/FormProjection.js'
import { signedNow } from '../command/signedNow.js'
import { addApproval, whyNotAdd, whyNotApprove } from '../context/Approvals.js'
import { createApproveDecisionCommand } from '../command/ApproveDecisionCommand.js'
import { createEditAdmissibleCommand } from '../command/EditAdmissibleCommand.js'
import { createAnswerQuestionCommand } from '../command/AnswerQuestionCommand.js'
import { createAddDocEntryCommand } from '../command/AddDocEntryCommand.js'
import { createDocEditCommand } from '../command/DocEditCommand.js'
import { createProposeChangeCommand } from '../command/ProposeChangeCommand.js'
import { createApproveProposalCommand } from '../command/ApproveProposalCommand.js'
import { createWithdrawProposalCommand } from '../command/WithdrawProposalCommand.js'
import { createRejectProposalCommand } from '../command/RejectProposalCommand.js'
import { createTableConflictCommand } from '../command/TableConflictCommand.js'
import { createSettleAgendaCommand, createCloseUndecidedCommand } from '../command/CloseAgendaCommand.js'
import { EDIT_PERMISSION, TARGET_KIND, isOwnerlessDeclared, declareZoneOwner } from '../context/Ownership.js'
import { makeProposal, PROPOSAL_REF_PREFIX } from '../context/Proposal.js'
import { AGENDA_REF_PREFIX, AGENDA_SOURCE, outcomeProblems } from '../context/Agenda.js'
import { decisionWords, unitOfVariable, valueWords } from '../view/RangeWords.js'
import { validateContext } from '../context/ContextValidator.js'
import { projectResolutionOrder, approvedDecisionRefs } from '../context/PersonaProjection.js'
import { applyAdmissibleEdit } from '../context/ContextEditModel.js'
import { applyQuestionAnswer } from '../context/FormApplication.js'
import { withEndUserStance, endUsersOf } from '../context/ActorStance.js'
import { criteriaSliceOf, recordTrial, trialGuards, chooseCandidate, HEARING_STEP } from '../context/CriteriaHearing.js'
import {
  currentLine, isFrozenLineTarget, readMargin, marginReadGuards, MARGIN_KIND,
  lineVersion, marginAtVersion, marginReassessGuards, withReassessedMargin,
} from '../context/CriteriaLine.js'
import {
  wireLineOf, isAnswerForLine, lineWithChange, seenSnapshotOf, marginOf,
} from '../context/CriteriaTrialWire.js'
import {
  createBlankDoc, addActor, addFact, addVariable, addRequirement,
  updateActor, updateVariable, updateRequirement, removeDocEntry,
  setEntityGraspFeature, setEntityGraspTcp, setEntityGraspLift, removeEntityGraspRelation, setEntityPose, addConstraint, removeConstraint, setFrameParent, setPlacedOn, setLineFields, setEntityHand, setEntityRobotModel, setEntityTransfers, setEntityFlowNode, setEntityCamera, setEntityMassDeclaration,
  adoptSceneEntities, addCheck, setCheckValue, setCheckTarget, addLookPlace, setLookArea, setPutPlace, removeLookPlace, setEntityName, checksAbout, docDeclaresEntity, claimArrangement, claimUnclaimed,
} from '../context/DocBuilder.js'
import { assertTransferEndpoints } from '../domain/transfer.js'
import { sensingCheckFor, asksWhatIsAround } from '../context/SensingCheckOffers.js'
import { notReadWhole, unknownFields } from '../context/UnknownFields.js'
import { isModelFile } from '../context/OnScreenPart.js'
import { planSceneAdoption, planAdoptionOf, adoptionRefusalMessage, adoptionToast, sceneStartToast } from '../domain/sceneAdoption.js'
import { createAdoptFromSceneCommand } from '../command/AdoptFromSceneCommand.js'
import { declaredPoseOf, tidyPose, POSE_ENTITY_KIND } from '../domain/declaredPose.js'
import { layoutForChecks } from '../context/LayoutReferences.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { sizeOfCorners, middleOfCorners } from '../domain/hollowBody.js'
import { robotFrom, trayOf, whyNotTray, writeTray } from '../context/TrayValue.js'
import { boxDrawn, boxOf, movesInto, standingOf, whyNotDrawn, writeBox } from '../context/DrawnRange.js'
import { DrawnBoxController } from './DrawnBoxController.js'
import { DrawnBoxView } from '../view/DrawnBoxView.js'
import { linkPosition, unlinkPosition, whyNotPosition, readAxes, heldBack, AXES } from '../context/PositionValue.js'
import { NUMBER_UNIT, linkableValues, freeValueName } from '../context/NumberValue.js'
import { setPulledSize, linkSize, unlinkSize, whyNotSize, readSizes, staysAtJoint, isCarried } from '../context/SizeValue.js'
import { linkTurn, unlinkTurn, whyNotTurn, readTurns } from '../context/TurnValue.js'
import { linkCheckNumber, unlinkCheckNumber, whyNotCheckNumber, askTheSame, kindOfNumber } from '../context/CheckNumberValue.js'
import { measuredFrom, solidsInWorld } from '../domain/placedOnFrame.js'
import { solidRefOfSceneId } from '../layout/LayoutDecompiler.js'
import { isOriginFrame } from '../domain/originFrame.js'
import { toolMountEditBlockedReason } from '../domain/robotTool.js'
import { Solid }            from '../domain/Solid.js'
import { CoordinateFrame }  from '../domain/CoordinateFrame.js'
import { AnnotatedPoint }   from '../domain/AnnotatedPoint.js'
import { AnnotatedLine }    from '../domain/AnnotatedLine.js'
import { AnnotatedRegion }  from '../domain/AnnotatedRegion.js'
import { withTrafficField } from '../domain/traffic.js'
import { createSetRouteTrafficCommand } from '../command/SetRouteTrafficCommand.js'

/**
 * シーン実体 → Layout DSL の種名 (ADR-129 D1)。
 *
 * `instanceof` の鎖はここ 1 本だけ。宣言表そのものは THREE 非依存の
 * `domain/declaredPose.js` に住み (node の test runner が読めるように)、
 * クラスとの結びつけだけをこちら側が持つ。未知のクラスは **null** を返し、
 * 呼び手が「宣言できない種」として扱う — ここで既定の種へ倒すと、
 * 姿勢の意味を取り違えたまま文書に書き込む。
 */
function poseKindOf(obj) {
  if (obj instanceof Solid)           return POSE_ENTITY_KIND.SOLID
  if (obj instanceof CoordinateFrame) return POSE_ENTITY_KIND.COORDINATE_FRAME
  if (obj instanceof AnnotatedPoint)  return POSE_ENTITY_KIND.ANNOTATED_POINT
  if (obj instanceof AnnotatedLine)   return POSE_ENTITY_KIND.ANNOTATED_LINE
  if (obj instanceof AnnotatedRegion) return POSE_ENTITY_KIND.ANNOTATED_REGION
  return null
}
import { getTemplateMeta, exampleFiles } from '../context/TemplateCatalog.js'
import { canonicalForm } from '../context/CanonicalForm.js'
import { structurePreview } from '../view/TemplatePreviewMath.js'
import { layoutCountOf } from '../view/LayoutPresence.js'
import { compileContext } from '../context/ContextCompiler.js'
import { buildRefMap } from '../layout/LayoutCompiler.js'
import { OpeningPreviewView, frameOfCorners } from '../view/OpeningPreviewView.js'
import { openingFit, openingRange } from '../view/OpeningMath.js'
import {
  WIZARD_CATALOG, CELL_INTAKE_WIZARD, CRITERIA_HEARING_WIZARD,
  startWizard, nextWizardState, prevWizardState, wizardStepGaps,
} from '../context/WizardCatalog.js'
import {
  getParametricAsset, clampParams, instantiateAsset, applyAssetCommit,
} from '../context/ParametricAssets.js'
import { ParametricPreviewView } from '../view/ParametricPreviewView.js'
import { RegionAuthoringWidget } from '../view/RegionAuthoringWidget.js'
import { RegionGhostView, personaColor } from '../view/RegionGhostView.js'
import { SELECTION_KIND, variableRef } from '../domain/selection.js'
import { regionResolveTransitions } from '../view/RegionGhostMath.js'
import { RegionResolveEffect } from '../view/RegionResolveEffect.js'
import { UncertaintyGhostView } from '../view/UncertaintyGhostView.js'
import { TrialView } from '../view/TrialView.js'
import { KpiPictureView } from '../view/KpiPictureView.js'
import { KpiPictureController } from './KpiPictureController.js'
import { CyclePartView } from '../view/CyclePartView.js'
import { withArrangement, withSeed } from '../context/LyingPlaces.js'
import { isSeed } from '../robotics/lots.js'
import { keepValues, noteValueSet, removeValueSet, sameValues } from '../context/ValueSets.js'
import { orderOf, withOrder } from '../context/PlanOrder.js'
import { MOST_LEAN, withLean } from '../context/TrayLean.js'
import { canStand, withDriveKind, withNumber } from '../context/MachineNumbers.js'
import { frictionOf, pairById } from '../domain/frictionPairs.js'
import { ManyTrialController } from './ManyTrialController.js'
import { OutcomeController } from './OutcomeController.js'
import { EquipmentController } from './EquipmentController.js'
import { FLOOR_SIZE, FLOOR_STANCE, SHEET, floorStance, sheetInFront } from '../view/FloorSheet.js'
import { FLOOR_TAB } from '../view/FloorTabs.js'
import { PROPERTIES_GROUP } from '../view/PropertiesGroups.js'
import { isNarrowViewport } from '../view/Viewport.js'
import { standingsOf } from '../view/VariableStanding.js'
import { DOC_INTAKE_TAB, DOC_INTAKE_FOCUS } from '../view/DocIntake.js'
import { middleOf } from '../context/TrialRange.js'
import conflictContext from '../../examples/cell_conflict_context.json' with { type: 'json' }
import regionContext from '../../examples/cell_region_context.json' with { type: 'json' }
import phase2Context from '../../examples/cell_phase2_context.json' with { type: 'json' }
import togetherContext from '../../examples/cell_together_context.json' with { type: 'json' }
import suctionContext from '../../examples/cell_suction_context.json' with { type: 'json' }
import roboticsContext from '../../examples/cell_robotics_context.json' with { type: 'json' }
import { glossary, TERM } from '../view/Glossary.js'
import { toastReason } from '../view/ToastReason.js'
import { notOpenedWords } from '../view/NotOpenedWords.js'
import { screenRectOfNdc } from '../view/TermCoach.js'
import { FLOOR_MODE } from '../view/FloorMode.js'
import { confirmReplaceScene } from './ReplaceSceneGate.js'
import { downloadBlob } from '../service/BrowserDownload.js'
import { pickFile } from '../service/BrowserFilePick.js'
import { fileTimestamp } from '../service/DownloadName.js'

/**
 * Bundled example docs the template gallery (ADR-051 Phase 2) can seed from,
 * keyed by the filename referenced in `TemplateCatalog`. Resolving a
 * `kind:'example'` template to a doc is a side effect (static JSON import) and so
 * lives here, not in the pure catalog.
 */
const TEMPLATE_DOCS = {
  'cell_conflict_context.json': conflictContext,
  'cell_region_context.json':   regionContext,
  'cell_phase2_context.json':   phase2Context,
  'cell_robotics_context.json': roboticsContext,
  'cell_together_context.json': togetherContext,
  'cell_suction_context.json': suctionContext,
}

// Fail loudly at module load if the catalog references a file with no bundled doc
// (PHILOSOPHY #11 — never let a gallery card silently load nothing).
for (const file of exampleFiles()) {
  if (!TEMPLATE_DOCS[file]) {
    console.error(`[ContextController] TemplateCatalog references "${file}" but no bundled doc is mapped in TEMPLATE_DOCS`)
  }
}

/** A project file from this many bytes on takes a second or more to open: it holds large imported shapes. */
const BIG_FILE = 5_000_000
const parsedOrNull = (/** @type {string} */ text) => { try { return JSON.parse(text) } catch { return null } }

/** Let somebody choose a file, and read it as text. Only from a press. */
function pickTextFile(/** @type {string} */ accept, /** @type {(name: string, text: string) => void} */ onText) {
  pickFile(accept, file => { file.text().then(text => onText(file.name, text)) })
}

/** Who writes each number of a thing that can read a value, and what the value is called by who made it. */
const NUMBER_OF_THING = Object.freeze({
  position: Object.freeze({ write: linkPosition, letGo: unlinkPosition, says: axis => `${axis.toUpperCase()} of its position` }),
  size:     Object.freeze({ write: linkSize, letGo: unlinkSize, says: axis => `its ${{ x: 'width', y: 'depth', z: 'height' }[axis]}` }),
  turn:     Object.freeze({ write: linkTurn, letGo: unlinkTurn, says: axis => `turned about its ${axis.toUpperCase()}` }),
})

export class ContextController {
  /**
   * @param {import('./AppController.js').AppController} ctrl
   */
  constructor(ctrl) {
    this._ctrl       = ctrl
    this._ctxService = ctrl._ctxService

    /** Active overlay sub-mode: null | 'negotiate' | 'author' | 'ghost'. */
    this._mode = null

    // ── Region authoring (Phase 3, §4.5) ───────────────────────────────────────
    /** @type {{reqRef:string, varRef:string, widget:RegionAuthoringWidget}[]} */
    this._authorWidgets = []
    /** @type {{reqRef:string, varRef:string, widget:RegionAuthoringWidget, before:object}|null} */
    this._authorDrag = null
    /** @type {object|null} cloned context the live drag recolours (never the canonical doc) */
    this._editCtx = null

    // ── Region ghost overlay (Phase 3, §5.3) ───────────────────────────────────
    /** @type {RegionGhostView[]} sole owner — disposed in exit() (PHILOSOPHY #9) */
    this._regionGhosts = []
    /**
     * @type {RegionGhostView[]} the SELECTED variables' undecided bands (ADR-107
     * D4). Same pixels, different question: `_regionGhosts` answers "show me
     * every variable's footprint" (ghost mode), this answers "I just selected
     * this variable". They are mutually exclusive by construction —
     * `showVariableBands` builds nothing while the mode owns the layer.
     */
    this._selectionBands = []
    /** @type {string|null} last persona filter pushed to the ghost views */
    this._ghostFilter = null
    /** @type {object[]|null} last committed ghost projection rendered in 3-D —
     * controller-local presentation history behind the resolve choreography
     * (ADR-065 Phase 5; same rule as grasp hover — never a store field) */
    this._ghostData = null

    // ── Live intake preview (ADR-051 Phase 3, Entry D) ─────────────────────────
    /**
     * The value being tried on the Floor tab (ADR-206 D2) or in the try bar (ADR-209) — at most one, the last
     * typed. Written only by `tryValue`; never part of the document.
     * @type {{conflictRef: string, nominal: number|object, view: TrialView}|null}
     */
    this._trial = null
    /**
     * The bar under the 3D view: a value being tried (ADR-209) or approved (ADR-211). 0..1, and 0 while an overlay is open.
     * @type {({kind: 'try'} & NonNullable<ReturnType<import('../service/ContextService.js').ContextService['trialOf']>>)
     *   |({kind: 'approve'} & NonNullable<ReturnType<import('../service/ContextService.js').ContextService['approvalOf']>>)
     *   |import('./ManyTrialController.js').ManyBar|null}
     */
    this._valueBar = null
    /** Several values tried together (ADR-215); it is open exactly while `_valueBar.kind` is 'many'. */
    this._many = new ManyTrialController({
      ctxService: this._ctxService,
      setBar: bar => this._setValueBar(bar),
      setCycle: shown => { useUIStore.getState().actions.contextSetCycle(shown); this._kpi.sync() },
      handOf: tcpId => this._handShownAt(tcpId),
      createPart: (ref, size, look) => new CyclePartView(this._ctrl._sceneView.scene, this._drawnBodyOf(ref) ?? { size }, look),
      poseChanged: () => this._ctrl._graspCtrl?.syncTriedPose?.(),
      failed: message => {
        this._ctrl._uiView.showToast(`Could not work out the answers: ${message}`, { type: 'error' })
        this.closeValueBar()
      },
      inPlace: () => this._ctrl._uiView.showToast('Part of this page could not be loaded, so answers may come slowly. Save your work, then reload the page.', { type: 'warn' }),
      createView: () => new TrialView(this._ctrl._sceneView.scene, document.body),
      sceneIdOf: ref => this._ctxService.sceneIdForRef(ref),
      drawDecided: (refs, drawn) => {
        for (const ref of refs) {
          const id = this._ctxService.sceneIdForRef(ref)
          // An eye somebody closed stays closed.
          this._ctrl._scene.objects.get(id)?.meshView.setVisible(drawn && this._ctrl._service.isExplicitVisible(id))
        }
      },
    })
    /** The box a thing may stand in, while values are tried together (ADR-270). */
    this._box = new DrawnBoxController({
      ctxService: this._ctxService,
      createView: hands => new DrawnBoxView(this._ctrl._sceneView.scene, document.body, hands),
      setShown: shown => useUIStore.getState().actions.contextSetDrawnBox(shown),
      write: (ref, box, label) => { this._writeBox(ref, box, label) },
      stand: (values, no) => this._many.tryThese(values, no),
      bringIntoView: points => this._ctrl.lookDownOn(points, 300),
    })
    /** A finger that went down on one of its places. @type {{id: number, x: number, y: number}|null} */
    this._boxPress = null
    /** How the project turned out, and the results of the others (ADR-254). */
    this._outcomes = new OutcomeController({
      ctxService: this._ctxService,
      viewContext: () => this._viewContext(),
      run: (command, failed) => this._executeAndRecord(command, failed),
      toast: (text, options) => this._ctrl._uiView.showToast(text, options),
      openHome: () => useUIStore.getState().callbacks.onOpenHome?.(),
    })
    /** The equipment list, and what the project takes from it (ADR-258). */
    this._equipment = new EquipmentController({
      ctxService: this._ctxService,
      viewContext: () => this._viewContext(),
      run: (command, failed) => this._executeAndRecord(command, failed),
      toast: (text, options) => this._ctrl._uiView.showToast(text, options),
      pickText: (accept, onText) => pickTextFile(accept, onText),
      openHome: () => useUIStore.getState().callbacks.onOpenHome?.(),
    })
    /** The picture of one KPI in the 3D view (ADR-226). */
    this._kpi = new KpiPictureController({
      bar: () => (this._valueBar?.kind === 'many' ? this._valueBar : null),
      isPanelOpen: () => this.isNegotiation,
      tab: () => useUIStore.getState().context.inspectorTab,
      isCyclePlayed: () => useUIStore.getState().context.cycle !== null,
      pictureOf: (ref, values, checks) => this._ctxService.kpiPicture(ref, { values, checks, trial: values ? null : this._triedConflict() }),
      standsOnScreen: ref => this._standsOnScreen(ref),
      createView: () => new KpiPictureView(document.body),
      bringIntoView: (points, room) => this._ctrl.bringPointsIntoView(points, { near: true, ...room }),
      setShown: shown => { useUIStore.getState().actions.contextSetKpiShown(shown); this._ctrl._graspCtrl?.syncTriedPose?.() },
    })
    /** While the bar is open: the pixels a check asked across each thing it was turned from (ADR-210 D2). */
    this._pixelsAsked = new Map()
    /** @type {UncertaintyGhostView|null} live admissible-interval ghost (sole owner) */
    this._intakeGhost = null
    /** Jaw plates for the opening being decided (ADR-195 D2) — 0..1, sole owner here. */
    this._openingPreview = null
    /** @type {string|null} the question whose missing thing was already told (PR #520 review) */
    this._openingMissingToldFor = null

    // ── Parametric asset viewer (ADR-063 Phase 4) ──────────────────────────────
    /** @type {ParametricPreviewView|null} live asset ghost preview (sole owner) */
    this._assetPreview = null

    // ── Why breadcrumb / φ⁻¹ provenance (ADR-052 Phase 2) ──────────────────────
    /** @type {string|null} scene id whose Why provenance is currently shown */
    this._provenanceSceneId = null

    // ── Template-gallery structure previews (ADR-062 Phase 5) ──────────────────
    /** @type {object|null} memoized file → structurePreview map (static docs) */
    this._templatePreviewCache = null

    // Re-project whenever the canonical document changes — covers approval, region
    // edit, undo, and redo uniformly (they all mutate the doc through the service).
    this._ctxService.on('contextChanged', () => this._reproject())

    // The document's read models (discovery aggregate + shared variables) are
    // wired to the DOCUMENT, not to the overlay (ADR-105 D1 / ADR-111).
    // `_reproject()` above returns early unless the floor is open, which is
    // exactly why the counters used to vanish outside it — the wiring that told
    // you whether to go in only ran once you were in. These two edges are the
    // "one extra wire" ADR-105 named as the cost of an honest zero.
    this._ctxService.on('contextLoaded',  () => this._refreshDocReadModels())
    this._ctxService.on('contextLoaded',  () => this.closeValueBar({ turnBack: false }))
    this._ctxService.on('contextChanged', () => this._refreshValueBar())
    this._ctxService.on('contextChanged', () => this._refreshDocReadModels())
    // The selected variable's band is derived from the DOCUMENT too (ADR-107 D4):
    // an approval or a region edit moves the claims the band is drawn from. Wired
    // to the document edge rather than to the floor, for the same reason the
    // discovery aggregate is — a band must not go stale just because the floor
    // happens to be closed (PHILOSOPHY #5, one re-derivation path).
    this._ctxService.on('contextChanged', () => this.showVariableBands())

    const { registerCallback } = useUIStore.getState().actions
    registerCallback('onOpenTemplateGallery',    ()           => this.openTemplateGallery())
    registerCallback('onCloseTemplateGallery',   ()           => this.closeTemplateGallery())
    registerCallback('onSelectTemplate',         (id)         => this.selectTemplate(id))
    registerCallback('onForkTemplate',           (id)         => this.forkExample(id))
    // A WINDOW onto the one selection, not a second entrance (ADR-107 D2): the
    // matrix's variable header goes through the same five verbs every other
    // window uses, with the ref wrapped in its namespace token so it can never
    // be confused with an entity id (D3).
    registerCallback('onSelectVariable',         (ref)        => this.selectVariable(ref))
    registerCallback('onOpenVariableInRequirements', (ref)    => this.openVariableInRequirements(ref))
    registerCallback('onOpenRequirementsTab',    (tab)        => this.openRequirementsTab(tab))
    registerCallback('onShowFailingChecks',      ()           => this.showFailingChecks())
    registerCallback('onPreviewQuantity',        (ref, value) => this.previewQuantity(ref, value))
    registerCallback('onShowRequirementsPanel',  ()           => this._showFloor())
    registerCallback('onContextNegotiate',       ()           => this.enterNegotiation())
    registerCallback('onContextAuthor',          ()           => this.enterAuthoring())
    registerCallback('onContextRegionGhost',     ()           => this.enterRegionGhost())
    registerCallback('onSelectPlaced',           (id)         => this.selectPlaced(id))
    registerCallback('onApproveContextDecision', (ref, said)  => this.approveDecision(ref, said))
    registerCallback('onAddApproval',            (ref, said)  => this.addApproval(ref, said))
    registerCallback('onAnswerQuestion',         (ref, q, a)  => this.answerQuestion(ref, q, a))
    registerCallback('onAddDocEntry',            (type, data) => this.addDocEntry(type, data))
    registerCallback('onEditDocEntry',           (type, data) => this.editDocEntry(type, data))
    registerCallback('onRemoveDocEntry',         (type, ref)  => this.removeDocEntry(type, ref))
    registerCallback('onIntakePreview',          (spec)       => this.previewIntake(spec))
    registerCallback('onAddNlFacts',             (facts)      => this.addNlFacts(facts))
    // 文書の入口 (ADR-106 D3 / 恒久住所は ADR-112)。場のタブではないので、場の開閉とは
    // 別の入口を持つ。
    registerCallback('onOpenDocIntake',          (tab)        => this.openDocIntake(tab))
    registerCallback('onAddVariable',            ()           => this.openDocIntake(DOC_INTAKE_TAB.INTAKE, DOC_INTAKE_FOCUS.NEW_VARIABLE))
    registerCallback('onCloseDocIntake',         ()           => this.closeDocIntake())
    registerCallback('onShowDocIntake',          ()           => this.showOpenDocIntake())
    registerCallback('onWizardStart',            (defId)      => this.startWizard(defId))
    registerCallback('onWizardNext',             ()           => this.wizardNext())
    registerCallback('onWizardBack',             ()           => this.wizardBack())
    registerCallback('onWizardFinish',           ()           => this.finishWizard())
    registerCallback('onWizardExit',             ()           => this.exitWizard())
    // ── ADR-165 D3 the criteria hearing (in the document intake, not the floor) ──
    registerCallback('onCriteriaHearingStart',   ()           => this.startWizard(CRITERIA_HEARING_WIZARD.id))
    registerCallback('onHearingRespondent',      (ref)        => this.setHearingRespondent(ref))
    registerCallback('onHearingAddEndUser',      (actor)      => this.hearingAddEndUser(actor))
    registerCallback('onHearingStandAsEndUser',  (ref)        => this.hearingStandAsEndUser(ref))
    registerCallback('onHearingAnswer',          (answer)     => this.hearingAnswer(answer))
    registerCallback('onHearingAgree',           (ref, cond)  => this.hearingAgree(ref, cond))
    registerCallback('onHearingChoose',          (id)         => this.hearingChoose(id))
    registerCallback('onProposalMarginRead',     (ref)        => this.readProposalMargin(ref))
    registerCallback('onProposalMarginReadGuards', (ref)      => this.marginReadGuardsFor(ref))
    registerCallback('onProposalMarginReassess', (ref)        => this.reassessProposalMargin(ref))
    registerCallback('onAssetViewerOpen',        (assetId)    => this.openAssetViewer(assetId))
    registerCallback('onAssetParam',             (key, value) => this.setAssetParam(key, value))
    registerCallback('onAssetViewerCommit',      ()           => this.commitAsset())
    registerCallback('onAssetViewerClose',       ()           => this.closeAssetViewer())
    // ── ADR-104 ownership / proposals / agenda ────────────────────────────────
    registerCallback('onProposalSubmitDraft',    (why, by)    => this.submitProposalDraft(why, by))
    registerCallback('onProposalDiscardDraft',   ()           => this.discardProposalDraft())
    registerCallback('onProposalApprove',        (ref, cond)  => this.approveProposal(ref, cond))
    registerCallback('onProposalWithdraw',       (ref)        => this.withdrawProposal(ref))
    registerCallback('onProposalReject',         (ref)        => this.rejectProposal(ref))
    // ── ADR-165 D5 the criteria line ──────────────────────────────────────────
    registerCallback('onCriteriaAgreementGuards', (actorRef)  => this._ctxService.agreementGuards(actorRef, this._keyring))
    registerCallback('onLineChangePropose',      ({ target, from, to, rationale, by }) => this.proposeChange(target, from, to, rationale, by))
    registerCallback('onConflictTable',          (ref, by)    => this.tableConflict(ref, by))
    registerCallback('onRaiseGuards',            (ref)        => this._ctxService.raiseGuards(ref))
    registerCallback('onAgendaSettle',           (ref, outcome, cond) => this.settleAgendaItem(ref, outcome, cond))
    registerCallback('onAgendaClose',            (ref, by)    => this.closeAgendaItemUndecided(ref, by))
    // A read, not a command: the panel asks the same predicate that decides, so
    // a disabled control always has the reason next to it (PHILOSOPHY #11 —
    // deriving the reason separately is how a flag and its explanation drift).
    registerCallback('onAgendaGuards',           (row)        => this.guardsFor(row))
    registerCallback('onTryValue',               (conflictRef, nominal) => this.tryValue(conflictRef, nominal))
    registerCallback('onTryVariable',            (variable)   => this.openTrialBar(variable))
    registerCallback('onTryTogether',            ()           => this.openManyBar())
    registerCallback('onMoveTried',              (ref, value) => this._many.setValue(ref, value))
    registerCallback('onCyclePress',             ()           => this._many.pressCycle())
    registerCallback('onCycleScrub',             (at)         => this._many.scrubCycle(at))
    registerCallback('onCycleStop',              ()           => this._many.stopCycle())
    registerCallback('onTakeProposal',           ()           => this._many.takeProposal())
    registerCallback('onPlans',                  ()           => this._many.pressPlans())
    registerCallback('onTakePlan',               (plan)       => this._many.takePlan(plan))
    registerCallback('onPlanOrder',              (order)      => this.setPlanOrder(order))
    registerCallback('onKeepOrder',              (yes)        => this.answerOrder(yes))
    registerCallback('onTakeSet',                (ref)        => this._many.takeSet(ref))
    registerCallback('onKeepValues',             (by)         => this.keepTriedValues(by))
    registerCallback('onNoteSet',                (ref, note)  => this._editValueSets(doc => noteValueSet(doc, ref, note), 'Note on kept values'))
    registerCallback('onRemoveSet',              (ref)        => this._editValueSets(doc => removeValueSet(doc, ref), 'Remove kept values'))
    registerCallback('onTrayLean',               lean => this.setTrayLean(lean))
    registerCallback('onFrictionPair',           (path, id) => this.setFrictionPair(path, id))
    registerCallback('onMachineNumber',          (path, value) => this.setMachineNumber(path, value, false))
    registerCallback('onConfirmNumber',          (path)       => this.confirmMachineNumber(path))
    registerCallback('onChooseSupply',           ()           => this._many.choose('supply', 'supply'))
    registerCallback('onLyingKind',              (kind)       => this.setLyingKind(kind))
    registerCallback('onLyingSeed',              (seed)       => this.setLyingSeed(seed))
    registerCallback('onEmptyTray',              ()           => this._many.emptyTray())
    registerCallback('onPlayPlace',              (index)      => this._many.playPlace(index))
    registerCallback('onDriveKind',              (ref, kind)  => this.setDriveKind(ref, kind))
    registerCallback('onChooseDecide',           ()           => this._many.choose('decide', 'decide'))
    registerCallback('onDecideTogether',         (by, why, cond) => this.decideTogether(by, why, cond))
    registerCallback('onStartTrialAgain',        ()           => this._many.startAgain())
    registerCallback('onChooseAnswer',           (ref)        => this._many.choose('answer', ref))
    registerCallback('onCheckPose',              ()           => this._many.checkPose())
    registerCallback('onChooseGroup',            (name)       => this._many.choose('group', name))
    registerCallback('onFixValue',               (ref)        => this._many.toggleFixed(ref))
    registerCallback('onChooseValue',            (ref)        => this._many.choose('value', ref))
    registerCallback('onValueBarClose',          ()           => this.closeValueBar())
    registerCallback('onShowApprovalSteps',      ()           => this.showApprovalSteps())
    registerCallback('onChooseLook',             (check, what) => this.chooseLook(check, what))
    registerCallback('onShowKpi',                (ref)        => this._kpi.toggle(ref))
    registerCallback('onShowTried',              (ref)        => this.showTried(ref))
    registerCallback('onAskForDecision',         (by)         => this.askForDecision(by))
    registerCallback('onContextExit',            ()           => this.exit())
    // A read, not a command: where the open mode's ranges are on screen now, for
    // the first-time coach's light (ADR-188). Asked each frame, so it follows the camera.
    registerCallback('onCoachRegionsRect',       ()           => this.regionsScreenRect())
    registerCallback('onImportCtxJson',          ()           => this.importContextFile())
    // ── ADR-197 S1b: checks offered from the selected part ────────────────────
    registerCallback('onSetRouteTraffic',        (id, field, value) => this.setRouteTraffic(id, field, value))
    registerCallback('onTakeInScreenBodies',     () => this.takeInScreenBodies())
    registerCallback('onStartFromScene',         () => this.startFromScene())
    registerCallback('onAddCheck',               (partId) => this.askForCheck(partId))
    registerCallback('onAddSensingCheck',        (device, partId) => this.addSensingCheck(device, partId))
    registerCallback('onAddLookPlace',           (partId) => this.pickLookPlace(partId))
    registerCallback('onSelectLookPlace',        (id) => this.selectPlaced(id))
    registerCallback('onSetLookArea',            (frameId, area) => this.setLookArea(frameId, area))
    registerCallback('onSetPutPlace',            (frameId, place) => this.setPutPlace(frameId, place))
    registerCallback('onDecideNumber',           (id, what, axis, link) => this.decideNumber(id, what, axis, link))
    registerCallback('onDrawBox',                (id)         => this.drawBox(this._ctxService.refForSceneId(id)))
    registerCallback('onDrawBoxAgain',           ()           => this.drawBox(useUIStore.getState().context.drawnBox?.ref ?? null))
    registerCallback('onTrayChange',             (id, record) => this.setTray(this._ctxService.refForSceneId(id), record))
    registerCallback('onShrinkBox',              ()           => this._box.shrink())
    registerCallback('onLetGoNumber',            (id, what, which) => this.letGoNumber(id, what, which))
    registerCallback('onAskCheckNumber',         (ref, key) => this.checkNumberValues(ref, key))
    registerCallback('onDecideCheckNumber',      (ref, key, link) => this.decideCheckNumber(ref, key, link))
    registerCallback('onLetGoCheckNumber',       (ref, key) => this.letGoCheckNumber(ref, key))
    registerCallback('onSetCheckValue',          (ref, key, value) => this.setCheckValue(ref, key, value))
    registerCallback('onRemoveCheck',            (ref)        => this.removeCheck(ref))
    registerCallback('onExportCtxJson',          ()           => this.exportContextFile())
  }

  /**
   * The open mode's ranges on screen — author: the editable ranges, ghost: the
   * persona ranges — as one rectangle clipped to the canvas, or null (none, or
   * none in view). Read by the first-time coach (ADR-188).
   * @returns {{left:number, top:number, width:number, height:number}|null}
   */
  regionsScreenRect() {
    const views = this._mode === 'author' ? this._authorWidgets.map(w => w.widget)
      : this._mode === 'ghost' ? this._regionGhosts : []
    const cam = this._ctrl._sceneView?.activeCamera
    const rdr = this._ctrl._sceneView?.renderer
    if (views.length === 0 || !cam || !rdr) return null
    const ndc = views.flatMap(v => v.worldCorners()).map(p => p.project(cam))
    return screenRectOfNdc(ndc, rdr.domElement.getBoundingClientRect())
  }

  /** True while any context overlay is active. */
  get isActive()      { return this._mode !== null }
  /** True while the negotiation overlay is active. */
  get isNegotiation() { return this._mode === 'negotiate' }
  /** True while the region-authoring overlay is active. */
  get isAuthoring()   { return this._mode === 'author' }
  /** True while the region-ghost overlay is active. */
  get isRegionGhost() { return this._mode === 'ghost' }

  // ── Template gallery (Phase 2 — Entry B, ADR-051 §3) ────────────────────────
  // "New Project" (the gallery) is the single create-new entry. Its blank card
  // (`selectTemplate('blank')`) replaces the former `newContext()` direct path —
  // it handles active-overlay cleanup via `exit()`. Whether it needs a confirm
  // dialog first depends on whether there is anything to lose (ADR-134) — see
  // `selectTemplate`.

  /**
   * Open the starter-template picker modal.
   *
   * Taking the stage is ONE call (ADR-113) — whatever held it before (the launch
   * Home screen) is released by the same write, so the gallery can never open
   * *behind* another full-screen claim and appear to do nothing (原則 #11).
   */
  openTemplateGallery() {
    const ui = useUIStore.getState().actions
    ui.setTemplateGalleryPreviews(this._templatePreviews())
    ui.claimStage(SCREEN_CLAIM.CONTEXT_TEMPLATE_GALLERY)
  }

  /**
   * Structure previews for the gallery cards (ADR-062 Phase 5), keyed by
   * example file. The fact is the ADR-056 normal form (`canonicalForm`); the
   * card shape is the pure `structurePreview` projection. Computed once and
   * memoized — the bundled docs are static modules. A doc whose derivation
   * throws gets no preview (an honest missing card, never a guessed one — #11).
   */
  _templatePreviews() {
    if (this._templatePreviewCache) return this._templatePreviewCache
    const previews = {}
    for (const [file, doc] of Object.entries(TEMPLATE_DOCS)) {
      try {
        // How many things the file puts in 3D, said on its card (ADR-194 D3).
        previews[file] = { ...structurePreview(canonicalForm(doc)), layoutCount: layoutCountOf(compileContext(doc)) }
      } catch (err) {
        console.error(`[ContextController] structure preview failed for ${file}`, err)
        previews[file] = null
      }
    }
    this._templatePreviewCache = previews
    return previews
  }

  /**
   * The loaded file's name and version, plus how many things its layout puts in
   * the 3D view — so a blank view after loading a requirements-only file can say
   * why (ADR-194 D3). One builder for every mode's `contextStart`.
   * @param {ContextDoc|null} doc
   */
  _docMeta(doc) {
    return {
      name:        doc?.meta?.name ?? 'Context',
      version:     doc?.version,
      layoutCount: layoutCountOf(this._ctxService.getCompiled()),
    }
  }

  /** Close the starter-template picker modal (releases the stage it holds). */
  closeTemplateGallery() {
    useUIStore.getState().actions.releaseStage(SCREEN_CLAIM.CONTEXT_TEMPLATE_GALLERY)
  }

  /**
   * Load a starter template by id and open the negotiate overlay. Both branches
   * below replace the scene (`_projectScene({preserveUndeclared:false})` →
   * `_clearScene()`) and clear the undo stack (`AppController._onContextLoaded`) —
   * undo cannot get the discarded work back. The gallery's header states that
   * consequence up front, but a note is not a gate: when the user has made
   * at least one edit or import since the last project-open boundary
   * (`commandStack.hasWorkAtStake`), an explicit confirm is required first (ADR-134). A
   * fresh/unedited project has nothing to lose, so it proceeds with zero added
   * friction, exactly as before.
   *
   * @param {string} id — TemplateCatalog entry id
   */
  selectTemplate(id) {
    const meta = getTemplateMeta(id)
    if (!meta) {
      this._ctrl._uiView.showToast(`Unknown template: ${id}`, { type: 'warn' })
      return
    }

    confirmReplaceScene(this._ctrl, meta.name, () => this._loadTemplate(meta))
  }

  /**
   * Performs the actual scene-replacing load for `selectTemplate` — split out so
   * the ADR-134 confirm gate can defer it until the user has agreed (or skip the
   * gate entirely when there's nothing to lose). Any active overlay is exited
   * first so its widgets / ghosts are disposed cleanly (PHILOSOPHY #9) before the
   * new doc replaces the scene. A blank template uses `adoptDoc` (no layout); an
   * example template uses `loadContext` (regenerates the derived scene).
   * @param {import('../context/TemplateCatalog.js').TemplateMeta} meta
   */
  _loadTemplate(meta) {
    this.closeTemplateGallery()
    if (this.isActive) this.exit()

    if (meta.source.kind === 'blank') {
      // The guided card is a wizard ENTRY POINT (ADR-063 Phase 5) — same blank
      // doc, but the doc keeps a neutral project name and the wizard FSM starts
      // immediately after negotiation opens.
      const docName = meta.wizard ? 'New Project' : meta.name
      Promise.resolve(this._ctxService.adoptDoc(createBlankDoc(docName), this._viewContext()))
        .then(() => {
          this._startNegotiation()
          if (meta.wizard) this.startWizard()
        })
        .catch(err => {
          this._ctrl._uiView.showToast(`Failed to load template: ${toastReason(err)}`, { type: 'error' })
          console.error('[ContextController]', err)
        })
      return
    }

    const doc = TEMPLATE_DOCS[meta.source.file]
    if (!doc) {
      this._ctrl._uiView.showToast(`Template definition not found: ${meta.source.file}`, { type: 'error' })
      return
    }
    this._loadThen(doc, () => (meta.together ? this.openManyBar() : this._startNegotiation()))
  }

  /*
   * The one-click starter loader lived here and is REMOVED (ADR-132 D4). Its name
   * is deliberately not written anywhere in this repo's production code — a
   * retired verb that is still greppable is one search away from being called
   * again, which is the whole reason ADR-125 put退役 addresses in a machine-read
   * field. `docs/adr/ADR-132-*.md` holds the name, in the past tense.
   *
   * It loaded a starter example straight into negotiation so grasp-search had a
   * one-click entry when no Context was loaded. The load goes through
   * `_loadThen` → `loadContext` → `_projectScene({preserveUndeclared: false})` —
   * a FULL scene clear, which is the right meaning when a user CHOOSES a document
   * (ADR-131 D3) and the wrong one when the app chooses for them. Pressing "grasp
   * search" over a hand-built scene destroyed it and replaced it with the
   * starter's entities.
   *
   * The method is deleted rather than left unused: an unused destructive verb is
   * one call site away from being a used one, and the next entrance that wants a
   * "fast start" would find it by grep. Taking it out of the vocabulary is what
   * makes the next one impossible to write by accident (the ADR-102 move).
   * Explicit example loading still exists — through the gallery, where the user
   * picks the document and the replacement is the thing they asked for.
   */

  /**
   * Fork an example as the starting point (ADR-058 — "fork & tweak"). The example
   * doc is *cloned* into the working doc (so editing never touches the bundled
   * module), the scene is regenerated from it, and the **original example is
   * retained as a read-only seed** (`context.authorSeed`) so the intake forms can
   * surface its filled values as anchors the user copies and overrides.
   *
   * The seed is NOT a second source of truth — it is a read-only mirror of the
   * example file; the working doc stays owned by ContextService (§1.1 /
   * PHILOSOPHY #1). It is set *after* `_startNegotiation` because `contextStart`
   * resets `authorSeed` to null. Only `kind:'example'` templates are forkable
   * (a blank doc has nothing to anchor against — use the Empty Project card).
   *
   * A fork replaces the scene like the card above it, so it asks the same
   * question first (ADR-134).
   *
   * @param {string} id — TemplateCatalog entry id (must be an example)
   */
  forkExample(id) {
    const meta = getTemplateMeta(id)
    if (!meta || meta.source.kind !== 'example') {
      this._ctrl._uiView.showToast(`Cannot fork template: ${id}`, { type: 'warn' })
      return
    }
    const seed = TEMPLATE_DOCS[meta.source.file]
    if (!seed) {
      this._ctrl._uiView.showToast(`Template definition not found: ${meta.source.file}`, { type: 'error' })
      return
    }
    confirmReplaceScene(this._ctrl, meta.name, () => this._loadFork(meta, seed))
  }

  /**
   * The scene-replacing half of `forkExample`, run once the gate has let it pass.
   * @param {import('../context/TemplateCatalog.js').TemplateMeta} meta
   * @param {object} seed — the bundled example doc (never mutated)
   */
  _loadFork(meta, seed) {
    this.closeTemplateGallery()
    if (this.isActive) this.exit()

    const working = JSON.parse(JSON.stringify(seed))   // clone — edits never touch the module
    this._loadThen(working, () => {
      this._startNegotiation()
      const ui = useUIStore.getState().actions
      ui.contextSetSeed(JSON.parse(JSON.stringify(seed)))   // read-only anchor mirror
      this._showDocIntake(DOC_INTAKE_TAB.INTAKE)            // the forms live outside the floor now
      this._ctrl._uiView.showToast(`Forked “${meta.name}” — tweak the requirements to make it yours`)
    })
  }

  /**
   * Whether there is a document to write an entry into; says so when there is none.
   * Entries are written from Document intake, which stands without the floor
   * (ADR-106 D4), so the gate is the document and never `isNegotiation`: with that
   * gate, `+ Add` from the start screen's empty project did nothing (#480).
   */
  _documentToWrite() {
    if (this._ctxService.loaded) return true
    this._ctrl._uiView.showToast('Open a context first — entries are written into a document.', { type: 'warn' })
    return false
  }

  /**
   * Add a doc entry (actor / fact / variable / requirement) through the CommandStack
   * so the addition is undoable. Dispatches to the appropriate pure DocBuilder
   * function (input-immutable, PHILOSOPHY #6), then commits via AddDocEntryCommand.
   *
   * @param {'actor'|'fact'|'variable'|'requirement'} type
   * @param {object} data — shaped by type
   */
  addDocEntry(type, data) {
    if (!this._documentToWrite()) return
    const ctrl      = this._ctrl
    const beforeDoc = this._ctxService.getDoc()
    let afterDoc
    switch (type) {
      case 'actor':       afterDoc = addActor(beforeDoc, data);       break
      case 'fact':        afterDoc = addFact(beforeDoc, data);         break
      case 'variable':    afterDoc = addVariable(beforeDoc, data);     break
      case 'requirement': afterDoc = addRequirement(beforeDoc, data);  break
      default:
        ctrl._uiView.showToast(`Unknown entry type: ${type}`, { type: 'warn' })
        return
    }
    const label = { actor: 'Add Actor', fact: 'Add Fact', variable: 'Add Variable', requirement: 'Add Requirement' }[type]
    const cmd = createAddDocEntryCommand(this._ctxService, beforeDoc, afterDoc, label, this._viewContext())
    Promise.resolve(cmd.execute())
      .then(() => {
        ctrl._commandStack.push(cmd)
        ctrl._refreshUndoRedoState()
      })
      .catch(err => {
        ctrl._uiView.showToast(`Could not add entry: ${toastReason(err)}`, { type: 'error' })
        console.error('[ContextController]', err)
      })
  }

  /**
   * Edit an existing doc entry in place (ADR-058 Phase 2 — fork & tweak, per-field).
   * `data` is the full rebuilt entry, keyed by its (unchanged) `ref`. Dispatches to
   * the pure `updateX` DocBuilder function (input-immutable, PHILOSOPHY #6), then
   * commits via the generic `createDocEditCommand` so the tweak is a single undoable
   * mutation that regenerates derived geometry (a criterion value can shift a zone).
   * If the edit orphans a Decision / breaks an invariant, `compileContext` throws —
   * we surface it and never push (PHILOSOPHY #11); the panel's live values stay,
   * so the user can correct and retry.
   *
   * @param {'actor'|'variable'|'requirement'} type
   * @param {object} data — the full rebuilt entry (its `ref` selects the target)
   */
  editDocEntry(type, data) {
    if (!this._documentToWrite()) return
    const ctrl      = this._ctrl
    const beforeDoc = this._ctxService.getDoc()
    let afterDoc
    switch (type) {
      case 'actor':       afterDoc = updateActor(beforeDoc, data);       break
      case 'variable':    afterDoc = updateVariable(beforeDoc, data);    break
      case 'requirement': afterDoc = updateRequirement(beforeDoc, data); break
      default:
        ctrl._uiView.showToast(`Unknown entry type: ${type}`, { type: 'warn' })
        return
    }
    const label = { actor: 'Edit Actor', variable: 'Edit Variable', requirement: 'Edit Requirement' }[type]
    this._runDocEdit(beforeDoc, afterDoc, label, `Could not save ${type}`)
  }

  /**
   * Remove an existing doc entry through the CommandStack (undoable). Uses the pure
   * `removeDocEntry` builder; a stale ref is a safe no-op clone (PHILOSOPHY #11). A
   * removal that orphans a reference (a requirement's actor / variable) is caught by
   * `compileContext` and surfaced, not silently dropped.
   *
   * @param {'actor'|'variable'|'requirement'|'fact'} type
   * @param {string} ref
   */
  removeDocEntry(type, ref) {
    if (!this._documentToWrite()) return
    const beforeDoc = this._ctxService.getDoc()
    const afterDoc  = removeDocEntry(beforeDoc, type, ref)
    this._runDocEdit(beforeDoc, afterDoc, `Remove ${type} ${ref}`, `Could not remove ${type}`)
  }

  /**
   * Claim a relation about two things in someone's name (ADR-168 S2-1) — the
   * accepted drag offer. Through the same doc-edit command as every other
   * document change (原則 #1), so it is undoable and recompiles the layout the
   * Relations section reads. A second claim on the same pair by the same person
   * is refused with its reason (原則 #11), not written over the first.
   *
   * @param {string} by          the claimant (an actor ref)
   * @param {string} subjectRef  Layout DSL ref of the moved Solid
   * @param {{of: string, contact?: string, toward?: unknown}} side
   * @param {{after?: {command: object, beforeDoc: object, settled: Promise}|null}} [opts]
   *        `after` = the record of the move this claim was offered on
   *        (`recordConfirmedPoses`); the claim folds into it.
   */
  claimArrangement(by, subjectRef, side, { after = null } = {}) {
    if (!this._ctxService.loaded) {
      this._ctrl._uiView.showToast('Open a context first — a relation is claimed in a document.', { type: 'warn' })
      return null
    }
    // A claim made on a move folds into that move's record (Issue #477 決定 Q6):
    // one undo takes back "moved it, and said it rests there" together. The move
    // must have landed first — the claim is written on the document it produced.
    const claim = () => {
      const stack     = this._ctrl._commandStack
      const foldInto  = after && stack.isTop(after.command) ? after : null
      const claimFrom = this._ctxService.getDoc()
      let afterDoc
      try {
        afterDoc = claimArrangement(claimFrom, { by, subject: subjectRef, side })
      } catch (err) {
        this._ctrl._uiView.showToast(toastReason(err), { type: 'warn' })
        return null
      }
      const failMsg = 'Could not record the relation'
      if (!foldInto) return this._runDocEdit(claimFrom, afterDoc, `Claim relation (${by})`, failMsg)
      const folded = createDocEditCommand(
        this._ctxService, foldInto.beforeDoc, afterDoc, `${foldInto.command.label} + claim relation (${by})`, this._viewContext(),
      )
      return this._executeAndRecord(folded, failMsg, {
        supersede: foldInto.command,
        // Another step landed while the claim was written: fold nothing across it.
        unfolded: () => createDocEditCommand(this._ctxService, claimFrom, afterDoc, `Claim relation (${by})`, this._viewContext()),
      })
    }
    return after ? Promise.resolve(after.settled).then(claim) : claim()
  }

  /**
   * Declare who owns a zone (ADR-170 O2 / S3) — an actor, or "none". Through the
   * same doc-edit command as every other document change (原則 #1), so one undo
   * takes it back. Only an undeclared zone is declared here; a declared owner
   * is refused with its reason (changing it is decided with DEF-077 — 原則 #11).
   *
   * @param {string} zoneRef  Layout DSL ref of the zone
   * @param {string} owner    an actor ref, or OWNER_NONE_DECLARED (context/Ownership.js)
   */
  declareZoneOwner(zoneRef, owner) {
    if (!this._ctxService.loaded) {
      this._ctrl._uiView.showToast('Open a context first — a zone\'s owner is declared in a document.', { type: 'warn' })
      return null
    }
    const beforeDoc = this._ctxService.getDoc()
    let afterDoc
    try {
      afterDoc = declareZoneOwner(beforeDoc, zoneRef, owner)
    } catch (err) {
      this._ctrl._uiView.showToast(toastReason(err), { type: 'warn' })
      return null
    }
    const label = isOwnerlessDeclared(owner) ? `Declare ${zoneRef} ownerless` : `Own ${zoneRef} as ${owner}`
    return this._runDocEdit(beforeDoc, afterDoc, label, 'Could not record the owner')
  }

  /**
   * Claim an unclaimed relation in someone's name (ADR-168 S2-2) — what a
   * retired word said in a loaded file becomes that person's Arrangement. The
   * same doc-edit command as every other document change (原則 #1), so one undo
   * puts the unclaimed relation back. Refused with its reason (原則 #11) when
   * the person already claims the pair.
   *
   * @param {string} by   the claimant (an actor ref)
   * @param {string} key  `unclaimedKey` of the relation
   */
  claimUnclaimed(by, key) {
    if (!this._ctxService.loaded) {
      this._ctrl._uiView.showToast('There is no document to write a claim into.', { type: 'warn' })
      return null
    }
    const beforeDoc = this._ctxService.getDoc()
    let afterDoc
    try {
      afterDoc = claimUnclaimed(beforeDoc, { by, key })
    } catch (err) {
      this._ctrl._uiView.showToast(toastReason(err), { type: 'warn' })
      return null
    }
    return this._runDocEdit(beforeDoc, afterDoc, `Claim unclaimed relation (${by})`, 'Could not record the relation')
  }

  /**
   * Declare (or clear) WHERE a layout Solid should be grasped — ADR-119 D2 /
   * ADR-128's write path.
   *
   * **Deliberately NOT guarded on `isNegotiation`**, unlike its neighbours above.
   * The grasp panel left the negotiation floor in ADR-106 D3 ("can this robot
   * pick this up" has ONE owner and does not belong in the room built for
   * questions with several), so gating this on negotiation would put the panel's
   * own control behind a mode the panel no longer lives in — a disabled input
   * whose reason is un-showable is the silent no-op #11 forbids.
   *
   * It still routes through the SAME doc-edit command as every other doc
   * mutation (原則 #1: one authoritative entry point), so the declaration is
   * undoable, exportable, and recompiles the layout the grasp request reads.
   *
   * @param {string} ref  Layout DSL entity ref of the Solid
   * @param {object|null} feature  the declaration, or null to clear it back to
   *        "nobody said" (which is NOT the same as declaring `anywhere`)
   */
  setGraspFeature(ref, feature) {
    if (!ref) return
    const label = feature == null ? 'Clear grasp location' : 'Declare grasp location'
    return this._declareAbout(ref, feature == null,
      doc => setEntityGraspFeature(doc, ref, feature), label, 'Could not save the grasp location')
  }

  /**
   * Name (or un-name) the robot tcp a grasp declaration is for — the right-hand
   * side of the grasp relation (ADR-164 D2). Same one doc-edit entry point.
   *
   * Unlike the other declarations this never adopts: a relation exists only
   * because the DOCUMENT declares a grasp on the object, so an object the
   * document does not have has no relation to name a hand for. Reaching that
   * case is said, not swallowed (原則 #11).
   *
   * @param {string} ref  Layout DSL entity ref of the Solid
   * @param {string|null} tcpRef  Layout DSL ref of the robot tcp; null = not declared
   */
  setGraspTcp(ref, tcpRef) {
    if (!ref) return
    const beforeDoc = this._ctxService.getDoc()
    if (!docDeclaresEntity(beforeDoc, ref)) {
      this._ctrl._uiView?.showToast?.(`"${ref}" declares no grasp in the document — there is no relation to name a hand for`, { type: 'warn' })
      return
    }
    const label = tcpRef == null ? 'Clear the grasp\'s hand' : 'Name the grasp\'s hand'
    return this._runDocEdit(beforeDoc, setEntityGraspTcp(beforeDoc, ref, tcpRef), label, 'Could not save the grasp\'s hand')
  }

  /**
   * Declare (or clear) how the object is lifted out once grasped — the grasp
   * relation's lift (ADR-164 D4). Same one doc-edit entry point, and like the
   * where it may adopt: declaring a lift is a statement about the object's grasp,
   * which creates the relation (`graspFeature: {lift}`) without inventing a where.
   *
   * @param {string} ref  Layout DSL entity ref of the Solid
   * @param {{along:string, distance:number}|null} lift  null clears it back to undeclared
   */
  setGraspLift(ref, lift) {
    if (!ref) return
    const label = lift == null ? 'Clear lift' : 'Declare lift'
    return this._declareAbout(ref, lift == null,
      doc => setEntityGraspLift(doc, ref, lift), label, 'Could not save the lift')
  }

  /**
   * Remove a grasp relation — every field of it, and a pre-D4 lift that would
   * otherwise bring it back (ADR-164 D4). Same one doc-edit entry point.
   *
   * @param {string} ref  Layout DSL entity ref of the Solid
   */
  removeGraspRelation(ref) {
    if (!ref) return
    const beforeDoc = this._ctxService.getDoc()
    if (!docDeclaresEntity(beforeDoc, ref)) return
    return this._runDocEdit(beforeDoc, removeEntityGraspRelation(beforeDoc, ref),
      'Remove grasp declaration', 'Could not remove the grasp declaration')
  }

  /**
   * Declare (or clear) a Solid's `mass` or `centerOfMass` (ADR-121 / ADR-156) —
   * the same one doc-edit entry point as `setGraspFeature`, for the same reasons
   * (undoable, exportable, not gated on negotiation).
   *
   * @param {string} ref  Layout DSL entity ref of the Solid
   * @param {'mass'|'centerOfMass'} key
   * @param {number|object|null} value  null clears it back to undeclared
   */
  setMassDeclaration(ref, key, value) {
    if (!ref) return
    const what = key === 'mass' ? 'mass' : 'centre of mass'
    const label = value == null ? `Clear ${what}` : `Declare ${what}`
    return this._declareAbout(ref, value == null,
      doc => setEntityMassDeclaration(doc, ref, key, value), label, `Could not save the ${what}`)
  }

  /**
   * Ask for a place to look at on this part (ADR-208): it is drawn on its surface, or tapped
   * and its size said after. A press beside the part keeps asking; Cancel adds nothing.
   * @param {string} partId  scene id of the Solid
   */
  pickLookPlace(partId) {
    this._drawOnPart(partId, { needsSize: false, onDrawn: drawn => this.addLookPlace(partId, drawn) })
  }

  /** Bring the part before the person and let them draw a place on it (ADR-210 D3). */
  _drawOnPart(partId, ask) {
    const ctrl = this._ctrl
    if (ctrl._scene.selectionMode === 'edit') ctrl.setMode('object')
    // On a phone the open Properties drawer covers the part to be drawn on.
    if (isNarrowViewport() && useUIStore.getState().nPanelVisible) ctrl._toggleNPanel()
    ctrl._lookAreaDrawHandler.start(partId, ask)
  }

  /**
   * Put a place to look at where the part was drawn on (ADR-208), then show its own panel:
   * how big it is can be said or corrected there. A part only on the screen enters the document with it.
   * @param {string} partId
   * @param {import('./handler/LookAreaDrawHandler.js').DrawnPlace} drawn
   */
  addLookPlace(partId, { pose, size }) {
    let placeRef = null
    const write = doc => {
      const added = addLookPlace(doc, partRef, pose, size)
      placeRef = added.ref
      return added.doc
    }
    const partRef = this._ctxService.refForSceneId(partId) ?? solidRefOfSceneId(partId)
    return Promise.resolve(this._declareAbout(partRef, false, write, 'Add place to look at', 'Could not add the place')).then(() => {
      const id = placeRef && this._ctxService.sceneIdForRef(placeRef)
      if (!id) return   // refused or failed, and said so
      this._ctrl._selMgr.selectOnly(id)
      if (!useUIStore.getState().nPanelVisible) this._ctrl._toggleNPanel()
      useUIStore.getState().actions.revealDeclaration('lookArea')
    })
  }

  /**
   * Say that a frame is a place to look at, change its size, or (`null`) make it a plain
   * frame again — then the checks about it go with it, in the same undo (ADR-208).
   * @param {string} frameId  scene id
   * @param {{size?: number[]}|null} area
   */
  setLookArea(frameId, area) {
    return this._declareFrame(frameId, area, setLookArea, area === null ? 'Not a place to look at' : 'Set place to look at')
  }

  /**
   * Say that parts are put down at a frame, which directions are fine, or (`null`) make it a
   * plain frame again (ADR-214) — as `setLookArea`.
   * @param {string} frameId  scene id
   * @param {{turns?: number[]}|null} place
   */
  setPutPlace(frameId, place) {
    return this._declareFrame(frameId, place, setPutPlace, place === null ? 'Not a place to put down' : 'Set place to put down')
  }

  /** What a frame is said to be, written on it in the document; a frame only on the screen enters with it. */
  _declareFrame(frameId, value, write, label) {
    const ref = this._ctxService.refForSceneId(frameId)
    const failMsg = 'Could not save the place'
    if (ref) {
      const beforeDoc = this._ctxService.getDoc()
      const gone = value === null ? checksAbout(beforeDoc, ref).length : 0
      return this._runDocEdit(beforeDoc, write(beforeDoc, ref, value), label, failMsg).then(ok => { if (ok) this._sayChecksGone(gone) })
    }
    if (value === null) return
    const sceneJson = this._ctrl._service.snapshotJson()
    const plan = planAdoptionOf(sceneJson, [frameId], this._documentReading())
    return this._adoptAndWrite(sceneJson, plan, doc => write(doc, plan.refOf.get(frameId), value), label, failMsg)
  }

  /** The place to look at or to put down that a frame is, or undefined for a plain one. */
  _placeOf(id) { return [...this._ctxService.lookPlaces(), ...this._ctxService.putPlaces()].find(p => p.id === id) }

  /**
   * A place to look at, or to put down, leaves the document with the checks about it (ADR-208): left only
   * off the screen, the next change of the document would bring it back.
   * @param {string} id  scene id
   * @returns {boolean} false = not a place; the caller deletes it as any other thing
   */
  removePlace(id) {
    const place = this._placeOf(id)
    if (!place) return false
    const beforeDoc = this._ctxService.getDoc()
    const gone = checksAbout(beforeDoc, place.ref).length
    this._runDocEdit(beforeDoc, removeLookPlace(beforeDoc, place.ref), `Delete "${place.name}"`, 'Could not delete the place')
      .then(ok => { if (ok) this._sayChecksGone(gone, `Deleted "${place.name}"`) })
    return true
  }

  /** @returns {boolean} false = not a place; the caller names it as any other thing */
  renamePlace(id, name) {
    const place = this._placeOf(id)
    if (!place) return false
    const beforeDoc = this._ctxService.getDoc()
    this._runDocEdit(beforeDoc, setEntityName(beforeDoc, place.ref, name), 'Rename', 'Could not save the name')
    return true
  }

  /** What a frame's panel shows of the place it is, or nothing for a plain frame. */
  placePanel(id) {
    const put = this._ctxService.putPlaces().find(p => p.id === id)
    if (put) return { lookArea: null, putPlace: put.turns ? { turns: put.turns } : {}, sensing: null }
    const place = this._ctxService.lookPlaces().find(p => p.id === id)
    if (!place) return { lookArea: null, sensing: null }
    return { lookArea: place.size ? { size: place.size } : {}, sensing: this._ctrl._graspCtrl.sensingDevicesFor(id) }
  }

  /** True while a tried value is drawn; it draws the places it asks about itself. */
  get isTrying() { return this._trial !== null }

  /** The tool a robot is drawn with while values are tried together; null = its own. @param {string|null|undefined} tcpId */
  triedToolOf(tcpId) { return this._many.triedToolOf(tcpId) }

  /** The pose a cycle being played has the arm in (ADR-221), or null. */
  cyclePose() { return this._many.cyclePose() }

  /** Where the arm shows the hand this tcp stands for, or null while no arm is drawn. */
  _handShownAt(tcpId) {
    const robot = this._ctrl._robots().find(r => r.tcpFrame?.id === tcpId)
    const hand = robot ? this._ctrl._sceneView.robotStages?.tcpMarkerWorldPose(robot.id) : null
    return hand && { position: hand.position, rotation: hand.quaternion }
  }

  /** How the scene draws a thing and where it stands; null where it is not drawn, or its size is only tried. */
  _drawnBodyOf(ref) {
    const size = this._ctxService.getDoc().specification.layout.entities.find(e => e.ref === ref)?.dimensions
    const id = this._ctxService.sceneIdForRef(ref), mesh = this._ctrl._scene.objects.get(id)?.meshView?.cuboid
    const pose = mesh && this._ctrl._service.worldPoseOf(id)
    if (!pose || ![size?.x, size?.y, size?.z].every(Number.isFinite)) return null
    return { mesh, pose: { position: pose.position, rotation: pose.quaternion } }
  }

  _sayChecksGone(count, what = null) {
    const checks = count === 0 ? null : count === 1 ? 'the check about it' : `the ${count} checks about it`
    const words = what && checks ? `${what} with ${checks}` : what ?? (checks && `Removed ${checks}`)
    if (words) this._ctrl._uiView.showToast(words, { type: 'info' })
  }

  /**
   * The one path a declaration about a Solid takes (ADR-159 D1).
   *
   * - The document already has the object → an ordinary doc edit.
   * - It does not (no document at all, or a box added on the screen) → the same
   *   press brings the object into the document — starting one if needed — and
   *   writes the declaration, as ONE undoable step. Before ADR-159 the first case
   *   was refused with "adopt a document first" (DEF-049) and the second was a
   *   silent no-op (`setEntityGraspFeature` on an unknown ref returns the doc
   *   unchanged — 原則 #11).
   * - Clearing on an object the document does not have clears nothing — there is
   *   no declaration to remove, so nothing is adopted.
   *
   * @param {string} ref
   * @param {boolean} clearing  the write removes a declaration
   * @param {(doc: object) => object} write  pure doc transform (DocBuilder)
   * @param {string} label  undo label
   * @param {string} failMsg
   */
  _declareAbout(ref, clearing, write, label, failMsg) {
    const beforeDoc = this._ctxService.getDoc()
    if (docDeclaresEntity(beforeDoc, ref)) {
      return this._runDocEdit(beforeDoc, write(beforeDoc), label, failMsg)
    }
    if (clearing) return
    const service = this._ctrl._service
    if (typeof service?.snapshotJson !== 'function') return
    const sceneJson = service.snapshotJson()
    return this._adoptAndWrite(sceneJson, planSceneAdoption(sceneJson, ref, this._documentReading()), write, label, failMsg)
  }

  /** The document ref of a scene thing, or null when only the screen has it. */
  refForSceneId(id) {
    return this._ctxService.refForSceneId(id)
  }

  /** What the document already holds, as the adoption planner reads it. */
  _documentReading() {
    return {
      held:     this._ctxService.getProjectedIds(),
      docRefOf: id => this._ctxService.refForSceneId(id),
    }
  }

  /**
   * Carry out an adoption plan and write the declaration, as ONE undoable step.
   * @param {object} sceneJson  the snapshot the plan was made from
   * @param {import('../domain/sceneAdoption.js').AdoptionPlan} plan
   * @param {(doc: object) => object} write
   * @param {string} label
   * @param {string} failMsg
   * @param {string} [done]  what to say when it worked, instead of naming each thing
   */
  _adoptAndWrite(sceneJson, plan, write, label, failMsg, done = undefined) {
    const beforeDoc = this._ctxService.getDoc()
    const ui = this._ctrl._uiView
    if (!plan.ok) {
      ui.showToast(adoptionRefusalMessage(plan), { type: 'warn' })
      return
    }
    let afterDoc
    try { afterDoc = write(adoptSceneEntities(beforeDoc, plan)) } catch (err) {
      ui.showToast(`${failMsg}: ${toastReason(err)}`, { type: 'error' })
      return
    }
    const cmd = createAdoptFromSceneCommand(this._ctxService, {
      beforeDoc, afterDoc, adoptedIds: plan.sceneIds,
      sceneJson, projectedIds: this._ctxService.getProjectedIds(), refOf: plan.refOf,
    }, label, this._viewContext())
    const ctrl = this._ctrl
    return Promise.resolve(cmd.execute())
      .then(() => {
        ctrl._commandStack.push(cmd)   // post-hoc record (CODE_CONTRACTS push vs execute)
        ctrl._refreshUndoRedoState()
        ui.showToast(done ?? adoptionToast(plan, beforeDoc != null), { type: 'info' })
      })
      .catch(err => {
        ui.showToast(`${failMsg}: ${toastReason(err)}`, { type: 'error' })
        console.error('[ContextController]', err)
      })
  }

  /**
   * Add "can this camera see it" / "can this hand grip it" about a part
   * (ADR-197 S1b). A check names things of the document, so whichever of the two
   * is only on the screen enters it in the same press (ADR-159) — one undo.
   * Nothing is filled in: how many pixels are enough stays unasked until typed.
   *
   * "Without touching anything" is about everything around, so what else is on the
   * screen enters with it (ADR-197 D9).
   *
   * @param {import('../context/SensingCheckOffers.js').SensingDevice} device  the camera
   *   frame, the hand's tcp, or the robot's base
   * @param {string} partId    scene id of the Solid, or of a place to look at (ADR-208)
   */
  addSensingCheck(device, partId) {
    const { kind, id: sceneId, ref: deviceRef, place } = device
    // A camera that waits for a value has no scene id: its ref names it here too.
    const deviceId = sceneId ?? deviceRef
    const ids = [deviceId, partId]
    const known = new Map(ids.map(id => [id, sceneId == null && id === deviceRef ? deviceRef : this._ctxService.refForSceneId(id)]))
    const label = 'Add check'
    const failMsg = 'Could not add the check'
    const writeWith = refOf => doc => addCheck(doc, sensingCheckFor(kind, refOf(deviceId), refOf(partId), place?.ref ?? null))
    const missing = ids.filter(id => known.get(id) == null)
    const around = asksWhatIsAround(device) ? this._ctxService.bodiesOnlyOnScreen().filter(b => b.writable && !ids.includes(b.id)).map(b => b.id) : []
    if (missing.length + around.length === 0) {
      const beforeDoc = this._ctxService.getDoc()
      return this._runDocEdit(beforeDoc, writeWith(id => known.get(id))(beforeDoc), label, failMsg)
    }
    const sceneJson = this._ctrl._service?.snapshotJson?.()
    if (!sceneJson) return
    const plan = this._planWith(sceneJson, missing, around)
    if (plan === null) {
      // Nothing around could enter: the check is still asked, and it names them.
      const beforeDoc = this._ctxService.getDoc()
      return this._runDocEdit(beforeDoc, writeWith(id => known.get(id))(beforeDoc), label, failMsg)
    }
    const refOf = id => known.get(id) ?? (plan.ok ? plan.refOf.get(id) : null)
    return this._adoptAndWrite(sceneJson, plan, writeWith(refOf), label, failMsg)
  }

  /**
   * A plan for `needed` and as many of `wanted` as can enter. One that cannot be
   * written in a layout stays out — its check says so — rather than refusing the rest.
   * @returns {import('../domain/sceneAdoption.js').AdoptionPlan|null}  null = nothing to bring in
   */
  _planWith(sceneJson, needed, wanted) {
    const planOf = ids => planAdoptionOf(sceneJson, ids, this._documentReading())
    const all = [...needed, ...wanted]
    if (all.length === 0) return null
    const whole = planOf(all)
    if (whole.ok) return whole
    const able = [...needed, ...wanted.filter(id => planOf([id]).ok)]
    return able.length === 0 ? null : planOf(able)
  }

  /** Bring every body that is only on the screen into the document — one undo (ADR-197 D9). */
  takeInScreenBodies() {
    const ids = this._ctxService.bodiesOnlyOnScreen().filter(b => b.writable).map(b => b.id)
    const sceneJson = this._ctrl._service?.snapshotJson?.()
    if (!sceneJson || ids.length === 0) return
    const plan = this._planWith(sceneJson, [], ids) ?? planAdoptionOf(sceneJson, ids, this._documentReading())
    return this._adoptAndWrite(sceneJson, plan, doc => doc, 'Add to the requirements', 'Could not add them')
  }

  /**
   * Start a requirements document from everything on the screen, keeping it — one
   * undo (ADR-201 D1). What a layout cannot say stays on the screen and is named;
   * the saved file keeps it (ADR-243).
   */
  startFromScene() {
    if (this._ctxService.loaded) return
    const ids = this._ctxService.idsOnlyOnScreen()
    const sceneJson = this._ctrl._service?.snapshotJson?.()
    if (!sceneJson || ids.length === 0) return
    const plan = this._planWith(sceneJson, [], ids)
    const label = 'Write requirements for the scene', failMsg = 'Could not start the requirements'
    // Only a STEP shape or a measurement: an empty document, and the file keeps them beside it (ADR-243).
    if (plan === null) {
      const none = /** @type {any} */ ({ ok: true, entities: [], constraints: [], sceneIds: [], refOf: new Map() })
      return this._adoptAndWrite(sceneJson, none, () => createBlankDoc('Scene on screen'), label, failMsg, sceneStartToast(none, sceneJson))
    }
    return this._adoptAndWrite(sceneJson, plan, doc => doc, label, failMsg, plan.ok ? sceneStartToast(plan, sceneJson) : undefined)
  }

  /**
   * "Add a check" → the place it is added: the part's Checks in Properties
   * (ADR-201 D2). A check needs a part, so with none selected it asks which.
   * @param {string} [partId]  scene id of a Solid; omitted = the selected one
   */
  askForCheck(partId) {
    const ctrl = this._ctrl
    const ui = useUIStore.getState()
    const active = ctrl._activeObj
    const id = partId ?? (active instanceof Solid ? active.id : null)
    if (id !== null) {
      if (active?.id !== id) ui.callbacks.outlinerOnSelect?.(id)
      if (!useUIStore.getState().nPanelVisible) ctrl._toggleNPanel()
      ui.actions.revealPropertiesGroup(PROPERTIES_GROUP.CHECKS)
      return
    }
    if (![...ctrl._scene.objects.values()].some(o => o instanceof Solid)) {
      ctrl._uiView.showToast('A check is about a box — place one first.', { type: 'info' })
      return
    }
    // The question is drawn on the 3D view; on a phone the open drawer covers it.
    if (isNarrowViewport() && ui.nPanelVisible) ctrl._toggleNPanel()
    ui.actions.contextAskCheckPart()
  }

  /**
   * A body appeared on, moved on or left the screen: "touches nothing" may no longer be known
   * (ADR-197 D9). Read once after the burst — a projection adds every object in turn.
   */
  noteSceneBodiesChanged() {
    if (this._bodiesNoted || !this._ctxService.loaded) return
    this._bodiesNoted = true
    queueMicrotask(() => {
      this._bodiesNoted = false
      this._refreshDocReadModels()
      if (this._valueBar?.kind === 'many') this._refreshManyBar()   // the arm is asked about them too
    })
  }

  /** Set (or, with null, take off) one value a check asks (ADR-197 S1b). */
  setCheckValue(ref, key, value) {
    const beforeDoc = this._ctxService.getDoc()
    if (!beforeDoc) return
    return this._runDocEdit(beforeDoc, setCheckValue(beforeDoc, ref, key, value), 'Change check', 'Could not change the check')
  }

  /** Take a check off the document (ADR-197 S1b) — one undo brings it back. */
  removeCheck(ref) {
    const beforeDoc = this._ctxService.getDoc()
    if (!beforeDoc) return
    return this._runDocEdit(beforeDoc, removeDocEntry(beforeDoc, 'check', ref), 'Remove check', 'Could not remove the check')
  }

  /**
   * Say one thing about what passes along a Route (ADR-197 D11): on the document when it
   * knows the line, else on the screen — one undo either way.
   * @param {string} lineId
   * @param {'kind'|'width'} field
   * @param {string|number|null} value
   */
  setRouteTraffic(lineId, field, value) {
    const line = this._ctrl._scene.getObject(lineId)
    if (!(line instanceof AnnotatedLine)) return
    const before = line.traffic ?? null
    const after = withTrafficField(before, field, value)
    if (this._declareLine(lineId, { traffic: after }, 'Set what passes')) return
    const service = this._ctrl._service
    if (service.setRouteTraffic(lineId, after)) this._ctrl._commandStack.push(createSetRouteTrafficCommand(lineId, before, after, service))
  }

  /**
   * Give a line the document knows its place type there, so that it is still a Route when
   * the scene is made again. `null` = the document does not know it: the caller writes the
   * screen and owns the undo (the ADR-129 split).
   * @returns {Promise|null}
   */
  declareLinePlaceType(lineId, placeType) {
    return this._declareLine(lineId, { placeType }, 'Set place type')
  }

  _declareLine(lineId, fields, label) {
    const ref = this._ctxService.loaded && this._ctrl._scene.getObject(lineId) instanceof AnnotatedLine
      ? this._ctxService.refForSceneId(lineId) : null
    if (!ref) return null
    const beforeDoc = this._ctxService.getDoc()
    return this._runDocEdit(beforeDoc, setLineFields(beforeDoc, ref, fields), label, 'Could not save the line')
  }

  /**
   * Declare (or clear) a document-known tcp's hand on the DOCUMENT (ADR-152 D3)
   * — one undoable doc-edit. Returns `null` when the document does not know this
   * entity (no context, or a scene-only tcp): the caller then writes the scene
   * through `SceneService.setTcpHand` and owns that undo record (the ADR-129
   * split — by what the entity is, decided synchronously at the call site).
   *
   * @param {string} frameId  scene id of the tcp
   * @param {object|null} hand  mm; null = undeclared
   * @returns {Promise|null}
   */
  declareTcpHand(frameId, hand) {
    if (!this._ctxService.loaded) return null
    const ref = this._ctxService.refForSceneId(frameId)
    if (!ref) return null
    const beforeDoc = this._ctxService.getDoc()
    const afterDoc  = setEntityHand(beforeDoc, ref, hand)
    return this._runDocEdit(beforeDoc, afterDoc, hand == null ? 'Clear hand' : 'Set hand', 'Could not save the hand')
  }

  /**
   * Declare (or clear) WHICH ARM a document-known robot is, on the DOCUMENT
   * (ADR-179 D1) — one undoable doc-edit. Returns `null` when the document does
   * not know this base (the caller then writes the scene and owns that undo
   * record — the same split as `declareTcpHand`).
   *
   * @param {string} frameId  scene id of the robot base
   * @param {string|null} modelId  null = undeclared
   * @returns {Promise|null}
   */
  declareRobotModel(frameId, modelId) {
    if (!this._ctxService.loaded) return null
    const ref = this._ctxService.refForSceneId(frameId)
    if (!ref) return null
    const beforeDoc = this._ctxService.getDoc()
    const afterDoc  = setEntityRobotModel(beforeDoc, ref, modelId)
    return this._runDocEdit(beforeDoc, afterDoc, modelId == null ? 'Clear robot model' : 'Set robot model', 'Could not save the robot model')
  }

  /**
   * Declare a document-known robot's transfers on the DOCUMENT (ADR-178 S2) —
   * one undoable doc-edit. Ends arrive as scene ids and are written as layout
   * refs; an end the document does not know cannot be named there, so it is
   * refused with the reason (thrown — the caller says it). Returns `null` when
   * the document does not know this base (the caller then writes the scene and
   * owns that undo record — the same split as `declareRobotModel`).
   *
   * @param {string} frameId  scene id of the robot base
   * @param {Array<{from: string, to: string, task?: string|null}>} transfers  ends are scene ids
   * @returns {Promise|null}
   */
  declareRobotTransfers(frameId, transfers) {
    if (!this._ctxService.loaded) return null
    const ref = this._ctxService.refForSceneId(frameId)
    if (!ref) return null
    // The same refusal as the scene's writer — the domain's one check (原則 #25).
    assertTransferEndpoints(transfers, { baseFrame: { id: frameId } }, this._ctrl._scene.objects.values())
    const beforeDoc = this._ctxService.getDoc()
    // an end already broken in the document keeps its ref as written
    const kept = new Set((beforeDoc?.specification?.layout?.entities ?? [])
      .find(e => e?.ref === ref)?.transfers?.flatMap(t => [t.from, t.to]))
    const toRef = (id, entering = null) => this._ctxService.refForSceneId(id) ?? entering?.get(id) ?? (kept.has(id) ? id : null)
    const withRefs = (entering = null) => (transfers ?? []).map(t => ({ ...t, from: toRef(t.from, entering), to: toRef(t.to, entering) }))
    // A place that is only on the screen enters the document with the move that names it (ADR-250 D3).
    const strangers = [...new Set((transfers ?? []).flatMap(t => [t.from, t.to]))].filter(id => toRef(id) === null)
    if (strangers.length > 0) {
      const sceneJson = this._ctrl._service.snapshotJson()
      const plan = planAdoptionOf(sceneJson, strangers, this._documentReading())
      return this._adoptAndWrite(sceneJson, plan, doc => setEntityTransfers(doc, ref, withRefs(plan.ok ? plan.refOf : null)), 'Set transfers', 'Could not save the transfers')
        ?? Promise.resolve()
    }
    const asRefs = withRefs()
    const afterDoc  = setEntityTransfers(beforeDoc, ref, asRefs)
    return this._runDocEdit(beforeDoc, afterDoc, 'Set transfers', 'Could not save the transfers')
  }

  /**
   * Declare (or clear) a document-known Solid as a node of the material flow
   * (ADR-181 S1) — one undoable doc-edit. Returns `null` when the document does
   * not know this Solid (the caller then writes the scene and owns that undo
   * record — the same split as `declareRobotTransfers`).
   *
   * @param {string} solidId  scene id
   * @param {object|null} flowNode  null = not a node
   * @returns {Promise|null}
   */
  declareFlowNode(solidId, flowNode) {
    if (!this._ctxService.loaded) return null
    const ref = this._ctxService.refForSceneId(solidId)
    if (!ref) return null
    const beforeDoc = this._ctxService.getDoc()
    const afterDoc  = setEntityFlowNode(beforeDoc, ref, flowNode)
    return this._runDocEdit(beforeDoc, afterDoc, flowNode == null ? 'Clear node' : 'Set node', 'Could not save the node')
  }

  /**
   * Declare (or clear) a document-known frame's vision camera on the DOCUMENT
   * (ADR-164 D3) — one undoable doc-edit, the pose included when given. Returns
   * `null` when the document does not know this frame (the caller then writes the
   * scene and owns that undo record — the same split as `declareTcpHand`).
   *
   * @param {string} frameId
   * @param {object|null} camera
   * @param {{position: object, rotation: object}|null} [pose]  world = local (world-parented camera)
   * @returns {Promise|null}
   */
  declareFrameCamera(frameId, camera, pose = null) {
    if (!this._ctxService.loaded) return null
    const ref = this._ctxService.refForSceneId(frameId)
    if (!ref) return null
    const beforeDoc = this._ctxService.getDoc()
    const afterDoc  = setEntityCamera(beforeDoc, ref, camera, pose)
    const label = pose ? 'Copy view to camera' : camera == null ? 'Remove camera' : 'Set camera'
    return this._runDocEdit(beforeDoc, afterDoc, label, 'Could not save the camera')
  }

  /**
   * Record CONFIRMED poses as declarations on the document (ADR-129 D1).
   *
   * The single entry point for "the user put this here / aimed it this way"
   * (原則 #1). A whole gesture — however many entities it moved — becomes **one**
   * doc-edit, so undo returns the scene to the state before the gesture rather
   * than unwinding it entity by entity.
   *
   * ## Only entities the document knows
   *
   * Callers hand over scene ids; this resolves each to its layout `ref` and
   * silently skips the ones without. That is not a swallowed failure: an entity
   * with no `ref` is not "missing a declaration", it is **not declared** — a
   * state (ADR-131), and the writer for those is still the CommandStack's
   * `MoveCommand` / `FrameRotateCommand`. The two paths are split by *what the
   * entity is*, not by which code ran first.
   *
   * Returns `false` when nothing was declared, so the caller knows it still owns
   * the undo record for that gesture. Never returns a promise-of-nothing: the
   * decision must be readable synchronously at the call site, because the caller
   * has to choose between two undo strategies right there (原則 #8 — the async
   * part stays inside this layer).
   *
   * @param {Array<{id: string, position?: object, rotation?: object}>} poses
   *        confirmed poses, in scene-entity terms
   * @param {string} label  undo label for the whole gesture
   * @returns {false|Promise} `false` = nothing was declared (caller keeps undo)
   */
  declarablePoseIds(ids) {
    const out = new Set()
    if (!this._ctxService.loaded) return out
    for (const id of ids ?? []) {
      if (!this._ctxService.refForSceneId(id)) continue
      const obj = this._ctrl._scene.getObject(id)
      // 宣言できない種 (Profile / MeasureLine / ImportedMesh …) は Layout DSL に
      // 姿勢の欄を持たない。書けないので書かず、CommandStack 側に残す。
      if (obj && poseKindOf(obj)) out.add(id)
    }
    return out
  }

  /**
   * 実際に書く側 (ADR-129 D1)。`declarablePoseIds` と分けてあるのは**順序のため**で、
   * 分類の都合ではない。
   *
   * 書き込みは再コンパイル → 再インポートを引き起こし、その `_clearScene` は
   * **同期的に**走る (`importFromJson` の最初の await より前)。ジェスチャ確定の
   * 途中で呼ぶと、その後に続く後片付け (`clearPivotDisplay` ほか) が、たったいま
   * 破棄された view を触って落ちる — 実測で出た `Cannot read properties of null
   * (reading 'clearPivotDisplay')` がそれである。
   *
   * だから呼び手は**ジェスチャの後片付けを終えてから**これを呼ぶ。分類 (どれを
   * 文書に書くか) は先に要るが、書き込み自体は最後でよい。
   *
   * 返すのは移動の記録 (`MoveRecord`) — 文書へ書いた doc-edit とその前の文書。
   * この移動の上で受けた主張は、記録が stack の一番上にある限りそこへ畳まれ、
   * undo 1 回で両方戻る (Issue #477 決定 Q6 — `claimArrangement` の `after`)。
   *
   * @param {Iterable<string>} ids  `declarablePoseIds` が返した id
   * @param {string} label  undo ラベル
   * @returns {{command: object, beforeDoc: object, settled: Promise}|null}
   *          null = 文書に書いた物が無い
   */
  recordConfirmedPoses(ids, label) {
    const moved = [...(ids ?? [])]
    if (moved.length === 0 || !this._ctxService.loaded) return null
    // What the move CARRIED through fixed joints is declared too (ADR-162 D3):
    // the regeneration this write triggers re-places every object from the
    // document, so a carried object left at its old written pose snaps back
    // there — the bin moves and its workpieces stay behind.
    const carried = this._ctrl._service?.fixedJointFollowersOf?.(moved) ?? []
    const beforeDoc = this._ctxService.getDoc()
    // One whose joint says how the two stand is placed by the joint (ADR-239).
    const left = [...this.declarablePoseIds(carried)].filter(id => !isCarried(beforeDoc, this._ctxService.refForSceneId(id)))
    const list = [...moved, ...left]
    let afterDoc = beforeDoc
    let written = 0
    for (const id of list) {
      const ref = this._ctxService.refForSceneId(id)
      const obj = this._ctrl._scene.getObject(id)
      if (!ref || !obj) continue
      // Throws on an entity kind nobody declared a read for — a fall-through
      // would write a frame's LOCAL offset into a world-space field, and that
      // error looks perfectly plausible as a number (原則 #31).
      afterDoc = setEntityPose(afterDoc, ref, declaredPoseOf(poseKindOf(obj), obj))
      written++
    }
    if (written === 0) return null
    if (this._sayHeldBack(moved, beforeDoc) && (left.length > 0 || JSON.stringify(afterDoc) === JSON.stringify(beforeDoc))) {
      // What is fastened to it was carried along by the whole move, so the whole move is taken back.
      this._ctxService.applyContextDoc(beforeDoc, this._viewContext(), { regenerate: true }).then(() => this._ctrl._updateNPanel())
      return null
    }
    const command = createDocEditCommand(this._ctxService, beforeDoc, afterDoc, label, this._viewContext())
    return { command, beforeDoc, settled: this._executeAndRecord(command, 'Could not save the placement') }
  }

  /**
   * A side of a body was pulled: a body the document holds has its new size written there, or
   * the next change would bring the old one back (ADR-240). One undo.
   * @param {string} id  scene id
   * @returns {{write: (() => Promise<boolean>)|null}|null}  `write` null = a value decides that size, which was said, and
   *   the pull is to be taken back; null = the document does not hold the body
   */
  pulledSizeOf(id) {
    const ref = this._ctxService.loaded ? this._ctxService.refForSceneId(id) : null, body = this._ctrl._scene.getObject(id)
    if (!ref) return null
    const size = sizeOfCorners(body.localCorners), middle = middleOfCorners(body.localCorners), doc = this._ctxService.getDoc(), inner = body.innerDimensions ?? null
    const { dimensions: was, innerDimensions: wasInside } = layoutForChecks(doc).entities.find(e => e.ref === ref)
    const held = readSizes(doc, ref).find(({ axis }) => Math.abs(was[axis] - size[axis]) > 1e-3 || (inner && wasInside && Math.abs(wasInside[axis] - inner[axis]) > 1e-3))
    if (held) {
      this._ctrl._uiView.showToast(`${held.says} decides that size of "${body.name}". Move the value to change it.`, { type: 'info' })
      return { write: null }
    }
    return { write: () => this._recordDocEdit(d => setPulledSize(d, ref, { size, middle, inner }), 'Face Extrude', 'Could not save the size').settled }
  }

  /**
   * Say which numbers of a move stay as a value decides them (ADR-238).
   * @returns {boolean}  was any held back?
   */
  _sayHeldBack(ids, doc) {
    const words = ids.flatMap(id => {
      const ref = this._ctxService.refForSceneId(id), obj = this._ctrl._scene.getObject(id)
      return ref && obj ? heldBack(doc, ref, declaredPoseOf(poseKindOf(obj), obj)).map(({ axis, says }) => (axis === 'turn'
        ? `"${obj.name}" cannot be turned by hand while ${says} decides how it stands` : `${axis.toUpperCase()} of "${obj.name}" stays where ${says} puts it`)) : []
    })
    if (words.length) this._ctrl._uiView.showToast(`${words.join('. ')}. Move the value to move it.`, { type: 'info' })
    return words.length > 0
  }

  /**
   * What the panel of a thing says about its numbers that a value decides, and what one could be
   * tied to: its position (ADR-238), its size (ADR-240), the way it faces (ADR-241). Null for what
   * has no place of its own in a layout.
   * @param {string} id
   */
  numberValuesOf(id) {
    const obj = this._ctrl._scene.getObject(id), kind = obj && poseKindOf(obj)
    if ((kind !== POSE_ENTITY_KIND.SOLID && kind !== POSE_ENTITY_KIND.COORDINATE_FRAME) || isOriginFrame(obj)) return null
    const doc = this._ctxService.getDoc(), held = this._ctxService.refForSceneId(id)
    // A frame written inside its thing has no place of its own to write to.
    if (held && !docDeclaresEntity(doc, held)) return null
    const isBody = kind === POSE_ENTITY_KIND.SOLID, { position: at, rotation } = declaredPoseOf(kind, obj)
    const middle = isBody && !held ? rotateVec3(middleOfCorners(obj.localCorners), rotation ?? { x: 0, y: 0, z: 0, w: 1 }) : { x: 0, y: 0, z: 0 }   // a pulled side leaves the origin off it
    const position = { x: at.x + middle.x, y: at.y + middle.y, z: at.z + middle.z }
    const ref = held ?? (isBody ? solidRefOfSceneId(id) : id), stem = /^[\w ]+$/.test(obj.name ?? '') ? obj.name.trim().toLowerCase() : ref
    const lengths = linkableValues(doc, NUMBER_UNIT.LENGTH), mounted = toolMountEditBlockedReason(obj) !== null
    const named = (of) => Object.fromEntries(AXES.map(a => [a, freeValueName(doc, stem, of[a])]))
    const along = [...this._ctrl._service.fixedJointFollowersOf([id])].map(f => this._ctrl._scene.getObject(f)?.name ?? f)
    const size = isBody ? sizeOfCorners(obj.localCorners) : null
    const stands = isBody && held ? standingOf(doc, held) : null, box = stands && { on: stands.on.name, drawn: boxOf(doc, held) !== null, refusal: whyNotDrawn(doc, held) }
    return {
      position: { id, box, now: position, read: held ? readAxes(doc, held) : [], values: lengths, names: named({ x: 'x', y: 'y', z: 'z' }), mounted, along,
        refusal: (axis, link) => whyNotPosition(doc, held, position[axis], link) },
      size: size && { id, now: size, read: held ? readSizes(doc, held) : [], values: lengths, names: named({ x: 'width', y: 'depth', z: 'height' }), mounted: false, along,
        atJoint: staysAtJoint(doc, held), refusal: (axis, link) => whyNotSize(doc, held, axis, size[axis], link) },
      turn: { id, now: { x: 0, y: 0, z: 0 }, read: held ? readTurns(doc, held) : [], values: linkableValues(doc, NUMBER_UNIT.ANGLE), names: named({ x: 'turn_x', y: 'turn_y', z: 'turn_z' }), mounted, along,
        refusal: (axis, link) => whyNotTurn(doc, held, axis, link) },
    }
  }

  /** What the panel of a tray says of its drawing, its measured sizes and its stops (ADR-271); null for what is no tray of the document. @param {string} id */
  trayPanelOf(id) {
    const doc = this._ctxService.getDoc(), ref = doc && this._ctxService.refForSceneId(id), record = this.trayRecordOf(id)
    return record && { id, record, refusal: whyNotTray(doc, ref, record), robot: robotFrom(doc, ref) }
  }

  /** What the document says of a tray; cheap enough for every frame. @param {string} id */
  trayRecordOf(id) {
    const doc = this._ctxService.getDoc(), ref = doc && this._ctxService.refForSceneId(id)
    return ref ? trayOf(doc, ref) : null
  }

  /** @param {string|null} ref @param {import('../domain/trayRecord.js').TrayRecord} record */
  setTray(ref, record) {
    const doc = this._ctxService.getDoc(), refusal = whyNotTray(doc, ref, record)
    if (refusal) { this._ctrl._uiView.showToast(refusal, { type: 'warn' }); this._ctrl._updateNPanel(); return }
    return this._runDocEdit(doc, writeTray(doc, ref, record), 'Measure the tray', 'Could not save the sizes')
  }

  /**
   * Have it drawn where a thing may stand (ADR-270): a rectangle for its middle, from above, on what
   * it stands on. Then the values are tried with the box in the 3D view, where its height is pulled.
   * @param {string|null} ref
   */
  drawBox(ref) {
    const doc = this._ctxService.getDoc(), refusal = whyNotDrawn(doc, ref), ui = this._ctrl._uiView
    if (refusal) { ui.showToast(refusal, { type: 'info' }); return }
    const { on } = standingOf(doc, ref), { position } = on.pose
    this._drawOnPart(this._ctxService.sceneIdForRef(on.ref), {
      needsSize: true, words: 'DRAW_BOX', called: 'It may stand in', seenFrom: { ...position, z: position.z + on.size.z + 1000 },
      onDrawn: ({ pose, size }) => {
        if (pose.position.z < on.size.z / 2 - 1e-6) { ui.showToast(`Draw it on the top of ${on.name}.`, { type: 'info' }); return }
        this._writeBox(ref, boxDrawn(this._ctxService.getDoc(), ref, { center: pose.position, size }), 'Draw where it may stand', true)
      },
    })
  }

  /** Write a box as the ranges of its values. A thing that stands outside is moved only when somebody says so. */
  _writeBox(ref, box, label, bring = false) {
    const ui = this._ctrl._uiView, doc = this._ctxService.getDoc()
    const write = () => {
      let after
      try { after = writeBox(doc, ref, box) } catch (e) { ui.showToast(toastReason(e), { type: 'warn' }); return }
      this._box.prefer(ref, bring)
      return this._runDocEdit(doc, after, label, 'Could not write the range').then(ok => {
        if (!ok) return
        // The names of its frames would lie over the places.
        this._ctrl._selMgr.clearSelection()
        if (this._valueBar?.kind !== 'many') this.openManyBar()
      })
    }
    const moves = movesInto(doc, ref, box)
    if (moves.length === 0) return write()
    const name = doc.specification.layout.entities.find(e => e.ref === ref).name ?? ref, { on } = standingOf(doc, ref)
    const told = moves.map(({ side, from, to }) => `${side === 'height' ? `height of ${on.name}` : side.toUpperCase()} ${from} to ${to}`).join(', ')
    ui.showConfirmDialog(`${name} is placed outside this range. Move it to the nearest place inside? It changes: ${told} mm.`, yes => { if (yes && this._ctxService.getDoc() === doc) write() }, { title: 'Outside the range', confirmLabel: 'Move it inside' })
  }

  /** A finger on a place of the box: lifted where it went down, the thing is tried there. @returns {boolean} */
  onBoxPointerDown(e) {
    this._boxPress = e.button === 0 && e.isPrimary && this._box.isOnPlace(e.clientX, e.clientY) ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null
    return this._boxPress !== null
  }
  onBoxPointerUp(e) {
    const press = this._boxPress
    if (press?.id !== e.pointerId) return false
    this._boxPress = null
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 8) this._box.standAt(press.x, press.y)
    return true
  }

  /**
   * Have a number of a thing read a value: `what` is its position, its size, or the way it faces.
   * A thing that is only on the screen enters the document with it, and so does what is fastened
   * to it, which has to come along (ADR-239). One undo.
   * @param {string} id  scene id @param {'position'|'size'|'turn'} what @param {import('../context/PositionValue.js').Axis} axis @param {import('../context/NumberValue.js').Link} link
   */
  decideNumber(id, what, axis, link) {
    const { write, says } = NUMBER_OF_THING[what], name = this._ctrl._scene.getObject(id)?.name ?? id
    const said = { ...link, ...(link.isNew ? { description: `${name}, ${says(axis)}` } : {}) }
    const label = 'Make it a value to decide', failMsg = 'Could not make it a value', ref = this._ctxService.refForSceneId(id)
    const along = [...this._ctrl._service.fixedJointFollowersOf([id])].filter(f => this._ctxService.refForSceneId(f) === null)
    if (ref && along.length === 0) return this._recordDocEdit(doc => write(doc, ref, axis, said), label, failMsg)?.settled
    const sceneJson = this._ctrl._service?.snapshotJson?.()
    if (!sceneJson) return
    const plan = planAdoptionOf(sceneJson, ref ? along : [id], this._documentReading())
    return this._adoptAndWrite(sceneJson, plan, doc => write(doc, ref ?? plan.refOf.get(id), axis, said), label, failMsg)
  }

  /** The number is typed again, from what it is now. @param {string} id @param {'position'|'size'|'turn'} what @param {string|number} which  its axis, or which of its turns */
  letGoNumber(id, what, which) {
    const ref = this._ctxService.refForSceneId(id)
    if (ref) return this._recordDocEdit(doc => NUMBER_OF_THING[what].letGo(doc, ref, which), 'Not a value any more', 'Could not let go of the value')
  }

  /** What a number of a check could be tied to, asked when somebody wants to (ADR-240). @param {string} ref @param {string} key */
  checkNumberValues(ref, key) {
    const doc = this._ctxService.getDoc(), predicate = doc.acceptance.find(c => c.ref === ref).predicate
    const { unit } = kindOfNumber(key), part = doc.specification.layout.entities.find(e => e.ref === predicate.target)?.name ?? predicate.target
    const stem = /^[\w ]+$/.test(part) ? part.trim().toLowerCase() : predicate.target
    return { now: predicate[key], unit, values: linkableValues(doc, unit), name: freeValueName(doc, stem, key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)), same: askTheSame(doc, ref, key).length,
      refusal: (link) => whyNotCheckNumber(doc, ref, key, link), description: (label) => `${part}, ${label}` }
  }

  /** @param {string} ref @param {string} key @param {import('../context/NumberValue.js').Link} link */
  decideCheckNumber(ref, key, link) {
    return this._recordDocEdit(doc => linkCheckNumber(doc, ref, key, link), 'Make it a value to decide', 'Could not make it a value')
  }

  /** @param {string} ref @param {string} key */
  letGoCheckNumber(ref, key) {
    return this._recordDocEdit(doc => unlinkCheckNumber(doc, ref, key), 'Not a value any more', 'Could not let go of the value')
  }

  /** Why what a thing is measured from cannot change: its value would measure something else (ADR-238). @returns {string|null} */
  _valueInTheWay(ref) {
    const doc = this._ctxService.getDoc(), [first] = readAxes(doc, ref), [turn] = readTurns(doc, ref)
    return first ? `${first.axis.toUpperCase()} is decided by ${first.says}, measured from where it is placed now. Let go of the value first.`
      : turn ? `${turn.says} turns it, measured from what it is placed on now. Let go of the value first.` : null
  }

  /**
   * Write a link between two things the document holds INTO the document (ADR-207): the
   * next regeneration re-places the scene from there, so a link made only on the screen
   * would be gone with the next move.
   * @param {{sourceId: string, targetId: string, jointType: string|null, semanticType: string, properties?: object}} link
   * @returns {{command: object, settled: Promise<boolean>}|null}  null = an end is not the
   *          document's; the link stays the screen's, and the caller records it
   */
  recordLink({ sourceId, targetId, jointType, semanticType, properties = {} }) {
    if (!this._ctxService.loaded) return null
    const source = this._ctxService.refForSceneId(sourceId), target = this._ctxService.refForSceneId(targetId)
    if (!source || !target) return null
    return this._recordDocEdit(doc => addConstraint(doc, { source, target, jointType, semanticType, properties }),
      `Link ${semanticType}`, 'Could not save the link')
  }

  /**
   * Take a link out of the document (ADR-207).
   * @param {string} linkId
   * @returns {{command: object, settled: Promise<boolean>}|null}  null = the document does not hold it
   */
  recordUnlink(linkId) {
    const index = this._ctxService.constraintIndexOfLink(linkId)
    return index < 0 ? null
      : this._recordDocEdit(doc => removeConstraint(doc, index), 'Disconnect', 'Could not save the change')
  }

  /**
   * The document's own word for putting `frameId` under `parentId` (ADR-207).
   * @returns {{ref: string, parentRef: string}|{refusal: string}|null}  null = the frame is not the
   *          document's; `refusal` = it is, and the document cannot say that parent
   */
  frameParentInDocument(frameId, parentId) {
    if (!this._ctxService.loaded) return null
    const ref = this._ctxService.refForSceneId(frameId)
    if (!ref) return null
    const refusal = this._valueInTheWay(ref)
    if (refusal) return { refusal }
    const scene = this._ctrl._scene
    const parent = scene.getObject(parentId)
    const holder = isOriginFrame(parent) ? scene.getObject(parent.parentId) : parent
    const parentRef = this._ctxService.refForSceneId(holder?.id)
    const entities = this._ctxService.getDoc().specification?.layout?.entities ?? []
    if (parentRef && entities.some(e => e.ref === parentRef)) return { ref, parentRef }
    return { refusal: parentRef
      ? `The document cannot hold "${scene.getObject(frameId)?.name}" under a frame of another object.`
      : `"${holder?.name}" is not in the document, so "${scene.getObject(frameId)?.name}" cannot go under it.` }
  }

  /** Write where the frame now hangs, read from the scene after it was put there. */
  recordFrameParent(frameId, { ref, parentRef }) {
    const { translation: t, rotation: q } = this._ctrl._scene.getObject(frameId)
    const place = { parentRef, position: { x: t.x, y: t.y, z: t.z }, rotation: { x: q.x, y: q.y, z: q.z, w: q.w } }
    return this._recordDocEdit(doc => setFrameParent(doc, ref, place), 'Change parent', 'Could not save the change')
  }

  /**
   * What a body is placed from, for its panel (ADR-231): the frame, where it is measured from
   * that frame, and the frames it could be placed from. Null when the document does not hold the
   * body: only the document can say it.
   * @param {string} solidId
   * @returns {{frameId: string|null, position: {x: number, y: number, z: number}|null, options: {id: string, name: string}[]}|null}
   */
  placedOnPanel(solidId) {
    if (!this._ctxService.loaded || !this._ctxService.refForSceneId(solidId)) return null
    const scene = this._ctrl._scene, { placedOn } = scene.getObject(solidId)
    // Not a frame on the body itself, however far down, and not one of a robot's.
    const usable = (/** @type {any} */ o) => {
      for (let on = o, left = scene.objects.size; on && left > 0; on = scene.getObject(on.placedOn?.frameId ?? on.parentId), left--) {
        if (on.id === solidId || on.robotRole != null) return false
      }
      return true
    }
    const frames = [...scene.objects.values()].filter(o => o instanceof CoordinateFrame && this._ctxService.refForSceneId(o.id) && usable(o))
    return {
      frameId: placedOn?.frameId ?? null,
      position: placedOn ? { x: placedOn.position.x, y: placedOn.position.y, z: placedOn.position.z } : null,
      options: frames.map(o => ({ id: o.id, name: isOriginFrame(o) ? `Middle of ${scene.getObject(o.parentId)?.name}` : o.name })),
    }
  }

  /**
   * Place a body from a frame, or from the world (`null`), where it stands now (ADR-231).
   * @param {string} solidId
   * @param {string|null} frameId
   */
  placeOnFrame(solidId, frameId) {
    const ref = this._ctxService.refForSceneId(solidId), parentRef = frameId && this._ctxService.refForSceneId(frameId)
    if (!ref || (frameId && !parentRef)) return null
    const refusal = this._valueInTheWay(ref)
    if (refusal) { this._ctrl._uiView.showToast(refusal, { type: 'warn' }); this._ctrl._updateNPanel(); return null }
    const solid = this._ctrl._scene.getObject(solidId), from = frameId && this._ctrl._service.worldPoseOf(frameId)
    const here = { position: solid._position, rotation: solid.orientation }
    const place = from ? measuredFrom({ position: from.position, rotation: from.quaternion }, here) : here
    return this._recordDocEdit(doc => setPlacedOn(doc, ref, { parentRef: parentRef || null, ...tidyPose(place) }), 'Change what it is placed from', 'Could not save the change')
  }

  _recordDocEdit(edit, label, failMsg) {
    const beforeDoc = this._ctxService.getDoc()
    const command = createDocEditCommand(this._ctxService, beforeDoc, edit(beforeDoc), label, this._viewContext())
    return { command, settled: this._executeAndRecord(command, failMsg) }
  }

  /**
   * Shared execute→push→refresh (or toast-on-throw) for edit / remove commands.
   * Returns the settled promise so a caller that owns a DERIVED projection of the
   * doc (the grasp panel's target roster) can refresh it after the recompile
   * rather than guessing when the new layout exists (原則 #23).
   */
  _runDocEdit(beforeDoc, afterDoc, label, failMsg) {
    const cmd = createDocEditCommand(this._ctxService, beforeDoc, afterDoc, label, this._viewContext())
    return this._executeAndRecord(cmd, failMsg)
  }

  /**
   * Execute a doc-edit, then record it (post-hoc — CODE_CONTRACTS push vs execute).
   * Resolves `true` once recorded, `false` when it failed (and said so).
   * With `supersede`, the record takes that entry's place on the stack instead of
   * landing on top of it; if it is no longer on top, `unfolded()` is pushed — a
   * record of this edit alone, so undo never reaches past a step that came between.
   */
  _executeAndRecord(cmd, failMsg, { supersede = null, unfolded = null } = {}) {
    const ctrl = this._ctrl
    return Promise.resolve(cmd.execute())
      .then(() => {
        const folded = supersede && ctrl._commandStack.supersedeTop(supersede, cmd)
        if (!folded) ctrl._commandStack.push(supersede && unfolded ? unfolded() : cmd)
        ctrl._refreshUndoRedoState()
        return true
      })
      .catch(err => {
        ctrl._uiView.showToast(`${failMsg}: ${toastReason(err)}`, { type: 'error' })
        console.error('[ContextController]', err)
        return false
      })
  }

  // ── Natural-language intake (Phase 4 — Entry C, ADR-051 §3) ─────────────────

  /**
   * Fold a batch of NL-extracted Fact fragments into the canonical doc as a single
   * undoable mutation. The fragments come from the pure `extractFacts` bridge (the
   * panel computes + previews them; this method only performs the side effect).
   * Conservative facts (`status:'unknown'`) raise OpenQuestions the FormPanel then
   * resolves — the NL bridge never silently fixes a value (ADR-051 §Negative).
   *
   * @param {object[]} facts — `given[]`-shaped fragments from NlIntake.extractFacts
   */
  addNlFacts(facts) {
    if (!Array.isArray(facts) || facts.length === 0) return
    if (!this._documentToWrite()) return
    const ctrl = this._ctrl
    const beforeDoc = this._ctxService.getDoc()
    const afterDoc  = facts.reduce((doc, f) => addFact(doc, f), beforeDoc)

    const label = `NL intake (${facts.length} Fact${facts.length > 1 ? 's' : ''})`
    const cmd = createAddDocEntryCommand(this._ctxService, beforeDoc, afterDoc, label, this._viewContext())
    Promise.resolve(cmd.execute())
      .then(() => {
        ctrl._commandStack.push(cmd)
        ctrl._refreshUndoRedoState()
        const unknown = facts.filter(f => f.status === 'unknown').length
        ctrl._uiView.showToast(
          `Imported ${facts.length} Fact${facts.length > 1 ? 's' : ''}${unknown ? ` (${unknown} need confirmation)` : ''}`,
        )
      })
      .catch(err => {
        ctrl._uiView.showToast(`NL intake failed: ${toastReason(err)}`, { type: 'error' })
        console.error('[ContextController]', err)
      })
  }

  // ── Guided-intake wizard (ADR-063 Phase 3) ───────────────────────────────────
  // The wizard is an ordered vessel around the existing intake forms: every
  // commit still flows through addDocEntry (DocBuilder → AddDocEntryCommand),
  // so leaving mid-wizard always leaves a valid, undoable working doc. This
  // controller is the SOLE writer of `context.wizard` (same discipline as the
  // grasp FSM — ADR-057 / PHILOSOPHY #5); transitions are computed by the pure
  // WizardCatalog functions, and the `next` gate is enforced here against the
  // AUTHORITATIVE doc (the panel derives the same gaps for display from the
  // projected slice — one predicate, two projections).

  // ── 文書の入口 (ADR-106 D3 / 恒久住所は ADR-112) ────────────────────────────

  /**
   * Open the document-intake container (guided wizard / expert form).
   *
   * The gate is the DOCUMENT, not the floor (ADR-106 D4): both panels write doc
   * entries, so they need a document — but they never needed a *negotiation*, and
   * requiring one was an artefact of them having been floor tabs.
   *
   * @param {string} tab — DOC_INTAKE_TAB value
   * @param {string|null} [focus]  DOC_INTAKE_FOCUS value: the field to land on
   */
  openDocIntake(tab, focus = null) {
    if (!this._ctxService.loaded) {
      this._ctrl._uiView.showToast(
        'Start a context first (New Project / Import) — intake writes into a document.',
        { type: 'warn' },
      )
      return
    }
    this._showDocIntake(tab, focus)
  }

  /**
   * Bring Document intake to the front with its contents in view. On a phone it is a
   * sheet at the bottom edge (ADR-202), which stands folded under an open drawer.
   * @param {string} tab — DOC_INTAKE_TAB value
   * @param {string|null} [focus]  DOC_INTAKE_FOCUS value
   */
  _showDocIntake(tab, focus = null) {
    this.closeValueBar()
    this._ctrl.closeDrawers()
    useUIStore.getState().actions.setDocIntake(tab, focus)
  }

  /** The form's own title row asks this from under a drawer; with no form open there is no row. */
  showOpenDocIntake() {
    const { docIntake } = useUIStore.getState()
    if (docIntake) this._showDocIntake(docIntake.tab)
  }

  /** Close the document-intake container. Committed entries stay in the doc. */
  closeDocIntake() {
    useUIStore.getState().actions.setDocIntake(null)
  }

  /**
   * Enter a wizard at step 0, in the document-intake container. Without an id
   * it is the guided intake (the entry cards' route). The criteria hearing
   * starts with its first end user answering, when there is one (ADR-165 D3).
   *
   * @param {string} [defId]  a WIZARD_CATALOG id
   */
  startWizard(defId = CELL_INTAKE_WIZARD.id) {
    if (!this._ctxService.loaded) {
      this._ctrl._uiView.showToast(
        'Open a context first (New Project / Import) to start the guided intake.',
        { type: 'warn' },
      )
      return
    }
    const def = WIZARD_CATALOG[defId]
    if (!def) throw new Error(`[ContextController] no wizard "${defId}"`)
    const ui = useUIStore.getState().actions
    ui.contextSetWizard(startWizard(def, def.initial?.(this._ctxService.getDoc()) ?? {}))
    this._showDocIntake(DOC_INTAKE_TAB.WIZARD)
  }

  /**
   * Advance to the next step (or review). Blocked with the printable step-gap
   * reasons while the current step's committed entries don't satisfy its gate —
   * the panel already prints the same list, the toast is the belt-and-braces
   * surface for a programmatic call (never a silent no-op — PHILOSOPHY #11).
   */
  wizardNext() {
    const state = useUIStore.getState().context.wizard
    if (!state) return
    const def = WIZARD_CATALOG[state.defId]
    const doc = this._ctxService.getDoc() ?? {}
    const gaps = wizardStepGaps(def, state, doc)
    if (gaps.length > 0) {
      this._ctrl._uiView.showToast(gaps.join(' · '), { type: 'warn' })
      return
    }
    const next = nextWizardState(def, state, doc)
    useUIStore.getState().actions.contextSetWizard(next)
    // Opening "Try it" is the act D4 anchors on: what the respondent held when
    // they looked is recorded as they arrive (ADR-165 §PR3 の俯瞰 Q2).
    if (next.status === 'step' && def.steps[next.index]?.kind === HEARING_STEP.TRIAL) {
      return this._openTrial(next.respondent)
    }
  }

  /** Step back (review → last step; step 0 stays). Always allowed. */
  wizardBack() {
    const state = useUIStore.getState().context.wizard
    if (!state) return
    const def = WIZARD_CATALOG[state.defId]
    useUIStore.getState().actions.contextSetWizard(prevWizardState(def, state))
  }

  /**
   * Finish from the review step: deactivate the wizard and land on the matrix
   * (the doc the wizard built is already fully committed — finishing is a view
   * transition, not a commit; ADR-063 §4 forbids the all-or-nothing modal).
   */
  finishWizard() {
    const state = useUIStore.getState().context.wizard
    if (!state) return
    const ui = useUIStore.getState().actions
    ui.contextSetWizard(null)
    // Finishing closes the ENTRANCE, it does not open the floor. Building a
    // document and agreeing on one are different acts with different rooms
    // (ADR-106 D3) — chaining them was the old container speaking.
    ui.setDocIntake(null)
    this._ctrl._uiView.showToast('Guided intake finished — the document is ready to negotiate')
  }

  /** Leave the wizard at any point; committed steps stay in the doc (undoable). */
  exitWizard() {
    useUIStore.getState().actions.contextSetWizard(null)
  }

  // ── Criteria hearing (ADR-165 D3 / D4) ───────────────────────────────────────
  // The hearing writes the same fields the floor's form writes, through the
  // same pure transforms (FormApplication / CriteriaLine / CriteriaHearing) —
  // only the room differs. It lives in the document intake, so its gate is a
  // loaded DOCUMENT, never an open floor (ADR-106 D4).

  /**
   * Apply a pure document transform as one undoable command. A refused
   * transform (it throws) is shown, never swallowed (PHILOSOPHY #11); a
   * transform that changes nothing pushes nothing.
   */
  _commitHearing(label, transform) {
    const ctrl = this._ctrl
    if (!this._ctxService.loaded) {
      ctrl._uiView.showToast('Open a context first — the hearing writes into a document.', { type: 'warn' })
      return
    }
    const beforeDoc = this._ctxService.getDoc()
    let afterDoc
    try {
      afterDoc = transform(beforeDoc)
    } catch (err) {
      ctrl._uiView.showToast(toastReason(err), { type: 'warn' })
      return
    }
    if (afterDoc === beforeDoc) return
    const cmd = createDocEditCommand(this._ctxService, beforeDoc, afterDoc, label, this._viewContext())
    Promise.resolve(cmd.execute())
      .then(() => {
        ctrl._commandStack.push(cmd)
        ctrl._refreshUndoRedoState()
      })
      .catch((err) => {
        ctrl._uiView.showToast(`Could not record: ${toastReason(err)}`, { type: 'error' })
        console.error('[ContextController]', err)
      })
  }

  /** Who answers Steps 2–4. Only an end user can be the respondent. */
  setHearingRespondent(ref) {
    const state = useUIStore.getState().context.wizard
    if (!state || state.defId !== CRITERIA_HEARING_WIZARD.id) return
    const doc = this._ctxService.getDoc()
    if (!endUsersOf(doc).some(u => u.ref === ref)) {
      this._ctrl._uiView.showToast(`"${ref}" is not an end user — mark them as one first.`, { type: 'warn' })
      return
    }
    useUIStore.getState().actions.contextSetWizard({ ...state, respondent: ref })
    if (state.status === 'step' && CRITERIA_HEARING_WIZARD.steps[state.index]?.kind === HEARING_STEP.TRIAL) {
      return this._openTrial(ref)
    }
  }

  /** Step 1: a new person who stands as an end user (job function optional — R13 asks later). */
  hearingAddEndUser({ ref, name, role }) {
    this._commitHearing('Add end user', doc => {
      if ((doc.actors ?? []).some(a => a.ref === ref)) throw new Error(`An actor "${ref}" already exists.`)
      const actor = withEndUserStance({ ref, ...(name ? { name } : {}), ...(role ? { role } : {}) })
      return addActor(doc, actor)
    })
    const state = useUIStore.getState().context.wizard
    if (state?.defId === CRITERIA_HEARING_WIZARD.id && !state.respondent) {
      useUIStore.getState().actions.contextSetWizard({ ...state, respondent: ref })
    }
  }

  /** Step 1: an existing actor stands as an end user (the floor's R12 answer, same transform). */
  hearingStandAsEndUser(ref) {
    this._commitHearing('Mark as end user', doc =>
      applyQuestionAnswer(doc, { ref: 'hearing', target: ref, answerKind: 'endUserStance' }, { actorRef: ref }))
    const state = useUIStore.getState().context.wizard
    if (state?.defId === CRITERIA_HEARING_WIZARD.id && !state.respondent) {
      useUIStore.getState().actions.contextSetWizard({ ...state, respondent: ref })
    }
  }

  /** Steps 2–3: the respondent's mix / expectations / weights (the R12 `criteria` answer). */
  hearingAnswer(answer) {
    const respondent = useUIStore.getState().context.wizard?.respondent
    if (!respondent) {
      this._ctrl._uiView.showToast('Pick who is answering first (Step 1).', { type: 'warn' })
      return
    }
    this._commitHearing(`Answer criteria (${respondent})`, doc =>
      applyQuestionAnswer(doc, { ref: 'hearing', target: respondent, answerKind: 'criteria' }, answer))
  }

  /** Review: one end user agrees to the line — their own act, so their key is required. */
  hearingAgree(ref, condition = '') {
    const g = this._ctxService.agreementGuards(ref, this._keyring)
    if (!g.ok) {
      this._ctrl._uiView.showToast(g.reasons.join(' '), { type: 'warn' })
      return
    }
    this._commitHearing(`Agree to the line (${ref})`, doc =>
      applyQuestionAnswer(doc, { ref: 'hearing', target: ref, answerKind: 'agreement' }, signedNow({ actorRef: ref, condition })))
  }

  /**
   * `respondent` opens "Try it" (ADR-165 D3 / D4): ask core/ for the candidates
   * and everyone's interest, then record the look with what was shown.
   *
   * Optimistic (PHILOSOPHY #7): nothing blocks while the solver answers. The
   * look is recorded when the answer ARRIVES — and only if the document still
   * states the line that was asked about (`isAnswerForLine`); an answer to an
   * older line is dropped, never recorded as what someone saw. When the solver
   * cannot be asked, the look is still recorded with `seen: []` (a declared
   * zero) and the reason is on screen (PHILOSOPHY #11).
   *
   * An agreed respondent has nothing to record (their changes are proposals);
   * any other refusal is shown.
   *
   * @returns {Promise<void>}
   */
  async _openTrial(respondent) {
    if (!respondent) return
    const ui = useUIStore.getState().actions
    const doc = this._ctxService.getDoc()
    const g = trialGuards(doc, respondent)
    if (!g.ok) {
      // The step gate already refused blanks; reaching here means an agreed
      // respondent revisiting — say why nothing was recorded (PHILOSOPHY #11).
      this._ctrl._uiView.showToast(g.reasons.join(' '), { type: 'info' })
      return
    }
    const requested = currentLine(doc)
    const { line, omitted } = wireLineOf(requested)
    ui.contextSetCriteriaIndicator({ status: 'loading', respondent, omitted })

    const answer = await this._askCriteriaSolver({ line })
    if (!isAnswerForLine(requested, this._ctxService.getDoc())) return   // the line moved meanwhile — dropped
    if (answer.ok) {
      ui.contextSetCriteriaIndicator({ status: 'results', respondent, omitted, interest: answer.body.interest ?? [] })
      this._commitHearing(`Try it (${respondent})`, d => recordTrial(d, respondent, seenSnapshotOf(answer.body.candidates)))
    } else {
      ui.contextSetCriteriaIndicator({ status: answer.kind, respondent, omitted, message: answer.message })
      this._commitHearing(`Try it (${respondent})`, d => recordTrial(d, respondent, []))
    }
  }

  /**
   * One call to the criteria solver through the BFF. Never throws: the result
   * says whether it answered, or why not — `unavailable` (no BFF) and `error`
   * (the BFF or core/ refused) are different facts with different remedies.
   *
   * @param {{line: object|null, proposedLine?: object}} request
   * @returns {Promise<{ok: true, body: object} | {ok: false, kind: 'unavailable'|'error', message: string}>}
   */
  async _askCriteriaSolver(request) {
    if (!request.line) {
      return { ok: false, kind: 'error', message: 'No end user has a complete line yet — there is nothing to ask the solver.' }
    }
    const svc = this._ctrl._service
    let bff = svc?.bff ?? null
    if (!bff && svc?.connectBff) {
      try { await svc.connectBff() } catch { /* reported below as unavailable */ }
      bff = svc.bff ?? null
    }
    if (!bff) {
      return { ok: false, kind: 'unavailable', message: `The solver is not reachable. ${glossary(TERM.SERVER_VERSION).explain}` }
    }
    try {
      return { ok: true, body: await bff.criteriaTrial(request) }
    } catch (err) {
      const details = Array.isArray(err?.details) && err.details.length ? ` — ${err.details.join('; ')}` : ''
      return { ok: false, kind: 'error', message: `${err?.message ?? String(err)}${details}` }
    }
  }

  /** The respondent picks a candidate on their latest look (ADR-165 D3). */
  hearingChoose(candidateId) {
    const respondent = useUIStore.getState().context.wizard?.respondent
    if (!respondent) {
      this._ctrl._uiView.showToast('Pick who is answering first (Step 1).', { type: 'warn' })
      return
    }
    this._commitHearing(`Choose ${candidateId} (${respondent})`, doc => chooseCandidate(doc, respondent, candidateId))
  }

  // ── Parametric asset viewer (ADR-063 Phase 4) ────────────────────────────────
  // The 3-D viewer is an INPUT DEVICE: sliders drive the pure `instantiateAsset`
  // fragment, the ghost preview responds live, and the only doc-mutating exit is
  // an explicit commit that records the converted numbers/text (variables + one
  // asserted fact) through the generic doc-edit command — the 3-D state itself
  // is never committed (ADR-063 Goal 2; optimistic preview / pessimistic commit
  // — ADR-050 Phase 3 discipline). Sole writer of `context.assetViewer`; sole
  // owner of `_assetPreview` (disposed on close / exit — PHILOSOPHY #4/#9).

  /**
   * Open the parametric viewer on an asset at its schema defaults and render the
   * live ghost preview.
   *
   * **Not gated on the floor any more (ADR-106 D3).** Shaping an asset is
   * modelling; its entrance is `+ Add` and its sliders live in the N panel, so
   * requiring an open negotiation was a consequence of the old address, not of
   * the act. Committing still needs a document — that guard moved to
   * `commitAsset()`, where the write actually happens, and it names its reason.
   *
   * The N panel is forced open because that is where the sliders are: an entrance
   * that lands the user on a panel they cannot see is a silent no-op (原則 #11).
   *
   * @param {string} assetId — PARAMETRIC_CATALOG entry id
   */
  openAssetViewer(assetId) {
    const asset = getParametricAsset(assetId)
    if (!asset) {
      this._ctrl._uiView.showToast(`Unknown asset: ${assetId}`, { type: 'warn' })
      return
    }
    const values = clampParams(asset, {})
    const ui = useUIStore.getState().actions
    ui.contextSetAssetViewer({ assetId, values })
    ui.setNPanelVisible(true)

    if (!this._assetPreview) this._assetPreview = new ParametricPreviewView(this._ctrl._sceneView.scene)
    this._assetPreview.update(instantiateAsset(asset, values).entities)

    // Frame the camera once per open (per-keystroke re-framing would disorient —
    // same rule as the intake ghost).
    const sphere = this._assetPreview.boundingSphere()
    if (sphere) this._ctrl._sceneView.fitCameraToSphere(sphere.center, sphere.radius * 1.6)
  }

  /**
   * Live slider change: clamp through the pure layer, replace the slice, and
   * rebuild the ghost. No doc mutation, no CommandStack — a preview keystroke
   * is not a commit.
   * @param {string} key
   * @param {number} value
   */
  setAssetParam(key, value) {
    const viewer = useUIStore.getState().context.assetViewer
    if (!viewer) return
    const asset = getParametricAsset(viewer.assetId)
    if (!asset) return
    const values = clampParams(asset, { ...viewer.values, [key]: value })
    useUIStore.getState().actions.contextSetAssetViewer({ ...viewer, values })
    this._assetPreview?.update(instantiateAsset(asset, values).entities)
  }

  /**
   * Commit the current parameter values as doc entries (variables + one asserted
   * fact — the "converted numbers/text") through the generic doc-edit command so
   * the whole commit is one undoable mutation. A recommit upserts by ref (pure
   * `applyAssetCommit`), never duplicates. The viewer stays open so the user can
   * keep iterating; the preview ghost stays a preview.
   */
  commitAsset() {
    const viewer = useUIStore.getState().context.assetViewer
    if (!viewer) return
    // Shaping is document-free; WRITING is not. The authority for "is there a
    // document" is ContextService — never a UI mirror (ADR-106 D4).
    if (!this._ctxService.loaded) {
      this._ctrl._uiView.showToast(
        'Committing writes variables into a requirements file — start one from New Project or open a project first.',
        { type: 'warn' },
      )
      return
    }
    const asset = getParametricAsset(viewer.assetId)
    if (!asset) return
    const beforeDoc = this._ctxService.getDoc()
    const afterDoc  = applyAssetCommit(beforeDoc, asset, viewer.values)
    this._runDocEdit(beforeDoc, afterDoc, `Commit asset ${asset.name}`, 'Could not commit asset')
    this._ctrl._uiView.showToast(
      `Committed "${asset.name}" — ${asset.params.length} variable${asset.params.length > 1 ? 's' : ''} + 1 fact (numbers, not boxes)`,
    )
  }

  /** Close the viewer and dispose the ghost preview (PHILOSOPHY #9). */
  closeAssetViewer() {
    useUIStore.getState().actions.contextSetAssetViewer(null)
    this._disposeAssetPreview()
  }

  _disposeAssetPreview() {
    if (!this._assetPreview) return
    this._assetPreview.dispose()
    this._assetPreview = null
  }

  // ── Live intake preview (Phase 3 — Entry D, ADR-051 §3) ─────────────────────

  /**
   * Drive a single live uncertainty-band ghost from the IntakePanel's admissible
   * interval inputs (ADR-051 Entry D). As the user types `[lo, hi]` the band
   * grows / shrinks in 3-D, making the uncertainty of an unfixed acceptance band
   * tangible (ADR-047 ghost lineage; the band is only collapsed by an explicit
   * Decision — ADR-046 invariant 2). `spec === null` clears the preview.
   *
   * The ghost is reused across keystrokes (updated in place — PHILOSOPHY #4/#9);
   * the camera is framed once when it first appears (re-framing per keystroke
   * would be disorienting). Sole owner: created here, disposed in `previewIntake(null)`
   * and `exit()`.
   *
   * @param {{ lo:number, hi:number, unit?:string, label?:string }|null} spec
   */
  previewIntake(spec) {
    if (!this._ctxService.loaded || !spec) { this._disposeIntakeGhost(); return }
    const { lo, hi, unit = '', label = 'requirement' } = spec
    if (!(hi > lo)) { this._disposeIntakeGhost(); return }

    const nominal   = (lo + hi) / 2
    const labelText = `${label}: ${fmtNum(lo)}–${fmtNum(hi)} ${unit} · unconfirmed`

    if (this._intakeGhost) {
      this._intakeGhost.setIntervalPreview({ interval: [lo, hi], nominal, labelText })
      return
    }

    // First appearance — pick a fixed slab thickness from the initial span and
    // frame the camera once (subsequent updates only move / rescale the band).
    const span = Math.max(hi - lo, 1e-6)
    const side = Math.max(span * 0.5, 1)
    const dims = { x: Math.max(span * 0.15, 0.5), y: side, z: side }
    const position = { x: 0, y: 0, z: dims.z / 2 }

    this._intakeGhost = new UncertaintyGhostView(this._ctrl._sceneView.scene, document.body, {
      axis: 'x', interval: [lo, hi], nominal, dims, position, labelText,
      // The intake slot holds at most one ghost (0..1) and it has no doc identity
      // yet — the slot's name is its identity (declared, not defaulted).
      id: 'intake',
    })
    this._intakeGhost.showNominal(true)

    const center = new THREE.Vector3(nominal, 0, dims.z / 2)
    const radius = Math.max(span / 2 + dims.x, side)
    this._ctrl._sceneView.fitCameraToSphere(center, radius)
  }

  _disposeIntakeGhost() {
    if (!this._intakeGhost) return
    this._intakeGhost.dispose()
    this._intakeGhost = null
  }

  // ── Deciding a size against a 3D thing (ADR-195 D2) ─────────────────────────

  /**
   * Draw the draft of a quantity answer against the 3D thing its fact declares
   * (`against` — ADR-195 D1): two jaw plates on either side of the workpiece, as
   * far apart as the slider says. Nothing is written to the document until the
   * person presses Answer (the same `answerQuestion` as the number box).
   * `value === null` ends the draft.
   *
   * The plates take the thing's size from the document (the source the check is
   * judged on) and its centre and orientation from the live Solid, so a moved
   * workpiece still gets its jaws. Sole owner of `_openingPreview` (原則 #4/#9):
   * created here, disposed here, in `exit()` and when the question closes.
   *
   * @param {string} questionRef
   * @param {number|null} value — mm
   */
  previewQuantity(questionRef, value) {
    const ui = useUIStore.getState()
    const q = this.isNegotiation ? ui.context.form.find(f => f.ref === questionRef) : null
    if (value == null || !q?.against) { this._endOpeningPreview(); return }
    const entities = this._ctxService.getCompiled()?.layoutDsl?.entities ?? []
    const solid = this._ctrl._scene.objects.get(buildRefMap(entities).get(q.against.ref))
    if (!(solid instanceof Solid)) {
      // The card offers no slider while the thing is out of 3D (`againstInView`),
      // so this is a race at most. Say it once per question, not once per step
      // (PR #520 review — a drag would stack dozens of the same toast).
      this._endOpeningPreview()
      if (this._openingMissingToldFor !== questionRef) {
        this._openingMissingToldFor = questionRef
        this._ctrl._uiView.showToast(`${q.against.name} is not in the 3D view — the opening cannot be shown against it.`, { type: 'warn' })
      }
      return
    }
    this._openingMissingToldFor = null
    const across = q.against.size[q.against.axis]
    if (!this._openingPreview || this._openingPreview.questionRef !== questionRef) {
      this._disposeOpeningPreview()
      const { center, quaternion } = frameOfCorners(solid.corners, solid.orientation)
      this._openingPreview = new OpeningPreviewView(this._ctrl._sceneView.scene,
        { center, quaternion, size: q.against.size, axis: q.against.axis })
      this._openingPreview.questionRef = questionRef
      // Frame the workpiece once, when the jaws first appear (the Robotics view
      // opens on the whole cell, where a 40 mm part and its jaws are a few pixels;
      // the phone check of 2026-12-21 showed them off screen). Later moves of the
      // slider do not move the camera — re-framing per step would be disorienting.
      const reach = Math.max(q.against.size.x, q.against.size.y, q.against.size.z, openingRange(across).max)
      this._ctrl.flyToSphere(center, reach * 2.2)
    }
    this._openingPreview.setOpening(value, openingFit(value, across))
    ui.actions.contextSetQuantityDraft({ questionRef, value })
  }

  _endOpeningPreview() {
    this._disposeOpeningPreview()
    if (useUIStore.getState().context.quantityDraft) useUIStore.getState().actions.contextSetQuantityDraft(null)
  }

  _disposeOpeningPreview() {
    if (!this._openingPreview) return
    this._openingPreview.dispose()
    this._openingPreview = null
  }

  // ── Negotiation (Phase 2, data only) ─────────────────────────────────────────

  /**
   * Open the negotiation view over the loaded context document. The view is a
   * persistent overlay on the loaded context — it never replaces the user's
   * scene. If no document is loaded yet, guide the user instead of bootstrapping
   * a demo (the cell examples are reachable as "New Project" templates).
   */
  enterNegotiation() {
    if (this.isActive) { this._showFloor(); return }
    if (this._ctxService.loaded) { this._startNegotiation(); return }
    this._ctrl._uiView.showToast(
      'No requirements file is open, so there is nothing to decide yet. Start one with Start ▾ → From a requirements template, or open yours with Open ▾ → Open project.',
      { type: 'warn', duration: 8000 },
    )
  }

  _startNegotiation() {
    this.closeValueBar()   // the panel takes its place
    const doc    = this._ctxService.getDoc()
    const result = this._ctxService.getValidatorResult()

    // No panel is hidden or shifted on the way in (ADR-106 D2). The floor is at
    // the bottom edge now, so the N panel, the gizmo
    // and the projection toggle stay where they are — which is the whole point:
    // ADR-104 made a 3-D drag on someone else's claim produce a proposal, and
    // until now the panel showing what you dragged was deleted on entry.
    // (On a phone the N panel is a drawer over the 3D view, and the floor would open
    // folded under it — `_showFloor` below closes the drawer. ADR-200 D3.)
    const form = this._ctxService.projectForm()
    const ui = useUIStore.getState().actions
    ui.contextStart({
      mode:                FLOOR_MODE.NEGOTIATE,
      docMeta:             this._docMeta(doc),
      decisions:           doc?.decisions ?? [],
      actors:              doc?.actors ?? [],
      variables:           doc?.variables ?? [],
      requirements:        doc?.requirements ?? [],
      given:               doc?.given ?? [],
      conflicts:           result.conflicts,
      negotiationClusters: result.negotiationClusters,
      conflictMatrix:      this._ctxService.projectMatrix(),
      resolutionOrder:     this._ctxService.projectOrder(),
      form,
      // `checks` is not projected here: it is a fact of the document, written on
      // the document edge by `_refreshDocReadModels` (ADR-194 D4).
      // The floor's read models are projected on the way in, not on the first
      // later edit: the agreement question (R12 unagreed) renders its buttons
      // from `criteriaLine`, and a browser run of ADR-165 PR2 found it empty on
      // import — the question asked with nothing to press (原則 #11). The
      // agenda had the same gap (proposals in a loaded file stayed off the
      // floor until something re-projected).
      agendaRows:          this._ctxService.projectAgenda(),
      criteriaLine:        this._ctxService.criteriaLine(),
    })
    // The whole Why-rooted 5W1H tree overview (ADR-052 Phase 3 — bird's-eye
    // complement to the selection-driven Why breadcrumb).
    ui.contextSetWhyTree(this._ctxService.whyTree())
    ui.contextSetTab(form.length > 0 ? FLOOR_TAB.QUESTIONS : FLOOR_TAB.MATRIX)
    // A blank doc used to open the floor on its `wizard` tab. The wizard is not
    // in the floor any more (ADR-106 D3), so the entrance is opened instead of a
    // tab being selected — same intent (ADR-063 Phase 3: the guided route is the
    // canonical entry for a doc with nothing in it), different address. Opening
    // the floor over an empty document without saying so would be a room with
    // nothing to agree on (原則 #11).
    // Only a document with nothing in it: one started from the scene holds things,
    // and the form would cover them. Questions offers the form there (ADR-201 D6).
    const isBlank = (doc?.actors?.length ?? 0) === 0 && (doc?.specification?.layout?.entities?.length ?? 0) === 0
    this._mode = FLOOR_MODE.NEGOTIATE
    this._provenanceSceneId = null
    this._showFloor()
    // After `_showFloor`: on a phone the two share one place, and the entrance is in front.
    if (isBlank) this._showDocIntake(DOC_INTAKE_TAB.WIZARD)
  }

  // ── Why breadcrumb / φ⁻¹ provenance (ADR-052 Phase 2) ────────────────────────

  /**
   * Surface the Why provenance of a selected scene entity in the inspector
   * (ADR-052 Phase 2 — "scene operation → provenance presentation"). The selected
   * mesh is a *derived* What/How projection of the canonical doc (invariant 9); this
   * climbs the doc's derived→source edges (φ⁻¹) back to the Why — the KPI / criterion
   * / Intent that the placement exists to satisfy — with the measured-vs-target Gap
   * joined in by ContextService. Only meaningful in negotiate mode, where the derived
   * scene is visible and selectable (author / ghost hide the meshes).
   *
   * @param {string|null} sceneId — selected scene entity id, or null to clear
   */
  showProvenance(sceneId) {
    if (!this.isNegotiation) return
    const ui = useUIStore.getState().actions
    if (!sceneId) {
      this._provenanceSceneId = null
      ui.contextSetProvenance(null)
      return
    }
    const prov = this._ctxService.recoverProvenance(sceneId)
    if (!prov || !prov.found) {
      // The tapped entity is not context-derived (e.g. a user-added solid) — clear
      // rather than leaving a stale breadcrumb (PHILOSOPHY #11: no silent staleness).
      this._provenanceSceneId = null
      ui.contextSetProvenance(null)
      return
    }
    this._provenanceSceneId = sceneId
    ui.contextSetProvenance(prov)
    ui.contextSetTab(FLOOR_TAB.WHY)
  }

  /**
   * Select a thing named on a resolution step (ADR-201 D5). Selecting in the 3D view
   * opens Why; pressed from a step it must not take the step away, so the panel stays
   * on the tab it was pressed in — Why holds the answer when it is opened.
   * @param {string} sceneId
   */
  selectPlaced(sceneId) {
    const { context, callbacks, actions } = useUIStore.getState()
    callbacks.outlinerOnSelect?.(sceneId)
    actions.contextSetTab(context.inspectorTab)
    this._ctrl.bringIntoView(sceneId)
  }

  /**
   * Select a shared design variable (ADR-107). Clicking the same variable again
   * clears the selection, so the header behaves like every other toggle in the
   * matrix — and clearing goes through `clearSelection()`, the same verb, rather
   * than through a bespoke "unselect variable" path.
   *
   * @param {string} ref — a `variables[].ref`
   */
  /**
   * Take a variable to where its conflict is decided (ADR-193 D3): the
   * requirements panel opens (from closed, or from the region view that has no
   * Matrix), the variable is selected — never toggled off — and its Matrix row
   * is brought into view. A value that only waits for approval is approved under the
   * 3D view instead (ADR-211).
   * @param {string} ref
   */
  openVariableInRequirements(ref) {
    if (!this._ctxService.loaded) { this.enterNegotiation(); return }   // says why
    if (this.openApprovalBar(ref)) return
    if (this.isAuthoring) this.exit()
    if (!this.isActive) this._startNegotiation()
    const sel = this._ctrl._selMgr
    const already = sel.selection.kind === SELECTION_KIND.VARIABLES
      && sel.variableRefs.size === 1 && sel.variableRefs.has(ref)
    if (!already) sel.selectOnly(variableRef(ref))
    const ui = useUIStore.getState().actions
    ui.contextSetTab(FLOOR_TAB.MATRIX)
    ui.contextFocusVariable(ref)
    this._showFloor()
  }

  /**
   * Open the requirements panel on one tab, from any state of the panel (ADR-194
   * D4 — the "take me there" contract of ADR-193): not loaded → say why; authoring
   * or the regions view → leave it (neither draws the requirements tabs — the
   * regions view draws Matrix only, so landing there left an empty panel; PR #519
   * review); closed → open; open on another tab → switch. A blocked check's
   * "Answer it" lands on Questions this way, where its question is.
   * @param {string} tab — a `FLOOR_TAB` id
   */
  openRequirementsTab(tab) {
    if (!this._ctxService.loaded) { this.enterNegotiation(); return }   // says why
    if (this.isActive && !this.isNegotiation) this.exit()   // author / ghost
    if (!this.isActive) this._startNegotiation()
    useUIStore.getState().actions.contextSetTab(tab)
    this._showFloor()
  }

  /**
   * Bring the open panel's contents into view: on a phone it may stand folded, by
   * choice or under a drawer (ADR-200 D3), or be behind Document intake (ADR-202 D2).
   * Every press that leads to the panel ends here, so none of them lands on a title
   * row (原則 #34).
   */
  _showFloor() {
    const { docIntake, actions: ui } = useUIStore.getState()
    if (docIntake && isNarrowViewport()) ui.docIntakePutBehind()
    if (floorStance(useUIStore.getState(), isNarrowViewport()) !== FLOOR_STANCE.FOLDED) return
    this._ctrl.closeDrawers()
    const { context, actions } = useUIStore.getState()
    if (context.floorSize === FLOOR_SIZE.FOLDED) actions.contextSetFloorSize(FLOOR_SIZE.HALF)
  }

  /**
   * "Not clear" → the failing checks and their reasons (ADR-194 D4). They are
   * drawn in one place, under the checks HUD on the 3D view; this asks it to open.
   * It used to open the requirements panel, which shows no checks at all — on the
   * Questions tab, with the failing check nowhere on screen (2026-12-20).
   */
  showFailingChecks() {
    const { actions } = useUIStore.getState()
    // On a phone a large panel leaves no room for that list: it would open behind it.
    if (floorStance(useUIStore.getState(), isNarrowViewport()) === FLOOR_STANCE.LARGE) {
      if (sheetInFront(useUIStore.getState()) === SHEET.INTAKE) actions.docIntakeSetSize(FLOOR_SIZE.HALF)
      else actions.contextSetFloorSize(FLOOR_SIZE.HALF)
    }
    actions.contextRevealChecks()
  }

  selectVariable(ref) {
    const sel = this._ctrl._selMgr
    if (sel.selection.kind === SELECTION_KIND.VARIABLES && sel.variableRefs.has(ref)) {
      sel.clearSelection()
      return
    }
    sel.selectOnly(variableRef(ref))
  }

  // ── Region authoring (Phase 3, §4.5) ─────────────────────────────────────────

  /**
   * Start the live region-authoring overlay over the loaded context. The loaded
   * doc must carry single-variable region requirements; if it does not (nothing
   * loaded, or a non-region scenario), guide the user instead of replacing the
   * scene with a demo (the region example is the "Robot Cell — Regions" template).
   */
  enterAuthoring() {
    if (this.isActive) return
    if (this._ctxService.loaded && this._regionReqs(this._ctxService.getDoc()).length > 0) {
      this._startAuthoring(); return
    }
    this._ctrl._uiView.showToast(
      "This view needs a context with region requirements — load the 'Robot Cell — Regions' template from New Project.",
      { type: 'warn' },
    )
  }

  _startAuthoring() {
    this.closeValueBar()
    const ctrl = this._ctrl
    const doc  = this._ctxService.getDoc()

    // The compiled zone meshes are hidden — the draggable widgets ARE the regions.
    // (Only the *derived meshes* — no side panel is hidden here any more: ADR-106 D2.)
    this._hideDerivedMeshes()

    // Mutable clone the live drag recolours; the canonical doc stays authoritative.
    this._editCtx = JSON.parse(JSON.stringify(doc))

    this._authorWidgets = []
    for (const req of this._regionReqs(doc)) {
      const widget = new RegionAuthoringWidget(ctrl._sceneView.scene, document.body, {
        region: req.admissible.region,
        handleRadius: 30,
        labelText: req.by ?? req.ref,
        id: req.ref,
      })
      this._authorWidgets.push({ reqRef: req.ref, varRef: req.constrains[0], widget })
    }

    this._fitToCompiled()

    const ui = useUIStore.getState().actions
    ui.contextStart({
      mode:     FLOOR_MODE.AUTHOR,
      docMeta:  this._docMeta(doc),
      conflicts: [],
    })
    ui.contextSetTab(FLOOR_TAB.CONFLICTS)
    this._mode = FLOOR_MODE.AUTHOR
    this._showFloor()
    this._authorDrag = null
    this._recolourAuthoring(validateContext(this._editCtx))
  }

  /**
   * Recolour widgets + publish conflicts from a validator result — and the
   * gated resolution order of the live edit copy, because the floor header and
   * the celebration read "done" only through it (#483). Without it the author
   * floor would show the order left over from the previous mode (`contextStart`
   * merges, it does not reset).
   */
  _recolourAuthoring(result) {
    const conflictVars = new Set(result.conflicts.map(c => c.variable))
    for (const w of this._authorWidgets) w.widget.setConflict(conflictVars.has(w.varRef))
    const ui = useUIStore.getState().actions
    ui.contextSetMatrix(
      null, // the author floor shows no matrix
      result.negotiationClusters,
      projectResolutionOrder(this._editCtx, result, { approvedRefs: approvedDecisionRefs(this._editCtx) }),
    )
    ui.contextSetConflicts(result.conflicts)
  }

  // Pointer delegation from AppController (returns true when the event is consumed).

  onAuthorPointerDown(e) {
    if (!this.isAuthoring) return false
    if (e.button !== 0 && e.pointerType !== 'touch') return false
    const ctrl = this._ctrl
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const meshes = this._authorWidgets.flatMap(w => w.widget.handleMeshes)
    const hits = ctrl._raycaster.intersectObjects(meshes, false)
    if (hits.length === 0) return false // let OrbitControls handle non-handle drags

    const mesh  = hits[0].object
    const entry = this._authorWidgets.find(w => w.widget.handleMeshes.includes(mesh))
    if (!entry) return false
    const pt = new THREE.Vector3()
    if (!ctrl._raycaster.ray.intersectPlane(ctrl._groundPlane, pt)) return false

    // Snapshot the admissible at pointer-down — the undo target of the whole drag.
    entry.before = { region: entry.widget.getRegion() }
    entry.widget.startDrag(mesh.userData.handleId, pt)
    this._authorDrag = entry
    ctrl._controls.enabled = false
    ctrl._activeDragPointerId = e.pointerId
    return true
  }

  onAuthorPointerMove(e) {
    if (!this.isAuthoring || !this._authorDrag) return false
    const ctrl = this._ctrl
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const pt = new THREE.Vector3()
    if (!ctrl._raycaster.ray.intersectPlane(ctrl._groundPlane, pt)) return true
    // Live recolour ONLY (optimistic) — re-validate the cloned edit context, never
    // the canonical doc. Full regeneration is deferred to pointer-up (§7).
    const region = this._authorDrag.widget.dragTo(pt)
    this._editCtx = applyAdmissibleEdit(this._editCtx, this._authorDrag.reqRef, { region })
    this._recolourAuthoring(validateContext(this._editCtx))
    return true
  }

  onAuthorPointerUp() {
    if (!this.isAuthoring || !this._authorDrag) return false
    const drag = this._authorDrag
    drag.widget.endDrag()
    this._authorDrag = null
    this._ctrl._controls.enabled = true
    this._ctrl._activeDragPointerId = null

    const after = { region: drag.widget.getRegion() }
    // Skip a no-op drag (a tap on a handle with no movement).
    if (JSON.stringify(after.region) !== JSON.stringify(drag.before.region)) {
      this._commitRegionEdit(drag.reqRef, drag.before, after)
    }
    return true
  }

  /**
   * Commit a finished region edit through the CommandStack so it is undoable. The
   * command mutates the canonical doc + regenerates (ADR-050 §3.5); the service's
   * `contextChanged` event then drives `_reproject()`. If the edit would orphan a
   * Decision (resolves a conflict R6 no longer emits — ADR-049 invariant 7),
   * compileContext throws; we surface it and roll the widget back (PHILOSOPHY #11).
   */
  _commitRegionEdit(reqRef, before, after) {
    const ctrl = this._ctrl

    // ADR-104 D3: the same gesture lands in one of two places depending on who
    // owns the claim. This is the whole "propose vs. decide" boundary made
    // physical — dragging a region you do not own is not refused (that would be
    // the silent no-op #11 forbids) and does not silently overwrite someone
    // else's claim either. It becomes a proposal carrying the diff you drew.
    const target = { kind: TARGET_KIND.REQUIREMENT_ADMISSIBLE, ref: reqRef }
    const { permission, reason } = this._ctxService.editPermission(this._keyring, target)
    if (permission !== EDIT_PERMISSION.DIRECT) {
      // Roll the widget back: the canonical claim has not moved, and a widget
      // left at the proposed position would be a second, disagreeing answer to
      // "where is this region?" (§1.1).
      const entry = this._authorWidgets.find(w => w.reqRef === reqRef)
      entry?.widget.setRegion(before.region)
      this._editCtx = applyAdmissibleEdit(this._editCtx, reqRef, before)
      this._recolourAuthoring(validateContext(this._editCtx))

      useUIStore.getState().actions.contextSetProposalDraft({ target, from: before, to: after, reason })
      ctrl._uiView.showToast(`${reason} Write a reason to propose the change.`, { type: 'info' })
      return
    }

    const cmd = createEditAdmissibleCommand(this._ctxService, reqRef, before, after, this._viewContext())
    Promise.resolve(cmd.execute())
      .then(() => {
        ctrl._commandStack.push(cmd)   // post-hoc record (CODE_CONTRACTS push vs execute)
        ctrl._refreshUndoRedoState()
      })
      .catch((err) => {
        ctrl._uiView.showToast(`Could not apply region edit: ${toastReason(err)}`, { type: 'error' })
        console.error('[ContextController]', err)
        const entry = this._authorWidgets.find(w => w.reqRef === reqRef)
        entry?.widget.setRegion(before.region)
        this._editCtx = applyAdmissibleEdit(this._editCtx, reqRef, before)
        this._recolourAuthoring(validateContext(this._editCtx))
      })
  }

  // ── Region ghost overlay (Phase 3, §5.3) ─────────────────────────────────────

  /**
   * Overlay each actor's admissible footprint as a persona-coloured ghost over
   * the loaded context. As with authoring the loaded doc must carry region
   * requirements; guide the user otherwise instead of replacing the scene.
   */
  enterRegionGhost() {
    if (this.isActive) return
    if (this._ctxService.loaded && this._regionReqs(this._ctxService.getDoc()).length > 0) {
      this._startRegionGhost(); return
    }
    this._ctrl._uiView.showToast(
      "This view needs a context with region requirements — load the 'Robot Cell — Regions' template from New Project.",
      { type: 'warn' },
    )
  }

  _startRegionGhost() {
    this.closeValueBar()
    const doc    = this._ctxService.getDoc()
    const result = this._ctxService.getValidatorResult()

    // The compiled zone meshes are hidden — the persona ghosts ARE the regions.
    this._hideDerivedMeshes()

    this._buildRegionGhosts()

    this._fitToCompiled()

    const ui = useUIStore.getState().actions
    ui.contextStart({
      mode:                FLOOR_MODE.GHOST,
      docMeta:             this._docMeta(doc),
      decisions:           doc?.decisions ?? [],
      conflicts:           result.conflicts,
      negotiationClusters: result.negotiationClusters,
      conflictMatrix:      this._ctxService.projectMatrix(),
      resolutionOrder:     this._ctxService.projectOrder(),
    })
    ui.contextSetPersonaFilter(null)
    ui.contextSetTab(FLOOR_TAB.MATRIX)
    this._mode = FLOOR_MODE.GHOST
    this._ghostFilter = null
    this._showFloor()
  }

  /**
   * (Re)build the 3-D persona ghosts from a committed projection — the sole
   * builder for both the overlay entry and the ghost-mode re-projection
   * (ADR-065 Phase 5). Disposes any previous views first (PHILOSOPHY #9) and
   * records the projection as the controller-local presentation history the
   * resolve choreography diffs against.
   *
   * @param {object[]} [ghosts]  projectGhosts() output (recomputed if absent)
   */
  _buildRegionGhosts(ghosts = this._ctxService.projectGhosts()) {
    for (const v of this._regionGhosts) v.dispose()
    this._regionGhosts = ghosts.map(g => this._makeGhostView(g))
    if (this._ghostFilter) for (const v of this._regionGhosts) v.setPersonaFilter(this._ghostFilter)
    this._ghostData = ghosts
    // Ghost mode already shows every variable's band, so the selection-driven
    // ones would be a second layer of the same pixels (原則 #4).
    this._disposeSelectionBands()
  }

  /** One construction of a band view — shared by the mode-driven and the
   *  selection-driven owners so the persona colouring cannot diverge (§1.1). */
  _makeGhostView(g) {
    const actorOrder = (this._ctxService.getDoc()?.actors ?? []).map(a => a.ref)
    const regions = g.regions.map(r => ({
      ...r, color: personaColor(Math.max(0, actorOrder.indexOf(r.actor))),
    }))
    return new RegionGhostView(this._ctrl._sceneView.scene, document.body, { ...g, regions })
  }

  /**
   * THE undecided band of the SELECTED variables (ADR-107 D4) — the 3-D shape a
   * `variables` selection declares, so that picking a column in the floor's
   * matrix is not a silent no-op (原則 #11).
   *
   * Bands are `f(mode, selection)` and this is the one place that derives them:
   * ghost mode already paints every variable's band, so the selection-driven
   * layer stays empty there; everywhere else the selected refs get theirs. It is
   * a WHOLESALE rebuild — deselecting is `showVariableBands([])`, not a patch
   * somebody has to remember (same discipline as `_claimContext`).
   *
   * Called by `SelectionManager`'s declared painter (the push), and re-derived
   * here whenever the OTHER input changes — entering / leaving ghost mode. That
   * is an edge, not a poll (原則 #5).
   *
   * @param {string[]} [refs]  selected variable refs; defaults to re-reading the
   *   selection authority when only the mode changed
   */
  showVariableBands(refs = [...(this._ctrl._selMgr?.variableRefs ?? [])]) {
    this._disposeSelectionBands()
    if (refs.length === 0 || this._mode === 'ghost' || !this._ctxService.loaded) return
    const wanted = new Set(refs)
    this._selectionBands = this._ctxService.projectGhosts()
      .filter(g => wanted.has(g.variable))
      .map(g => this._makeGhostView(g))
  }

  /** Symmetric release of the selection-driven bands (原則 #9). */
  _disposeSelectionBands() {
    for (const v of this._selectionBands) v.dispose()
    this._selectionBands = []
  }

  /**
   * Ghost-mode re-projection (ADR-065 Phase 5): the committed doc changed under
   * the open overlay (undo/redo of an approval or region edit), so rebuild the
   * 3-D ghosts from the fresh projection — the overlay must never go stale
   * (PHILOSOPHY #5, one re-projection path). Any conflict cell that settled
   * between the two committed projections is narrated by the transient
   * recolor→dissolve effect (pure recognition in `regionResolveTransitions`;
   * spawned only through the MotionGovernor). The NEW state renders instantly
   * underneath — the effect narrates the old band's departure, never delays
   * the fact (ADR-065 Consequences §7).
   */
  _refreshRegionGhosts() {
    const fresh = this._ctxService.projectGhosts()
    if (JSON.stringify(fresh) === JSON.stringify(this._ghostData)) return
    // A region-edit undo/redo regenerated the scene — re-hide derived meshes
    // (the persona ghosts ARE the regions here, same as on entry).
    this._hideDerivedMeshes()
    for (const tr of regionResolveTransitions(this._ghostData, fresh)) {
      this._ctrl._motion.spawn(reduced =>
        new RegionResolveEffect(this._ctrl._sceneView.scene, tr.rects, { reduced }))
    }
    this._buildRegionGhosts(fresh)
  }

  // ── Decision approval (undoable doc mutation, ADR-050 §3.5) ───────────────────

  /**
   * Approve a proposed Decision (single or n-ary) through the CommandStack so it
   * is undoable. The matrix transition (`proposed ◐ → resolved ✓`) follows from
   * the doc-derived `approvedRefs` and is repainted by `_reproject()` via the
   * service's `contextChanged` event.
   *
   * @param {string} decisionRef — e.g. d_standoff (single), d_cell_joint (n-ary)
   * @param {{by?: string|null, condition?: string}} [said]  who approves, and on what condition (ADR-256)
   */
  approveDecision(decisionRef, { by = null, condition = '' } = {}) {
    if (!this.isNegotiation && this._valueBar?.decision !== decisionRef) return
    const ctrl = this._ctrl
    const refusal = whyNotApprove(this._ctxService.getDoc(), by)
    if (refusal) { ctrl._uiView.showToast(refusal, { type: 'warn' }); return }

    const cmd = createApproveDecisionCommand(this._ctxService, decisionRef, { by, condition }, this._viewContext())
    cmd.execute()                       // mutates the doc → emits contextChanged → _reproject()
    ctrl._commandStack.push(cmd)        // post-hoc record (CODE_CONTRACTS push vs execute)
    ctrl._refreshUndoRedoState()

    const doc = this._ctxService.getDoc()
    const words = decisionWords((doc?.decisions ?? []).find(x => x.ref === decisionRef), doc?.variables)
    ctrl._uiView.showToast(`Approved: ${words || decisionRef}`, { type: 'info' })
  }

  /**
   * One more person approves what is approved already: a row is added, and nothing else changes (ADR-256).
   * @param {string} decisionRef
   * @param {{by: string|null, condition?: string}} said
   */
  addApproval(decisionRef, said) {
    const beforeDoc = this._ctxService.getDoc()
    const refusal = whyNotAdd(beforeDoc, decisionRef, said.by)
    if (refusal) { this._ctrl._uiView.showToast(refusal, { type: 'warn' }); return }
    const afterDoc = addApproval(beforeDoc, decisionRef, signedNow(said))
    return this._executeAndRecord(createDocEditCommand(this._ctxService, beforeDoc, afterDoc, `Approval by ${said.by}`, this._viewContext()), 'Could not record the approval')
  }

  // ── Ownership / proposals / agenda (ADR-104) ─────────────────────────────────
  //
  // Every verb here goes through the CommandStack and through ContextService's
  // single writers; none of them re-derives a permission inline (the gates live
  // in the pure layer and hand back their reasons with their answer).

  /** The keys held right now — session state, read from the store (ADR-104 D1). */
  get _keyring() { return useUIStore.getState().context.keyring }

  /**
   * Raise a proposal against a claim someone else owns (ADR-104 D3).
   *
   * The 3D gesture that produced `to` already happened; this is where "trying to
   * move it" is recorded rather than refused. Nothing is blocked and nobody's
   * key is needed — that is what makes the third permission state usable rather
   * than a politer way of saying no.
   *
   * @param {{kind: string, ref: string}} target
   * @param {any} from — the claim's value when the gesture started
   * @param {any} to   — the wanted value
   * @param {string} rationale
   * @param {string} by — the proposing actor
   */
  async proposeChange(target, from, to, rationale, by) {
    const ctrl = this._ctrl
    let proposal
    try {
      proposal = makeProposal({
        ref: `${PROPOSAL_REF_PREFIX}${Date.now().toString(36)}`,
        by, target, from, to, rationale,
      })
    } catch (err) {
      // A diffless or reasonless proposal is refused loudly, never dropped
      // (PHILOSOPHY #11 — the input was consumed, so something must be said).
      ctrl._uiView.showToast(toastReason(err), { type: 'error' })
      return null
    }

    // A change to the agreed line carries its margin (ADR-165 D5 / D6): core/
    // says what it gives up. If the solver cannot be asked, the proposal says
    // so (`unassessed`) — an unknown margin is never recorded as "inside".
    const doc = this._ctxService.getDoc()
    if (doc && isFrozenLineTarget(doc, target)) {
      proposal = { ...proposal, margin: await this._assessLineChange(doc, target, to) }
    }

    const cmd = createProposeChangeCommand(this._ctxService, proposal, this._viewContext())
    return Promise.resolve(cmd.execute()).then(() => {
      ctrl._commandStack.push(cmd)
      ctrl._refreshUndoRedoState()
      ctrl._uiView.showToast(
        `Proposed a change to ${target.ref} — it is awaiting its owner's approval`, { type: 'info' })
      return proposal.ref
    })
  }

  /**
   * The margin of a change to the agreed line, from core/ (ADR-165 D6).
   * @returns {Promise<object>} a `proposal.margin` record
   */
  async _assessLineChange(doc, target, to) {
    const { line } = wireLineOf(currentLine(doc))
    const { line: proposedLine } = wireLineOf(lineWithChange(doc, target, to))
    // The record says which version of the line it is about (read before the
    // await — the line may move while the solver is asked).
    const version = lineVersion(doc)
    if (!line || !proposedLine) {
      return marginAtVersion({ kind: MARGIN_KIND.UNASSESSED, reason: 'the line or the proposed line has blanks' }, version)
    }
    const answer = await this._askCriteriaSolver({ line, proposedLine })
    if (!answer.ok) return marginAtVersion({ kind: MARGIN_KIND.UNASSESSED, reason: answer.message }, version)
    try {
      return marginAtVersion(marginOf(answer.body.proposal), version)
    } catch (err) {
      return marginAtVersion({ kind: MARGIN_KIND.UNASSESSED, reason: err.message }, version)
    }
  }

  /**
   * Ask the solver again what a line proposal gives up, against the line as it
   * is NOW (a margin is of one version — closes DEF-068). One undoable doc
   * edit; the earlier reads are dropped with the old record. Refusals are said.
   */
  async reassessProposalMargin(proposalRef) {
    const ui = this._ctrl._uiView
    const doc = this._ctxService.getDoc()
    const proposal = (doc?.proposals ?? []).find(p => p.ref === proposalRef)
    if (!proposal) { ui.showToast(`No proposal "${proposalRef}".`, { type: 'warn' }); return }
    const g = marginReassessGuards(doc, proposal)
    if (!g.ok) { ui.showToast(g.reasons.join(' '), { type: 'warn' }); return }
    const margin = await this._assessLineChange(doc, proposal.target, proposal.to)
    // The line may have moved while the solver was asked: the answer would be
    // stale on arrival, so it is dropped and said — never written as current.
    if (lineVersion(this._ctxService.getDoc()) !== lineVersion(doc)) {
      ui.showToast('The line moved while the solver was asked — assess again.', { type: 'warn' })
      return
    }
    this._commitHearing(`Assess ${proposalRef} again`, d => withReassessedMargin(d, proposalRef, margin))
    ui.showToast(
      margin.kind === MARGIN_KIND.UNASSESSED
        ? `The margin of ${proposalRef} could not be assessed: ${margin.reason}`
        : `Assessed ${proposalRef} against line v${margin.lineVersion} — every approver reads the new answer`,
      { type: margin.kind === MARGIN_KIND.UNASSESSED ? 'warn' : 'info' })
  }

  /**
   * The held approver keys read a line proposal's margin (ADR-165 D5 G3) —
   * each approver's own act, one undoable command.
   */
  marginReadGuardsFor(proposalRef) {
    const doc = this._ctxService.getDoc()
    const proposal = (doc?.proposals ?? []).find(p => p.ref === proposalRef)
    if (!proposal) return { ok: false, reasons: [`no proposal "${proposalRef}"`], readers: [] }
    return marginReadGuards(doc, proposal, this._keyring)
  }

  readProposalMargin(proposalRef) {
    this._commitHearing(`Read what ${proposalRef} gives up`, doc => readMargin(doc, proposalRef, this._keyring))
  }

  /**
   * Approve a proposal (ADR-104 U1 — claim + receipt in one command).
   *
   * The signature comes from the service, which refuses when the guards refuse
   * and hands back the reasons. A refusal is shown, never swallowed: "the button
   * did nothing" is the worst failure shape (PHILOSOPHY #11 / ADR-065).
   */
  approveProposal(proposalRef, condition = '') {
    const ctrl = this._ctrl
    const signature = this._ctxService.signatureForProposal(proposalRef, this._keyring)
    if (!signature) {
      const { reasons } = this._ctxService.approvalGuards(proposalRef, this._keyring)
      ctrl._uiView.showToast(reasons.join(' '), { type: 'error' })
      return null
    }

    const cmd = createApproveProposalCommand(this._ctxService, proposalRef, { ...signature, condition }, this._viewContext())
    return Promise.resolve(cmd.execute()).then(() => {
      ctrl._commandStack.push(cmd)
      ctrl._refreshUndoRedoState()
      // A line approval may be one of several (ADR-165 D5): say whether the
      // line moved, or who it is still waiting on — never a bare "approved".
      const after = this._ctxService.approvalGuards(proposalRef, this._keyring)
      const moved = !after.line || after.outstanding?.length === 0
      ctrl._uiView.showToast(
        !moved
          ? `Approved ${proposalRef} as ${signature.decidedBy.join(', ')} — still waiting on ${after.outstanding.join(', ')}`
          : signature.noApproversRequired
            ? `Recorded ${proposalRef} — no other end user to approve, so the criteria changed and the change is on record`
            : `Approved ${proposalRef} — the value changed and its decision record is in the Why trail`,
        { type: 'info' })
    }).catch(err => {
      ctrl._uiView.showToast(`Could not approve: ${toastReason(err)}`, { type: 'error' })
      console.error('[ContextController]', err)
    })
  }

  /**
   * The guard verdict for one agenda row, from the predicate that decides it.
   * Proposals go through `approvalGuards`, tabled conflicts through
   * `settlementGuards` — the row says which it is, so the panel never picks.
   *
   * @param {{ref: string, source: string}} row
   * @returns {{ok: boolean, reasons: string[]}}
   */
  guardsFor(row) {
    return row.source === AGENDA_SOURCE.PROPOSAL
      ? this._ctxService.approvalGuards(row.ref, this._keyring)
      : this._withPlaces(this._ctxService.settlementGuards(row.ref, this._keyring))
  }

  /** With the 3D things the value being decided places, so the row can say so before one is typed. */
  _withPlaces(guards) {
    return { ...guards, places: guards.conflict ? this._ctxService.namesPlacedBy(guards.conflict.variable) : [] }
  }

  /**
   * Show in 3D what a value would do, before it is decided (ADR-206 D2). `null`
   * takes the trial away — only the row that put it there can, so a row that
   * closes does not remove another row's.
   * @param {string} conflictRef
   * @param {number|Record<string, number>|null} nominal
   * @param {{moveView?: boolean}} [how]
   */
  tryValue(conflictRef, nominal, { moveView = true } = {}) {
    const inBar = this._valueBar?.kind === 'try' && this._valueBar.conflict.ref === conflictRef
    const conflict = inBar ? this._valueBar.conflict
      : this.isNegotiation ? this._ctxService.getValidatorResult()?.conflicts.find(c => c.ref === conflictRef) : null
    const ui = useUIStore.getState().actions
    if (nominal === null || !conflict) {
      if (this._trial && this._trial.conflictRef !== conflictRef) return
      this._trial?.view.dispose()
      this._trial = null
      ui.contextSetTrial(null)
      this._kpi.sync()
      return
    }
    const { things, checks, places } = this._ctxService.tryValue(conflict, nominal)
    if (things.length === 0) { this.tryValue(conflictRef, null); return }
    const view = this._trial?.view ?? new TrialView(this._ctrl._sceneView.scene, document.body)
    this._trial = { conflictRef, nominal, view }
    const unit = unitOfVariable(this._ctxService.getDoc()?.variables, conflict.variable)
    view.show(things, `${conflict.variable} = ${valueWords(nominal, unit)}`, places)
    if (moveView) this._ctrl.bringPointsIntoView(view.points())
    ui.contextSetTrial({ conflict: conflictRef, variable: conflict.variable, nominal, words: valueWords(nominal, unit),
      drawn: things.filter(t => t.shape).map(t => t.name), 
      later: things.filter(t => !t.shape && !t.nowhere && !places.some(p => p.ref === t.ref)).map(t => t.name), nowhere: things.filter(t => t.nowhere).map(t => t.name), checks })
    this._kpi.sync()
  }

  /**
   * Open the bar that tries values of an undecided variable (ADR-209), from the check that
   * waits for it. It stands where the requirements panel stands, so it takes its place; trying
   * needs no agenda item and writes nothing.
   * It opens on the first value the checks say yes to, or on the middle of the scale.
   * @param {string} variable
   */
  openTrialBar(variable) {
    const bar = this._ctxService.loaded ? this._ctxService.trialOf(variable) : null
    if (!bar) {
      this._ctrl._uiView.showToast(`${variable} has no value to try — it is decided, or nothing in 3D uses it.`, { type: 'info' })
      return
    }
    this._openValueBar({ kind: 'try', ...bar })
    this._pixelsAsked = new Map()
    if (!bar.scale) return   // no slider: the value is typed
    const first = bar.yes.ranges[0]?.from
    this.tryValue(bar.conflict.ref, first ?? middleOf(bar.scale))
  }

  /**
   * Open the bar that tries several values together (ADR-215). It begins with the decided
   * values, those not decided yet in the middle of their scale.
   * @param {import('../context/ManyTrial.js').Values|null} [values]  begin with these instead
   */
  openManyBar(values = null) {
    this.closeValueBar()
    const bar = this._many.open(values)
    if (!bar) {
      this._ctrl._uiView.showToast('No value to move here. A value needs a range to be moved on.', { type: 'info' })
      return
    }
    this.exit()
    this._ctrl.closeDrawers()
    this._setValueBar(bar)
  }

  /**
   * Keep the values in the bar as a set to compare with (ADR-218). Values already kept are not
   * kept twice.
   * @param {string|null} [by]  who acts, when it is known
   */
  keepTriedValues(by = null) {
    const values = this._many.values
    if (!values || this._valueBar.sets.some(s => sameValues(s.values, values))) return
    this._editValueSets(doc => keepValues(doc, values, by), 'Keep values')
  }

  /**
   * Decide on the values in the bar, all of them in one act with its reason (ADR-219). The bar
   * stays, on what is now decided.
   * @param {string|null} by  who decides; null only in a document that names nobody
   * @param {string} rationale
   * @param {string} [condition]  on what condition, for the row of the approval (ADR-256)
   */
  decideTogether(by, rationale, condition = '') {
    const values = this._many.values, bar = this._valueBar
    if (!values || !bar.told || bar.refusal) return
    const beforeDoc = this._ctxService.getDoc()
    const order = this._many.orderToAsk()
    const afterDoc = this._ctxService.decidedWith(values, signedNow({ rationale, by, condition, keyring: this._keyring }))
    return this._executeAndRecord(createDocEditCommand(this._ctxService, beforeDoc, afterDoc, 'Decide on the values together', this._viewContext()), 'Could not decide')
      .then(ok => {
        if (!ok) return
        this._ctrl._uiView.showToast(`Decided ${Object.keys(values).length} values together. Save the file to keep them.`, { type: 'info' })
        this._many.askOrder(order)
      })
  }

  /** The one writer of `planOrder` (ADR-273): one undo each, and no answer is asked again. @param {import('../context/PlanOrder.js').PlanOrder} order */
  setPlanOrder(order) {
    const beforeDoc = this._ctxService.getDoc()
    if (orderOf(beforeDoc) === order) return
    return this._executeAndRecord(createDocEditCommand(this._ctxService, beforeDoc, withOrder(beforeDoc, order), 'Order of the plans', this._viewContext(), { regenerate: false }), 'Could not save the order')
  }

  /** Asked after a decision: list plans in the order that puts this one first from now on? @param {boolean} yes */
  answerOrder(yes) {
    const order = this._valueBar?.asksOrder
    this._many.askOrder(null)
    if (yes && order) return this.setPlanOrder(order)
  }

  /**
   * A number of the real machine was put in (ADR-228 D4). It is provisional until it is said to be measured.
   * @param {string} path  as a `$fact` marker names it
   * @param {number} value
   * @param {boolean} measured
   */
  setMachineNumber(path, value, measured, pair = null) {
    const number = this._valueBar?.numbers?.find(n => n.path === path)
    if (!number || !canStand(number, value) || (value === number.value && measured !== number.provisional && pair === number.pair)) return
    const beforeDoc = this._ctxService.getDoc()
    return this._executeAndRecord(createDocEditCommand(this._ctxService, beforeDoc, withNumber(beforeDoc, path, value, measured, pair), `${measured ? 'Measured' : 'Tried'}: ${number.name}`, this._viewContext()), 'Could not save the number')
  }

  /** The friction two materials usually have, the lowest of its row, tried and not measured (ADR-237). @param {string} path @param {string} id  of `FRICTION_PAIRS` */
  setFrictionPair(path, id) {
    const pair = pairById(id)
    if (pair && this._valueBar?.numbers?.find(n => n.path === path)?.isFriction) return this.setMachineNumber(path, frictionOf(pair), false, id)
  }

  /** The number that stands is the real one. @param {string} path */
  confirmMachineNumber(path) {
    const number = this._valueBar?.numbers?.find(n => n.path === path)
    if (number) return this.setMachineNumber(path, number.value, true)
  }

  /** The jaw is closed by air, or by a motor (ADR-228 D3). @param {string} ref  its tcp @param {string} kind  one of `DRIVE` */
  setDriveKind(ref, kind) {
    const drive = this._valueBar?.drives?.find(d => d.ref === ref)
    if (!drive || drive.kind === kind) return
    const beforeDoc = this._ctxService.getDoc()
    return this._executeAndRecord(createDocEditCommand(this._ctxService, beforeDoc, withDriveKind(beforeDoc, ref, kind), `Drive of ${drive.name}`, this._viewContext()), 'Could not save the drive')
  }

  /** How the parts lie in the tray they are taken from (ADR-229). @param {string|null} kind  one of `FLOW_NODE_ARRANGEMENT`; null = nobody says */
  setLyingKind(kind) {
    const holder = this._valueBar?.holder
    if (holder && holder.arrangement !== kind) return this._editHolder(holder, node => withArrangement(node, kind), `How parts lie in ${holder.name}`, 'Could not save how the parts lie')
  }

  /** Which of the possible heaps is drawn, and which misses a pick is tried with (ADR-230). @param {number} seed */
  setLyingSeed(seed) {
    const holder = this._valueBar?.holder
    if (holder && holder.seed !== seed && isSeed(seed)) return this._editHolder(holder, node => withSeed(node, seed), `Seed ${seed}`, 'Could not save the seed')
  }

  /** How far the tray leans, and to which side (ADR-235). What lies in it goes with it. @param {import('../context/TrayLean.js').Lean} lean */
  setTrayLean(lean) {
    const holder = this._valueBar?.holder
    if (!holder?.lean || !(lean.degrees >= 0 && lean.degrees <= MOST_LEAN) || (lean.degrees === holder.lean.degrees && lean.low === holder.lean.low)) return
    return this._editHolderEntity(holder, tray => withLean(tray, lean), `${holder.name} leans ${lean.degrees}°`, 'Could not save how the tray leans')
  }

  _editHolder(holder, change, label, failed) {
    return this._editHolderEntity(holder, e => ({ ...e, flowNode: change(e.flowNode) }), label, failed)
  }

  _editHolderEntity(holder, change, label, failed) {
    const beforeDoc = this._ctxService.getDoc(), { layout } = beforeDoc.specification
    const entities = layout.entities.map(e => (e.ref === holder.ref ? change(e) : e))
    return this._executeAndRecord(createDocEditCommand(this._ctxService, beforeDoc, { ...beforeDoc, specification: { ...beforeDoc.specification, layout: { ...layout, entities } } },
      label, this._viewContext()), failed)
  }

  /** The one writer of `valueSets[]`: one undo each, and nothing is drawn anew, for no geometry reads them. */
  _editValueSets(write, label) {
    const beforeDoc = this._ctxService.getDoc()
    return this._executeAndRecord(createDocEditCommand(this._ctxService, beforeDoc, write(beforeDoc), label, this._viewContext(), { regenerate: false }), 'Could not save the values')
  }

  /** The one bar under the 3D view takes the requirements panel's place, and the drawers' off it. */
  _openValueBar(bar) {
    this.makeRoomForBar()
    this._setValueBar(bar)
  }

  /** Clear the place under the 3D view for a bar: the one that stood there, the requirements panel, the drawers. */
  makeRoomForBar() {
    this.closeValueBar()
    this.exit()
    this._ctrl.closeDrawers()
  }

  _setValueBar(bar) {
    this._valueBar = bar
    useUIStore.getState().actions.contextSetValueBar(bar)
    this._box.sync(bar)
    this._kpi.sync()
  }

  /** The conflict whose value is typed, with that value; null while none is. */
  _triedConflict() {
    const conflict = this._trial && this._ctxService.getValidatorResult()?.conflicts.find(c => c.ref === this._trial.conflictRef)
    return conflict ? { conflict, nominal: this._trial.nominal } : null
  }

  /** Where the screen has a thing whose place the document does not say: the hand, and what hangs on it, where the arm shows them. */
  _standsOnScreen(ref) {
    const id = this._ctxService.sceneIdForRef(ref)
    return id === null ? null : this._handShownAt(id)?.position ?? this._ctrl._carriedAt.get(id) ?? this._ctrl._service.entityWorldPosition(id)
  }

  /** Another thing is asked of the arm: a KPI's picture that has it leaves. */
  endKpiPicture() { this._kpi.toggle(null) }

  /**
   * Show the proposed value of a variable that waits for approval, under the 3D view it is
   * already drawn in (ADR-211).
   * @param {string} variable
   * @returns {boolean} false = none waits; the caller goes on to the requirements panel
   */
  openApprovalBar(variable) {
    const bar = this._ctxService.approvalOf(variable)
    if (!bar) return false
    this._openValueBar({ kind: 'approve', ...bar })
    this._showPlaced(bar)
    return true
  }

  /** The first thing the value places, slid clear of the panels. */
  _showPlaced({ placed }) {
    const first = placed.find(p => p.sceneId)
    if (first) this._ctrl.bringIntoView(first.sceneId)
  }

  /** From the bar to everything about the step: the Cluster tab. */
  showApprovalSteps() { this.openRequirementsTab(FLOOR_TAB.CLUSTER) }

  /**
   * What the camera of a check in the bar has to see (ADR-210): the whole part, one place on
   * it, or that place drawn anew. The check stays the same one and is asked about the other
   * thing. A place drawn before is taken again; without one, it is drawn now.
   * @param {string} checkRef
   * @param {'whole'|'place'|'redraw'} what
   */
  chooseLook(checkRef, what) {
    this._ctrl._lookAreaDrawHandler.cancel()
    const look = this._valueBar?.looks?.find(l => l.check === checkRef)
    if (!look) return
    const edit = (write, label) => {
      const beforeDoc = this._ctxService.getDoc()
      return this._runDocEdit(beforeDoc, write(beforeDoc), label, 'Could not change what the camera looks at')
    }
    // Pixels asked across one thing say nothing of another; coming back, they are asked again.
    const { target: left, minPixels = null } = this._ctxService.getDoc().acceptance.find(c => c.ref === checkRef).predicate
    const pixelsOf = target => this._pixelsAsked.get(`${checkRef} ${target}`) ?? null
    const turnTo = (doc, target) => {
      this._pixelsAsked.set(`${checkRef} ${left}`, minPixels)
      return setCheckTarget(doc, checkRef, target, pixelsOf(target))
    }
    const askAbout = target => edit(doc => turnTo(doc, target), 'Change what to look at')
    if (what === 'whole') return look.isPlace ? askAbout(look.partRef) : undefined
    if (what === 'place' && look.isPlace) return
    if (what === 'place' && look.placeRef) return askAbout(look.placeRef)
    this._drawOnPart(look.partId, {
      needsSize: true,
      seenFrom: this._standsAt(look.camera),
      onDrawn: ({ pose, size }) => edit(doc => {
        if (look.placeRef) return setLookArea(setEntityPose(doc, look.placeRef, pose), look.placeRef, { size })
        const added = addLookPlace(doc, look.partRef, pose, size)
        return turnTo(added.doc, added.ref)
      }, 'Draw place to look at'),
    })
  }

  /** Where a thing stands, or would with the value being tried; null when neither says. */
  _standsAt(ref) {
    const tried = this._trial && this._ctxService.tryValue(this._valueBar.conflict, this._trial.nominal).things.find(t => t.ref === ref)?.shape
    const id = this._ctxService.sceneIdForRef(ref)
    return tried?.position ?? (id === null ? null : this._ctrl._service.worldPoseOf(id)?.position ?? null)
  }

  /** Close the bar; what was tried, and a place being drawn, leave with it. */
  closeValueBar({ turnBack = true } = {}) {
    this._ctrl._lookAreaDrawHandler?.cancel({ turnBack })   // asked for from Properties too, with no bar
    if (!this._valueBar) return
    if (this._valueBar.kind === 'try') this.tryValue(this._valueBar.conflict.ref, null)
    this._many.close()
    this._setValueBar(null)
    this._ctrl._graspCtrl?.syncTriedPose?.()
  }

  /**
   * A name in the bar's answers was pressed: show which thing of the 3D view it is, clear of the
   * panels, as the Cluster tab's names do (ADR-201 D5). What only the trial draws cannot be
   * selected; the view comes back to it.
   * @param {string} ref  a document ref
   */
  showTried(ref) {
    const id = this._ctxService.sceneIdForRef(ref)
    if (id !== null) this.selectPlaced(id)
    else if (this._trial) this._ctrl.bringPointsIntoView(this._trial.view.points())
  }

  /** The document changed under the open bar: its answers follow, or it closes when nothing is left to try. */
  _refreshValueBar() {
    if (!this._valueBar) return
    if (this._valueBar.kind === 'approve') { this._refreshApprovalBar(); return }
    if (this._valueBar.kind === 'many') { this._refreshManyBar(); return }
    const bar = this._ctxService.loaded ? this._ctxService.trialOf(this._valueBar.conflict.variable) : null
    if (!bar) { this.closeValueBar(); return }
    this._setValueBar({ kind: 'try', ...bar })
    // The same value again: what it places stands where the person last looked at it.
    if (this._trial) this.tryValue(bar.conflict.ref, this._trial.nominal, { moveView: false })
  }

  /** Asked again of the new document, with the values as they stand: a proposal about the old one is dropped. */
  _refreshManyBar() {
    const bar = this._ctxService.loaded ? this._many.refresh() : null
    if (bar) this._setValueBar(bar)
    else this.closeValueBar()
  }

  /** Approved: the next step takes the bar; after the last one it closes. */
  _refreshApprovalBar() {
    const { variable, decision } = this._valueBar
    const bar = this._ctxService.approvalOf(variable)
    if (!bar) { this.closeValueBar(); return }
    this._setValueBar({ kind: 'approve', ...bar })
    if (bar.decision !== decision) this._showPlaced(bar)
  }

  /**
   * From trying to deciding: put the conflict up for a decision, unless it already is, and land
   * on its row of the Floor tab with the tried value in the field. This is where the record
   * starts (ADR-104 D4), so it needs who asks.
   * @param {string} [by]  an actor of the file; not needed when the conflict is already raised
   */
  async askForDecision(by) {
    const conflict = this._valueBar?.conflict
    if (!conflict) return
    const nominal = this._trial?.nominal ?? null
    if (!this._ctxService.raiseGuards(conflict.ref).openItem && !await this.tableConflict(conflict.ref, by)) return
    this.openRequirementsTab(FLOOR_TAB.AGENDA)   // the bar closes as the panel takes its place
    if (nominal !== null) useUIStore.getState().actions.contextSetValueToDecide({ conflict: conflict.ref, nominal })
  }

  /**
   * Turn the pending draft into a proposal once the reason is written (D3).
   *
   * The draft exists because a proposal **must** carry a rationale, and there is
   * no honest default for "why do you want this?" — inventing one would fill a
   * required field with a placeholder, which is the failure ADR-104 is built to
   * avoid one level up (PHILOSOPHY #31 / the Yellow Card on defaulting missing
   * required input). So the gesture is captured, and the reason is asked for.
   */
  submitProposalDraft(rationale, by) {
    const ui = useUIStore.getState()
    const draft = ui.context.proposalDraft
    if (!draft) return null
    return Promise.resolve(this.proposeChange(draft.target, draft.from, draft.to, rationale, by))
      .then(ref => {
        if (ref) ui.actions.contextSetProposalDraft(null)
        return ref
      })
  }

  /** Drop the pending draft — the gesture is abandoned, nothing is recorded. */
  discardProposalDraft() {
    useUIStore.getState().actions.contextSetProposalDraft(null)
  }

  /**
   * Reject a proposal (ADR-165 §PR2 の俯瞰 C / D) — terminal and kept. Who
   * rejects comes from the guard, never from the caller; a refusal is shown.
   */
  rejectProposal(proposalRef) {
    const ctrl = this._ctrl
    const guards = this._ctxService.rejectionGuards(proposalRef, this._keyring)
    if (!guards.ok) {
      ctrl._uiView.showToast(guards.reasons.join(' '), { type: 'error' })
      return null
    }
    const cmd = createRejectProposalCommand(this._ctxService, proposalRef, guards.by, this._viewContext())
    return Promise.resolve(cmd.execute()).then(() => {
      ctrl._commandStack.push(cmd)
      ctrl._refreshUndoRedoState()
      ctrl._uiView.showToast(`Rejected ${proposalRef} as ${guards.by.join(', ')} — the rejection stays in the history`, { type: 'info' })
    })
  }

  /** Withdraw one's own proposal — terminal, and kept in the record (D4). */
  withdrawProposal(proposalRef) {
    const ctrl = this._ctrl
    const cmd = createWithdrawProposalCommand(this._ctxService, proposalRef, this._viewContext())
    return Promise.resolve(cmd.execute()).then(() => {
      ctrl._commandStack.push(cmd)
      ctrl._refreshUndoRedoState()
    })
  }

  /**
   * Put a derived conflict on the floor (ADR-104 D4) — the act that starts the
   * record. Looking at conflicts leaves no trace; this does.
   *
   * What it follows (`supersedes`, U3) comes from the guard, not the caller.
   * A refusal is shown, never swallowed (PHILOSOPHY #11).
   *
   * @param {string} conflictRef
   * @param {string} by — an actor of the file; nobody is assumed when it is missing
   */
  tableConflict(conflictRef, by) {
    const ctrl = this._ctrl
    const guards = this._ctxService.raiseGuards(conflictRef)
    const reasons = by ? guards.reasons : [...guards.reasons, 'Choose who raises it — the record names them.']
    if (reasons.length) {
      ctrl._uiView.showToast(reasons.join(' '), { type: 'warn' })
      return null
    }
    const opts = guards.supersedes ? { supersedes: guards.supersedes } : {}
    const ref = `${AGENDA_REF_PREFIX}${Date.now().toString(36)}`
    const cmd = createTableConflictCommand(this._ctxService, ref, conflictRef, by, opts, this._viewContext())
    return Promise.resolve(cmd.execute()).then(() => {
      ctrl._commandStack.push(cmd)
      ctrl._refreshUndoRedoState()
      return ref
    }).catch(err => {
      ctrl._uiView.showToast(`Could not raise: ${toastReason(err)}`, { type: 'error' })
      console.error('[ContextController]', err)
      return null
    })
  }

  /**
   * Settle a tabled conflict — needs every involved party's key (D5), and a value
   * and a reason when no Decision resolves the conflict yet (ADR-199 D2).
   */
  settleAgendaItem(agendaRef, outcome = null, condition = '') {
    const ctrl = this._ctrl
    const signature = this._ctxService.signatureForSettlement(agendaRef, this._keyring)
    const guards = this._ctxService.settlementGuards(agendaRef, this._keyring)
    const reasons = signature && !guards.decision ? outcomeProblems(guards.conflict, outcome) : guards.reasons
    if (!signature || reasons.length) {
      ctrl._uiView.showToast(reasons.join(' '), { type: 'error' })
      return null
    }
    const cmd = createSettleAgendaCommand(this._ctxService, agendaRef, { ...signature, condition }, outcome, this._viewContext())
    return Promise.resolve(cmd.execute()).then(() => {
      ctrl._commandStack.push(cmd)
      ctrl._refreshUndoRedoState()
      const words = decisionWords(this._ctxService.decisionForItem(agendaRef), this._ctxService.getDoc()?.variables)
      ctrl._uiView.showToast(`Decided: ${words || guards.conflict.variable}`, { type: 'info' })
    })
  }

  /** Close a tabled conflict undecided — also a receipt (D4). */
  closeAgendaItemUndecided(agendaRef, by, note) {
    const ctrl = this._ctrl
    const cmd = createCloseUndecidedCommand(this._ctxService, agendaRef, { by, note }, this._viewContext())
    return Promise.resolve(cmd.execute()).then(() => {
      ctrl._commandStack.push(cmd)
      ctrl._refreshUndoRedoState()
    })
  }

  // ── Form answer (undoable doc mutation, ADR-050 §3.5) ────────────────────────

  /**
   * Commit a form-question answer through the CommandStack so it is undoable.
   * `applyQuestionAnswer` builds the afterDoc (pure, input-immutable); both
   * before and after are snapshotted. The command calls `applyContextDoc` with
   * `regenerate:true` — answers may change derived geometry (e.g. a fact value
   * promotes a `stated` admissible to `derived`, shifting a zone).
   *
   * Re-projection (including form shrinkage) flows through `contextChanged` →
   * `_reproject()` (PHILOSOPHY #5) — not done inline here.
   *
   * @param {string} qRef — OpenQuestion ref
   * @param {{ ref, target, answerKind }} question — from FormPanel
   * @param {object} answer — shaped by answerKind
   */
  answerQuestion(qRef, question, answer) {
    if (!this.isNegotiation) return
    const ctrl = this._ctrl
    const beforeDoc = this._ctxService.getDoc()
    const afterDoc  = applyQuestionAnswer(beforeDoc, question, question.answerKind === ANSWER_KIND.AGREEMENT ? signedNow(answer) : answer)
    const cmd = createAnswerQuestionCommand(this._ctxService, qRef, beforeDoc, afterDoc, this._viewContext())
    Promise.resolve(cmd.execute())
      .then(() => {
        ctrl._commandStack.push(cmd)
        ctrl._refreshUndoRedoState()
      })
      .catch((err) => {
        ctrl._uiView.showToast(`Could not apply answer: ${toastReason(err)}`, { type: 'error' })
        console.error('[ContextController]', err)
      })
  }

  // ── .ctx.json import / export (ADR-050 §5) ────────────────────────────────────

  /**
   * Open a file picker for `.ctx.json` files, parse, and load via ContextService.
   * On success: scene is regenerated, undo history is cleared (project-open boundary
   * — same contract as `loadContext` in AppController._onContextLoaded). Then
   * automatically enter negotiate mode so the user sees the matrix + questions.
   * Side-effectful; must only be called from a user gesture.
   */
  importContextFile() {
    pickFile('.ctx.json,.json', file => {
      const reader = new FileReader()
      const big = file.size > BIG_FILE
      reader.onload = async (ev) => {
        const doc = await this._ctrl.sayWhile(`Reading ${file.name}…`, big, () => parsedOrNull(ev.target.result))
        if (!doc) {
          this._ctrl._uiView.showToast(`“${file.name}” is not a project file, or it is damaged. A saved project ends in .ctx.json.`, { type: 'error', duration: 8000 })
          return
        }
        if (isModelFile(doc)) {
          this._ctrl._uiView.showToast(`"${file.name}" holds only a model — bring it in with Open ▾ → Import a model.`, { type: 'warn' })
          return
        }
        // A requirements file replaces the scene like a template does (ADR-134).
        confirmReplaceScene(this._ctrl, file.name, () => this._ctrl.sayWhile(`Opening ${file.name}…`, big, () => this._loadThen(doc, () => { if (this._ctxService.loaded) this._startNegotiation() })))
      }
      reader.readAsText(file)
    })
  }

  /** What the open project is called, or null when it has no name. */
  get documentName() { return this._ctxService.getDoc()?.meta?.name ?? null }

  /**
   * Download the project as a `.ctx.json` file: the document as it is, and beside it
   * what is only on the screen (ADR-243).
   */
  exportContextFile() { return this._ctrl.sayWhile('Saving the project…', this._ctrl.isHeavy, () => this._saveFile()) }

  _saveFile() {
    const doc = this._ctxService.getFile()
    if (!doc) {
      this._ctrl._uiView.showToast('Nothing to save yet — place something first.', { type: 'warn' })
      return
    }
    const name      = doc?.meta?.name ?? 'project'
    const timestamp = fileTimestamp()
    const blob      = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' })
    // BrowserDownload is the one place that hands a file over; it keeps the
    // name in any script and replaces only what a file system refuses (#496).
    const filename  = downloadBlob(blob, name, `-${timestamp}.ctx.json`, 'context')
    this._ctrl._commandStack.noteSaved()
    this._ctrl._uiView.showToast(`Saved: ${filename}`)
  }

  // ── Re-projection (event-driven — covers approve / region edit / undo / redo) ──

  _reproject() {
    // Undoing a screen adoption can return to NO document (ADR-159 D3) — there is
    // then no matrix, agenda or form to project, and the read models are refreshed
    // by their own listener.
    if (!this._ctxService.loaded) return
    if (this._mode === 'negotiate' || this._mode === 'ghost') {
      const result = this._ctxService.getValidatorResult()
      const ui = useUIStore.getState().actions
      ui.contextSetMatrix(
        this._ctxService.projectMatrix(),
        result.negotiationClusters,
        this._ctxService.projectOrder(),
      )
      ui.contextSetConflicts(result.conflicts)
      // ADR-104 D4: the agenda a person reads is assembled here from tabled
      // conflicts ∪ live proposals, and the three counters ride along. Conflicts
      // themselves are never stored — `result.conflicts` is re-derived output.
      ui.contextSetAgenda(this._ctxService.projectAgenda())
      ui.contextSetCriteriaLine(this._ctxService.criteriaLine())
      // Update the form so answered questions disappear immediately (PHILOSOPHY #5).
      // A changed document moves what a tried value places, or decides it.
      if (this._trial) this.tryValue(this._trial.conflictRef, this._ctxService.conflictIsDecided(this._trial.conflictRef) ? null : this._trial.nominal)
      if (this._mode === 'negotiate') {
        const form = this._ctxService.projectForm()
        ui.contextSetForm(form)
        // An answered (or removed) question takes its draft and jaws with it.
        const draft = useUIStore.getState().context.quantityDraft
        if (draft && !form.some(q => q.ref === draft.questionRef)) this._endOpeningPreview()
        // The check verdicts are not written here any more: a form answer that
        // unblocks a check changes the document, and `_refreshDocReadModels`
        // writes them on that edge whether or not the panel is open (ADR-194 D4).
        // The document's own lists (actors, variables, requirements, facts) are
        // NOT written here: their writer is `_refreshDocReadModels()`, on the
        // document edge, because panels outside the floor read them too (ADR-111).
        // Refresh the whole-doc Why-tree overview — add/answer/edit all reshape it
        // (ADR-052 Phase 3; one re-projection path — PHILOSOPHY #5).
        ui.contextSetWhyTree(this._ctxService.whyTree())
        // Refresh the Why breadcrumb's joined Gap if an entity is selected — approval
        // / region edit / undo can change R6 conflicts (PHILOSOPHY #5, one path).
        if (this._provenanceSceneId) {
          const prov = this._ctxService.recoverProvenance(this._provenanceSceneId)
          ui.contextSetProvenance(prov?.found ? prov : null)
        }
      }
      // Ghost mode: refresh the 3-D persona ghosts too — the matrix repaint
      // above and the 3-D overlay must not diverge (ADR-065 Phase 5).
      if (this._mode === 'ghost') this._refreshRegionGhosts()
      this._kpi.sync()
    } else if (this._mode === 'author') {
      // A committed / undone region edit regenerated the scene — re-hide the
      // derived meshes, resync the edit clone, and recolour from the new doc.
      this._hideDerivedMeshes()
      this._editCtx = JSON.parse(JSON.stringify(this._ctxService.getDoc()))
      this._syncAuthorWidgets()
      this._recolourAuthoring(this._ctxService.getValidatorResult())
      // Authoring is where proposals are born (a drag on a claim you do not
      // own), so the agenda has to be live here too — otherwise a proposal
      // would exist with nowhere on screen showing it (PHILOSOPHY #11).
      useUIStore.getState().actions.contextSetAgenda(this._ctxService.projectAgenda())
      useUIStore.getState().actions.contextSetCriteriaLine(this._ctxService.criteriaLine())
    }
  }

  /**
   * Re-derive the read models that belong to the DOCUMENT rather than to the
   * floor (ADR-105 D1 / D4, widened by ADR-111).
   *
   * **The only writer** of `context.discovery` / `context.checksSummary` /
   * `context.variables`. Called from every path that can change the document —
   * including the ones that never open the floor (adopt / import / drop),
   * because these read models' whole job is to be readable *without* entering
   * the floor. Before ADR-105 the counters only existed while `ctx.active`,
   * i.e. the thing telling you whether you need to go in did not exist unless
   * you had already gone in.
   *
   * **`variables` joined this set in ADR-111.** It used to be written only
   * inside the `negotiate` branch of `_reproject()`, which was enough while its
   * only reader was an IntakePanel dropdown *inside the floor*. The navigator's
   * semantic side reads it from outside, so a floor-gated write would recreate
   * the very cycle ADR-105 broke — you would have to open the floor to see what
   * you can select without opening it. One writer, wired to the document edge.
   */
  _refreshDocReadModels() {
    const ui = useUIStore.getState().actions
    ui.contextSetDiscovery(
      this._ctxService.discoverySummary(),
      this._ctxService.checksSummary(),
    )
    // **The per-check verdicts joined this set in ADR-194.** They were written
    // only while the requirements panel was open and blanked when it closed, but
    // the checks HUD reads them from outside it: with the panel closed it said
    // "Not clear" (the summary, written here) over a drawer that said "declares
    // no checks" (the blanked list). Same edge as their summary, so the two
    // cannot disagree.
    ui.contextSetChecks(this._ctxService.loaded ? this._ctxService.projectChecks() : [])
    ui.contextSetValuesToTry(this._ctxService.manyTrialOf()?.knobs.length ?? 0)
    // With where each variable stands, for the Document tab and Properties while
    // the requirements panel is closed (ADR-193) — same edge, one write.
    ui.contextSetVars(
      this._ctxService.getDoc()?.variables ?? [],
      this._ctxService.loaded ? standingsOf(this._ctxService.projectMatrix().variableSummary) : null,
    )
    // The criteria hearing reads from outside the floor (ADR-165 D3) — same
    // edge, same reason as `variables`.
    const doc = this._ctxService.getDoc()
    ui.contextSetCriteriaDoc(doc ? criteriaSliceOf(doc) : null)
    // Document intake shows what was added, and its steps open on it, with the
    // floor closed (ADR-106 D4) — same edge (#480).
    ui.contextSetActors(doc?.actors ?? [])
    ui.contextSetApprovals(this._ctxService.approvalRecord())
    ui.contextSetRequirements(doc?.requirements ?? [], doc?.given ?? [])
    // An arm showing a check's pose follows the answer (ADR-197 D10).
    this._ctrl._graspCtrl?.syncArmCheck?.()
  }

  /** Resync widget regions to the canonical doc (after undo / redo of an edit). */
  _syncAuthorWidgets() {
    const byRef = new Map(this._regionReqs(this._ctxService.getDoc()).map(r => [r.ref, r]))
    for (const w of this._authorWidgets) {
      const req = byRef.get(w.reqRef)
      if (req?.admissible?.region) w.widget.setRegion(req.admissible.region)
    }
  }

  // ── Exit ──────────────────────────────────────────────────────────────────────

  /** Close the active overlay (the regenerated scene stays behind). */
  exit() {
    if (!this.isActive) return
    const ctrl = this._ctrl
    const ui = useUIStore.getState().actions

    if (this._trial) this.tryValue(this._trial.conflictRef, null)
    this._disposeIntakeGhost()   // live intake preview is only valid inside an overlay
    this._disposeOpeningPreview() // the draft's jaws live as long as the questions do (ADR-195 D2)
    // The asset preview is NOT disposed here any more: the viewer no longer lives
    // in this container (ADR-106 D3), so its allocation and release are the one
    // symmetric pair openAssetViewer / closeAssetViewer (原則 #9).

    if (this._mode === 'author') {
      ctrl._controls.enabled = true
      for (const w of this._authorWidgets) w.widget.dispose()
      this._authorWidgets = []
      this._authorDrag = null
      this._editCtx = null
      this._showDerivedMeshes()
    } else if (this._mode === 'ghost') {
      for (const v of this._regionGhosts) v.dispose()
      this._regionGhosts = []
      this._ghostFilter = null
      this._ghostData = null
      this._showDerivedMeshes()
    }

    // Nothing to un-hide on the way out either — the paired `setForceHidden(false)`
    // is gone with its partner (ADR-106 D2). An exclusion that has to be undone on
    // every exit path is a workaround wearing a policy's face.
    // The grasp ghost's disposal boundary is still the floor's exit (ADR-059 §B-5,
    // PHILOSOPHY #9) — that one is a resource lifetime, not a visibility patch.
    ctrl._graspCtrl?.disposeGhost()
    // Same boundary, same reason (原則 #9): the grasp-location overlay is a
    // resource the grasp panel owns, and the context ending is when that panel's
    // subject stops existing. Added in the same commit as its allocation.
    ctrl._graspCtrl?.disposeSampleView()
    ui.contextEnd()
    this._mode = null
    this._kpi.sync()
    this._provenanceSceneId = null
    // The mode just changed, and bands are `f(mode, selection)` — leaving ghost
    // mode hands the layer back to the selection, so re-derive instead of
    // leaving the 3-D disagreeing with what is selected (ADR-107 D4). Runs after
    // `_mode` is cleared: the derivation reads it.
    this.showVariableBands()
  }

  // ── Per-frame animation (driven by AppController's loop) ──────────────────────

  tick(t) {
    // The selected variable's band lives outside the overlay's modes — a
    // variable can be selected with the floor closed, and its 3-D shape must
    // animate the same way there (ADR-107 D4).
    if (this._selectionBands.length > 0) {
      const cam = this._ctrl._sceneView.activeCamera
      const rdr = this._ctrl._sceneView.renderer
      for (const v of this._selectionBands) v.tick(t, cam, rdr)
    }
    // Live intake preview pulses in negotiate mode (Phase 3 — Entry D).
    if (this._intakeGhost) {
      this._intakeGhost.tick(t, this._ctrl._sceneView.activeCamera, this._ctrl._sceneView.renderer)
    }
    this._trial?.view.tick(this._ctrl._sceneView.activeCamera, this._ctrl._sceneView.renderer, useUIStore.getState().context.lookDrawing)
    if (this._kpi.isShown) this._kpi.tick(this._ctrl._sceneView.activeCamera, this._ctrl._sceneView.renderer, this._ctrl._freeView().rect)
    this._many.tick(t, this._ctrl._sceneView.activeCamera, this._ctrl._sceneView.renderer)
    this._box.tick(this._ctrl._sceneView.activeCamera, this._ctrl._sceneView.renderer, useUIStore.getState().context.lookDrawing)
    // Parametric asset ghost pulse (ADR-063 Phase 4) — live, uncommitted preview.
    this._assetPreview?.tick(t)
    if (this._mode === 'author') {
      const cam = this._ctrl._sceneView.activeCamera
      const rdr = this._ctrl._sceneView.renderer
      for (const w of this._authorWidgets) w.widget.tick(t, cam, rdr)
    } else if (this._mode === 'ghost') {
      const cam = this._ctrl._sceneView.activeCamera
      const rdr = this._ctrl._sceneView.renderer
      // Mirror the conflict-matrix persona filter into the 3-D ghost dimming.
      const filter = useUIStore.getState().context.personaFilter
      if (filter !== this._ghostFilter) {
        this._ghostFilter = filter
        for (const v of this._regionGhosts) v.setPersonaFilter(filter)
      }
      for (const v of this._regionGhosts) v.tick(t, cam, rdr)
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────────

  _viewContext() {
    return { camera: this._ctrl._camera, renderer: this._ctrl._sceneView.renderer, container: document.body }
  }

  /** Load a document then run a start function; toasts on failure (PHILOSOPHY #11). */
  async _loadThen(doc, start) {
    let read
    try {
      // loadContext emits contextLoaded → AppController._onContextLoaded does the
      // scene-side housekeeping (clear undo/selection, frame the camera).
      read = await this._ctxService.loadContext(doc, this._viewContext())
    } catch (err) {
      this._ctrl._uiView.showToast(notOpenedWords(doc, err), { type: 'error', duration: 10000 })
      console.error('[ContextController]', err)
      return
    }
    start()
    const missed = notReadWhole({ unknown: unknownFields(doc), skipped: read?.skipped })
    if (missed) this._ctrl._uiView.showToast(missed, { type: 'warn', duration: 12000 })   // names to read, not a word in passing
  }

  /** Single-variable region requirements of a doc (the authorable / ghostable set). */
  _regionReqs(doc) {
    return (doc?.requirements ?? []).filter(
      r => (r.constrains?.length ?? 0) === 1 && r.admissible?.region,
    )
  }

  _hideDerivedMeshes() {
    for (const obj of this._ctrl._scene.objects.values()) {
      if (!(obj instanceof CoordinateFrame)) obj.meshView.setVisible(false)
    }
  }

  _showDerivedMeshes() {
    for (const obj of this._ctrl._scene.objects.values()) {
      if (!(obj instanceof CoordinateFrame)) obj.meshView.setVisible(true)
    }
  }

  /** Frame the camera on the compiled layout (mm-scale scene — never the default). */
  _fitToCompiled() {
    const layoutDsl = solidsInWorld(this._ctxService.getCompiled()?.layoutDsl)
    if (!layoutDsl) return
    const box = new THREE.Box3()
    for (const e of layoutDsl.entities) {
      if (e.position && e.dimensions) {
        const { x, y, z } = e.position, d = e.dimensions
        box.expandByPoint(new THREE.Vector3(x - d.x / 2, y - d.y / 2, z - d.z / 2))
        box.expandByPoint(new THREE.Vector3(x + d.x / 2, y + d.y / 2, z + d.z / 2))
      } else if (e.position) {
        box.expandByPoint(new THREE.Vector3(e.position.x, e.position.y, e.position.z))
      }
      if (Array.isArray(e.vertices)) {
        for (const v of e.vertices) box.expandByPoint(new THREE.Vector3(v.x ?? 0, v.y ?? 0, v.z ?? 0))
      }
    }
    if (box.isEmpty()) return
    const center = box.getCenter(new THREE.Vector3())
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1)
    this._ctrl._sceneView.fitCameraToSphere(center, radius)
  }
}

/** Compact number formatting for the intake ghost label (drops trailing zeros). */
function fmtNum(n) {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
