/** Made from schema/layout-1.2.schema.json by `pnpm gen:types` (ADR-245). Change the schema, not this file. */

/**
 * Public schema for Layout DSL v1.0 (ADR-045, ADR-055). This is the SHAPE contract: it fixes the closed set of fields and the enum vocabularies. Cross-reference resolution, ref uniqueness, and other MEANING checks stay in LayoutValidator.js (ADR-064 Phase 2). additionalProperties:false makes an unknown field a rejection, mirroring the grasp-contract discipline (PHILOSOPHY #29).
 */
export interface LayoutDSL {
  /**
   * Layout DSL version. Bound to SUPPORTED_LAYOUT_VERSIONS by the drift test; writers write LAYOUT_DSL_VERSION (layout/1.1). A layout/1.0 document conforms once its retired relation words are moved (ADR-168 S2-2).
   */
  version: "layout/1.0" | "layout/1.1" | "layout/1.2";
  meta?: Meta;
  /**
   * Placement strategy for unpositioned entities. Bound to VALID_STRATEGIES.
   */
  strategy?: "linear" | "grid" | "stack" | "radial" | "manual";
  strategyOptions?: StrategyOptions;
  entities: Entity[];
  constraints?: Constraint[];
  unclaimedRelations?: UnclaimedRelation[];
}
export interface Meta {
  name?: string;
  description?: string;
}
export interface StrategyOptions {
  /**
   * Axis token for linear/radial strategies. Bound to VALID_AXES.
   */
  axis?: "+X" | "-X" | "+Y" | "-Y" | "+Z" | "-Z";
  spacing?: number;
  cols?: number;
  baseZ?: number;
}
export interface Entity {
  ref: string;
  /**
   * Entity type expressible in Layout DSL. Bound to VALID_ENTITY_TYPES.
   */
  type: "Solid" | "CoordinateFrame" | "AnnotatedLine" | "AnnotatedRegion" | "AnnotatedPoint";
  name: string;
  description?: string;
  placeType?: string;
  ifcClass?: string;
  dimensions?: Vec3;
  rotation?: Quaternion;
  position?: Vec3;
  /**
   * For a standalone CoordinateFrame, the ref of another entity it is a TF child of (e.g. tcp → robot_base). When present, `position`/`rotation` are the LOCAL offset from that parent; when absent, they are the world pose (world-parented root). Robot TF tree world → robot_base → tcp (ADR-084 §2 revised). On a Solid (ADR-231): the CoordinateFrame it is placed from (an entity, a frame of a Solid, or `<ref>_origin`; never a Solid, never a robot's), and `position`/`rotation` are measured from it.
   */
  parentRef?: string;
  /**
   * Declared role of a CoordinateFrame inside a robot's TF tree (ADR-090): 'base' = world-parented root (where the arm stands), 'tcp' = its tool-point child. This is what makes a robot identifiable as an ENTITY rather than by the magic name `robot_base`, so a scene can carry N robots. Absent = an ordinary frame belonging to no robot. 'flange' (ADR-275) = the face of the arm the hand is bolted to: one per robot, child of its base. It says no position: the arm says where it is. The tcp and a hand camera hang under it.
   */
  robotRole?: "base" | "flange" | "tcp";
  /**
   * ADR-168 D2: a CoordinateFrame's declared role outside any robot. 'viewer' = a person's standpoint that front/back/left/right are seen from: +X is the way it faces, +Y its left (REP-103). Not on a robot base/tcp or a vision camera, and world-parented for now (no parentRef). 0..N per scene; a relative direction always names its viewer, even when there is one. Absent = an ordinary frame.
   */
  frameRole?: "viewer";
  /**
   * ADR-151: what a robot tcp's `position`/`rotation` are measured from. 'flange' = they ARE the tool mount (tool0 -> tcp) — the end effector's own fact and the interface the robot and its end effector share; the world pose is derived (base ∘ flange-at-rest ∘ mount), never stored. Absent on a pre-ADR-151 tcp, whose base-relative value the importer replaces with the default mount and announces (the entity and every relation to it survive). Written by files from before ADR-275, for a tcp under the BASE; now the tcp hangs under the flange itself, and a file that says it is moved there on load.
   */
  mountedOn?: "flange";
  /**
   * ADR-164 D3: this frame IS a vision camera — the entity the 'can it be seen' gate asks from. Its `position`/`rotation` are the camera's pose in the ROS OPTICAL convention: +Z is the line of sight, +X image-right, +Y image-down. The wire `camera.viewAxis` is DERIVED from that rotation, never stored. The field of view is `fovHalfAngles` (rad, each in (0, π/2)): the half angles across the image's width and height — the rectangle the viewport draws and the solver judges (ADR-171). The wire `camera.imageUp` is DERIVED from the rotation like `viewAxis`. Absent = no field-of-view gate (line of sight only), never filled in on read. A pre-ADR-171 camera declares the single `fovHalfAngle`, read as the square with that half angle both ways; both on one camera is malformed (reported by the front's resolver). Absent `camera` = an ordinary frame. Not on a robot base/tcp (a wrist camera is its own frame). 0..N cameras per scene; with N the search asks about the one picked (the robot picker's shape).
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
  };
  /**
   * ADR-152 D3: WHAT a robot grasps with — only on a robot tcp (`robotRole: tcp`), the interface the robot and its end effector share. The hand's kind, its grasp-gate parameters and, optionally, its SHAPE (a housing + two fingers, or a housing + a cup), in the Layout length unit (mm) in the FLANGE frame (+Z out of the flange face, jaws closing along ±X). The wire `gripper`, the arm's drawn tool and the hand preview are all derived from this one declaration. Absent = the hand is UNDECLARED (never filled in with a default on read). The shape is optional; when declared it must agree with the tool mount (jaw: body length ≤ mount ≤ body + finger length; cup: mount = body length + cupHeight) or the search stops with the reason. Structural validity per kind (body+fingers / body+cupHeight together) is checked by the front's resolver, which reports a malformed hand rather than dropping it.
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
  };
  /**
   * ADR-208: this frame is a place to look at -- the mark, hole or corner a camera recognises a part by. The frame's origin is its centre and its +Z points out of the surface; it hangs from the part (`parentRef`). A `camera_sees` check may name it as `target` instead of the whole part. Only on a CoordinateFrame. Not a body: no collision, no grasp, never on the grasp wire.
   */
  lookArea?: {
    /**
     * [along the frame's X, along its Y], mm: the rectangle that has to be seen. Absent = not said: a check about it is blocked.
     *
     * @minItems 2
     * @maxItems 2
     */
    size?: [number, number];
  };
  /**
   * ADR-214: this frame is a place to put a part down. The part stands on the frame's origin along its +Z, the part's X along the frame's X. A `can_place` check names it as `place`. Only on a CoordinateFrame. Not a body: no collision, never on the grasp wire.
   */
  putPlace?: {
    /**
     * Other directions the next step accepts, degrees about the frame's +Z. Absent = nobody said that another direction is fine: only the frame's own is asked.
     */
    turns?: (90 | 180 | 270)[];
  };
  /**
   * ADR-258 (additive): which arm, hand or camera of the equipment list this is, by model and version. The numbers stay written on the entity (and in the facts it reads), so the file says the same whatever becomes of the list; a newer version changes nothing until somebody takes it. Whether the numbers are still those of that version is read, never stored. Only on a robot base, a robot tcp or a camera. Absent = nobody said which one it is.
   */
  equipment?: {
    /**
     * The model name, as the list has it.
     */
    model: string;
    /**
     * The version of its row in the list.
     */
    rev: number;
  };
  /**
   * ADR-179 D1: WHICH ARM a robot is — only on a robot base (`robotRole: base`), exactly one per robot: an id of the front's robot model catalog (`src/domain/robotModel.js` ROBOT_MODELS). The drawn chain, the `robot.kinematics` the grasp search sends, the reach envelope and the flange the tcp is composed through are all derived from it. Absent = the model is UNDECLARED (ADR-179 D2): the robot draws no arm and offers no kinematics, and says why — an older document is never read as a UR5e.
   */
  robotModel?: "ur5e" | "ur20";
  /**
   * ADR-228: how fast the program moves this arm; only on a robot base. Each number may be missing on its own, and what needs it then asks for it (never filled in from the model).
   */
  motion?: {
    /**
     * °/s of the joint that turns most in a move
     */
    jointSpeed?: number;
    /**
     * °/s² of the same joint
     */
    jointAcceleration?: number;
    /**
     * mm/s on a straight line
     */
    lineSpeed?: number;
    /**
     * mm/s² on a straight line
     */
    lineAcceleration?: number;
    /**
     * s the arm stands still for the picture
     */
    pictureTime?: number;
    /**
     * °/s² any joint of this arm may speed up at most (ADR-255); what `joints_keep_up` asks. The arm's, not the program's
     */
    jointAccelerationLimit?: number;
  };
  /**
   * ADR-178 S2: WHAT this robot moves, FROM where TO where — on a robot base (`robotRole: base`), or on a person's standpoint (`frameRole: viewer`, ADR-248 D3). Each item is one directed edge of the material flow: the robot picks at `from` and puts at `to` (pick / place are what happens AT an end, not field names). 0, 1 or many per robot; WHICH transfer is said by its pair of ends, so the same from → to twice is refused (`transferKey`). The swing between the two ends, seen from the base, is what the throughput estimate reads (ADR-178 D3). A ref that names no entity is kept and the transfer is BROKEN (shown, never dropped). Absent = no transfer declared: the estimate says the ends are not declared.
   */
  transfers?: {
    /**
     * Layout ref of the entity the robot picks at. Not a robot frame, nor anything that moves with this robot (refused when chosen).
     */
    from: string;
    /**
     * Layout ref of the entity the robot puts to. Differs from `from`.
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
  }[];
  graspFeature?: GraspFeature;
  /**
   * ADR-156 D1: the object's mass in kg -- a value somebody TOOK (measured, drawing, catalogue), never an estimate. Absent = objectives that need it are not scored (never defaulted).
   */
  mass?: number;
  /**
   * ADR-121 D1: the object's centre of mass WITH its provenance. `measured`: `point` in the object's OWN frame (origin = its centre, its own axes), mm. `assumedHomogeneous`: an explicitly chosen assumption; the point is the centroid, derived by the front and never stored. Absent is NOT the centroid (ADR-121 D2): objectives that need it are not scored. Estimates from material / size / similarity are proposals and never stored here (ADR-121 D3).
   */
  centerOfMass?:
    | {
        kind: "measured";
        /**
         * [x, y, z] in the object frame, mm
         *
         * @minItems 3
         * @maxItems 3
         */
        point: [number, number, number];
      }
    | {
        kind: "assumedHomogeneous";
      };
  lift?: Lift1;
  frames?: Frame[];
  vertices?: Vec2[];
  /**
   * ADR-197 D11: what passes along this Route, and how wide it is (mm, centred on the line). `kind` people = the arm's `collision_free` check keeps out of the strip at any height. Absent = nobody said, never read as no people. Only on an AnnotatedLine.
   */
  traffic?: {
    kind?: "people" | "things";
    width?: number;
  };
  /**
   * ADR-181 S1: this Solid as a NODE of the material flow — the object a robot's transfer picks from or puts to (pallet, conveyor, container …). Absent = not declared a node (it can still be a transfer's end). `{}` = a node whose kind, arrangement and moving are all UNDECLARED. Only on a Solid.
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
  };
  /**
   * ADR-264: the name of a finer shape drawn over this box (`src/domain/bodyLooks.js`). A picture only: the checks and the STEP export read the box. It is drawn where the box has the size the look was made for; otherwise, and for a name the program does not know, the box is drawn. Absent = the box.
   */
  look?: string;
  /**
   * ADR-271: a tray as its drawing has it, as it was measured (mm), and the sides it is pushed against. `dimensions`, `innerDimensions` and `position` are written from it: outside the widest measured place, inside the narrowest, the stops and the bottom staying. Each is measured at the end towards minus, in the middle and at the end towards plus (W along y, D and H along x); a place nobody measured is left out. Only on a Solid with `innerDimensions`.
   */
  tray?: {
    drawing: {
      outer: {
        x: number;
        y: number;
        z: number;
      };
      inner: {
        x: number;
        y: number;
        z: number;
      };
    };
    measured?: {
      outer?: {
        x?: {
          low?: number;
          middle?: number;
          high?: number;
        };
        y?: {
          low?: number;
          middle?: number;
          high?: number;
        };
        z?: {
          low?: number;
          middle?: number;
          high?: number;
        };
      };
      inner?: {
        x?: {
          low?: number;
          middle?: number;
          high?: number;
        };
        y?: {
          low?: number;
          middle?: number;
          high?: number;
        };
        z?: {
          low?: number;
          middle?: number;
          high?: number;
        };
      };
    };
    stops?: {
      x?: "low" | "high";
      y?: "low" | "high";
    };
  };
  innerDimensions?: Vec31;
}
export interface Vec3 {
  x?: number;
  y?: number;
  z?: number;
}
export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}
/**
 * Declares HOW a Solid should be grasped (ADR-119 D2 / ADR-128 / ADR-152 D1). OPTIONAL: with no graspFeature the front derives the faces from the declared hand (ADR-118) and the panel says so — absence is a state ("nobody said"), distinct from an explicit `anywhere` ("I looked and chose not to narrow"). A closed kind-discriminated union, same governance as `gripper` (ADR-118): the kind decides which fields exist. Declared specs are used VERBATIM and never merged with the derived set (ADR-119 D3) unless the strategy itself declares `fallback: derived`. ADR-164 D4: the declaration IS the grasp RELATION (object × hand), and `kind` is only its WHERE — so `kind` is OPTIONAL. A relation that says only which hand (`tcp`) or how it lifts (`lift`) has said nothing about where: it is grasped exactly as with no graspFeature (faces derived from the hand) and the panel says so. At least one field — an empty object says nothing.
 */
