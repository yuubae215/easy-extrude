/**
 * MeshView - manages Three.js mesh rendering
 *
 * Side effects: creates Three.js objects, adds them to the scene, and updates geometry.
 * Pure geometry calculations are delegated to CuboidModel functions.
 *
 * Geometry rebuild paths:
 *   updateGeometry(corners)  — synchronous JS path; used for real-time interactive
 *                              operations (grab, face extrude, undo/redo).
 *   rebuildGeometry(corners) — async Wasm-backed path (ADR-027); used during scene
 *                              load and JSON import where multiple objects are rebuilt
 *                              in parallel.  Falls back to the JS path automatically
 *                              if the Wasm worker is unavailable.
 */
import * as THREE from 'three'
import {
  buildGeometry, buildFaceHighlightPositions, getVertexPivotCandidates, getEdgePivotCandidates,
} from '../model/CuboidModel.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { shellCornerSets } from '../domain/hollowBody.js'
import { geometryEngine } from '../service/GeometryEngine.js'
import { EntityLabel } from './EntityLabel.js'
import { COLOR, hexNumber, dim } from '../theme/tokens.js'
import { SUBELEMENT_COLORS } from '../theme/semantic.js'
import { prefersReducedMotion, onReducedMotionChange } from '../theme/motion.js'
import {
  CUE_REST, HOVER_CUE, SELECTION_CUE, VIOLATION_CUE, cueLevel, retargetCue, blendLayers,
} from './CueFollowMath.js'

/**
 * Default cuboid body colour — the base `setIfcTint` restores.
 *
 * Neutral by ADR-100 G1: an entity with nothing to report spends no saturation.
 * It used to be `0x4fc3f7`, the SAME hex as the indicator cyan, so one colour
 * was saying both "this is a body" and "this tool is active" while the backdrop
 * sat in the same blue family — figure and ground sharing a hue is the
 * mechanism behind "the scheme gets stale". Colour on a body now means a state
 * is on it (IFC tint, selection, hover, violation).
 */
const BODY_COLOR = hexNumber(COLOR.entityDefault)

/**
 * Emissive strengths for the three body cues, DERIVED from their tokens.
 *
 * They were three hand-written literals (`0x550000`, `0x112244`, `0x0a1522`),
 * which meant "a dim accent" had its own hex and stopped tracking `accent` the
 * moment the accent moved — exactly the second source §1.1 forbids. Selection
 * and hover are the same meaning at two strengths, so they are one token at two
 * factors, not two colours.
 */
/** Face-snap marker tint — the sub-element KIND, not a state (theme/semantic.js). */
const FACE_MARKER = hexNumber(SUBELEMENT_COLORS.face)

const EMISSIVE_VIOLATION = hexNumber(dim(COLOR.dangerTone, 0.45))
const EMISSIVE_SELECTED  = hexNumber(dim(COLOR.accent, 0.30))
const EMISSIVE_HOVERED   = hexNumber(dim(COLOR.accent, 0.12))

/** The same three cues as linear-RGB triples — the layers `_syncEmissive` blends. An imported body wears the same light. */
const rgbOf = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b] }
const RGB_VIOLATION = rgbOf(EMISSIVE_VIOLATION)
export const RGB_SELECTED  = rgbOf(EMISSIVE_SELECTED)
export const RGB_HOVERED   = rgbOf(EMISSIVE_HOVERED)

/**
 * Where Edit Mode's dots sit: where a click is measured from — the corner for a
 * vertex, the MIDDLE for an edge. A face is clicked anywhere, so it has no dot.
 */
const PICK_DOTS = Object.freeze({
  vertex: corners => getVertexPivotCandidates(corners).map(c => c.position),
  edge:   corners => getEdgePivotCandidates(corners).map(c => c.position),
  face:   () => [],
})
export const RGB_DARK      = [0, 0, 0]

/**
 * Grab-approach warmth (ADR-166 M4a). The edges warm toward `snapTone` — the
 * colour `SnapFlash` fires when the snap engages — so approaching and engaging
 * are one story told in one colour. It was `#F59E0B`, an amber outside the
 * token vocabulary that said nothing the flash then continued.
 */
const APPROACH_REST = new THREE.Color(0xffffff)
const APPROACH_HOT  = new THREE.Color(hexNumber(COLOR.snapTone))

