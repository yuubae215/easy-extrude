/** Made from schema/scene-1.6.schema.json by `pnpm gen:types` (ADR-245). Change the schema, not this file. */

export type Object =
  | Solid
  | Profile
  | MeasureLine
  | CoordinateFrame
  | ImportedMesh
  | AnnotatedLine
  | AnnotatedRegion
  | AnnotatedPoint;
/**
 * What a MeasureLine measures (ADR-213). The number is not stored: it is read from the measured things. A null end of a distance is a point in space that follows nothing.
 */
export type Measures =
  | {
      kind: "distance";
      from: ElementRef | null;
      to: ElementRef | null;
    }
  | {
      kind: "edgeLength";
      edge: EdgeRef;
    }
  | {
      kind: "faceGap";
      from: FaceRef;
      to: FaceRef;
    };
export type EdgeRef = ElementRef & {
  type?: "edge";
};
export type FaceRef = ElementRef & {
  type?: "face";
};
/**
 * Opaque geometry buffer (base64 of a typed array). Envelope-validated only — vertex/index sanity is the consumer's THREE.Mesh contract, never re-checked on the wire.
 */
export type Base64Buffer = string;

/**
 * Shape contract for the /api/scenes persistence payload (SceneSerializer v1.6, ADR-015/016/038; ADR-064 Phase 3). Designed on the Blender datablock principle: the GRAPH SKELETON (objects with typed refs, SpatialLink edges, transformGraph nodes/edges) is protected with additionalProperties:false; bulk GEOMETRY (ImportedMesh position/normal/index buffers) rides as an opaque base64 blob leaf whose envelope is validated but whose contents are not (semantic sanity is the consumer's THREE.Mesh contract). The BFF stamps `version`. The MEANING contract (ref resolution across objects/links/graph) is deferred to the domain reconstruct path, not expressed here.
 */
export interface SceneDTO {
  /**
   * Scene JSON version. Bound to SCENE_JSON_VERSION; stamped by the BFF on write.
   */
  version: "1.6";
  objects: Object[];
  links?: Link[];
  unclaimedRelations?: UnclaimedRelation[];
  transformGraph?: TransformGraph;
  /**
   * Geometry-service operation DAG (ADR-017 Phase B). Declared but kept open (additionalProperties:true): the DAG shape is dev-phase and slated for Phase C review — the same opaque-envelope treatment as the geometry blob (PHILOSOPHY #29 (b)).
   */
  operationGraph?: {
    [k: string]: unknown;
  };
}
export interface Solid {
  type: "Solid";
  id: string;
  name?: string;
  description?: string;
  ifcClass?: string | null;
  position: Vec3;
  orientation: Quaternion;
  /**
   * ADR-231: the frame this body is placed from, and where it is measured from it. `position`/`orientation` above stay the world's. null/absent = placed in the world.
   */
  placedOn?: {
    frameId: string;
    position: Vec3;
    rotation: Quaternion;
  } | null;
  /**
   * ADR-181 S1: mirrors layout-1.2 `entity.flowNode` (the scene keeps it as stored). null/absent = not declared a node.
   */
  flowNode?: {
    /**
     * ADR-181 D2: what the node is (`src/domain/flowNode.js` FLOW_NODE_KINDS). Absent = UNDECLARED.
     */
    kind?: "pallet" | "conveyor" | "container" | "cageCart" | "fixture" | "machine";
    /**
     * ADR-181 D3: how things lie on it — stacked (layers), scattered (loose in one layer, ADR-229), bulk (loose in a heap), arranged (one by one at known places). Absent = UNDECLARED, never filled in from the kind.
     */
    arrangement?: "stacked" | "scattered" | "bulk" | "arranged";
    /**
     * ADR-229: how far apart things that lie in rows are, mm, between their sides. Absent = UNDECLARED; the rows are then not asked about.
     */
    gap?: number;
    /**
     * ADR-229: how many things lie loose on it, in one layer or in a heap. Absent = UNDECLARED; loose things are then not asked about.
     */
    count?: number;
    /**
     * ADR-230: which of the possible heaps is drawn, and which misses a pick is tried with. The same number gives the same ones. It says nothing of the tray; absent = nobody chose one.
     */
    seed?: number;
    /**
     * ADR-235: static friction between the things and what they lie on. Absent = UNDECLARED: then it is not told whether they stay in a tray that leans, nor whether one is pushed aside.
     */
    friction?: number;
    /**
     * ADR-181 D3: whether it moves (a tracked conveyor). Absent = UNDECLARED — never read as stopped.
     */
    moving?: boolean;
  } | null;
  /**
   * ADR-264: the name of a finer shape drawn over this box (`src/domain/bodyLooks.js`). A picture only: the checks and the STEP export read the box. It is drawn where the box has the size the look was made for; otherwise, and for a name the program does not know, the box is drawn. Absent = the box.
   */
  look?: string;
  innerDimensions?: Vec31;
  localCorners: Vec3[];
}
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}
/**
 * ADR-155 D2: the inside of a tray, open at the top. Mirrors layout-1.2 `entity.innerDimensions`. Absent = a solid body.
 */
