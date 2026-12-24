/**
 * ContextMenuHandler — an object's menu (3D view and left panel), Add Frame dialog, Rename dialog.
 *
 * Coordinates between service, commandStack, and UIView for context menu
 * operations. Accesses AppController state via ctrl.* — no state ownership.
 *
 * Owned by AppController as this._contextMenuHandler.
 */

import { Solid }           from '../../domain/Solid.js'
import { CoordinateFrame } from '../../domain/CoordinateFrame.js'
import { findOriginFrame, isOriginFrame } from '../../domain/originFrame.js'
import { isFlangeMountedTcp } from '../../domain/robotFrames.js'
import { S_OBJECT_IDLE }   from '../../core/editorStates.js'
import { frameParentOptions, reparentBlockedReason } from '../frameParentOptions.js'
import { AnnotatedLine }   from '../../domain/AnnotatedLine.js'
import { AnnotatedRegion } from '../../domain/AnnotatedRegion.js'
import { AnnotatedPoint }  from '../../domain/AnnotatedPoint.js'
import { createMountAnnotationCommand }       from '../../command/MountAnnotationCommand.js'
import { createCreateCoordinateFrameCommand } from '../../command/CreateCoordinateFrameCommand.js'
import { createDeleteSpatialLinkCommand }     from '../../command/DeleteSpatialLinkCommand.js'

const ROBOT_NAME_NOTE = 'A robot is named after its model. The model is chosen in Properties.'

const isAnnotatedPlace = (obj) => obj instanceof AnnotatedLine || obj instanceof AnnotatedRegion || obj instanceof AnnotatedPoint

export class ContextMenuHandler {
  /** @param {import('../AppController.js').AppController} ctrl */
  constructor(ctrl) {
    this._ctrl = ctrl
  }

  /** The menu of a thing pressed in the 3D view (right-click, or a held finger). */
  showLongPressContextMenu(x, y, obj) {
    this._ctrl._uiView.showContextMenu(x, y, this._itemsFor(obj, { at: { x, y } }), { note: this._noteFor(obj) })
  }

  /**
   * The same menu, opened on a row of the left panel (#495): it selects the row's
   * object first, as a press in 3D does, and its head says what the row's marks mean.
   * @param {{id: string, robot: boolean, rowKey: string, x: number, y: number, focus?: boolean,
   *   head: {title: string, facts: object[]}, rename: () => void}} req  `rename` edits the name in the row
   */
  showRowMenu({ id, robot, rowKey, x, y, focus, head, rename }) {
    const ctrl = this._ctrl
    const obj = ctrl._scene.getObject(id)
    if (!obj || ctrl._contextMenuSuppressed) return
    if (!ctrl._opState.is(S_OBJECT_IDLE) || ctrl._placeToolCtrl.hasTool) {
      ctrl._uiView.showToast('Finish or cancel what you are doing first', { type: 'warn' })
      return
    }
    if (ctrl._scene.selectionMode === 'object' && ctrl._selMgr.has(id)) ctrl._selMgr.activateWithinSelection(id)
    else ctrl._selMgr.selectOnly(id)
    const at = { rowKey, below: true, focus }
    ctrl._uiView.showContextMenu(x, y, this._itemsFor(obj, { robot, rename, at: { x, y, ...at } }), { ...at, head, note: this._noteFor(obj, robot) })
  }

  /** Says why a row does not do what was tried on it, and what does it instead. */
  refuse(id, what) {
    const ctrl = this._ctrl
    const obj = ctrl._scene.getObject(id)
    if (!obj) return
    const instead = isAnnotatedPlace(obj) ? 'Mount on frame' : obj instanceof Solid ? 'Link to…' : null
    ctrl._uiView.showToast(
      what === 'rename-robot' ? ROBOT_NAME_NOTE
        : this._noteFor(obj) ?? 'Only coordinate frames change parent.'
          + (instead ? ` To move "${obj.name}" together with something, use ${instead} in its menu.` : ''),
      { type: 'warn' },
    )
  }

  /** Why something one would look for in this menu is not there, or null. */
  _noteFor(obj, robot = false) {
    const ctrl = this._ctrl
    return [
      robot && ROBOT_NAME_NOTE,
      obj instanceof CoordinateFrame && reparentBlockedReason(ctrl._scene, ctrl._service, obj),
    ].filter(Boolean).join(' ') || null
  }