export interface GraspFeature {
  /**
   * ADR-164 D2: WHICH HAND this grasp is for — the layout `ref` of a robot tcp (`robotRole: tcp`). The grasp RELATION (object × tcp) is derived from this declaration and the scene; it is never stored as a row of its own. OPTIONAL and never defaulted on read: absent = the hand is UNDECLARED and the relation row says so (even with a single tcp in the scene — a default would be a choice nobody made, ADR-164 §俯瞰). A ref with no tcp in the scene is a BROKEN relation, shown, never dropped. Not named `hand`: `graspSpec.hand` already names the hand's KIND (原則 #33 — one word, one fact).
   */
  tcp?: string;
  lift?: Lift;
  /**
   * `anywhere` = declared and deliberately not narrowed (samples follow the hand's derived faces). `specs` = grasp only as the listed grasp specs say, used as `strategy` says. `faces` is the pre-ADR-152 face list: still READ and migrated to specs on load (each face → one spec approaching from it, strategy `score`/`none` — the same answer), never written.
   */
  kind?: "anywhere" | "specs" | "faces";
  /**
   * Required when kind is `specs`: at least one grasp spec, in priority order.
   *
   * @minItems 1
   */
  specs?: [GraspSpec, ...GraspSpec[]];
  strategy?: GraspStrategy;
  /**
   * LEGACY (kind `faces`, pre-ADR-152): read and migrated to specs, never written. At least one face, each with an optional normalised region.
   *
   * @minItems 1
   */
  faces?: [
    {
      face: "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
      region?: FaceRegion;
    },
    ...{
      face: "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
      region?: FaceRegion;
    }[]
  ];
}
/**
 * ADR-164 D4 (ADR-157 D5): how the object is LIFTED OUT once this relation's hand holds it — the lift phase of the pick. ONE per relation, not per spec: a relation with no spec (samples from the derived faces) may still declare its lift, and the wire carries one `target.lift`. Approach and lift are the same grasp before and after (the held set goes 0 → 1). `along`: `reverseApproach` (retrace the approach, so each candidate lifts along its own axis) or `worldUp` (+Z, ROS REP-103); `distance` in mm. Absent = the lift phase is NOT judged and the panel says so -- never a default distance. Declaration only: whether the lifted object or hand hits anything is solved in core/.
 */
