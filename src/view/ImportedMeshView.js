// @ts-nocheck — pre-existing Three.js object-access patterns; not yet fully annotated.
/**
 * ImportedMeshView — view for arbitrary triangle meshes: a shape read from a
 * STEP file on the device (ADR-217) or received from the Geometry Service (ADR-017).
 *
 * Unlike MeshView (Cuboid), this view:
 *  - Accepts raw positions/normals/indices (no local geometry computation).
 *  - Has no edit mesh, no face highlight, no pivot / snap indicators.
 *  - Exposes the same minimal interface used by AppController and SceneService
 *    (setVisible, setObjectSelected, dispose, no-op edit stubs).
 *
 * The mesh property is named `cuboid` to stay API-compatible with the raycasting
 * in AppController._hitAnyObject() / _hitActiveCuboid().
 */
import * as THREE from 'three'
import { EntityLabel } from './EntityLabel.js'
import { prefersReducedMotion, onReducedMotionChange } from '../theme/motion.js'
import { CUE_REST, HOVER_CUE, SELECTION_CUE, cueLevel, retargetCue, blendLayers } from './CueFollowMath.js'
import { chunkBoxes, raycastInChunks } from './ChunkedRaycast.js'
import { RGB_DARK, RGB_HOVERED, RGB_SELECTED } from './bodyLight.js'

/** Default imported-mesh body colour — the base setIfcTint restores. */
const BODY_COLOR = 0x888888

export class ImportedMeshView {
  /**
   * @param {THREE.Scene} scene  Three.js scene to add objects to
   * @param {THREE.Camera|null}        [camera]    Required for the floating name label (ADR-070).
   * @param {THREE.WebGLRenderer|null} [renderer]  Required for the floating name label.
   * @param {HTMLElement|null}         [container] DOM parent for the label element.
   */
  constructor(scene, camera = null, renderer = null, container = null) {
    this._geo = new THREE.BufferGeometry()
    this._mat = new THREE.MeshStandardMaterial({
      color: BODY_COLOR,
      roughness: 0.5,
      metalness: 0.1,
      side: THREE.DoubleSide,
    })

    /** Named `cuboid` for API compatibility with AppController raycasting. */
    this.cuboid = new THREE.Mesh(this._geo, this._mat)
    /** @type {import('three').Box3[]|null}  made when a ray first asks, for the triangles held now (#624) */
    this._chunks = null
    this.cuboid.raycast = (raycaster, found) => {
      if (this._geo.attributes.position) raycastInChunks(this.cuboid, this._chunks ??= chunkBoxes(this._geo), raycaster, found)
    }
    scene.add(this.cuboid)

    // ── Floating name/class label (ADR-070; shared EntityLabel helper) ────
    /** @type {EntityLabel|null} */
    this._label = (camera && renderer && container)
      ? new EntityLabel(renderer, container)
      : null
    this._name     = ''
    this._ifcEntry = null
    this._selected = false
    this._hovered  = false

    // Selected and hovered are targets; tick(t) lands the light, as on a box (ADR-166 M4a).
    this._cues           = { hover: CUE_REST, select: CUE_REST }
    this._emissiveRgb    = [0, 0, 0]
    this._emissiveLayers = [[RGB_HOVERED, 0], [RGB_SELECTED, 0]]
    this._reduced        = prefersReducedMotion()
    this._unsubReduced   = onReducedMotionChange(r => { this._reduced = r })

    /**
     * Centre of the geometry's bounding box in local geometry space (i.e. with
     * cuboid.position = 0,0,0).  Set once the first geometry is loaded.
     * Used by updateGeometry() to convert corner positions → a position offset.
     * @type {THREE.Vector3 | null}
     */
    this._originalCenter = null
  }

  // ── Geometry update ─────────────────────────────────────────────────────────

