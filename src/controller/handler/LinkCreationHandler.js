/**
 * LinkCreationHandler — manages L-key SpatialLink creation flow.
 *
 * Encapsulates the two-phase L-key link creation (select source → click target),
 * link-type picker, mount annotation, and fasten-frame flows.
 *
 * Owned by AppController as this._linkHandler.
 * Accesses parent controller via this._ctrl.
 */

import { CoordinateFrame } from '../../domain/CoordinateFrame.js'
import { isOriginFrame } from '../../domain/originFrame.js'
import { linkOptions, nodeLinkOptions } from '../../domain/linkOptions.js'
import { createSpatialLinkCommand }     from '../../command/CreateSpatialLinkCommand.js'
import { createDeleteSpatialLinkCommand } from '../../command/DeleteSpatialLinkCommand.js'
import { createMountAnnotationCommand } from '../../command/MountAnnotationCommand.js'
import { createFastenFrameCommand }     from '../../command/FastenFrameCommand.js'
import { LINK_TYPE_COLORS }             from '../../view/SpatialLinkView.js'
import { LinkBindEffect }               from '../../view/LinkBindEffect.js'
import { CONTEXTUAL }                   from '../../view/VisibilityAxes.js'
import { S_LINK_MODE, S_MOUNT_PICKING } from '../../core/editorStates.js'
import { inputWords } from '../../view/InputWords.js'

export class LinkCreationHandler {
  /**
   * @param {import('../AppController.js').AppController} ctrl
   */
  constructor(ctrl) {
    this._ctrl = ctrl

    /**
     * All mutable SpatialLink creation state — mirrored from AppController._spatialLinkMode.
     * AppController._spatialLinkMode must point to this.state after construction.
     * @type {object}
     */
    this.state = {
      /** @type {string|null} ID of the source entity */
      sourceId:        null,
      /** @type {string|null} ID of the candidate target (pending picker) */
      pendingTargetId: null,
    }
  }

  // ── Public operation lifecycle ─────────────────────────────────────────────

  /**
   * Starts the two-phase L-key link creation. Source = currently active entity.
   * Shows all CFs so the target frame is visible for picking.
   * @param {string} [sourceId]
   */
  start(sourceId = this._ctrl._scene.activeId) {
    const { _ctrl: ctrl } = this
    ctrl._opState.send('BEGIN_LINK')
    this.state.sourceId        = sourceId
    this.state.pendingTargetId = null
    // Show all CFs so the target frame is pickable regardless of selection state.
    // This is a CONTEXTUAL claim like any other (ADR-096): link mode borrows the
    // axis for its duration, and a frame the user explicitly opened stays open
    // under it. Painting the frames directly — as this did — made link mode a
    // third writer of the same pixels.
    ctrl._service.setContextualFrames(
      [...ctrl._scene.objects.values()]
        .filter(obj => obj instanceof CoordinateFrame)
        .map(obj => [obj.id, CONTEXTUAL.FULL]),
    )
    ctrl._outlinerView?.setPicking(sourceId)
    ctrl._uiView.setStatus(inputWords('PICK_LINK_TARGET'))
    ctrl._uiView.setCursor('crosshair')
    ctrl._updateMobileToolbar()
  }

  /**
   * Cancels link creation mode and restores normal status.
   */
  cancel() {
    const { _ctrl: ctrl } = this
    ctrl._opState.send('CANCEL')
    this.state.sourceId        = null
    this.state.pendingTargetId = null
    this._restoreCFVisibility()
    ctrl._outlinerView?.setPicking(null)
    ctrl._uiView.setCursor('default')
    ctrl._refreshObjectModeStatus()
    ctrl._updateMobileToolbar()
  }

  /**
   * Opens the link-type picker at (x, y) for the given target entity.
   * Filters valid link types based on source / target entity type (ADR-032 §2).
   * @param {number} x  client X
   * @param {number} y  client Y
   * @param {string} targetId
   */
  showTypePicker(x, y, targetId) {
    const { _ctrl: ctrl } = this
    this.state.pendingTargetId = targetId
    this.pickBetween(x, y, this.state.sourceId, targetId)
  }

  /**
   * Opens the link-type picker for two given things, whether or not link mode is on
   * (the Node Editor, and the link mode itself).
   */
  pickBetween(x, y, sourceId, targetId) {
    const { _ctrl: ctrl } = this
    const options = linkOptions(ctrl._scene.getObject(sourceId), ctrl._scene.getObject(targetId))
    ctrl._uiView.showLinkTypePicker(x, y, option => this._declare(sourceId, targetId, option), { linkOptions: options })
  }

