import { useUIStore } from '../store/uiStore.js'

/**
 * OutlinerBridge — the Outliner's controller-facing API (the retired DOM
 * OutlinerView's surface, ADR-166 M4d4), mirrored to uiStore so the
 * React Outliner component can read current state.
 *
 * Phase 5: nativeView is optional (pass null or omit when React is always on).
 * Native calls are skipped when no native view is provided.
 */
export class OutlinerBridge {
  constructor(nativeView = null) {
    this._native = nativeView
    this._reactEnabled = false
  }

  enableReact() {
    this._reactEnabled = true
    this._native?._el?.style.setProperty('display', 'none', 'important')
  }

  // ── Object mutations ──────────────────────────────────────────────────────

  /**
   * @param {string} id
   * @param {string} name
   * @param {string} type
   * @param {string|null} parentId
   * @param {boolean} explicitVisible  The entity's `explicit` visibility axis at
   *   birth (ADR-096) — DECLARED by the caller from
   *   `SceneService.isExplicitVisible()`. Not optional and not defaulted: a row
   *   that seeds its own eye state is a second source that starts out wrong (the
   *   `tcp` row's open eye over an empty viewport).
   */
  addObject(id, name, type, parentId, explicitVisible) {
    if (this._native) this._native.addObject(id, name, type, parentId, explicitVisible)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerAddItem(id, name, type, parentId, explicitVisible)
  }

  removeObject(id) {
    if (this._native) this._native.removeObject(id)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerRemoveItem(id)
  }

  setActive(id) {
    if (this._native) this._native.setActive(id)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerSetActive(id)
  }

  /**
   * While a link target is picked every row is a candidate, so none is folded.
   * @param {string|null} sourceId  what the link starts from; null = none is being made
   */
  setPicking(sourceId) {
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerSetPicking(sourceId)
  }

  setObjectVisible(id, visible) {
    if (this._native) this._native.setObjectVisible(id, visible)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerUpdateItem(id, { visible })
  }

  // NOTE (ADR-096): there is deliberately no `isObjectVisible()` here any more.
  // The row is a DISPLAY of the `explicit` visibility axis, and asking a display
  // for the truth is what made it a second source — its `?? true` fallback
  // answered "visible" for every id it had not heard about yet. The authority is
  // `SceneService.isExplicitVisible(id)`.

  /**
   * Declared robot TF role of a row (ADR-090) → the row's tooltip (the
   * ROBOT row itself is derived from the roster, `outlinerRows`). The
   * role used to be read off the frame's NAME, which stopped identifying anything
   * the moment a second robot existed; the role travels with the entity instead.
   * The native (pre-React) outliner does not show it, hence the optional call.
   * @param {string} id
   * @param {'base'|'tcp'|null} robotRole
   */
  setRobotRole(id, robotRole) {
    this._native?.setRobotRole?.(id, robotRole)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerUpdateItem(id, { robotRole })
  }

  /**
   * Whether a frame row is a vision camera (ADR-164 D3) → the Outliner's CAMERA
   * badge. Driven by `frameCameraChanged` / `objectAdded`, never by the name.
   * The native (pre-React) outliner carries no badge, hence the optional call.
   * @param {string} id
   * @param {boolean} isCamera
   */
  setIsCamera(id, isCamera) {
    this._native?.setIsCamera?.(id, isCamera)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerUpdateItem(id, { isCamera })
  }

  setObjectName(id, name) {
    if (this._native) this._native.setObjectName(id, name)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerUpdateItem(id, { name })
  }

  setObjectPlaceType(id, placeType) {
    if (this._native) this._native.setObjectPlaceType(id, placeType)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerUpdateItem(id, { placeType })
  }

  setObjectIfcClass(id, ifcClass) {
    if (this._native) this._native.setObjectIfcClass(id, ifcClass)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerUpdateItem(id, { ifcClass })
  }

  /** @param {string[]} poseFrom  the frames this one takes its position from (`inheritsPose`) */
  setObjectLinked(id, asSource, asTarget, poseFrom) {
    if (this._native) this._native.setObjectLinked(id, asSource, asTarget)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerUpdateItem(id, { linked: { asSource, asTarget, poseFrom } })
  }