  /**
   * What can be done to `obj` — one list, wherever the menu was opened. Only what
   * works on it is listed; `_noteFor` says why a usual one is missing.
   * @param {object} obj
   * @param {{robot?: boolean, rename?: () => void, at?: object}} [row]  when opened on a row
   */
  _itemsFor(obj, { robot = false, rename = null, at = null } = {}) {
    const ctrl = this._ctrl
    const id = obj.id
    const isFrame  = obj instanceof CoordinateFrame
    const isOrigin = isFrame && isOriginFrame(obj)
    // A robot's tcp is moved and drawn by its arm: no Grab, and no eye of its own (ADR-151).
    const isArmsTcp = isFlangeMountedTcp(obj)
    const isAnnotated = isAnnotatedPlace(obj)
    const isSolidOrCF = obj instanceof Solid || isFrame
    const canAddFrame = obj instanceof Solid || isAnnotated
    // What goes on in the 3D view needs it uncovered: on a phone the drawer lies over it.
    const inView = (run) => () => {
      if (ctrl._outlinerView?.isDrawerOpen) {
        ctrl._outlinerView.closeDrawer()
        ctrl._syncDrawerBackdrop()
      }
      run()
    }

    // ADR-032 §9: mount / unmount items for Annotated* entities
    const mountLink = isAnnotated ? ctrl._scene.getMountsLink(id) : null
    const hostFrame = mountLink ? ctrl._scene.getObject(mountLink.targetId) : null
    const mountItems = isAnnotated
      ? (mountLink
        ? [{ label: `Unmount from "${hostFrame?.name ?? '?'}"`, onClick: () => {
            const wb = obj.vertices.map(v => v.position.clone())
            ctrl._service.unmountAnnotation(mountLink, wb)
            const undoCmd = createMountAnnotationCommand(
              mountLink, wb, ctrl._service,
              () => { ctrl._updateNPanel() },
              () => { ctrl._updateNPanel() },
            )
            ctrl._commandStack.push({ label: `Unmount from frame`, execute: undoCmd.undo, undo: undoCmd.execute })
            ctrl._uiView.showToast('Unmounted')
            ctrl._updateNPanel()
          }}]
        : [{ label: 'Mount on frame', onClick: inView(() => ctrl._startMountPicking(id)) }])
      : []

    // ADR-032 §2: unfasten item for CoordinateFrame that is the source of a fastened link
    const fastenedLink = (obj instanceof CoordinateFrame)
      ? ctrl._service.getLinksOf(id).find(l => l.jointType === 'fixed' && l.sourceId === id)
      : null
    const unfastenItems = fastenedLink
      ? [{ label: `Unfasten from "${ctrl._scene.getObject(fastenedLink.targetId)?.name ?? '?'}"`, onClick: () => {
          const source = ctrl._scene.getObject(id)
          const transform = ctrl._service.getFastenedTransform(fastenedLink.id)
          if (!transform || !(source instanceof CoordinateFrame)) return
          const translationCurrent = source.translation.clone()
          const rotationCurrent    = source.rotation.clone()
          ctrl._service.unfastenFrame(fastenedLink, translationCurrent, rotationCurrent)
          ctrl._commandStack.push({
            label: 'Unfasten frame',
            execute: () => {
              const src = ctrl._scene.getObject(id)
              const tc  = src instanceof CoordinateFrame ? src.translation.clone() : translationCurrent
              const rc  = src instanceof CoordinateFrame ? src.rotation.clone()    : rotationCurrent
              ctrl._service.unfastenFrame(fastenedLink, tc, rc)
              ctrl._updateNPanel()
            },
            undo: () => {
              ctrl._service.refastenFrame(fastenedLink, transform.relativeOffset, transform.relativeQuat)
              ctrl._updateNPanel()
            },
          })
          ctrl._uiView.showToast('Unfastened')
          ctrl._updateNPanel()
        }}]
      : []

    // Topological / annotation links (jointType === null: contains, connects,
    // references, represents, bounded_by) carry no kinematic constraint,
    // so they have no Unfasten path — but they ARE removable
    // (`detachSpatialLink` is universal). Before this, the only affordance was a
    // per-row delete buried in the N-panel's Spatial Links section, so users
    // reported such links as undeletable (#4 — a discoverability gap, not a
    // hard block). Surface one Disconnect item per topological link here, using
    // the same undoable detach path as the N-panel (createDeleteSpatialLinkCommand).
    const topoLinks = ctrl._service.getLinksOf(id).filter(l => l.jointType === null)
    const disconnectItems = topoLinks.map(l => {
      const otherId   = l.sourceId === id ? l.targetId : l.sourceId
      const otherName = ctrl._scene.getObject(otherId)?.name ?? '?'
      return {
        label: `Disconnect ${l.semanticType}: "${otherName}"`,
        onClick: () => {
          const link = ctrl._scene.getLink(l.id)
          if (!link) return
          ctrl._service.detachSpatialLink(l.id)
          ctrl._commandStack.push(createDeleteSpatialLinkCommand(link, ctrl._service))
          ctrl._uiView.showToast(`Disconnected ${link.semanticType}`)
          ctrl._updateNPanel()
        },
      }
    })

    // ADR-032 §9: generic Link to... for Solid / CoordinateFrame
    const linkItems = isSolidOrCF
      ? [{ label: 'Link to…', shortcut: 'L', onClick: inView(() => {
          ctrl._linkHandler.start()
          ctrl._spatialLinkMode.sourceId = id
        }) }]
      : []

    const hasFixedNeighbors = ctrl._service.getConnectedAssembly(id).size > 1
    const assemblyItems = hasFixedNeighbors
      ? [{ label: 'Select assembly', onClick: () => ctrl._selectAssembly() }]
      : []

    const visible = ctrl._service.isExplicitVisible(id)
    const parents = isFrame && !reparentBlockedReason(ctrl._scene, ctrl._service, obj) ? frameParentOptions(ctrl._scene, ctrl._service, obj) : []

    return [
      ...(isOrigin || isArmsTcp ? [] : [{ label: 'Grab', shortcut: 'G', onClick: inView(() => ctrl._grabHandler.start()) }]),
      ...(isOrigin || robot ? [] : [{ label: 'Rename', shortcut: 'F2', onClick: rename ?? (() => this.promptRename(id)) }]),
      ...(parents.length ? [{ label: 'Change parent…', onClick: () => this._showParentMenu(obj, parents, at) }] : []),
      ...linkItems,
      ...(obj instanceof Solid ? [{ label: 'Duplicate', shortcut: 'Shift+D', onClick: inView(() => ctrl._duplicateObject()) }] : []),
      ...(isArmsTcp ? [] : [{ label: visible ? 'Hide' : 'Show', onClick: () => ctrl._setObjectVisible(id, !visible) }]),
      ...mountItems,
      ...unfastenItems,
      ...disconnectItems,
      ...assemblyItems,
      ...(canAddFrame ? [{ label: 'Add interface frame', onClick: () => this.promptAddFrame(id) }] : []),
      ...(isOrigin ? [] : [{ label: 'Delete', shortcut: 'X', danger: true, onClick: () => ctrl._deleteObject(id) }]),
    ]
  }