export interface Lift {
  along: "reverseApproach" | "worldUp";
  /**
   * mm
   */
  distance: number;
}
/**
 * One named way to grasp this workpiece (ADR-152 D1) — a GRASP SPEC. Bundles the facts one 'face' could not hold: where the hand comes from (`approach.from` — the APPROACH face, whose outward normal the hand travels against), over which part of it (`approach.region`), how far it may tilt (`approach.tiltTolerance`), which LOCAL axis the jaws close on (`closing`; the two CONTACT faces are derived from it, never declared), and how deep the TCP goes below the approach face (`depth`, mm). The spec list's ORDER is its priority. Declaration only — whether the jaws close, whether the hand hits anything, which spec's candidates come back is solved in core/.
 */
export interface GraspSpec {
  /**
   * Unique within the list. Results are reported per spec by this name.
   */
  name: string;
  /**
   * Which hand this spec is written for. A spec the declared hand cannot use is not an error — it is excluded from the run with a reason; when every spec is excluded the run stops (it never falls back silently).
   */
  hand: "parallelJaw" | "suction";
  approach: {
    /**
     * The APPROACH face, by its outward LOCAL axis (turns with the object).
     */
    from: "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
    region?: FaceRegion;
    /**
     * Largest tilt (radians) from the face-on approach. Omitted = every declared sampling tilt.
     */
    tiltTolerance?: number;
  };
  /**
   * Jaws only: the LOCAL axis the jaws close along. Must not be the approach axis. Omitted = every roll is tried and the width is measured from the samples (the pre-ADR-152 behaviour).
   */
  closing?: "x" | "y" | "z";
  /**
   * Jaws only: how far below the approach face the TCP goes, in the Layout length unit (mm). Omitted = 0, on the face.
   */
  depth?: number;
}
/**
 * A sub-region of one face, NORMALISED to 0..1 across that face's two in-plane axes (u,v), so it means the same fraction whatever the solid's size — a region in metres would stop covering the face the day the box is resized. Omitted = the whole face. A grasp needs AREA, so this is a rectangle and never a single point (a jaw needs finger width, a cup needs its diameter).
 */