export class MeshView {
  /**
   * @param {THREE.Scene} scene
   * @param {THREE.Camera|null}        [camera]    Required for the floating name label (ADR-070).
   * @param {THREE.WebGLRenderer|null} [renderer]  Required for the floating name label.
   * @param {HTMLElement|null}         [container] DOM parent for the label element.
   */
  constructor(scene, camera = null, renderer = null, container = null) {
    this._selected           = false
    this._selectLevel        = 0      // the selection cue on screen — read by the outline
    // Cue segments (ADR-166 M4a): the booleans are TARGETS; what is on screen
    // follows them in tick(t) — the boundary between two states has a shape.
    /** @type {{hover: import('./CueFollowMath.js').CueSegment, select: import('./CueFollowMath.js').CueSegment, violation: import('./CueFollowMath.js').CueSegment}} */
    this._cues               = { hover: CUE_REST, select: CUE_REST, violation: CUE_REST }
    this._emissiveRgb        = [0, 0, 0]
    /** @type {Array<[number[], number]>} */
    this._emissiveLayers     = [[RGB_HOVERED, 0], [RGB_SELECTED, 0], [RGB_VIOLATION, 0]]
    this._reduced            = prefersReducedMotion()
    this._unsubReduced       = onReducedMotionChange(r => { this._reduced = r })
    this._constraintViolated = false
    this._hovered            = false

    // Cuboid mesh
    this.cuboidMat = new THREE.MeshStandardMaterial({ color: BODY_COLOR, roughness: 0.3, metalness: 0.3, side: THREE.DoubleSide })
    this.cuboid = new THREE.Mesh(new THREE.BufferGeometry(), this.cuboidMat)
    scene.add(this.cuboid)
    /**
     * The tray shell this body draws instead of a full box, or null (ADR-155 D2).
     * Only `setShell` writes it (原則 #4); the owner is `SceneService.setInnerDimensions`.
     * @type {{outer:{x:number,y:number,z:number}, inner:{x:number,y:number,z:number}}|null}
     */
    this._shell = null
    /** @type {import('three').Vector3[]|null} last corners drawn — re-drawn when the shell changes */
    this._lastCorners = null
    /** @type {{shell: object|null, xyz: Float64Array}|null} what `updateGeometry` last drew (memo — not a second source: it is compared, never read as geometry) */
    this._drawnCorners = null

    // ── Shadow (ADR-166 M6) ────────────────────────────────────────────────
    // The body casts and receives the one stage light's real shadow. It
    // replaced the painted ground shadow of M4d3b (a decal straight below,
    // which disagreed with the light once the light had a direction). A
    // hidden body casts nothing (three skips invisible meshes). The material
    // is double-sided, so it casts from its back faces — no self-shadow acne.
    this.cuboid.castShadow = true
    this.cuboid.receiveShadow = true
    this.cuboidMat.shadowSide = THREE.BackSide

    // ── Floating name/class label (ADR-070 決定1) ─────────────────────────
    // Staged disclosure: shown while selected or hovered (never always-on —
    // density control).
    /** @type {EntityLabel|null} */
    this._label = (camera && renderer && container)
      ? new EntityLabel(renderer, container, { accent: COLOR.accent })
      : null
    this._name      = ''
    /** @type {import('../domain/IFCClassRegistry.js').IFCClassEntry|null} */
    this._ifcEntry  = null
    /** Label anchor: top-centre of the body in world space (set by geometry paths). */
    this._labelAnchor = new THREE.Vector3()
    this._hasLabelAnchor = false

    // Wireframe overlay
    this.wireframe = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4 }),
    )
    scene.add(this.wireframe)

    // Selection highlight: LineSegments from actual corner edges (OBB, not AABB).
    // THREE.BoxHelper computes an AABB which diverges from the solid after R-key
    // rotation because corners are baked as world-space vertices with no mesh transform.
    // The steady selection outline — one of the six selection painters ADR-100
    // collapsed onto `accent`. It was cyan; cyan also meant "active tool".
    // Its opacity is the selection cue's level (ADR-166 M4d2): it lands with
    // the emissive in one instant, and fades when let go.
    // Sole writer: `_writeOutline` (原則 #4).
    this.boxHelper = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: hexNumber(COLOR.accent), transparent: true, opacity: 0 }),
    )
    this.boxHelper.visible = false
    scene.add(this.boxHelper)

    // Face highlight quad
    this._hlGeo = new THREE.BufferGeometry()
    this.hlMesh = new THREE.Mesh(this._hlGeo, new THREE.MeshBasicMaterial({
      color: 0xffeb3b, transparent: true, opacity: 0.35,
      depthTest: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1,
    }))
    scene.add(this.hlMesh)

    // Extrusion display lines: original face outline (4 edges) + connectors to current face (4 edges)
    this._extrusionLinesGeo = new THREE.BufferGeometry()
    this._extrusionLines = new THREE.LineSegments(
      this._extrusionLinesGeo,
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false }),
    )
    this._extrusionLines.visible = false
    scene.add(this._extrusionLines)

    // ── Pivot candidate shapes: ○ Vertex, △ Edge, □ Face (yellow, hollow) ──
    const _texCircle   = MeshView._makeShapeTexture('circle')
    const _texTriangle = MeshView._makeShapeTexture('triangle')
    const _texSquare   = MeshView._makeShapeTexture('square')
    const _texDiamond  = MeshView._makeShapeTexture('diamond')

    const _makePivotMat = (tex) => new THREE.PointsMaterial({
      color: 0xffeb3b, size: 14, sizeAttenuation: false, depthTest: false,
      map: tex, transparent: true, alphaTest: 0.05,
    })
    this._pivotVertGeo = new THREE.BufferGeometry()
    this._pivotVertPoints = new THREE.Points(this._pivotVertGeo, _makePivotMat(_texCircle))
    this._pivotVertPoints.visible = false
    scene.add(this._pivotVertPoints)

    this._pivotEdgeGeo = new THREE.BufferGeometry()
    this._pivotEdgePoints = new THREE.Points(this._pivotEdgeGeo, _makePivotMat(_texTriangle))
    this._pivotEdgePoints.visible = false
    scene.add(this._pivotEdgePoints)

    this._pivotFaceGeo = new THREE.BufferGeometry()
    this._pivotFacePoints = new THREE.Points(this._pivotFaceGeo, _makePivotMat(_texSquare))
    this._pivotFacePoints.visible = false
    scene.add(this._pivotFacePoints)

    // Hovered pivot highlight (orange, larger) — same shape per type
    const _makeHovMat = (tex) => new THREE.PointsMaterial({
      color: 0xff8c00, size: 20, sizeAttenuation: false, depthTest: false,
      map: tex, transparent: true, alphaTest: 0.05,
    })
    this._hovPivotVertGeo = new THREE.BufferGeometry()
    this._hovPivotVertPoints = new THREE.Points(this._hovPivotVertGeo, _makeHovMat(_texCircle))
    this._hovPivotVertPoints.visible = false
    scene.add(this._hovPivotVertPoints)

    this._hovPivotEdgeGeo = new THREE.BufferGeometry()
    this._hovPivotEdgePoints = new THREE.Points(this._hovPivotEdgeGeo, _makeHovMat(_texTriangle))
    this._hovPivotEdgePoints.visible = false
    scene.add(this._hovPivotEdgePoints)

    this._hovPivotFaceGeo = new THREE.BufferGeometry()
    this._hovPivotFacePoints = new THREE.Points(this._hovPivotFaceGeo, _makeHovMat(_texSquare))
    this._hovPivotFacePoints.visible = false
    scene.add(this._hovPivotFacePoints)

    // ── Modern snap indicators ─────────────────────────────────────────────

    // Snap candidates — hollow shapes per type (○ Vertex, △ Edge, □ Face)
    const _makeSnapCandMat = (tex) => new THREE.PointsMaterial({
      size: 12, sizeAttenuation: false, depthTest: false,
      map: tex, vertexColors: true, transparent: true, alphaTest: 0.05, opacity: 0.65,
    })
    this._snapVertCandGeo = new THREE.BufferGeometry()
    this._snapVertCandidates = new THREE.Points(this._snapVertCandGeo, _makeSnapCandMat(_texCircle))
    this._snapVertCandidates.visible = false
    scene.add(this._snapVertCandidates)

    this._snapEdgeCandGeo = new THREE.BufferGeometry()
    this._snapEdgeCandidates = new THREE.Points(this._snapEdgeCandGeo, _makeSnapCandMat(_texTriangle))
    this._snapEdgeCandidates.visible = false
    scene.add(this._snapEdgeCandidates)

    this._snapFaceCandGeo = new THREE.BufferGeometry()
    this._snapFaceCandidates = new THREE.Points(this._snapFaceCandGeo, _makeSnapCandMat(_texSquare))
    this._snapFaceCandidates.visible = false
    scene.add(this._snapFaceCandidates)

    this._snapWorldCandGeo = new THREE.BufferGeometry()
    this._snapWorldCandidates = new THREE.Points(this._snapWorldCandGeo, _makeSnapCandMat(_texDiamond))
    this._snapWorldCandidates.visible = false
    scene.add(this._snapWorldCandidates)

    // Nearest-candidate hover indicator — medium hollow shape, shown before snap locks
    const _makeSnapNearMat = (tex, color) => new THREE.PointsMaterial({
      color, size: 17, sizeAttenuation: false, depthTest: false,
      map: tex, transparent: true, alphaTest: 0.05, opacity: 0.85,
    })
    this._snapNearVertGeo = new THREE.BufferGeometry()
    this._snapNearVert = new THREE.Points(this._snapNearVertGeo, _makeSnapNearMat(_texCircle,   0x69f0ae))
    this._snapNearVert.visible = false
    scene.add(this._snapNearVert)

    this._snapNearEdgeGeo = new THREE.BufferGeometry()
    this._snapNearEdge = new THREE.Points(this._snapNearEdgeGeo, _makeSnapNearMat(_texTriangle, 0xffd740))
    this._snapNearEdge.visible = false
    scene.add(this._snapNearEdge)

    this._snapNearFaceGeo = new THREE.BufferGeometry()
    this._snapNearFace = new THREE.Points(this._snapNearFaceGeo, _makeSnapNearMat(_texSquare,   FACE_MARKER))
    this._snapNearFace.visible = false
    scene.add(this._snapNearFace)

    this._snapNearWorldGeo = new THREE.BufferGeometry()
    this._snapNearWorld = new THREE.Points(this._snapNearWorldGeo, _makeSnapNearMat(_texDiamond, 0xffffff))
    this._snapNearWorld.visible = false
    scene.add(this._snapNearWorld)

    // Locked snap target — large bright hollow shape per type
    const _makeSnapLockMat = (tex, color) => new THREE.PointsMaterial({
      color, size: 20, sizeAttenuation: false, depthTest: false,
      map: tex, transparent: true, alphaTest: 0.05,
    })
    this._snapLockedVertGeo = new THREE.BufferGeometry()
    this._snapLockedVert = new THREE.Points(this._snapLockedVertGeo, _makeSnapLockMat(_texCircle,   0x69f0ae))
    this._snapLockedVert.visible = false
    scene.add(this._snapLockedVert)

    this._snapLockedEdgeGeo = new THREE.BufferGeometry()
    this._snapLockedEdge = new THREE.Points(this._snapLockedEdgeGeo, _makeSnapLockMat(_texTriangle, 0xffd740))
    this._snapLockedEdge.visible = false
    scene.add(this._snapLockedEdge)

    this._snapLockedFaceGeo = new THREE.BufferGeometry()
    this._snapLockedFace = new THREE.Points(this._snapLockedFaceGeo, _makeSnapLockMat(_texSquare,   FACE_MARKER))
    this._snapLockedFace.visible = false
    scene.add(this._snapLockedFace)

    this._snapLockedWorldGeo = new THREE.BufferGeometry()
    this._snapLockedWorld = new THREE.Points(this._snapLockedWorldGeo, _makeSnapLockMat(_texDiamond, 0xffffff))
    this._snapLockedWorld.visible = false
    scene.add(this._snapLockedWorld)

    // Snap guide line — pivot → locked target
    this._snapLineGeo = new THREE.BufferGeometry()
    this._snapLine = new THREE.Line(
      this._snapLineGeo,
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthTest: false }),
    )
    this._snapLine.visible = false
    scene.add(this._snapLine)

    // Sketch rect preview (ground-plane rectangle outline + fill)
    this._sketchRectGeo = new THREE.BufferGeometry()
    this._sketchRectLines = new THREE.LineLoop(
      this._sketchRectGeo,
      new THREE.LineBasicMaterial({ color: FACE_MARKER, depthTest: false }),
    )
    this._sketchRectLines.visible = false
    scene.add(this._sketchRectLines)

    this._sketchFillGeo = new THREE.BufferGeometry()
    this._sketchFill = new THREE.Mesh(
      this._sketchFillGeo,
      new THREE.MeshBasicMaterial({ color: FACE_MARKER, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthTest: false }),
    )
    this._sketchFill.visible = false
    scene.add(this._sketchFill)

    // ── Sub-element selection visuals (Phase 6) ───────────────────────────

    // Hover vertex indicator (white, 12px)
    this._hoverVertGeo = new THREE.BufferGeometry()
    this._hoverVertPoints = new THREE.Points(
      this._hoverVertGeo,
      new THREE.PointsMaterial({ color: 0xffffff, size: 12, sizeAttenuation: false, depthTest: false }),
    )
    this._hoverVertPoints.visible = false
    scene.add(this._hoverVertPoints)

    // Selected vertices (cyan, 8px)
    this._selVertGeo = new THREE.BufferGeometry()
    this._selVertPoints = new THREE.Points(
      this._selVertGeo,
      new THREE.PointsMaterial({ color: 0x00e5ff, size: 8, sizeAttenuation: false, depthTest: false }),
    )
    this._selVertPoints.visible = false
    scene.add(this._selVertPoints)

    // Hover edge indicator (white)
    this._hoverEdgeGeo = new THREE.BufferGeometry()
    this._hoverEdgeLines = new THREE.LineSegments(
      this._hoverEdgeGeo,
      new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false }),
    )
    this._hoverEdgeLines.visible = false
    scene.add(this._hoverEdgeLines)

    // Selected edges (cyan)
    this._selEdgeGeo = new THREE.BufferGeometry()
    this._selEdgeLines = new THREE.LineSegments(
      this._selEdgeGeo,
      new THREE.LineBasicMaterial({ color: 0x00e5ff, depthTest: false }),
    )
    this._selEdgeLines.visible = false
    scene.add(this._selEdgeLines)

    // Selected faces highlight (cyan tint, separate from hover hlMesh)
    this._selFaceHlGeo = new THREE.BufferGeometry()
    this._selFaceMesh = new THREE.Mesh(this._selFaceHlGeo, new THREE.MeshBasicMaterial({
      color: 0x00e5ff, transparent: true, opacity: 0.28,
      depthTest: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2,
    }))
    this._selFaceMesh.visible = false
    scene.add(this._selFaceMesh)

    // ── What a click can pick in Edit Mode (#498) ─────────────────────────
    // The pickable kind wears its own colour while Edit Mode is on: the faces
    // tinted, the edges drawn with a dot where they are picked (the middle), or
    // a dot on each corner. Without it Edit Mode looked like Object Mode.
    // Sole writer: `_syncPickable` (原則 #4). The tint and the edges draw the
    // body's own geometries — borrowed, so they are never disposed here.
    /** @type {'vertex'|'edge'|'face'|null} */
    this._pickable = null
    this._pickTint = new THREE.Mesh(this.cuboid.geometry, new THREE.MeshBasicMaterial({
      color: hexNumber(SUBELEMENT_COLORS.face), transparent: true, opacity: 0.16, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }))
    this._pickEdges = new THREE.LineSegments(this.wireframe.geometry, new THREE.LineBasicMaterial({ color: hexNumber(SUBELEMENT_COLORS.edge) }))
    this._pickDotsGeo = new THREE.BufferGeometry()
    this._pickDots = new THREE.Points(this._pickDotsGeo, new THREE.PointsMaterial({ size: 7, sizeAttenuation: false, depthTest: false }))
    for (const mark of [this._pickTint, this._pickEdges, this._pickDots]) {
      mark.visible = false
      mark.raycast = () => {}   // a mark is never what was clicked
      scene.add(mark)
    }
  }

  /**
   * Edit Mode's pickable kind, or null outside it.
   * @param {'vertex'|'edge'|'face'|null} kind
   */
  setPickable(kind) {
    this._pickable = kind
    this._syncPickable()
  }

  /** What is marked right now, read off the drawn objects. */
  pickMarks() {
    return {
      faces: this._pickTint.visible,
      edges: this._pickEdges.visible,
      dots:  this._pickDots.visible ? this._pickDotsGeo.attributes.position.count : 0,
    }
  }

  /** Draws the marks of the pickable kind on the geometry the body has now. */
  _syncPickable() {
    const kind = this.cuboid.visible ? this._pickable : null
    this._pickTint.geometry  = this.cuboid.geometry
    this._pickEdges.geometry = this.wireframe.geometry
    this._pickTint.visible   = kind === 'face'
    this._pickEdges.visible  = kind === 'edge'
    const dots = kind && this._lastCorners ? PICK_DOTS[kind](this._lastCorners) : []
    this._pickDots.visible = dots.length > 0
    if (dots.length === 0) return
    this._pickDots.material.color.set(SUBELEMENT_COLORS[kind])
    this._pickDotsGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dots.flatMap(p => [p.x, p.y, p.z])), 3))
    this._pickDotsGeo.computeBoundingSphere()
  }

  /**
   * Draw this body as a tray shell (floor + 4 walls) or, with null, as a full box
   * (ADR-155 D2). The shell is `hollowBody.shellCornerSets` of the SAME corners
   * every other path passes in, so move / rotate / load carry it with no second
   * transform, and the cuboid mesh itself — the one every raycast (pick, support,
   * snap) reads — has an empty cavity: a part inside the tray can be clicked and
   * rest on the floor.
   * @param {{outer:{x:number,y:number,z:number}, inner:{x:number,y:number,z:number}}|null} shell
   */
  setShell(shell) {
    this._shell = shell ? { outer: { ...shell.outer }, inner: { ...shell.inner } } : null
    if (this._lastCorners) this.updateGeometry(this._lastCorners)
  }

  /** Whether this body is drawn as a tray shell (read-only, for pickers that map face indices). */
  get hasShell() { return this._shell !== null }

  /** The body geometry for `corners`: one box, or the shell's five merged (ADR-155 D2). */
  _bodyGeometry(corners) {
    if (!this._shell) return buildGeometry(corners)
    const parts = shellCornerSets(corners, this._shell.outer, this._shell.inner)
      .map(set => buildGeometry(set.map(c => new THREE.Vector3(c.x, c.y, c.z))))
    const merged = mergeGeometries(parts)
    for (const g of parts) g.dispose()
    return merged
  }

  /**
   * Rebuilds geometry from the corner array and applies it to the mesh — unless
   * the corners (and the shell) are exactly the ones already drawn. Some callers
   * re-assert a pose every frame (`SceneService._updateFixedJointFrames` for a
   * linked body), and a rebuild there replaced the geometry 60× a second for
   * nothing — and made the shadow map look stale every frame (ADR-166 M6).
   */
  updateGeometry(corners) {
    this._lastCorners = corners
    if (this._isDrawn(corners)) return
    const newGeo = this._bodyGeometry(corners)
    this.cuboid.geometry.dispose()
    this.cuboid.geometry = newGeo
    const edgesGeo = new THREE.EdgesGeometry(newGeo, 1)
    this.wireframe.geometry.dispose()
    this.wireframe.geometry = edgesGeo
    this.boxHelper.geometry.dispose()
    this.boxHelper.geometry = new THREE.EdgesGeometry(newGeo, 1)
    this._syncPickable()
    this._updateLabelAnchor(corners)
    this._drawnCorners = { shell: this._shell, xyz: Float64Array.from(corners.flatMap(c => [c.x, c.y, c.z])) }
  }

  /** Whether `corners` + the current shell are exactly what `updateGeometry` last drew. */
  _isDrawn(corners) {
    const d = this._drawnCorners
    if (!d || d.shell !== this._shell || !corners || d.xyz.length !== corners.length * 3) return false
    for (let i = 0; i < corners.length; i++) {
      const c = corners[i], k = i * 3
      if (d.xyz[k] !== c.x || d.xyz[k + 1] !== c.y || d.xyz[k + 2] !== c.z) return false
    }
    return true
  }

  /**
   * Recomputes the label anchor (centroid XY, max Z) from world corners.
   * Display-only derivation — never feeds back into geometry (PHILOSOPHY #24).
   * @param {import('three').Vector3[]} corners
   */
  _updateLabelAnchor(corners) {
    if (!corners?.length) { this._hasLabelAnchor = false; return }
    let sx = 0, sy = 0, mz = -Infinity
    for (const c of corners) {
      sx += c.x; sy += c.y
      if (c.z > mz) mz = c.z
    }
    this._labelAnchor.set(sx / corners.length, sy / corners.length, mz)
    this._hasLabelAnchor = true
  }

  /**
   * Async geometry rebuild — uses the Wasm worker via GeometryEngine (ADR-027).
   * Dispatches computation to the Web Worker so the main thread stays free during
   * batch scene loads.  Falls back to the synchronous JS path automatically when
   * the worker is unavailable.
   *
   * Use this for scene load / JSON import (batch).
   * Use updateGeometry() for real-time interactive operations.
   *
   * @param {import('three').Vector3[]} corners  8-element array
   * @returns {Promise<void>}
   */
  async rebuildGeometry(corners) {
    // The shell is five boxes the worker does not know; draw it on the sync path.
    if (this._shell) { this.updateGeometry(corners); return }
    this._lastCorners = corners
    this._drawnCorners = null   // the worker path draws; the sync path's memo no longer describes the mesh
    const { positions, normals, indices } = await geometryEngine.computeCuboid(corners)
    const newGeo = new THREE.BufferGeometry()
    newGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    newGeo.setAttribute('normal',   new THREE.BufferAttribute(normals, 3))
    newGeo.setIndex(new THREE.BufferAttribute(indices, 1))
    this.cuboid.geometry.dispose()
    this.cuboid.geometry = newGeo
    this.wireframe.geometry.dispose()
    this.wireframe.geometry = new THREE.EdgesGeometry(newGeo, 1)
    this.boxHelper.geometry.dispose()
    this.boxHelper.geometry = new THREE.EdgesGeometry(newGeo, 1)
    this._syncPickable()
    this._updateLabelAnchor(corners)
  }

  /**
   * Async geometry rebuild for a Profile extrusion — uses Wasm `build_extruded_profile`
   * via GeometryEngine.  Falls back to the synchronous cuboid path automatically.
   *
   * Use this after Profile→Solid conversion (SceneService.extrudeProfile) so the
   * geometry is computed off the main thread.
   *
   * @param {Array<{x: number, y: number}>|Float32Array} vertices2d  n ≥ 3 profile vertices (XY)
   * @param {number} height  signed extrusion height in world Z units
   * @returns {Promise<void>}
   */
  async rebuildExtrudedProfile(vertices2d, height) {
    // Label anchor from the profile footprint: centroid XY, top of the extrusion.
    // Accepts both input shapes ({x,y}[] or flat Float32Array).
    if (vertices2d?.length) {
      let sx = 0, sy = 0, n = 0
      if (typeof vertices2d[0] === 'number') {
        const flat = /** @type {Float32Array} */ (vertices2d)
        for (let i = 0; i + 1 < flat.length; i += 2) { sx += flat[i]; sy += flat[i + 1]; n++ }
      } else {
        const pts = /** @type {Array<{x: number, y: number}>} */ (vertices2d)
        for (const v of pts) { sx += v.x; sy += v.y; n++ }
      }
      if (n > 0) {
        this._labelAnchor.set(sx / n, sy / n, Math.max(0, height))
        this._hasLabelAnchor = true
      }
    }
    this._drawnCorners = null
    const { positions, normals, indices } = await geometryEngine.computeExtrudedProfile(vertices2d, height)
    const newGeo = new THREE.BufferGeometry()
    newGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    newGeo.setAttribute('normal',   new THREE.BufferAttribute(normals, 3))
    newGeo.setIndex(new THREE.BufferAttribute(indices, 1))
    this.cuboid.geometry.dispose()
    this.cuboid.geometry = newGeo
    this.wireframe.geometry.dispose()
    this.wireframe.geometry = new THREE.EdgesGeometry(newGeo, 1)
    this.boxHelper.geometry.dispose()
    this.boxHelper.geometry = new THREE.EdgesGeometry(newGeo, 1)
    this._syncPickable()
  }

  /** Updates the visual appearance for object-selected state */
  setObjectSelected(sel) {
    this._selected = sel     // a TARGET — tick(t) lands the outline (ADR-166 M4d2)
    this._syncLabel()
  }

  // ── Entity identity: floating label + IFC base tint (ADR-070) ────────────

  /**
   * Updates the label name (creation / rename). The label itself only shows
   * while selected or hovered — see _syncLabel().
   * @param {string} name
   */
  setLabelText(name) {
    this._name = name
    this._syncLabel()
  }

  /**
   * Sole writer of the cuboid BASE colour after construction (ADR-070 決定2-A,
   * PHILOSOPHY #4): an assigned IFC class tints the body colour so the
   * classification is visible in 3D. Deliberately NOT emissive — emissive
   * stays _syncEmissive's exclusive channel (violation/selection/hover), and
   * the tint composes UNDER those cues.
   * @param {import('../domain/IFCClassRegistry.js').IFCClassEntry|null} entry
   */
  setIfcTint(entry) {
    this._ifcEntry = entry ?? null
    if (this._ifcEntry) {
      this.cuboidMat.color.setHex(BODY_COLOR).lerp(new THREE.Color(this._ifcEntry.color), 0.65)
    } else {
      this.cuboidMat.color.setHex(BODY_COLOR)
    }
    this._syncLabel()
  }

  /**
   * Sole writer of the label content and desired visibility (PHILOSOPHY #4).
   * Staged disclosure: label appears while selected or hovered; the IFC class
   * label rides as a badge and colours the accent bar.
   */
  _syncLabel() {
    if (!this._label) return
    const badge = this._ifcEntry ? ` · ${this._ifcEntry.label}` : ''
    this._label.setText(`${this._name}${badge}`)
    this._label.setAccent(this._ifcEntry ? this._ifcEntry.color : COLOR.accent)
    // Selected reads the same on every kind's label: the map annotations and
    // CoordinateFrames highlight theirs on selection, so a body's label does
    // too — without it a selected label and a hovered one looked identical.
    this._label.setHighlighted(this._selected)
    this._label.setWanted(Boolean(this._name) && this.cuboid.visible && (this._selected || this._hovered))
  }

  /**
   * Projects the label anchor to screen space and repositions the HTML label.
   * Call once per animation frame with `SceneView.activeCamera`.
   * @param {THREE.Camera} camera
   */
  updateLabelPosition(camera) {
    if (!this._label || !this._hasLabelAnchor) return
    this._label.updatePosition(camera, this._labelAnchor)
  }

  /**
   * Sets the approach warmth tint on wireframe edges (0 = normal, 1 = full amber).
   * Sole writer of wireframe color/opacity during grab approach (PHILOSOPHY #4).
   * @param {number} t  0..1
   */
  setApproachWarmth(t) {
    const mat = this.wireframe.material
    if (t <= 0) {
      mat.color.copy(APPROACH_REST)
      mat.opacity = 0.4
    } else {
      // Distance drives this, not time — so no clock and no follow: easing it
      // in time would make the edges lag the hand. ease-in: quiet far away,
      // committed near the threshold where SnapFlash takes over.
      mat.color.lerpColors(APPROACH_REST, APPROACH_HOT, t * t)
      mat.opacity = 0.4 + t * 0.5
    }
  }

  /** Sets or clears the spatial-constraint violation tint (red emissive). */
  setConstraintViolated(violated) {
    this._constraintViolated = violated
  }

  /**
   * Sets or clears the pointer-hover affordance (Tier A, ADR-068): a faint warm
   * emissive that says "you can act here". Composed by `_syncEmissive` below
   * selection and violation, so a selected or violating body never loses its
   * stronger cue to a hover. Desktop-only in practice — AppController gates the
   * caller to fine pointers (touch has no hover, PHILOSOPHY #13).
   * @param {boolean} hovered
   */
  setHovered(hovered) {
    if (this._hovered === hovered) return
    this._hovered = hovered
    this._syncLabel()
  }

  /**
   * Per-frame motion (ADR-166 M4a) — called once per frame by AppController's
   * loop. Advances the state cues toward their targets and writes the result.
   * @param {number} t loop clock (seconds)
   */
  tick(t) {
    this._syncEmissive(t)
  }

  /**
   * Sole writer of cuboidMat.emissive — composes violation > selection > hover
   * (highest-priority cue wins at full level; PHILOSOPHY #4 one owner). Each cue
   * follows its target on its own profile (`CueFollowMath`): hover arrives on
   * `land` in `HOVER_LAND`, selection lands with the annotations'
   * `SELECT_LAND`, a violation arrives at once (Tier F) and leaves an
   * afterglow; every cue lets go on `fade`. Reduced motion: at once. The
   * selection level it computes is handed to the outline (ADR-166 M4d2).
   * @param {number} t loop clock (seconds)
   */
  _syncEmissive(t) {
    const r = this._reduced
    const c = this._cues
    c.hover     = retargetCue(t, c.hover,     this._hovered,            HOVER_CUE,     r)
    c.select    = retargetCue(t, c.select,    this._selected,           SELECTION_CUE, r)
    c.violation = retargetCue(t, c.violation, this._constraintViolated, VIOLATION_CUE, r)
    const layers = this._emissiveLayers   // rising priority; reused — no per-frame allocation
    layers[0][1] = cueLevel(t, c.hover,     HOVER_CUE,     r)
    layers[1][1] = cueLevel(t, c.select,    SELECTION_CUE, r)
    layers[2][1] = cueLevel(t, c.violation, VIOLATION_CUE, r)
    const out = blendLayers(this._emissiveRgb, RGB_DARK, layers)
    this.cuboidMat.emissive.setRGB(out[0], out[1], out[2])
    this._selectLevel = layers[1][1]
    this._writeOutline(this._selectLevel)
  }

  /**
   * Sole writer of the selection outline's pixels (ADR-166 M4d2, 原則 #4). The
   * outline reads the SAME selection level as the emissive — one fact, one
   * source — so it lands on `SELECTION_CUE` and lets go on `fade`. A hidden
   * body shows no outline whatever the level.
   * @param {number} level selection cue level ∈ [0,1]
   */
  _writeOutline(level) {
    this.boxHelper.material.opacity = level
    this.boxHelper.visible = level > 0 && this.cuboid.visible
  }

  /** No-op: boxHelper geometry is kept in sync by updateGeometry() */
  updateBoxHelper() {}

  /**
   * Updates the extrusion display lines (I-type dimension line).
   * Shape:  tick ─── span ─── tick  (like ├────────┤)
   * @param {THREE.Vector3[]} savedFaceCorners - 4 face vertices at drag start
   * @param {THREE.Vector3[]} currentFaceCorners - 4 face vertices at current position
   * @returns {{ spanMid: THREE.Vector3, armDir: THREE.Vector3 }}
   */
  setExtrusionDisplay(savedFaceCorners, currentFaceCorners) {
    const ARM_LEN  = 0.5
    const TICK_HALF = 0.18

    // Extrusion direction (saved → current)
    const extDir = new THREE.Vector3().subVectors(currentFaceCorners[0], savedFaceCorners[0]).normalize()

    // Pick the world axis most perpendicular to extDir (prefer horizontal: X, then Y, then Z)
    const AXES = [
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, 1),
    ]
    let armDir = AXES[0]
    let minDot = Infinity
    for (const axis of AXES) {
      const d = Math.abs(extDir.dot(axis))
      if (d < minDot) { minDot = d; armDir = axis }
    }

    // Span endpoints: offset from edge midpoints by ARM_LEN along armDir
    const edgeMidS = new THREE.Vector3().addVectors(savedFaceCorners[0], savedFaceCorners[1]).multiplyScalar(0.5)
    const edgeMidC = new THREE.Vector3().addVectors(currentFaceCorners[0], currentFaceCorners[1]).multiplyScalar(0.5)
    const tipS = edgeMidS.clone().addScaledVector(armDir, ARM_LEN)
    const tipC = edgeMidC.clone().addScaledVector(armDir, ARM_LEN)

    // I-type: tick at tipS + span tipS→tipC + tick at tipC
    // 3 segments × 2 points × 3 floats = 18 floats
    const tickS0 = tipS.clone().addScaledVector(armDir, -TICK_HALF)
    const tickS1 = tipS.clone().addScaledVector(armDir,  TICK_HALF)
    const tickC0 = tipC.clone().addScaledVector(armDir, -TICK_HALF)
    const tickC1 = tipC.clone().addScaledVector(armDir,  TICK_HALF)

    const positions = new Float32Array(18)
    positions[0]  = tickS0.x; positions[1]  = tickS0.y; positions[2]  = tickS0.z
    positions[3]  = tickS1.x; positions[4]  = tickS1.y; positions[5]  = tickS1.z
    positions[6]  = tipS.x;   positions[7]  = tipS.y;   positions[8]  = tipS.z
    positions[9]  = tipC.x;   positions[10] = tipC.y;   positions[11] = tipC.z
    positions[12] = tickC0.x; positions[13] = tickC0.y; positions[14] = tickC0.z
    positions[15] = tickC1.x; positions[16] = tickC1.y; positions[17] = tickC1.z

    this._extrusionLinesGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    this._extrusionLinesGeo.attributes.position.needsUpdate = true
    this._extrusionLines.visible = true

    return { spanMid: tipS.clone().add(tipC).multiplyScalar(0.5), armDir }
  }

  /** Hides the extrusion display lines */
  clearExtrusionDisplay() {
    this._extrusionLines.visible = false
  }

  /**
   * Creates a canvas texture for a hollow shape (circle/triangle/square/diamond).
   * The shape is drawn as a white outline on a transparent background.
   * @param {'circle'|'triangle'|'square'|'diamond'} shape
   * @returns {THREE.CanvasTexture}
   */
  static _makeShapeTexture(shape) {
    const S = 32, h = S / 2, m = 4
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = S
    const ctx = canvas.getContext('2d')
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 3
    if (shape === 'circle') {
      ctx.beginPath()
      ctx.arc(h, h, h - m, 0, Math.PI * 2)
      ctx.stroke()
    } else if (shape === 'triangle') {
      ctx.beginPath()
      ctx.moveTo(h, m)
      ctx.lineTo(S - m, S - m)
      ctx.lineTo(m, S - m)
      ctx.closePath()
      ctx.stroke()
    } else if (shape === 'diamond') {
      ctx.beginPath()
      ctx.moveTo(h, m)
      ctx.lineTo(S - m, h)
      ctx.lineTo(h, S - m)
      ctx.lineTo(m, h)
      ctx.closePath()
      ctx.stroke()
    } else {
      ctx.strokeRect(m, m, S - m * 2, S - m * 2)
    }
    return new THREE.CanvasTexture(canvas)
  }

  /**
   * Shows pivot candidate shapes split by type (○ vertex, △ edge, □ face).
   * @param {{ label: string, position: THREE.Vector3, type: string }[]} candidates
   */
  showPivotCandidates(candidates) {
    const byType = { vertex: [], edge: [], face: [] }
    for (const c of candidates) byType[c.type]?.push(c.position)

    const _upload = (geo, pts, points) => {
      if (!pts.length) { points.visible = false; return }
      const arr = new Float32Array(pts.length * 3)
      pts.forEach((p, i) => { arr[i*3] = p.x; arr[i*3+1] = p.y; arr[i*3+2] = p.z })
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3))
      geo.attributes.position.needsUpdate = true
      points.visible = true
    }
    _upload(this._pivotVertGeo, byType.vertex, this._pivotVertPoints)
    _upload(this._pivotEdgeGeo, byType.edge,   this._pivotEdgePoints)
    _upload(this._pivotFaceGeo, byType.face,   this._pivotFacePoints)
    this._hovPivotVertPoints.visible = false
    this._hovPivotEdgePoints.visible = false
    this._hovPivotFacePoints.visible = false
  }

  /**
   * Highlights the hovered pivot candidate with the correct shape; pass null to clear.
   * @param {{ position: THREE.Vector3, type: string }|null} cand
   */
  setHoveredPivot(cand) {
    this._hovPivotVertPoints.visible = false
    this._hovPivotEdgePoints.visible = false
    this._hovPivotFacePoints.visible = false
    if (!cand) return
    const geoMap = { vertex: this._hovPivotVertGeo, edge: this._hovPivotEdgeGeo, face: this._hovPivotFaceGeo }
    const ptMap  = { vertex: this._hovPivotVertPoints, edge: this._hovPivotEdgePoints, face: this._hovPivotFacePoints }
    const geo = geoMap[cand.type]; const points = ptMap[cand.type]
    if (!geo) return
    const pos = new Float32Array([cand.position.x, cand.position.y, cand.position.z])
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.attributes.position.needsUpdate = true
    points.visible = true
  }

  /** Hides all pivot candidate display */
  clearPivotDisplay() {
    this._pivotVertPoints.visible = false
    this._pivotEdgePoints.visible = false
    this._pivotFacePoints.visible = false
    this._hovPivotVertPoints.visible = false
    this._hovPivotEdgePoints.visible = false
    this._hovPivotFacePoints.visible = false
  }

  // ── Modern snap display ──────────────────────────────────────────────────

  /** Color per snap target type */
  static _SNAP_COLOR = {
    vertex: new THREE.Color(SUBELEMENT_COLORS.vertex),
    edge:   new THREE.Color(SUBELEMENT_COLORS.edge),
    face:   new THREE.Color(SUBELEMENT_COLORS.face),
    world:  new THREE.Color(SUBELEMENT_COLORS.world),
  }

  /**
   * Shows all snap candidates as hollow shapes: ○ vertex, △ edge, □ face.
   * @param {{ position: THREE.Vector3, type: string }[]} targets
   */
  showSnapCandidates(targets) {
    const byType = { vertex: [], edge: [], face: [], world: [] }
    for (const t of targets) byType[t.type]?.push(t.position)

    const _upload = (type, geo, points) => {
      const pts = byType[type]
      if (!pts.length) { points.visible = false; return }
      const c = MeshView._SNAP_COLOR[type]
      const arr = new Float32Array(pts.length * 3)
      const col = new Float32Array(pts.length * 3)
      pts.forEach((p, i) => {
        arr[i*3] = p.x; arr[i*3+1] = p.y; arr[i*3+2] = p.z
        col[i*3] = c.r; col[i*3+1] = c.g; col[i*3+2] = c.b
      })
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3))
      geo.setAttribute('color',    new THREE.BufferAttribute(col, 3))
      geo.attributes.position.needsUpdate = true
      points.visible = true
    }
    _upload('vertex', this._snapVertCandGeo,   this._snapVertCandidates)
    _upload('edge',   this._snapEdgeCandGeo,   this._snapEdgeCandidates)
    _upload('face',   this._snapFaceCandGeo,   this._snapFaceCandidates)
    _upload('world',  this._snapWorldCandGeo,  this._snapWorldCandidates)
  }

  /**
   * Shows a hover highlight for the nearest-but-not-yet-locked snap candidate.
   * Visually between candidates (12 px, 0.65 opacity) and locked (20 px, 1.0):
   * 17 px at 0.85 opacity, same shape and colour as the locked indicator.
   * Call when cursor is within preview range but outside snap-lock range.
   * @param {THREE.Vector3} position
   * @param {string}        type  'vertex'|'edge'|'face'|'world'
   */
  showSnapNearest(position, type) {
    this._snapNearVert.visible  = false
    this._snapNearEdge.visible  = false
    this._snapNearFace.visible  = false
    this._snapNearWorld.visible = false
    const nearMap = {
      vertex: [this._snapNearVertGeo,  this._snapNearVert],
      edge:   [this._snapNearEdgeGeo,  this._snapNearEdge],
      face:   [this._snapNearFaceGeo,  this._snapNearFace],
      world:  [this._snapNearWorldGeo, this._snapNearWorld],
    }
    const [geo, points] = nearMap[type] ?? nearMap.vertex
    const arr = new Float32Array([position.x, position.y, position.z])
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3))
    geo.attributes.position.needsUpdate = true
    points.visible = true
  }

  /** Hides the nearest-candidate hover indicator. */
  clearSnapNearest() {
    this._snapNearVert.visible  = false
    this._snapNearEdge.visible  = false
    this._snapNearFace.visible  = false
    this._snapNearWorld.visible = false
  }

  /**
   * Shows the locked snap indicator (hollow shape + guide line from pivot).
   * @param {THREE.Vector3} position - snap target position
   * @param {string}        type     - 'vertex'|'edge'|'face'
   * @param {THREE.Vector3} pivot    - grab pivot (guide line start)
   */
  showSnapLocked(position, type, pivot) {
    this._snapLockedVert.visible  = false
    this._snapLockedEdge.visible  = false
    this._snapLockedFace.visible  = false
    this._snapLockedWorld.visible = false
    const lockedMap = { vertex: [this._snapLockedVertGeo,  this._snapLockedVert],
                        edge:   [this._snapLockedEdgeGeo,  this._snapLockedEdge],
                        face:   [this._snapLockedFaceGeo,  this._snapLockedFace],
                        world:  [this._snapLockedWorldGeo, this._snapLockedWorld] }
    const entry = lockedMap[type] ?? lockedMap.vertex
    const [geo, points] = entry
    const posArr = new Float32Array([position.x, position.y, position.z])
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3))
    geo.attributes.position.needsUpdate = true
    points.visible = true

    const linePos = new Float32Array([
      pivot.x,    pivot.y,    pivot.z,
      position.x, position.y, position.z,
    ])
    this._snapLineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3))
    this._snapLineGeo.attributes.position.needsUpdate = true
    this._snapLine.visible = true
  }

  /** Hides the locked snap shape and guide line only. */
  clearSnapLocked() {
    this._snapLockedVert.visible  = false
    this._snapLockedEdge.visible  = false
    this._snapLockedFace.visible  = false
    this._snapLockedWorld.visible = false
    this._snapLine.visible        = false
  }

  /** Hides all snap candidate, nearest-hover, and locked-target visuals. */
  clearSnapDisplay() {
    this._snapVertCandidates.visible  = false
    this._snapEdgeCandidates.visible  = false
    this._snapFaceCandidates.visible  = false
    this._snapWorldCandidates.visible = false
    this._snapNearVert.visible        = false
    this._snapNearEdge.visible        = false
    this._snapNearFace.visible        = false
    this._snapNearWorld.visible       = false
    this._snapLockedVert.visible      = false
    this._snapLockedEdge.visible      = false
    this._snapLockedFace.visible      = false
    this._snapLockedWorld.visible     = false
    this._snapLine.visible            = false
  }

  /**
   * Toggles mesh visibility.
   * @param {boolean} visible
   */
  setVisible(visible) {
    this.cuboid.visible    = visible
    this.wireframe.visible = visible
    this._writeOutline(this._selectLevel)   // a hidden body hides its outline at once
    this._syncPickable()
    if (!visible) {
      // Direct mutation is safe here: hiding the whole object overrides any
      // sub-element state. The visual-state owners (setObjectSelected,
      // setFaceHighlight) remain authoritative for show paths.
      this.hlMesh.visible    = false
    }
    this._syncLabel()
  }

  /**
   * Shows a sketch rectangle preview on the XY ground plane.
   * @param {THREE.Vector3} p1 - first corner (XY)
   * @param {THREE.Vector3} p2 - opposite corner (XY)
   * @param {number} [z=0.001] - Z offset above ground to avoid z-fighting
   */
  showSketchRect(p1, p2, z = 0.001) {
    const minX = Math.min(p1.x, p2.x), maxX = Math.max(p1.x, p2.x)
    const minY = Math.min(p1.y, p2.y), maxY = Math.max(p1.y, p2.y)
    const positions = new Float32Array([
      minX, minY, z,
      maxX, minY, z,
      maxX, maxY, z,
      minX, maxY, z,
    ])
    this._sketchRectGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    this._sketchRectGeo.attributes.position.needsUpdate = true
    this._sketchRectLines.visible = true
    this._sketchFillGeo.setAttribute('position', new THREE.BufferAttribute(positions.slice(), 3))
    this._sketchFillGeo.setIndex([0, 1, 2, 0, 2, 3])
    this._sketchFillGeo.attributes.position.needsUpdate = true
    this._sketchFill.visible = true
  }

  /** Hides the sketch rect preview */
  clearSketchRect() {
    this._sketchRectLines.visible = false
    this._sketchFill.visible = false
  }

  /**
   * Removes all Three.js objects from the scene and disposes geometries.
   * @param {THREE.Scene} scene
   */
  dispose(scene) {
    this._unsubReduced?.()
    this._unsubReduced = null
    if (this._label) {
      this._label.dispose()
      this._label = null
    }
    scene.remove(this.cuboid)
    scene.remove(this.wireframe)
    scene.remove(this.boxHelper)
    scene.remove(this.hlMesh)
    scene.remove(this._extrusionLines)
    // Pivot candidate shapes (per-type)
    scene.remove(this._pivotVertPoints)
    scene.remove(this._pivotEdgePoints)
    scene.remove(this._pivotFacePoints)
    // Hovered pivot highlights (per-type)
    scene.remove(this._hovPivotVertPoints)
    scene.remove(this._hovPivotEdgePoints)
    scene.remove(this._hovPivotFacePoints)
    // Snap candidate indicators
    scene.remove(this._snapVertCandidates)
    scene.remove(this._snapEdgeCandidates)
    scene.remove(this._snapFaceCandidates)
    scene.remove(this._snapWorldCandidates)
    // Locked snap targets
    scene.remove(this._snapLockedVert)
    scene.remove(this._snapLockedEdge)
    scene.remove(this._snapLockedFace)
    scene.remove(this._snapLockedWorld)
    scene.remove(this._snapLine)
    scene.remove(this._sketchRectLines)
    scene.remove(this._sketchFill)
    scene.remove(this._hoverVertPoints)
    scene.remove(this._selVertPoints)
    scene.remove(this._hoverEdgeLines)
    scene.remove(this._selEdgeLines)
    scene.remove(this._selFaceMesh)
    for (const mark of [this._pickTint, this._pickEdges, this._pickDots]) {
      scene.remove(mark)
      mark.material.dispose()
    }
    this._pickDotsGeo.dispose()
    this.cuboid.geometry.dispose()
    this.wireframe.geometry.dispose()
    this.boxHelper.geometry.dispose()
    this._hlGeo.dispose()
    this._extrusionLinesGeo.dispose()
    this._pivotVertGeo.dispose()
    this._pivotEdgeGeo.dispose()
    this._pivotFaceGeo.dispose()
    this._hovPivotVertGeo.dispose()
    this._hovPivotEdgeGeo.dispose()
    this._hovPivotFaceGeo.dispose()
    this._snapVertCandGeo.dispose()
    this._snapEdgeCandGeo.dispose()
    this._snapFaceCandGeo.dispose()
    this._snapWorldCandGeo.dispose()
    this._snapLockedVertGeo.dispose()
    this._snapLockedEdgeGeo.dispose()
    this._snapLockedFaceGeo.dispose()
    this._snapLockedWorldGeo.dispose()
    this._snapLineGeo.dispose()
    this._sketchRectGeo.dispose()
    this._sketchFillGeo.dispose()
    this._hoverVertGeo.dispose()
    this._selVertGeo.dispose()
    this._hoverEdgeGeo.dispose()
    this._selEdgeGeo.dispose()
    this._selFaceHlGeo.dispose()
  }

  // ── Sub-element hover / selection visuals (Phase 6) ──────────────────────

  /**
   * Shows a hover indicator on a single vertex.
   * @param {import('../graph/Vertex.js').Vertex} vertex
   */
  showVertexHover(vertex) {
    const pos = new Float32Array([vertex.position.x, vertex.position.y, vertex.position.z])
    this._hoverVertGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    this._hoverVertGeo.attributes.position.needsUpdate = true
    this._hoverVertPoints.visible = true
  }

  /** Hides the vertex hover indicator. */
  clearVertexHover() {
    this._hoverVertPoints.visible = false
  }

  /**
   * Shows a hover indicator on a single edge.
   * @param {import('../graph/Edge.js').Edge} edge
   */
  showEdgeHover(edge) {
    const pos = new Float32Array([
      edge.v0.position.x, edge.v0.position.y, edge.v0.position.z,
      edge.v1.position.x, edge.v1.position.y, edge.v1.position.z,
    ])
    this._hoverEdgeGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    this._hoverEdgeGeo.attributes.position.needsUpdate = true
    this._hoverEdgeLines.visible = true
  }

  /** Hides the edge hover indicator. */
  clearEdgeHover() {
    this._hoverEdgeLines.visible = false
  }

  /**
   * Renders all selected sub-elements (vertices, edges, faces).
   * Duck-typing is used to distinguish element types without domain imports.
   * @param {Set} selection  SceneModel.editSelection
   * @param {import('three').Vector3[]} corners  current corner array of active object
   */
  updateEditSelection(selection, corners) {
    const verts = [], edges = [], faceIndices = []
    for (const el of selection) {
      if ('v0' in el)                              edges.push(el)
      else if (Array.isArray(el.vertices))         faceIndices.push(el.index)
      else                                         verts.push(el)
    }

    // Selected vertices
    if (verts.length) {
      const pos = new Float32Array(verts.length * 3)
      verts.forEach((v, i) => {
        pos[i * 3] = v.position.x; pos[i * 3 + 1] = v.position.y; pos[i * 3 + 2] = v.position.z
      })
      this._selVertGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      this._selVertGeo.attributes.position.needsUpdate = true
      this._selVertPoints.visible = true
    } else {
      this._selVertPoints.visible = false
    }

    // Selected edges
    if (edges.length) {
      const pos = new Float32Array(edges.length * 6)
      edges.forEach((e, i) => {
        pos[i * 6]     = e.v0.position.x; pos[i * 6 + 1] = e.v0.position.y; pos[i * 6 + 2] = e.v0.position.z
        pos[i * 6 + 3] = e.v1.position.x; pos[i * 6 + 4] = e.v1.position.y; pos[i * 6 + 5] = e.v1.position.z
      })
      this._selEdgeGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      this._selEdgeGeo.attributes.position.needsUpdate = true
      this._selEdgeLines.visible = true
    } else {
      this._selEdgeLines.visible = false
    }

    // Selected faces
    if (faceIndices.length && corners) {
      const vPos = new Float32Array(faceIndices.length * 12) // 4 verts * 3 coords
      const idx  = []
      faceIndices.forEach((fi, i) => {
        const facePos = buildFaceHighlightPositions(corners, fi)
        vPos.set(facePos, i * 12)
        const b = i * 4
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
      })
      this._selFaceHlGeo.setAttribute('position', new THREE.BufferAttribute(vPos, 3))
      this._selFaceHlGeo.setIndex(idx)
      this._selFaceHlGeo.attributes.position.needsUpdate = true
      this._selFaceMesh.visible = true
    } else {
      this._selFaceMesh.visible = false
    }
  }

  /** Hides all selection highlight visuals. */
  clearEditSelection() {
    this._selVertPoints.visible  = false
    this._selEdgeLines.visible   = false
    this._selFaceMesh.visible    = false
  }

  /**
   * Updates the face highlight overlay.
   * @param {number|null} fi - face index; null clears the highlight
   * @param {THREE.Vector3[]} corners - current corner array
   */
  setFaceHighlight(fi, corners) {
    this.hlMesh.visible = (fi !== null)
    if (fi === null) {
      this._hlGeo.setIndex([])
      this._hlGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3))
      return
    }
    const pos = buildFaceHighlightPositions(corners, fi)
    this._hlGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    this._hlGeo.setIndex([0, 1, 2,  0, 2, 3])
    this._hlGeo.attributes.position.needsUpdate = true
    this._hlGeo.computeBoundingSphere()
  }
}