  /**
   * Two nodes of the left panel's Graph were joined: the second press of its
   * `Connect to…`, or one name dragged onto another (ADR-207).
   * @param {{sourceId?: string, targetId: string, x: number, y: number}} req
   *        no `sourceId` = the thing link mode started from
   */
  pickFromGraph({ sourceId = this.state.sourceId, targetId, x, y }) {
    const { _ctrl: ctrl } = this
    if (!sourceId || sourceId === targetId) return
    if (!ctrl._opState.is(S_LINK_MODE) && !ctrl._canStartFromPanel()) return
    const objects = ctrl._scene.objects
    const { options, note } = nodeLinkOptions(objects, ctrl._scene.links.values(), sourceId, targetId)
    ctrl._uiView.showLinkTypePicker(x, y, option => this._declare(option.sourceId, option.targetId, option), {
      linkOptions: options, note, title: `${objects.get(sourceId)?.name} → ${objects.get(targetId)?.name}`,
    })
  }

  /** Declares the chosen link, and ends link mode if it is on. */
  _declare(sourceId, targetId, option) {
    if (option.semanticType === 'mounts') this.confirmMount(sourceId, targetId)
    else if (option.jointType === 'fixed') this.confirmFasten(sourceId, targetId, option.semanticType)
    else {
      this.createDirect(sourceId, targetId, option)
      if (this._ctrl._opState.is(S_LINK_MODE)) this.cancel()
    }
  }

  /**
   * A link between two things of the document is written there (ADR-207). True = it was,
   * and nothing is left to record; `done` runs once the scene shows it.
   */
  _writtenToDocument(link, done) {
    const written = this._ctrl._ctxCtrl?.recordLink(link)
    written?.settled.then(ok => { if (ok) done() })
    return !!written
  }

  /** Removes a link, whichever window asked: one undo step, with the way back on the toast. */
  disconnect(linkId) {
    const { _ctrl: ctrl } = this
    const link = ctrl._scene.getLink(linkId)
    if (!link) return
    const words = `Disconnected ${link.semanticType}`
    const written = ctrl._ctxCtrl?.recordUnlink(linkId)
    if (written) { written.settled.then(ok => { if (ok) ctrl._offerUndo(written.command, words) }); return }
    ctrl._service.detachSpatialLink(linkId)
    const cmd = createDeleteSpatialLinkCommand(link, ctrl._service)
    ctrl._commandStack.push(cmd)
    ctrl._offerUndo(cmd, words)
    ctrl._updateNPanel()
  }

  /**
   * Shared link creation used by L-key flow and Node Editor (Phase S-2).
   * Creates SpatialLink + records undo command without touching state.
   * @param {string} sourceId
   * @param {string} targetId
   * @param {{ jointType: string|null, semanticType: string, label: string }} option
   */
  createDirect(sourceId, targetId, option) {
    const { _ctrl: ctrl } = this
    // One thing stands on one height (ADR-170 D5): a refused belonging says why.
    const refused = ctrl._service.spatialLinkRefusal(sourceId, targetId, option.semanticType)
    if (refused) { ctrl._uiView.showToast(refused, { type: 'warn' }); return }
    const { jointType, semanticType, properties = {} } = option
    const shown = () => this._showBound(sourceId, targetId, option)
    if (this._writtenToDocument({ sourceId, targetId, jointType, semanticType, properties }, shown)) return
    const link = ctrl._service.createSpatialLink(sourceId, targetId, jointType, semanticType, properties)
    ctrl._commandStack.push(createSpatialLinkCommand(link, ctrl._service))
    shown()
  }

  /** Says a link was made, and shows it in 3D. */
  _showBound(sourceId, targetId, option) {
    const { _ctrl: ctrl } = this
    ctrl._uiView.showToast(`Link created: ${option.label}`)
    ctrl._updateNPanel()
    // Acceptance: light runs from both ends and meets at the midpoint (ADR-166 M4b).
    const srcPos = ctrl._dragSuggestionCentroid(sourceId)
    const tgtPos = ctrl._dragSuggestionCentroid(targetId)
    if (srcPos && tgtPos) {
      const color  = LINK_TYPE_COLORS[option.semanticType]   // unknown type → LinkBindEffect's neutral tone
      ctrl._motion.spawn(reduced =>
        new LinkBindEffect(ctrl._sceneView.scene, srcPos, tgtPos, color, { reduced }))
    }
  }