  /**
   * Replaces the mesh geometry with data received from the Geometry Service.
   * @param {number[]} positions  flat [x,y,z, ...] array
   * @param {number[]} normals    flat [nx,ny,nz, ...] array (may be empty)
   * @param {number[]} indices    flat triangle index array (may be empty)
   */
  updateGeometryBuffers(positions, normals, indices) {
    if (positions.length % 3 !== 0) {
      console.warn('[ImportedMeshView] positions.length is not a multiple of 3 — skipping update')
      return
    }
    this._geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3),
    )
    if (normals && normals.length) {
      this._geo.setAttribute(
        'normal',
        new THREE.Float32BufferAttribute(normals, 3),
      )
    } else {
      this._geo.deleteAttribute('normal')
      this._geo.computeVertexNormals()
    }
    if (indices && indices.length) {
      // setIndex() only auto-wraps plain Arrays; TypedArrays (e.g. Uint32Array from
      // base64ToU32) must be wrapped manually, otherwise geometry.index.array is
      // undefined and the WebGL renderer throws on the next render tick.
      this._geo.setIndex(
        Array.isArray(indices)
          ? indices
          : new THREE.BufferAttribute(indices instanceof Uint32Array ? indices : new Uint32Array(indices), 1),
      )
    } else {
      this._geo.setIndex(null)
    }
    this._chunks = null
    this._geo.computeBoundingBox()
    this._geo.computeBoundingSphere()
    const s = this._geo.boundingSphere
    if (s) console.log(`[ImportedMeshView] bounding sphere: center=(${s.center.x.toFixed(2)}, ${s.center.y.toFixed(2)}, ${s.center.z.toFixed(2)}) r=${s.radius.toFixed(2)}`)
    // Capture original geometry centre for updateGeometry() position mapping.
    if (this._geo.boundingBox) {
      this._originalCenter = new THREE.Vector3()
      this._geo.boundingBox.getCenter(this._originalCenter)
    }
  }

  // ── Move support ─────────────────────────────────────────────────────────────

  /**
   * Returns the 8 bounding-box corners in world space (where
   * `cuboid` is placed and turned now).  Used by SceneService to initialise ImportedMesh
   * corners after geometry is first loaded.
   * @returns {THREE.Vector3[]}
   */
  getInitialCorners8() {
    const bb = this._geo.boundingBox
    if (!bb) return []
    const { min, max } = bb
    const corners = []
    for (let xi = 0; xi < 2; xi++) {
      for (let yi = 0; yi < 2; yi++) {
        for (let zi = 0; zi < 2; zi++) {
          corners.push(this._placed(xi ? max.x : min.x, yi ? max.y : min.y, zi ? max.z : min.z))
        }
      }
    }
    return corners
  }

  /**
   * Applies a new set of 8 synthetic corners to the mesh position.
   * The centroid of the 8 corners is where the centre of the geometry goes,
   * turned by `orientation` (left out = turned as it was).
   * @param {THREE.Vector3[]} corners
   * @param {THREE.Quaternion} [orientation]
   */
  updateGeometry(corners, orientation) {
    if (!corners || corners.length === 0 || !this._originalCenter) return
    const newCenter = corners.reduce(
      (acc, c) => acc.add(c), new THREE.Vector3(),
    ).divideScalar(corners.length)
    if (orientation) this.cuboid.quaternion.copy(orientation)
    this.cuboid.position.copy(newCenter).sub(this._originalCenter.clone().applyQuaternion(this.cuboid.quaternion))
  }

  /** Puts the geometry where a file says: turned by `rotation`, then shifted by `offset`. */
  place(offset, rotation) {
    if (rotation) this.cuboid.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w)
    if (offset) this.cuboid.position.set(offset.x, offset.y, offset.z)
  }

  /** A point of the geometry where it is now. */
  _placed(x, y, z) {
    return new THREE.Vector3(x, y, z).applyQuaternion(this.cuboid.quaternion).add(this.cuboid.position)
  }

  /** No-op: a selected body is lit, with no box around it (ADR-217). */
  updateBoxHelper() {}

  /**
   * Returns the raw geometry buffers and current position offset for serialization.
   * positions / normals are Float32Array; indices is Uint32Array (may be null).
   * A point p of the file is at rotation * p + offset. `rotation` is there only when the shape is turned.
   * @returns {{ positions: Float32Array, normals: Float32Array|null, indices: Uint32Array|null, offset: {x:number,y:number,z:number}, rotation?: {x:number,y:number,z:number,w:number} } | null}
   */
  getGeometryBuffers() {
    const posAttr = this._geo.attributes.position
    if (!posAttr) return null
    const nrmAttr  = this._geo.attributes.normal ?? null
    const idxAttr  = this._geo.index ?? null
    const pos      = this.cuboid.position
    const { x, y, z, w } = this.cuboid.quaternion
    return {
      positions: new Float32Array(posAttr.array),
      normals:   nrmAttr ? new Float32Array(nrmAttr.array) : null,
      indices:   idxAttr ? new Uint32Array(idxAttr.array)  : null,
      offset:    { x: pos.x, y: pos.y, z: pos.z },
      ...(x || y || z ? { rotation: { x, y, z, w } } : {}),
    }
  }

  // ── Visual state ────────────────────────────────────────────────────────────

  /** Shows or hides the mesh. */
  setVisible(visible) {
    this.cuboid.visible = visible
    this._syncLabel()
  }

  /** Selected: the body is lit in the accent colour, from tick(t). */
  setObjectSelected(sel) {
    this._selected = sel
    this._syncLabel()
  }

  /**
   * Per-frame motion. Sole writer of the body's emissive colour: selection over
   * hover, the same two lights and timings as a box (`MeshView._syncEmissive`).
   * @param {number} t loop clock (seconds)
   */
  tick(t) {
    const r = this._reduced, c = this._cues, layers = this._emissiveLayers
    c.hover  = retargetCue(t, c.hover,  this._hovered,  HOVER_CUE,     r)
    c.select = retargetCue(t, c.select, this._selected, SELECTION_CUE, r)
    layers[0][1] = cueLevel(t, c.hover,  HOVER_CUE,     r)
    layers[1][1] = cueLevel(t, c.select, SELECTION_CUE, r)
    const out = blendLayers(this._emissiveRgb, RGB_DARK, layers)
    this._mat.emissive.setRGB(out[0], out[1], out[2])
  }

  /** Pointer-hover affordance parity with MeshView. */
  setHovered(hovered) {
    if (this._hovered === hovered) return
    this._hovered = hovered
    this._syncLabel()
  }

  // ── Entity identity: floating label + IFC base tint (ADR-070) ────────────

  /**
   * Updates the label name (creation / rename).
   * @param {string} name
   */
  setLabelText(name) {
    this._name = name
    this._syncLabel()
  }

  /**
   * Sole writer of the mesh BASE colour after construction (ADR-070 決定2-A):
   * an assigned IFC class tints the body colour. Pass null to restore.
   * @param {import('../domain/IFCClassRegistry.js').IFCClassEntry|null} entry
   */
  setIfcTint(entry) {
    this._ifcEntry = entry ?? null
    if (this._ifcEntry) {
      this._mat.color.setHex(BODY_COLOR).lerp(new THREE.Color(this._ifcEntry.color), 0.65)
    } else {
      this._mat.color.setHex(BODY_COLOR)
    }
    this._syncLabel()
  }

  /** Sole writer of the label content and desired visibility (PHILOSOPHY #4). */
  _syncLabel() {
    if (!this._label) return
    const badge = this._ifcEntry ? ` · ${this._ifcEntry.label}` : ''
    this._label.setText(`${this._name}${badge}`)
    if (this._ifcEntry) this._label.setAccent(this._ifcEntry.color)
    // Selected reads the same on every kind's label: the map annotations and
    // CoordinateFrames highlight theirs on selection, so a body's label does
    // too — without it a selected label and a hovered one looked identical.
    this._label.setHighlighted(this._selected)
    this._label.setWanted(Boolean(this._name) && this.cuboid.visible && (this._selected || this._hovered))
  }

  /**
   * Projects the label anchor (top centre of the box it stands in) to screen
   * space. Call once per animation frame with `SceneView.activeCamera`.
   * @param {THREE.Camera} camera
   */
  updateLabelPosition(camera) {
    if (!this._label?.wanted) return
    const bb = this._geo.boundingBox
    if (!bb) return
    const box = new THREE.Box3().setFromPoints(this.getInitialCorners8())
    const anchor = box.getCenter(new THREE.Vector3()).setZ(box.max.z)
    this._label.updatePosition(camera, anchor)
  }

  // ── Snap targets ────────────────────────────────────────────────────────────

  /**
   * Returns snap targets for the imported mesh.
   * Vertices: actual geometry vertex positions (world space).
   * Edges / Faces: bounding-box midpoints and centers (of the box, turned with the shape).
   * @param {string} name  Object name used for target labels
   * @param {{ doVert: boolean, doEdge: boolean, doFace: boolean }} modes
   * @returns {{ label: string, position: THREE.Vector3, type: string }[]}
   */
  getSnapTargets(name, { doVert, doEdge, doFace }) {
    const bb = this._geo.boundingBox
    if (!bb) return []

    const { min: { x: mnx, y: mny, z: mnz }, max: { x: mxx, y: mxy, z: mxz } } = bb
    const cx = (mnx + mxx) / 2, cy = (mny + mxy) / 2, cz = (mnz + mxz) / 2
    const targets = []

    if (doVert) {
      // Actual mesh vertex positions (world space) from the geometry buffer.
      const posAttr = this._geo.attributes.position
      if (posAttr) {
        for (let i = 0, n = posAttr.count; i < n; i++) {
          targets.push({
            label:    `${name} Vertex`,
            position: this._placed(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)),
            type: 'vertex',
          })
        }
      }
    }

    if (doEdge) {
      // 12 bounding-box edge midpoints
      const edgeMids = [
        // Bottom face (z=min)
        this._placed(cx,  mny, mnz),
        this._placed(cx,  mxy, mnz),
        this._placed(mnx, cy,  mnz),
        this._placed(mxx, cy,  mnz),
        // Top face (z=max)
        this._placed(cx,  mny, mxz),
        this._placed(cx,  mxy, mxz),
        this._placed(mnx, cy,  mxz),
        this._placed(mxx, cy,  mxz),
        // Vertical edges
        this._placed(mnx, mny, cz),
        this._placed(mxx, mny, cz),
        this._placed(mnx, mxy, cz),
        this._placed(mxx, mxy, cz),
      ]
      for (const p of edgeMids) {
        targets.push({ label: `${name} Edge`, position: p, type: 'edge' })
      }
    }

    if (doFace) {
      // 6 bounding-box face centers
      const faceCenters = [
        this._placed(mnx, cy,  cz),
        this._placed(mxx, cy,  cz),
        this._placed(cx,  mny, cz),
        this._placed(cx,  mxy, cz),
        this._placed(cx,  cy,  mnz),
        this._placed(cx,  cy,  mxz),
      ]
      for (const p of faceCenters) {
        targets.push({ label: `${name} Face`, position: p, type: 'face' })
      }
    }

    return targets
  }

  // ── Edit-mode no-ops (keeps AppController.setMode() safe) ──────────────────

  setFaceHighlight()      {}
  clearExtrusionDisplay() {}
  clearSketchRect()       {}
  clearVertexHover()      {}
  clearEdgeHover()        {}
  clearEditSelection()    {}
  setPickable()           {}
  clearPivotDisplay()     {}
  showSnapCandidates()    {}
  showSnapNearest()       {}
  clearSnapNearest()      {}
  showSnapLocked()        {}
  clearSnapLocked()       {}
  clearSnapDisplay()      {}

  // ── Lifecycle ───────────────────────────────────────────────────────────────

  /**
   * Removes all Three.js objects from the scene and disposes GPU resources.
   * @param {THREE.Scene} scene
   */
  dispose(scene) {
    if (this._label) {
      this._label.dispose()
      this._label = null
    }
    this._unsubReduced()
    scene.remove(this.cuboid)
    this._geo.dispose()
    this._mat.dispose()
  }
}