  /** The second step of "Change parent…": the same menu, listing what the frame can go under. */
  _showParentMenu(frame, parents, at) {
    const { x, y, ...opts } = at
    this._ctrl._uiView.showContextMenu(x, y, parents.map(p => ({
      label: p.name,
      ...(p.id === frame.parentId ? { disabled: true, hint: 'now' } : null),
      onClick: () => this._ctrl._reparentFrame(frame.id, p.id),
    })), { ...opts, head: { title: `Parent of ${frame.name}`, facts: [] }, note: 'It stays where it is in 3D.' })
  }

  /**
   * Creates a CoordinateFrame as a child of the given entity, immediately, with
   * a collision-free auto-name (`Frame.NNN` via `nextEntityName` — #9). NO naming
   * dialog: frames are the archetypal "spawn a lot, rename later" entity, so a
   * form at creation time is friction (user feedback 2026-07-16). Rename is a
   * separate deliberate act (long-press → Rename / N-panel). The frame is recorded
   * on the command stack for undo/redo. Called from the long-press context menu
   * (mobile, ADR-033 Phase C-3) and the frame N-panel "+ Add Frame" (child frame).
   * @param {string} parentId - ID of the parent entity
   */
  promptAddFrame(parentId) {
    const ctrl = this._ctrl
    if (!ctrl._scene.getObject(parentId)) return
    // User CFs are always parented to the Origin CF of the Solid (ADR-037 §2)
    const parentObj = ctrl._scene.getObject(parentId)
    let effectiveParentId = parentId
    if (parentObj && !(parentObj instanceof CoordinateFrame)) {
      const originFrame = findOriginFrame(ctrl._scene.objects.values(), parentId)
      // The type guard stays at the call site (the rule is about the name, the
      // guard about the entity's capabilities) — a stray non-frame child that
      // carries the name must not become a parent.
      if (originFrame instanceof CoordinateFrame) effectiveParentId = originFrame.id
    }
    // null name → service auto-numbers via nextEntityName('Frame') (single naming source, #9)
    const frame = ctrl._service.createCoordinateFrame(effectiveParentId, null)
    if (!frame) return
    ctrl._commandStack.push(createCreateCoordinateFrameCommand(
      frame, ctrl._service,
      () => {
        const parent = ctrl._scene.getObject(parentId)
        if (parent) ctrl._selMgr.selectOnly(parentId)
        else ctrl._selMgr.clearSelection()
        ctrl._updateNPanel()
      },
      (id) => { ctrl._selMgr.selectOnly(id); ctrl._updateNPanel() },
    ))
    ctrl._uiView.showToast(`Frame "${frame.name}" added`)
    ctrl._selMgr.selectOnly(frame.id)
    ctrl._updateNPanel()
  }

  /** Opens the rename prompt for the given object id. */
  promptRename(id) {
    const ctrl = this._ctrl
    const obj = ctrl._scene.getObject(id)
    if (!obj) return
    if (isOriginFrame(obj)) { this.refuse(id, 'rename'); return }
    ctrl._uiView.showRenameDialog(obj.name, (name) => {
      if (name) ctrl._renameObject(id, name)
    })
  }
}