export interface FaceRegion {
  uMin?: number;
  uMax?: number;
  vMin?: number;
  vMax?: number;
}
/**
 * How this workpiece's specs are used (ADR-152 D1) — a GRASP STRATEGY. 0 or 1 per Solid. Omitted = `priority` / `none`, and the panel SAYS it was omitted (a default is not a choice the user made — 原則 #31).
 */
export interface GraspStrategy {
  /**
   * priority: return only the candidates of the first spec (in list order) that has any. score: mix every spec's candidates by score.
   */
  order: "priority" | "score";
  /**
   * none: no spec feasible → no candidate. derived: only then, search the faces the hand derives (ADR-118).
   */
  fallback: "none" | "derived";
}
/**
 * ADR-164 D4 (ADR-157 D5): how the object is LIFTED OUT once this relation's hand holds it — the lift phase of the pick. ONE per relation, not per spec: a relation with no spec (samples from the derived faces) may still declare its lift, and the wire carries one `target.lift`. Approach and lift are the same grasp before and after (the held set goes 0 → 1). `along`: `reverseApproach` (retrace the approach, so each candidate lifts along its own axis) or `worldUp` (+Z, ROS REP-103); `distance` in mm. Absent = the lift phase is NOT judged and the panel says so -- never a default distance. Declaration only: whether the lifted object or hand hits anything is solved in core/.
 */