  /**
   * Mounts an Annotated* entity onto a CoordinateFrame and records the command.
   * Called from both the L-key flow (PC) and the mobile mount-picking flow.
   * @param {string} sourceId  Annotated* entity ID
   * @param {string} targetId  CoordinateFrame entity ID
   */
  confirmMount(sourceId, targetId) {
    const { _ctrl: ctrl } = this
    const said = () => ctrl._uiView.showToast(`Mounted on "${this._nameOf(targetId)}"`)
    if (!this._writtenToDocument({ sourceId, targetId, jointType: 'fixed', semanticType: 'mounts' }, said)) {
      const result = ctrl._service.mountAnnotation(sourceId, targetId)
      if (!result) {
        ctrl._uiView.showToast('Cannot mount — host frame pose unknown', { type: 'warn' })
        return
      }
      const { link, worldPositionsBefore } = result
      ctrl._commandStack.push(createMountAnnotationCommand(
        link, worldPositionsBefore, ctrl._service,
        () => { ctrl._updateNPanel() },
        () => { ctrl._updateNPanel() },
      ))
      said()
    }
    this.cancel()
    if (ctrl._opState.is(S_MOUNT_PICKING)) {
      ctrl._mountPicking.sourceId = null
      ctrl._uiView.setCursor('default')
      ctrl._opState.send('CONFIRM')
      ctrl._refreshObjectModeStatus()
      ctrl._updateMobileToolbar()
    }
    ctrl._updateNPanel()
  }

  /**
   * Fastens a source CoordinateFrame to a target CoordinateFrame and records the command.
   * Called from the L-key link-type picker when the user selects a fixed joint for CF→CF.
   * @param {string} sourceId     CoordinateFrame entity ID (slave / constrained frame)
   * @param {string} targetId     CoordinateFrame entity ID (master / reference frame)
   * @param {string} [semanticType='fastened']  Semantic annotation for the link
   */
  confirmFasten(sourceId, targetId, semanticType = 'fastened') {
    const { _ctrl: ctrl } = this
    const source = ctrl._scene.getObject(sourceId)
    const target = ctrl._scene.getObject(targetId)
    if (!(source instanceof CoordinateFrame) || !(target instanceof CoordinateFrame)) {
      ctrl._uiView.showToast('Select a coordinate frame as source and target', { type: 'warn' })
      return
    }
    const said = () => ctrl._uiView.showToast(`Fastened to "${this._nameOf(targetId)}"`)
    if (this._writtenToDocument({ sourceId, targetId, jointType: 'fixed', semanticType }, said)) { this.cancel(); return }
    // Force-update world poses so cache is fresh even if called between animation ticks
    ctrl._service._updateWorldPoses()
    const result = ctrl._service.fastenFrame(sourceId, targetId, semanticType)
    if (!result) {
      ctrl._uiView.showToast('Cannot fasten — frame pose unknown', { type: 'warn' })
      return
    }
    const { link, translationBefore, rotationBefore, relativeOffset, relativeQuat } = result
    ctrl._commandStack.push(createFastenFrameCommand(
      link, translationBefore, rotationBefore, relativeOffset, relativeQuat, ctrl._service,
      () => { ctrl._updateNPanel() },
      () => { ctrl._updateNPanel() },
    ))
    said()
    this.cancel()
    ctrl._updateNPanel()
  }

  /** The name a person knows a thing by: an `Origin` is its object's. */
  _nameOf(id) {
    const { _scene: scene } = this._ctrl
    const obj = scene.getObject(id)
    return (isOriginFrame(obj) ? scene.getObject(obj.parentId) ?? obj : obj)?.name
  }

  // ── Private ─────────────────────────────────────────────────────────────────

  /**
   * Hands the contextual axis back to the selection after link-creation mode
   * (ADR-096). This used to re-derive "what should be on screen" from the active
   * id — a second implementation of the selection's own rule, which is why it
   * could disagree with it (and why it hid frames the user had explicitly
   * opened). The owner recomputes instead.
   */
  _restoreCFVisibility() {
    this._ctrl._selMgr.refreshFrameContext()
  }
}
