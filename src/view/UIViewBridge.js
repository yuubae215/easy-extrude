import { useUIStore } from '../store/uiStore.js'

/**
 * UIViewBridge — coordinates AppController ↔ Zustand store.
 *
 * All UI sections have been migrated to React (Phase 0–4). The bridge's
 * sole job now is to route AppController method calls to store actions so
 * React components can read current UI state.
 *
 * The Proxy wrapper has been removed (Phase 5). Every method called by
 * AppController is explicitly defined here.
 */
export class UIViewBridge {
  _reactMobileToolbar      = false
  _reactHeader             = false
  _reactNPanel             = false
  _reactExtrusionLabel     = false
  _reactInfoBar            = false
  _reactModals             = false
  _reactContextMenu        = false
  _reactAddMenu            = false
  _reactLinkTypePicker     = false
  _reactSemanticSuggestion = false
  _reactImportUI           = false
  _reactOnboarding         = false

  constructor(uiView) {
    this._view = uiView
  }

  // ── React takeover enablers (all UI sections migrated → flag-only) ────────

  enableReactMobileToolbar()      { this._reactMobileToolbar = true }
  enableReactHeader()             { this._reactHeader = true }
  enableReactNPanel()             { this._reactNPanel = true }
  enableReactExtrusionLabel()     { this._reactExtrusionLabel = true }
  enableReactInfoBar()            { this._reactInfoBar = true }
  enableReactModals()             { this._reactModals = true }
  enableReactContextMenu()        { this._reactContextMenu = true }
  enableReactAddMenu()            { this._reactAddMenu = true }
  enableReactLinkTypePicker()     { this._reactLinkTypePicker = true }
  enableReactSemanticSuggestion() { this._reactSemanticSuggestion = true }
  enableReactImportUI()           { this._reactImportUI = true }
  enableReactOnboarding()         { this._reactOnboarding = true }

  // ── Canvas / cursor ───────────────────────────────────────────────────────

  setCanvas(canvas) {
    this._view.setCanvas(canvas)
  }

  setCursor(style) {
    this._view.setCursor(style)
    useUIStore.getState().actions.setCursor(style)
  }

  // ── Header state ─────────────────────────────────────────────────────────

  setStatus(text) {
    useUIStore.getState().actions.setStatus(text)
  }

  setStatusRich(parts) {
    useUIStore.getState().actions.setStatusRich(parts)
  }

  setUndoRedoEnabled(canUndo, canRedo) {
    useUIStore.getState().actions.setUndoRedoEnabled(canUndo, canRedo)
  }

  // ── Mobile toolbar ────────────────────────────────────────────────────────

  /**
   * @param {object[]} buttons
   * @param {{ exit?: boolean }} [opts] exit — この列が操作の出口 (Confirm / Cancel / Done)。
   *   タッチ端末では幅に関係なく描かれる (`toolbarPresence` — Issue #491)。
   */
  setMobileToolbar(buttons, opts) {
    useUIStore.getState().actions.setToolbar(buttons, opts)
  }

  // ── Mode / info bar ───────────────────────────────────────────────────────

  updateMode(mode, subtype = null) {
    useUIStore.getState().actions.updateMode(mode, subtype)
  }

  /** @param {object} now  see `getInfoText` */
  setKeysNow(now) {
    useUIStore.getState().actions.setKeysNow(now)
  }

  // ── Extrusion label ───────────────────────────────────────────────────────

  setExtrusionLabel(text, x, y) {
    useUIStore.getState().actions.setExtrusionLabel(text, x, y)
  }

  clearExtrusionLabel() {
    useUIStore.getState().actions.setExtrusionLabel(null, 0, 0)
  }

  // ── Toasts ────────────────────────────────────────────────────────────────

  showToast(msg, opts = {}) {
    return useUIStore.getState().actions.pushToast(msg, opts.type ?? 'info', { action: opts.action ?? null, ...(opts.duration ? { duration: opts.duration } : {}) })
  }

  dismissToast(id) {
    useUIStore.getState().actions.dismissToast(id)
  }

  // ── N-Panel visibility ────────────────────────────────────────────────────

  get nPanelVisible() {
    return useUIStore.getState().nPanelVisible
  }

  toggleNPanel() {
    const next = !useUIStore.getState().nPanelVisible
    useUIStore.getState().actions.setNPanelVisible(next)
  }

  showBackdrop(onClose) {
    useUIStore.getState().actions.setBackdrop(onClose ?? null)
  }