export interface Vec31 {
  x: number;
  y: number;
  z: number;
}
export interface Profile {
  type: "Profile";
  id: string;
  name?: string;
  description?: string;
  sketchRect?: null | {
    p1: Vec3;
    p2: Vec3;
  };
}
export interface MeasureLine {
  type: "MeasureLine";
  id: string;
  name?: string;
  p1: Vec3;
  p2: Vec3;
  measures: Measures;
}
/**
 * One element of an object, by its place in the object's own list. The origin of a CoordinateFrame is its vertex 0; the flange of a robot's arm is vertex 1 of its base (ADR-220 D11, D12).
 */
export interface ElementRef {
  objectId: string;
  type: "vertex" | "edge" | "face";
  index: number;
}
export interface CoordinateFrame {
  type: "CoordinateFrame";
  id: string;
  name?: string;
  parentId?: string | null;
  declaredBy?: string | null;
  /**
   * Declared role inside a robot's TF tree (ADR-090): 'base' | 'flange' | 'tcp' | null. The translation/rotation of a flange are the arm's at rest: written, and worked out again on load, never read (ADR-275). Robot identity is the entity carrying this role, not the frame's name, so a scene can hold N robots.
   */
  robotRole?: "base" | "flange" | "tcp" | null;
  /**
   * ADR-168 D2: a frame's declared role outside any robot. 'viewer' = a person's standpoint that front/back/left/right are seen from (+X its front, +Y its left). null/absent = an ordinary frame.
   */
  frameRole?: "viewer" | null;
  /**
   * ADR-151: what a robot tcp's translation/rotation are measured from. 'flange' = they ARE the tool mount (tool0 -> tcp), the interface the robot and its end effector share; the scene composes the tcp's world pose as base ∘ flange-at-rest ∘ mount. null/absent on every other frame, and on a pre-ADR-151 tcp (base-relative rest pose), which the scene-entry upgrade replaces with the default mount and announces. Written by files from before ADR-275, for a tcp under the BASE; now the tcp hangs under the flange itself, and a file that says it is moved there on load.
   */
  mountedOn?: "flange" | null;
  /**
   * ADR-164 D3: this frame IS a vision camera — the entity the 'can it be seen' gate asks from. Its `position`/`rotation` are the camera's pose in the ROS OPTICAL convention: +Z is the line of sight, +X image-right, +Y image-down. The wire `camera.viewAxis` is DERIVED from that rotation, never stored. The field of view is `fovHalfAngles` (rad, each in (0, π/2)): the half angles across the image's width and height — the rectangle the viewport draws and the solver judges (ADR-171). The wire `camera.imageUp` is DERIVED from the rotation like `viewAxis`. Absent = no field-of-view gate (line of sight only), never filled in on read. A pre-ADR-171 camera declares the single `fovHalfAngle`, read as the square with that half angle both ways; both on one camera is malformed (reported by the front's resolver). null/absent `camera` = an ordinary frame. Not on a robot base/tcp (a wrist camera is its own frame). 0..N cameras per scene; with N the search asks about the one picked (the robot picker's shape).
   */
  camera?: {
    /**
     * Pre-ADR-171 form: ONE half angle, radians — read as the square frustum with this half angle both ways. Writers write `fovHalfAngles`.
     */
    fovHalfAngle?: number;
    /**
     * ADR-171 (additive): half angles of the rectangular field of view, radians. `horizontal` is across the image width, `vertical` across its height.
     */
    fovHalfAngles?: {
      horizontal: number;
      vertical: number;
    };
    /**
     * ADR-197 D1 (additive): how many pixels the camera images — width × height px, across the same width/height the field of view's half angles are. A fact of the device, read by the 'camera_sees' check to count the pixels on a part. Absent = undeclared (a check that needs it is blocked, never filled in). Never on the grasp wire.
     */
    resolution?: {
      width: number;
      height: number;
    };
    /**
     * ADR-233 (additive): the share of a part, as the picture has it, that must not be covered for the part to be found: a fact of the camera together with what reads its pictures. Absent = undeclared: only a part that is covered whole is then told as not found. Never on the grasp wire.
     */
    minVisible?: number;
    /**
     * ADR-197 D1 (additive): the depth the camera can measure, mm along the line of sight (near ≥ 0, far > near). A fact of the device, read by the 'camera_sees' check. Absent = a 2D camera or undeclared (depth is not asked). Never on the grasp wire.
     */
    depthRange?: {
      near: number;
      far: number;
    };
  } | null;
  /**
   * ADR-152 D3: WHAT a robot grasps with — only on a robot tcp (`robotRole: tcp`), the interface the robot and its end effector share. The hand's kind, its grasp-gate parameters and, optionally, its SHAPE (a housing + two fingers, or a housing + a cup), in the Layout length unit (mm) in the FLANGE frame (+Z out of the flange face, jaws closing along ±X). The wire `gripper`, the arm's drawn tool and the hand preview are all derived from this one declaration. null/absent = the hand is UNDECLARED (never filled in with a default on read). The shape is optional; when declared it must agree with the tool mount (jaw: body length ≤ mount ≤ body + finger length; cup: mount = body length + cupHeight) or the search stops with the reason. Structural validity per kind (body+fingers / body+cupHeight together) is checked by the front's resolver, which reports a malformed hand rather than dropping it.
   */
  hand?: {
    kind: "parallelJaw" | "suction";
    /**
     * Jaw: maximum opening (mm). The fingers are drawn and judged OPEN at this width.
     */
    maxOpening?: number;
    /**
     * ADR-197 D2 (additive): Jaw: minimum opening (mm) — the stroke is minOpening..maxOpening. Absent = undeclared: the 'hand_fits' check does not ask the lower bound and says so (never read as 0). Never on the grasp wire.
     */
    minOpening?: number;
    /**
     * Jaw: extra clearance the fingers need beside the part (mm).
     */
    fingerClearance?: number;
    /**
     * Cup: outside diameter (mm).
     */
    cupDiameter?: number;
    /**
     * Cup: seal tilt tolerance (radians).
     */
    sealTiltTolerance?: number;
    /**
     * The housing from the flange face to the palm: a cylinder (radius, length) or a box (size [x, y, z], z = length).
     */
    body?: {
      kind: "cylinder" | "box";
      /**
       * Cylinder radius (mm).
       */
      radius?: number;
      /**
       * Cylinder length along the flange +Z (mm).
       */
      length?: number;
      /**
       * Box full extents [x, y, z] (mm).
       *
       * @minItems 3
       * @maxItems 3
       */
      size?: [number, number, number];
    };
    /**
     * Jaw: one finger — thickness along X, width along Y, length along Z from the palm (mm).
     */
    fingers?: {
      /**
       * mm
       */
      length: number;
      /**
       * mm
       */
      thickness: number;
      /**
       * mm
       */
      width: number;
    };
    /**
     * ADR-265: how the housing of a jaw is drawn inside its box: `links` = the fingers swing on links. A picture only, which no check reads. Absent, or a name this program does not know = fingers on a rail.
     */
    look?: string;
    /**
     * ADR-266: fingers that swing on links: their tips come further out as they close. The checks hold the part with the tips where they then are, and keep the whole way of the fingers clear. Absent = the tips stay where they are, as on a rail.
     */
    swing?: {
      /**
       * Length of the swinging link, middle to middle of its pins (mm).
       */
      link: number;
      /**
       * How much further out the tips are closed (at `minOpening`, or 0) than wide open (mm).
       */
      travel: number;
    };
    /**
     * ADR-266: cups in rows about the flange axis, all of `cupDiameter` and `cupHeight`. All of them have to sit on the part. Absent = one cup, on the axis.
     */
    cups?: {
      /**
       * How many along the flange X.
       */
      x: number;
      /**
       * How many along the flange Y.
       */
      y: number;
      /**
       * Middle to middle along X (mm); needed where there is more than one.
       */
      pitchX?: number;
      /**
       * Middle to middle along Y (mm); needed where there is more than one.
       */
      pitchY?: number;
    };
    /**
     * Cup: height below the housing along the flange +Z (mm). The cup face is the TCP.
     */
    cupHeight?: number;
    /**
     * ADR-228: of a jaw, `force` is what EACH finger presses with, no safety factor in it. ADR-234: `stays_held` takes the force of a cup as what it sucks with, no safety factor in it either. ADR-156 D1: the suction cup's holding capability as ONE bundle -- `force` (N, the value the declarer TOOK, safety factor included by them) and `friction` (static coefficient pad↔object face). Both or the bundle is absent. Absent = the suction hold is not scored (never a default).
     */
    hold?: {
      /**
       * N
       */
      force: number;
      /**
       * dimensionless
       */
      friction: number;
    };
    /**
     * ADR-228: what closes the jaw and how quickly, a lag of the first order. pneumatic: `delay` is the valve's, `timeConstant` that of the pressure in the line and the cylinder. electric: `delay` is the controller's, `timeConstant` the motor's. ADR-234: vacuum, of a cup alone: `delay` is the valve's, `timeConstant` that of the vacuum in the hose and the cup, and there is no `speed`; a jaw needs one. All together or the drive is not declared; never a default. Never on the grasp wire.
     */
    drive?: {
      kind: "pneumatic" | "electric" | "vacuum";
      /**
       * s
       */
      timeConstant: number;
      /**
       * s
       */
      delay: number;
      /**
       * mm/s of one finger; a jaw only
       */
      speed?: number;
    };
    /**
     * ADR-230: what differs from pick to pick, each a standard deviation, and how far a finger's face gives way. All four together or not at all; absent = UNDECLARED, and how often a pick works is then not told.
     */
    spread?: {
      /**
       * mm the hand comes beside the part, along each axis
       */
      place: number;
      /**
       * degrees the hand comes turned against the part, about each axis
       */
      turn: number;
      /**
       * how much the friction differs from pick to pick
       */
      friction: number;
      /**
       * mm a finger's face gives way to a part that lies crooked on it; 0 = bare metal
       */
      give: number;
    };
  } | null;
  /**
   * ADR-179 D1: WHICH ARM a robot base is — an id of ROBOT_MODELS (`src/domain/robotModel.js`). null/absent = UNDECLARED (ADR-179 D2, never filled in on read).
   */
  robotModel?: "ur5e" | "ur20" | null;
  /**
   * ADR-178 S2: what this robot base, or this person (`frameRole: viewer`, ADR-248 D3), moves, from where to where — the layout's `transfers` with refs mapped to scene ids (`src/domain/transfer.js`). null/absent = none declared.
   */
  transfers?:
    | {
        /**
         * Scene id of the entity the robot picks at (an id that names nothing on the scene is kept: the transfer is broken).
         */
        from: string;
        /**
         * Scene id of the entity the robot puts to.
         */
        to: string;
        /**
         * ADR-181 S2 (D4): the steps between pick and put, IN ORDER — an inspection or a process the item passes through on its way from `from` to `to` (`src/domain/transfer.js` TRANSFER_STEPS). Order is the meaning: an inspect before the first process is an entry check, one after the last is an exit check. Absent = UNDECLARED (says nothing); [] = declared NOTHING between (a plain move). Every measured row was taken with nothing between, so a transfer with one or more steps finds no matching row and says so; since ADR-181 S4 an UNDECLARED `steps` finds no row either (the line says it is undeclared). A `task` field (ADR-178 S2) is retired by ADR-181 S4: the task name is derived from the two nodes' `flowNode`.
         */
        steps?: {
          /**
           * inspect = the item is checked (yields information; the item is unchanged). process = the item is changed (machined, assembled, labelled…).
           */
          kind: "inspect" | "process";
        }[];
      }[]
    | null;
  translation: Vec3;
  rotation: Quaternion;
}
export interface ImportedMesh {
  type: "ImportedMesh";
  id: string;
  name?: string;
  ifcClass?: string | null;
  positions: Base64Buffer;
  normals?: null | Base64Buffer;
  indices?: null | Base64Buffer;
  offset?: Vec3;
  rotation?: Quaternion1;
  /**
   * The STEP file the shape was read from, so that it can go out as STEP again (ADR-246 D3): its bytes, gzip then base64, and which axis of the file points up. Absent = not kept.
   */
  original?: {
    up: "z" | "y";
    file: Base64Buffer;
  };
}
/**
 * How the shape is turned from the way its file has it: a point p of `positions` is at rotation * p + offset (ADR-217 D9). Absent = not turned.
 */