  /** @param {import('./RowRelations.js').Relations} relations  what the rows say about their partners (ADR-205) */
  setRelations(relations) {
    if (this._reactEnabled) useUIStore.getState().actions.outlinerSetRelations(relations)
  }

  /** @param {object} flow  who moves what from where to where (ADR-248) */
  setFlow(flow) {
    if (this._reactEnabled) useUIStore.getState().actions.outlinerSetFlow(flow)
  }

  reparentObject(id, newParentId) {
    if (this._native) this._native.reparentObject(id, newParentId)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerReparentItem(id, newParentId)
  }

  setObjectLocked(id, locked) {
    if (this._native) this._native.setObjectLocked(id, locked)
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerUpdateItem(id, { locked })
  }

  // ── Mobile drawer ─────────────────────────────────────────────────────────

  openDrawer() {
    if (this._native) this._native.openDrawer()
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerSetDrawerOpen(true)
  }

  closeDrawer() {
    if (this._native) this._native.closeDrawer()
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerSetDrawerOpen(false)
  }

  toggleDrawer() {
    const next = this._native ? !this._native.isDrawerOpen : !useUIStore.getState().outlinerDrawerOpen
    if (this._native) this._native.toggleDrawer()
    if (this._reactEnabled)
      useUIStore.getState().actions.outlinerSetDrawerOpen(next)
    return next
  }

  get isDrawerOpen() {
    return this._native ? this._native.isDrawerOpen : useUIStore.getState().outlinerDrawerOpen
  }

  get width() {
    return this._native ? this._native.width : 0
  }

  // ── Callback registration ─────────────────────────────────────────────────

  onSelect(cb)   { if (this._native) this._native.onSelect(cb);   useUIStore.getState().actions.registerCallback('outlinerOnSelect',   cb) }
  onShowPartner(cb) { useUIStore.getState().actions.registerCallback('outlinerOnShowPartner', cb) }
  onDelete(cb)   { if (this._native) this._native.onDelete(cb);   useUIStore.getState().actions.registerCallback('outlinerOnDelete',   cb) }
  onAdd(cb)      { if (this._native) this._native.onAdd(cb);      useUIStore.getState().actions.registerCallback('outlinerOnAdd',      cb) }
  /** The panel's `+ Add` on touch: the menu of everything, not a box at once. */
  onAddMenu(cb)  { useUIStore.getState().actions.registerCallback('outlinerOnAddMenu',  cb) }
  onVisible(cb)  { if (this._native) this._native.onVisible(cb);  useUIStore.getState().actions.registerCallback('outlinerOnVisible',  cb) }
  onRename(cb)   { if (this._native) this._native.onRename(cb);   useUIStore.getState().actions.registerCallback('outlinerOnRename',   cb) }
  /** `cb({ id, robot, rowKey, x, y, focus, head, rename })` — a row's menu was asked for. */
  onMenu(cb)     { useUIStore.getState().actions.registerCallback('outlinerOnMenu',     cb) }
  /** `cb(id, what)` — the row was asked for something it cannot do (`rename` / `rename-robot` / `drag`). */
  onRefused(cb)  { useUIStore.getState().actions.registerCallback('outlinerOnRefused',  cb) }
  // The Graph's operations (ADR-207).
  /** `cb({ sourceId?, targetId, x, y })` — two of its things were joined. */
  onConnect(cb)      { useUIStore.getState().actions.registerCallback('outlinerOnConnect',      cb) }
  onStartLink(cb)    { useUIStore.getState().actions.registerCallback('outlinerOnStartLink',    cb) }
  onStopLink(cb)     { useUIStore.getState().actions.registerCallback('outlinerOnStopLink',     cb) }
  onDisconnect(cb)   { useUIStore.getState().actions.registerCallback('outlinerOnDisconnect',   cb) }
  onChangeParent(cb) { useUIStore.getState().actions.registerCallback('outlinerOnChangeParent', cb) }
  onReparent(cb) { if (this._native) this._native.onReparent(cb); useUIStore.getState().actions.registerCallback('outlinerOnReparent', cb) }
}