  hideBackdrop() {
    useUIStore.getState().actions.setBackdrop(null)
  }

  // ── Modals / dialogs ─────────────────────────────────────────────────────

  showRenameDialog(currentName, callback, options = {}) {
    useUIStore.getState().actions.showModal({
      type: 'rename',
      currentName,
      callback,
      title: options.title ?? 'Rename',
    })
  }

  showConfirmDialog(message, callback, options = {}) {
    useUIStore.getState().actions.showModal({
      type: 'confirm',
      message,
      callback,
      title:        options.title        ?? 'Confirm',
      confirmLabel: options.confirmLabel ?? 'OK',
      danger:       options.danger       ?? false,
    })
  }

  // ── Overlay bridges ───────────────────────────────────────────────────────

  /** @param {object} [opts]  `note`, and for a row's menu `head` / `rowKey` / `below` / `focus` */
  showContextMenu(x, y, items, opts = {}) {
    useUIStore.getState().actions.showContextMenu({ x, y, items, ...opts })
  }

  hideContextMenu() {
    useUIStore.getState().actions.hideContextMenu()
  }

  /**
   * Opens the Add menu. Takes an options object rather than a positional tail:
   * ADR-103 moved the five place-type tools in here, and a 7th / 8th positional
   * callback is exactly how a caller silently passes the wrong verb.
   * @param {number} x
   * @param {number} y
   * @param {{onBox?:Function, onSketch?:Function, onMeasure?:Function,
   *          onImportStep?:Function, onFrame?:Function, onRobot?:(modelId:string)=>void, onCamera?:Function,
   *          onPlace?:(type:string)=>void}} cbs
   */
  showAddMenu(x, y, cbs) {
    useUIStore.getState().actions.showAddMenu({ x, y, cbs })
  }

  hideAddMenu() {
    useUIStore.getState().actions.hideAddMenu()
  }

  showLinkTypePicker(x, y, onSelect, { linkOptions, title, note } = {}) {
    useUIStore.getState().actions.showLinkTypePicker({
      x, y,
      options: linkOptions ?? [], title: title ?? null, note: note ?? null,
      onSelect,
    })
  }

  hideLinkTypePicker() {
    useUIStore.getState().actions.hideLinkTypePicker()
  }

  /** The offer banner after a drop — written only by OfferBannerController (ADR-183). */
  showOfferBanner(model) {
    useUIStore.getState().actions.showOfferBanner(model)
  }

  hideOfferBanner() {
    useUIStore.getState().actions.hideOfferBanner()
  }

  /**
   * @param {object} suggestion  the selected offer
   * @param {{index: number, count: number, needsSpeaker: boolean}} at  which of the gesture's offers
   */
  showDragSuggestionTooltip(suggestion, { index = 0, count = 1, needsSpeaker = false } = {}) {
    useUIStore.getState().actions.showDragTooltip({ suggestion, index, count, needsSpeaker })
  }

  hideDragSuggestionTooltip() {
    useUIStore.getState().actions.hideDragTooltip()
  }

  showImportProgress(percent, status) {
    useUIStore.getState().actions.showImportProgress({ percent, status })
  }

  hideImportProgress() {
    useUIStore.getState().actions.hideImportProgress()
  }

  /**
   * @param {string} filename
   * @param {{closesRequirements?: boolean}} [opts]  clearing would close requirements that say something
   */
  showImportModal(filename, { closesRequirements = false } = {}) {
    return new Promise(resolve => {
      useUIStore.getState().actions.showModal({ type: 'import', filename, closesRequirements, resolve })
    })
  }

  // ── Projection axis (ADR-103) ─────────────────────────────────────────────

  // The former Map toolbar is gone: its camera lives on the gizmo, its
  // projection on the toggle below, and its five drawing tools in the Add menu.

  /**
   * Reflects the current projection into the chrome. The AUTHORITY is
   * `SceneView._projection`; this is the display copy, written on the one path
   * that also writes the authority (AppController.onProjectionChange).
   * @param {'perspective'|'orthographic'} kind
   */
  setProjection(kind) {
    useUIStore.getState().actions.setProjection(kind)
  }

  /**
   * Reflects the robot's render style into the chrome (ADR-149). The
   * AUTHORITY is `RobotStageSet._renderStyle`; this is the display copy,
   * written once the console entry point `window.__easyExtrude.
   * setRobotAppearance` has settled (ADR-164 D5 removed the UI toggle that used
   * to write it optimistically).
   * @param {'skeleton'|'realistic'} style
   */
  setRobotAppearance(style) {
    useUIStore.getState().actions.setRobotAppearance(style)
  }