export interface Lift1 {
  along: "reverseApproach" | "worldUp";
  /**
   * mm
   */
  distance: number;
}
export interface Frame {
  ref: string;
  name: string;
  translation?: Vec3;
}
export interface Vec2 {
  x?: number;
  y?: number;
  /**
   * height of the floor the line or region lies on; absent = 0
   */
  z?: number;
}
/**
 * Inner (cavity) full extents of a HOLLOW body such as a tray, bin or tote (ADR-133 D1). Wall and floor thicknesses are DERIVED from this and `dimensions` -- (outer-inner)/2 per horizontal axis, outer.z-inner.z for the floor -- rather than declared, so the two cannot disagree (§1.1). Absent means the body is solid; it is never defaulted to zero, which would make "no cavity declared" and "a cavity of zero size" the same value (原則 #31). The cavity is open at the top: a lid is a separate body.
 */
export interface Vec31 {
  x?: number;
  y?: number;
  z?: number;
}
export interface Constraint {
  source: string;
  target: string;
  /**
   * URDF kinematic joint type, or null for a topological-only link. Bound to VALID_JOINT_TYPES.
   */
  jointType?: null | ("fixed" | "revolute" | "continuous" | "prismatic" | "floating" | "planar");
  /**
   * Domain semantic type. Bound to VALID_SEMANTIC_TYPES.
   */
  semanticType:
    | "fastened"
    | "mounts"
    | "aligned"
    | "contains"
    | "connects"
    | "references"
    | "represents"
    | "bounded_by";
  /**
   * Domain-open property bag (connector, distance_mm, voltage_V, note, ...). Kept open on purpose — property names are extensible.
   */
  properties?: {
    [k: string]: unknown;
  };
  /**
   * ADR-239: a fixed joint that is not a `mounts` -- where its source frame is, measured from its target frame. With it the source's body goes where the target goes, and its own `position` / `rotation` are not read. Absent = both stand as written.
   */
  at?: {
    position: Vec3;
    rotation: Quaternion;
  };
}
/**
 * ADR-168 S2-2: a relation nobody has claimed yet — what a retired relation word (`above` / `adjacent`) said in older data, kept without loss until a person claims it as an Arrangement. Bound to LegacyRelations.unclaimedIssues.
 */
export interface UnclaimedRelation {
  /**
   * The link's source (a layout ref).
   */
  subject: string;
  /**
   * The link's target (a layout ref).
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