export interface Quaternion1 {
  x: number;
  y: number;
  z: number;
  w: number;
}
export interface AnnotatedLine {
  type: "AnnotatedLine";
  id: string;
  name?: string;
  description?: string;
  placeType?: string | null;
  /**
   * ADR-197 D11: what passes along this Route, and how wide it is (mm, centred on the line). `kind` people = the arm's `collision_free` check keeps out of the strip at any height. Absent = nobody said, never read as no people. Only on an AnnotatedLine.
   */
  traffic?: {
    kind?: "people" | "things";
    width?: number;
  };
  vertices: IdVertex[];
}
export interface IdVertex {
  id?: string;
  x: number;
  y: number;
  z: number;
}
export interface AnnotatedRegion {
  type: "AnnotatedRegion";
  id: string;
  name?: string;
  description?: string;
  placeType?: string | null;
  vertices: IdVertex[];
}
export interface AnnotatedPoint {
  type: "AnnotatedPoint";
  id: string;
  name?: string;
  description?: string;
  placeType?: string | null;
  vertex: IdVertex;
}
export interface Link {
  type: "SpatialLink";
  id: string;
  sourceId: string;
  targetId: string;
  jointType?: null | ("fixed" | "revolute" | "continuous" | "prismatic" | "floating" | "planar");
  semanticType?:
    | "fastened"
    | "mounts"
    | "aligned"
    | "contains"
    | "connects"
    | "references"
    | "represents"
    | "bounded_by";
  properties?: {
    [k: string]: unknown;
  };
}
/**
 * ADR-168 S2-2: a relation nobody has claimed yet — what a retired relation word (`above` / `adjacent`) said in older data, kept without loss until a person claims it as an Arrangement. Bound to LegacyRelations.unclaimedIssues.
 */
export interface UnclaimedRelation {
  /**
   * The link's source (a scene object id).
   */
  subject: string;
  /**
   * The link's target (a scene object id).
   */
  of: string;
  /**
   * The contact × direction cell the old word reads as (relationCells id, `_` = not said). A relative direction cannot appear (no viewer).
   */
  cell: string;
  /**
   * The retired word, verbatim. Bound to RETIRED_RELATION_WORDS.
   */
  was: "above" | "adjacent";
  /**
   * The old link's properties (e.g. its note), verbatim.
   */
  properties?: {
    [k: string]: unknown;
  };
}
export interface TransformGraph {
  nodes: {
    id: string;
    objectId?: string;
    label?: string;
    transform?: {
      translation?: number[];
      rotation?: number[];
    };
  }[];
  edges: {
    id: string;
    parentId: string;
    childId: string;
    constraint?: string;
  }[];
}