  /**
   * Mirrors `RobotStageSet`'s `loading` event into the chrome (ADR-150 D3) —
   * the arm is hidden while its first look loads, so something on screen has
   * to say why there is no arm yet (原則 #11).
   * @param {boolean} loading
   */
  /** ADR-164 D5 — robots drawn as the skeleton because the realistic look could not be drawn. */
  setRobotMeshFallbacks(ids) {
    useUIStore.getState().actions.setRobotMeshFallbacks(ids)
  }

  setRobotAppearanceLoading(loading) {
    useUIStore.getState().actions.setRobotAppearanceLoading(loading)
  }

  // ── Onboarding ────────────────────────────────────────────────────────────

  showOnboardingIfNeeded() {
    if (!window.matchMedia('(pointer: coarse)').matches) return
    if (localStorage.getItem('ee_onboarded') === '1') return
    useUIStore.getState().actions.showOnboarding()
  }

  // ── Save / load ───────────────────────────────────────────────────────────

  enableSaveLoad(onSave, onLoad) {
    const { registerCallback, setBffConnected } = useUIStore.getState().actions
    registerCallback('onSaveScene', onSave)
    registerCallback('onLoadScene', onLoad)
    setBffConnected(true)
  }

  // ── Callback → store bridges ──────────────────────────────────────────────

  onModeChange(cb) {
    useUIStore.getState().actions.registerCallback('onModeChange', cb)
  }

  onOutlinerToggle(cb) {
    useUIStore.getState().actions.registerCallback('onOutlinerToggle', cb)
  }

  onNPanelToggle(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelToggle', cb)
  }

  onUndoClick(cb) {
    useUIStore.getState().actions.registerCallback('onUndoClick', cb)
  }

  onRedoClick(cb) {
    useUIStore.getState().actions.registerCallback('onRedoClick', cb)
  }

  onProjectionChange(cb) {
    useUIStore.getState().actions.registerCallback('onProjectionChange', cb)
  }

  onNodeEditorToggle(cb) {
    const wrapped = () => {
      cb()
      useUIStore.setState(s => ({ nodeEditorOpen: !s.nodeEditorOpen }))
    }
    useUIStore.getState().actions.registerCallback('onNodeEditorToggle', wrapped)
  }

  // onRobotToggle removed in ADR-087: the header show/hide toggle is gone; the
  // robot skeleton's visibility is now owned by the `robot_base` entity's
  // Outliner eye (routed through AppController._setObjectVisible).

  onExportJson(cb) {
    useUIStore.getState().actions.registerCallback('onExportJson', cb)
  }

  onImportJson(cb) {
    useUIStore.getState().actions.registerCallback('onImportJson', cb)
  }

  // ── N-Panel state bridges ─────────────────────────────────────────────────

  /** The panel has no subject: nothing is selected, or what is being drawn has no size yet. */
  clearNPanel() {
    useUIStore.getState().actions.setNPanelData(null)
  }

  updateNPanel(centroid, dimensions, name = '', description = '', options = {}) {
    useUIStore.getState().actions.setNPanelData({
      type: 'generic',
      centroid: { x: centroid.x, y: centroid.y, z: centroid.z },
      dimensions: { x: dimensions.x, y: dimensions.y, z: dimensions.z },
      bodySize:             options.bodySize            ?? null,
      sketchSize:           options.sketchSize          ?? null,
      innerSize:            options.innerSize           ?? null,
      tray:                 options.tray                ?? null,
      sizeEditable:         options.sizeEditable        ?? false,
      turnedBy:             options.turnedBy            ?? null,
      name, description,
      locationEditable:     options.locationEditable    ?? false,
      showIfcClass:         options.showIfcClass        ?? false,
      ifcClass:             options.ifcClass            ?? null,
      showPlaceType:        options.showPlaceType       ?? false,
      placeType:            options.placeType           ?? null,
      placeTypeGeometry:    options.placeTypeGeometry   ?? null,
      spatialLinks:         options.spatialLinks        ?? null,
      currentEntityId:      options.currentEntityId     ?? null,
      onDeleteSpatialLink:  options.onDeleteSpatialLink ?? null,
      getEntityName:        options.getEntityName       ?? ((id) => id),
      frames:               options.frames              ?? null,
      onAddFrame:           options.onAddFrame          ?? null,
      onSelectFrame:        options.onSelectFrame       ?? null,
      work:                 options.work                ?? null,
      sensing:              options.sensing             ?? null,
      flowNode:             options.flowNode            ?? null,
      route:                options.route               ?? null,
      zone:                 options.zone                ?? null,
      placedOn:             options.placedOn            ?? null,
      numberValues:       options.numberValues      ?? null,
      standing:           options.standing          ?? null,
    })
  }

  updateNPanelForFrame(
    pos, eulerDeg, name,
    locked = false,
    parentOptions = null,
    currentParentId = null,
    unreferenced = false,
    childFrames = null,
    onAddChildFrame = null,
    onSelectChildFrame = null,
    opts = {},
  ) {
    useUIStore.getState().actions.setNPanelData({
      type: 'frame',
      pos: { x: pos.x, y: pos.y, z: pos.z },
      eulerDeg: { x: eulerDeg.x, y: eulerDeg.y, z: eulerDeg.z },
      name, locked, parentOptions, currentParentId,
      unreferenced, childFrames, onAddChildFrame, onSelectChildFrame,
      // The DECLARED role (ADR-090 Decision 1), carried so the N panel can offer
      // entity-scope validation off the selection alone (ADR-105 D5). Deliberately
      // the role and not the name — the name is not unique across robots.
      robotRole: opts.robotRole ?? null,
      entityId:  opts.entityId ?? null,
      // ADR-164 D1 — the tcp's hand declaration (null on any other frame).
      hand:      opts.hand ?? null,
      // ADR-164 D3 — the frame's vision-camera declaration (null when not a camera).
      camera:    opts.camera ?? null,
      // ADR-208 — what a camera has to see at this frame, and who can be asked (null on a plain frame).
      lookArea:  opts.lookArea ?? null,
      // ADR-214 — a place to put a part down (null on a plain frame).
      putPlace:  opts.putPlace ?? null,
      sensing:   opts.sensing ?? null,
      numberValues: opts.numberValues ?? null,
      // Links that start or end at this frame, for the Relations group.
      spatialLinks:        opts.spatialLinks ?? null,
      currentEntityId:     opts.currentEntityId ?? null,
      onDeleteSpatialLink: opts.onDeleteSpatialLink ?? null,
      getEntityName:       opts.getEntityName ?? null,
    })
  }

  updateNPanelForSpatialLink(link, srcName, tgtName, onDelete) {
    useUIStore.getState().actions.setNPanelData({
      type: 'link',
      link, srcName, tgtName, onDelete,
    })
  }

  /**
   * The panel body for a selected shared design variable (ADR-107 D6). The kind
   * decides the body; the table that says so is `NPANEL_BY_SELECTION_KIND`.
   * `hasShape` carries whether the variable answered in 3-D at all, so the panel
   * can SAY "this number has no shape in the scene yet" instead of leaving the
   * gesture silent (原則 #11).
   */
  updateNPanelForVariable(data) {
    useUIStore.getState().actions.setNPanelData({ type: 'variable', ...data })
  }

  /**
   * The panel body for a selected grasp relation (ADR-164 D2) — which relation,
   * by its object ref. The panel reads the relation itself from
   * `context.graspRelations` so a side vanishing under a still selection shows.
   */
  updateNPanelForRelation(data) {
    useUIStore.getState().actions.setNPanelData({ type: 'relation', ...data })
  }

  /**
   * Publishes the selection to the display layer (ADR-107). A COPY, deliberately
   * named unlike the authority (`SelectionManager._sel`) so a panel can never be
   * mistaken for the source (§1.1 / 原則 #5).
   */
  setSelectionSummary(summary) {
    useUIStore.getState().actions.setSelectionSummary(summary)
  }

  // ── N-Panel callback bridges ──────────────────────────────────────────────

  onNameChange(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelNameChange', cb)
  }

  onDescriptionChange(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelDescriptionChange', cb)
  }

  onLocationChange(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelLocationChange', cb)
  }

  onSizeChange(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelSizeChange', cb)
  }

  onBodyRotationChange(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelBodyRotationChange', cb)
  }

  onFramePositionChange(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelFramePositionChange', cb)
  }

  onFrameRotationChange(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelFrameRotationChange', cb)
  }

  onFrameParentChange(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelFrameParentChange', cb)
  }

  onPlacedOnChange(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelPlacedOnChange', cb)
  }

  onIfcClassChange(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelIfcClassChange', cb)
  }

  onPlaceTypeChange(cb) {
    useUIStore.getState().actions.registerCallback('onNPanelPlaceTypeChange', cb)
  }
}
