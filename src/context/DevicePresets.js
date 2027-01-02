/**
 * DevicePresets — values of real cameras and hands, read from the maker's own
 * document (ADR-197 S1b). Offered, never applied by default (ADR-063).
 *
 * ## What a row may contain
 *
 * Only a value the named source states, in the scene's units (mm, rad, px). A
 * fact the source does not state is ABSENT, and `missing` says so on screen —
 * never filled from memory or a reseller's page. When the maker's own pages
 * disagree the NARROWER value is entered (a check then errs towards "no"), and
 * `note` says it. Only the values are written to the file: the device's name is
 * not, so which row is active is derived by comparing values.
 *
 * All sources read 2026-12-22 unless a row says another day. The first-party page of Intel for the D435 refuses
 * automated reading, and no current RG6 datasheet was found — neither is used.
 */

import { GRIPPER_KIND } from './GraspDeclarationCatalog.js'
import { HAND_BODY_KIND, HAND_LOOK } from '../domain/robotHand.js'

const READ = '2026-12-22'
/** A full angle in degrees → the half angle the declaration holds (rad, 1e-4). */
const half = (deg) => Math.round((deg * Math.PI) / 360 * 1e4) / 1e4
/** A field of view given as a width at a distance → half angle (rad, 1e-4). */
const halfAt = (width, distance) => Math.round(Math.atan(width / 2 / distance) * 1e4) / 1e4

const row = (r) => Object.freeze({ ...r, facts: Object.freeze(r.facts), source: Object.freeze({ read: READ, ...r.source }) })

/** Half the angle a sensor sees behind a lens, both in mm: the maker's own way to work it out (rad, 1e-4). */
const halfBehind = (/** @type {number} */ sensor, /** @type {number} */ focal) => Math.round(Math.atan(sensor / 2 / focal) * 1e4) / 1e4
/** 2448 × 2048 pixels of 3.45 µm: how wide and how high the picture is on a 2/3-inch sensor, mm. */
const WIDE = 2448 * 0.00345, HIGH = 2048 * 0.00345
/** Half of a stated full angle (degrees), on a sensor `share` as wide as the one it is stated for (rad, 1e-4). */
const halfOf = (/** @type {number} */ deg, /** @type {number} */ share) => Math.round(Math.atan(Math.tan(deg * Math.PI / 360) * share) * 1e4) / 1e4
const FLAT = 'One colour or grey picture: it measures no depth.'
const UNSAID = 'How far the lens reaches down from its mount is not in the numbers: leave room for it.'
/** A camera with one sensor and a lens of one focal length. Two devices, and one row: a lens alone sees nothing. */
const behind = (/** @type {{lens: string, mm: number, focal: number}} */ { lens, mm, focal }) => row({
  id: `basler-a2a2440-${mm}`, label: `Basler a2A2440 + ${mm} mm lens`,
  facts: { fovHalfAngles: { horizontal: halfBehind(WIDE, focal), vertical: halfBehind(HIGH, focal) }, resolution: { width: 2448, height: 2048 } },
  note: `Camera a2A2440-98g5mBAS with lens ${lens}. ${FLAT} Worked out from 2448 × 2048 pixels of 3.45 µm (docs.baslerweb.com/a2a2440-98g5mbas.html) and the focal length, ${focal} mm ± 5 %. The lens focuses from 200 mm on, and no check asks it. ${UNSAID}`,
  missing: null,
  source: { title: `Basler Product Documentation, lens ${lens} and camera a2A2440-98g5mBAS`, url: `https://docs.baslerweb.com/${lens.toLowerCase()}`, read: '2027-01-02' },
})

/** `facts` are the keys of a frame's `camera` declaration. */
export const CAMERA_DEVICE_PRESETS = Object.freeze([
  row({
    id: 'realsense-d435', label: 'RealSense D435',
    facts: {
      fovHalfAngles: { horizontal: half(87), vertical: half(58) },
      resolution:    { width: 1280, height: 720 },
      depthRange:    { near: 300, far: 3000 },
    },
    note: 'Depth image: 87° × 58°, up to 1280 × 720. The range is the maker’s “ideal range” 0.3–3 m; it can measure beyond it.',
    missing: null,
    source: { title: 'RealSense, D430 series product page', url: 'https://www.realsenseai.com/product-family/430-series/' },
  }),
  row({
    id: 'realsense-d405', label: 'RealSense D405',
    facts: {
      fovHalfAngles: { horizontal: half(87), vertical: half(58) },
      resolution:    { width: 1280, height: 720 },
      depthRange:    { near: 70, far: 500 },
    },
    note: 'Depth image: 87° × 58°, up to 1280 × 720. The near end, 70 mm, is stated for the 480p image — at 1280 × 720 expect it to be farther.',
    missing: null,
    source: { title: 'RealSense, D405 product page', url: 'https://www.realsenseai.com/products/d405-series/' },
  }),
  row({
    id: 'zivid-2plus-m60', label: 'Zivid 2+ M60',
    facts: {
      fovHalfAngles: { horizontal: halfAt(570, 600), vertical: halfAt(460, 600) },
      depthRange:    { near: 300, far: 1100 },
    },
    note: 'Field of view worked out from 570 × 460 mm at 600 mm. Another Zivid page says 580 × 470 mm; the narrower one is used.',
    missing: 'Resolution is left empty: the page gives “5 MPx”, not width × height.',
    source: { title: 'Zivid, camera comparison page', url: 'https://www.zivid.com/en/compare-and-select-3d' },
  }),
  behind({ lens: 'C23-1620-5M-P', mm: 16, focal: 16.09 }),
  behind({ lens: 'C23-2518-5M-P', mm: 25, focal: 24.9 }),
  behind({ lens: 'C23-3520-5M-P', mm: 35, focal: 35.09 }),
  row({
    id: 'flir-bfs-50s5-tamron-25', label: 'FLIR BFS-PGE-50S5 + 25 mm lens',
    facts: {
      // The maker's angles are for a sensor of 8.8 × 6.6 mm; this one is not quite as wide, and a little higher.
      fovHalfAngles: { horizontal: halfOf(18.9, WIDE / 8.8), vertical: halfOf(14.3, HIGH / 6.6) },
      resolution:    { width: 2448, height: 2048 },
    },
    note: `Camera Blackfly S BFS-PGE-50S5 with lens Tamron MA23F25V. ${FLAT} Worked out from the lens maker's 18.9° × 14.3° on a 2/3-inch sensor and the 2448 × 2048 pixels of 3.45 µm of the camera (softwareservices.flir.com/BFS-PGE-50S5/latest/Model/spec.html). From the focal length alone it would see 5 % more: the narrower one is used. The lens focuses from 100 mm on, and no check asks it. ${UNSAID}`,
    missing: null,
    source: { title: 'Tamron, MA23F25V product page, and FLIR, BFS-PGE-50S5 specifications', url: 'https://www.tamron.com/jp/biz/products/fa/ma23f25v.html', read: '2027-01-02' },
  }),
])

const ROBOTIQ = { title: 'Robotiq 2F-85 / 2F-140 manual, 5.2 Mechanical specifications', url: 'https://blog.robotiq.com/hubfs/support-files/2F-85_2F-140_General_PDF_20210623.pdf' }
const VG10 = { title: 'OnRobot VG10 datasheet v2.6, Vacuum cups', url: 'https://onrobot.com/storage/datasheets/vg10/datasheet_vg10_v2.6_en.pdf' }
const VGC10 = { title: 'OnRobot VGC10 datasheet v1.7, 1.3', url: 'https://onrobot.com/storage/datasheets/vgc10/datasheet_vgc10_v1.7_en.pdf' }
const VGP20 = { title: 'OnRobot VGP20 datasheet v1.7, 4 Channels and the drawing', url: 'https://onrobot.com/storage/datasheets/vgp20/datasheet_vgp20_v1.7_en.pdf' }
const ROBOTIQ_MISSING = 'Min opening is left empty: the manual states a smallest object only for the encompassing grip.'

/** Sums of numbers with one decimal, back to one decimal. */
const tenth = (/** @type {number} */ v) => Math.round(v * 10) / 10

const READ_2027 = '2027-01-01'
/**
 * The hand itself, from the maker's drawings with the fingers OPEN, as they come down over a part (ADR-265): a box around the housing
 * and the links, and two fingers, or the cups. mm from the flange, kg. `left` = what of the real hand stands outside it, and which number was
 * measured on the drawing because none is written, said where it is taken.
 * A hand whose drawing does not state enough has none: VG10 gives no cup height, and its cups are on arms that are turned by hand.
 */
const jawShape = (/** @type {any} */ { mass, box: [x, y, z], finger: [length, thickness, width], look, swing, why, left, source }) => Object.freeze({
  read: READ_2027, why, left, source,
  values: { mass, position: { z: tenth(z + length) }, hand: { body: { kind: HAND_BODY_KIND.BOX, size: [x, y, tenth(z)] }, fingers: { length, thickness, width }, look, ...(swing ? { swing } : {}) } },
})
const cupShape = (/** @type {any} */ { mass, box, cup, left, source }) => Object.freeze({
  read: READ_2027, left, source, values: { mass, position: { z: tenth(box[2] + cup) }, hand: { body: { kind: HAND_BODY_KIND.BOX, size: box }, cupHeight: cup } },
})
/** The two versions of a hand on links: as it stands open (ADR-265), and with the way its tips go as it closes (ADR-266). */
const linked = (/** @type {any} */ o) => Object.freeze([
  jawShape({ ...o, look: HAND_LOOK.LINKS, swing: undefined, why: SIZE, left: o.left[0] }),
  jawShape({ ...o, look: HAND_LOOK.LINKS, why: SWING, left: o.left[1] }),
])
/** What the coupling adds between the flange and the hand: the manual's TCP, 174 and 244, over its greatest height, 162.8 and 232.8. */
const COUPLING = 11.2
const ROBOTIQ_DRAWING = { ...ROBOTIQ, title: 'Robotiq 2F-85 / 2F-140 manual, Fig. 5-1 to 5-4 and 5.2.3' }
const SIZE = 'The size of the housing and the fingers, the mass, and how the fingers move'
const SWING = 'The fingertips come further out as the hand closes, and the checks count it'
const KNUCKLE = 'The knuckle behind each finger, 11.4 mm out and 13.5 mm up from the housing, is left out.'
const LINK_85 = 'The length of the link is from the ROS-Industrial description of the hand, for the manual does not give it.'
const RG2 = 'https://onrobot.com/storage/datasheets/rg2/datasheet_rg2_v1.8_en.pdf'
const RG2_LEFT = 'without rubber tips.'
const RG2_OUT = 'The Quick Changer on the flange is left out, for the datasheet does not give its height, and so are the joints beside the top of each finger.'
const CHANGER = 'The Quick Changer on the flange is left out, for the datasheet does not give its height.'
const SGS = { title: 'Convum SGS series catalogue, outline drawing and mass table', url: 'https://www.convum.co.jp/product/catalog/sgs-j.pdf' }
const FMG = { title: 'Schmalz Matrix Area Grippers FMG 180 × 60 data sheet, design and technical data', url: 'https://pimmedia.schmalz.com/MAM_Library/Dokumente/Datenblatt_Produktfamilie/0_/062/06292/Datasheet_Matrix%20Area%20Grippers%20FMG_en-EN.pdf' }

/** One pad of the SGS: the silencer stands out on one side, 54 mm from the middle on the drawing, and the box reaches as far on the other. */
const sgs = (/** @type {string} */ pad, /** @type {number} */ cupDiameter, /** @type {number} */ cup, /** @type {number} */ mass) => row({
  id: `convum-sgs-${pad.toLowerCase()}`, label: `Convum SGS ${pad}`, facts: { cupDiameter }, isNew: true, missing: null, source: SGS,
  note: `One pad, ${cupDiameter} mm, with its ejector; not the swivelling kinds.`,
  shapes: [cupShape({ mass, box: [108, 58, 48.5], cup, source: SGS, left: 'The silencer stands out on one side only: the housing is taken as wide on both. How far it does is measured on the drawing.' })],
})
/** The cups of an FMG come 10 mm out to hold: they are taken so all the time. */
const fmg = (/** @type {number} */ n, /** @type {number} */ cupDiameter, /** @type {object} */ cups, /** @type {number} */ cup, /** @type {number} */ mass) => row({
  id: `schmalz-fmg-${n}-${cupDiameter}`, label: `Schmalz FMG ${n} ⌀${cupDiameter}`, facts: { cupDiameter, cups }, isNew: true, missing: null, source: FMG,
  note: `${n} cups of ${cupDiameter} mm on 180 × 60 mm. Each can be turned on alone; the checks want all of them on the part.`,
  shapes: [cupShape({ mass, box: [180, 60, 130 - cup], cup, source: FMG, left: 'With the cups out, 10 mm further than at rest. The height of the cups is measured on the drawing. The plate to the flange is the user’s own and is left out; the plug stands 13 mm up beside it.' })],
})

/** A pneumatic gripper on rails, its jaws straight: the numbers are all on the maker's drawing but where `left` says otherwise. */
const air = (/** @type {any} */ { id, label, open, note, mass, box, finger, left, source }) => row({
  id, label, facts: { minOpening: open[0], maxOpening: open[1] }, isNew: true, note, missing: null, source,
  shapes: [jawShape({ mass, box, finger, look: HAND_LOOK.RAIL, left, source })],
})
const OWN_FINGERS = 'With its own jaws alone: the fingers that hold the part are the user’s to make, so put in yours.'
const NO_PLATE = `${OWN_FINGERS} The plate to the flange, the sensors and the air tubes are left out.`
const MHZ2 = { title: 'SMC MHZ2 series catalogue, dimensions and weight', url: 'https://ca01.smcworld.com/catalog/en/rotary_airchuck/MHZ_2-E/7-6-3-p0469-0549-MHZ_en/data/7-6-3-p0469-0549-MHZ_en.pdf' }
const RMH = { title: 'SMC RMHZ2 / RMHF2 catalogue S160-7, outline drawing and specifications', url: 'https://ca01.smcworld.com/catalog/New-products/mpv/S160-7-RMH/data/S160-7-RMH.pdf' }
const RMH_LEFT = `${OWN_FINGERS} The connector stands out on one side only: the housing is taken as wide on both, and how far that is from the middle is measured on the drawing. The cover and the cable are left out.`
/** @param {string} page  the page of CKD's own catalogue, as its viewer numbers it */
const ckd = (/** @type {string} */ title, page) => ({ title: `CKD Pneumatic Cylinders 5 catalogue, ${title}`, url: `https://www.ckd.co.jp/kiki/en/digitalcatalog/rj_006aa/pdf/${page}.pdf` })
const AIR_JAWS = Object.freeze([
  air({ id: 'smc-mhz2-16', label: 'SMC MHZ2-16D', open: [14.9, 20.9], note: 'Air, stroke 6 mm.', mass: 0.115, box: [38, 23.6, 52.3], finger: [15, 5, 8], left: NO_PLATE, source: MHZ2 }),
  air({ id: 'smc-mhz2-20', label: 'SMC MHZ2-20D', open: [16.3, 26.3], note: 'Air, stroke 10 mm.', mass: 0.23, box: [50, 27.6, 64.8], finger: [20, 8, 10], left: NO_PLATE, source: MHZ2 }),
  air({ id: 'smc-mhz2-25', label: 'SMC MHZ2-25D', open: [19.3, 33.3], note: 'Air, stroke 14 mm.', mass: 0.42, box: [63, 33.6, 77.7], finger: [25, 10, 12], left: NO_PLATE, source: MHZ2 }),
  air({ id: 'smc-rmhz2', label: 'SMC RMHZ2', open: [20, 34], note: 'Air, for a robot’s flange, stroke 14 mm.', mass: 0.638, box: [63, 74, 115.5], finger: [22.5, 8, 12], left: RMH_LEFT, source: RMH }),
  air({ id: 'smc-rmhf2', label: 'SMC RMHF2', open: [0, 64], note: 'Air, for a robot’s flange, stroke 64 mm.', mass: 0.945, box: [142, 74, 80.1], finger: [9.2, 39.4, 27], source: RMH,
    left: `${RMH_LEFT} Its jaws are flat plates, and how far they stand out of the housing is measured too.` }),
  air({ id: 'ckd-lsh-a16', label: 'CKD LSH-A16D1-HP1', open: [14.9, 20.9], note: 'Air, stroke 6 mm.', mass: 0.135, box: [44, 23.6, 52.3], finger: [15, 5, 8], left: NO_PLATE, source: ckd('LSH-A-HP1 outline drawing', '0071') }),
  air({ id: 'ckd-lsh-a20', label: 'CKD LSH-A20D1-HP1', open: [16.3, 26.3], note: 'Air, stroke 10 mm.', mass: 0.275, box: [58, 27.6, 64.8], finger: [20, 8, 12], left: NO_PLATE, source: ckd('LSH-A-HP1 outline drawing', '0072') }),
  air({ id: 'ckd-lsh-a25', label: 'CKD LSH-A25D1-HP1', open: [19.3, 33.3], note: 'Air, stroke 14 mm.', mass: 0.49, box: [72, 33.6, 77.7], finger: [25, 10, 12], left: NO_PLATE, source: ckd('LSH-A-HP1 outline drawing', '0073') }),
  air({ id: 'ckd-rlsh', label: 'CKD RLSH-A20D1 (UR)', open: [16.3, 34.3], note: 'Air, for a robot’s flange, stroke 18 mm.', mass: 0.8, box: [97.4, 76, 121.6], finger: [20.4, 8, 12], source: ckd('RLSH-UR external dimensions', '0573'),
    left: `${OWN_FINGERS} The cable’s root stands out on one side only: the housing is taken as wide on both, measured on the drawing. The cable, and the 6 mm of the robot flange piece that goes round the robot’s own flange, are left out.` }),
  air({ id: 'ckd-rhlf', label: 'CKD RHLF-16CS (UR, Y2)', open: [54.4, 86.4], note: 'Air, for a robot’s flange, stroke 32 mm, with CKD’s attachments for testing.', mass: 1.05, box: [138, 79, 109.4], finger: [22.4, 11.2, 34], source: ckd('RHLF-UR external dimensions', '0575'),
    left: 'The attachments are resin, for trying a grip. Their arms, 15 mm deep, are taken as part of the housing; that depth and the thickness of the fingers are measured on the drawing. The cable, and the 6 mm that goes round the robot’s own flange, are left out.' }),
])

/** `facts` are the keys of a tcp's `hand` declaration that this device fixes; `shapes` its versions with a size; `isNew`: the list never had it without one. */
export const HAND_DEVICE_PRESETS_BY_KIND = Object.freeze({
  [GRIPPER_KIND.PARALLEL_JAW]: Object.freeze([
    row({ id: 'robotiq-2f85',  label: 'Robotiq 2F-85',  facts: { maxOpening: 85 },  note: 'Stroke 85 mm.',  missing: ROBOTIQ_MISSING, source: ROBOTIQ,
      shapes: linked({ mass: 0.921, box: [152.4, 75, 111.3 + COUPLING], finger: [38, 7.8, 22], swing: { link: 57.1, travel: 13.5 }, source: ROBOTIQ_DRAWING,
        left: [`Open, with its coupling. Closing, the tips come up to 13.5 mm further out. ${KNUCKLE}`, `With its coupling. ${KNUCKLE} ${LINK_85} Only the parallel grip: how the fingers wrap round a part is not told.`] }) }),
    row({ id: 'robotiq-2f140', label: 'Robotiq 2F-140', facts: { maxOpening: 140 }, note: 'Stroke 140 mm.', missing: ROBOTIQ_MISSING, source: ROBOTIQ,
      shapes: linked({ mass: 1.013, box: [207, 75, 144.2 + COUPLING], finger: [65.5, 7.8, 27], swing: { link: 100, travel: 23.1 }, source: ROBOTIQ_DRAWING,
        left: [`Open, with its coupling. Closing, the tips come up to 23.1 mm further out. ${KNUCKLE}`, `With its coupling. ${KNUCKLE} ${LINK_85} Only the parallel grip: how the fingers wrap round a part is not told.`] }) }),
    row({ id: 'onrobot-rg2',   label: 'OnRobot RG2',    facts: { minOpening: 0, maxOpening: 110 }, note: 'Total stroke 0–110 mm.', missing: null,
      source: { title: 'OnRobot RG2 datasheet v1.8', url: RG2 },
      shapes: linked({ mass: 0.78, box: [149, 36, 131.4], finger: [42.6, 7, 11.6], swing: { link: 55, travel: 39.2 }, source: { title: 'OnRobot RG2 datasheet v1.8, 1.3 and the work range', url: RG2 },
        left: [`Open, ${RG2_LEFT} Closing, the tips come up to 39 mm further out. ${RG2_OUT}`, `The hand ${RG2_LEFT} ${RG2_OUT}`] }) }),
    row({ id: 'zimmer-gep2010', label: 'Zimmer GEP2010', facts: { minOpening: 12.8, maxOpening: 32.8 }, isNew: true, note: '10 mm stroke per jaw.', missing: null,
      source: { title: 'Zimmer GEP2010IL data sheet, technical drawing', url: 'https://www.zimmer-group.com/fileadmin/pim/MER/GD/PG/MER_GD_PG_GEP2010IL-00-A__SEN__APD__V1.pdf' },
      shapes: [jawShape({ mass: 0.31, box: [68.8, 26, 78], finger: [21.5, 10.5, 10], look: HAND_LOOK.RAIL, source: { title: 'Zimmer GEP2010IL data sheet, technical drawing', url: 'https://www.zimmer-group.com/fileadmin/pim/MER/GD/PG/MER_GD_PG_GEP2010IL-00-A__SEN__APD__V1.pdf' },
        left: 'With its own jaws alone: fingers are the user’s to make, up to 80 mm long, so put in yours. The plug stands out 7.5 mm on one side only: the housing is taken as wide on both.' })] }),
    ...AIR_JAWS,
  ]),
  [GRIPPER_KIND.SUCTION]: Object.freeze([
    ...[15, 30, 40].map(d => row({ id: `onrobot-vg10-${d}`, label: `OnRobot VG10 ⌀${d}`, facts: { cupDiameter: d }, note: `One cup, external diameter ${d} mm.`, missing: null, source: VG10 })),
    row({ id: 'onrobot-vgc10', label: 'OnRobot VGC10', facts: { cupDiameter: 30, cups: { x: 2, y: 2, pitchX: 35, pitchY: 35 } }, isNew: true, note: 'Four cups of 30 mm in its own holes.', missing: null, source: VGC10,
      shapes: [cupShape({ mass: 0.814, box: [100, 100, 74.8], cup: 26.7, source: VGC10, left: `The height of the cups is measured on the drawing. ${CHANGER}` })] }),
    row({ id: 'onrobot-vgp20', label: 'OnRobot VGP20', facts: { cupDiameter: 40, cups: { x: 4, y: 4, pitchX: 75, pitchY: 48 } }, isNew: true, note: 'Sixteen cups of 40 mm in four channels. Each channel can be turned on alone; the checks want all the cups on the part.', missing: null, source: VGP20,
      shapes: [cupShape({ mass: 2.55, box: [264, 184, 63], cup: 29, source: VGP20, left: `The height of the cups and how far apart they are is measured on the drawing. ${CHANGER}` })] }),
    sgs('PJG60', 60, 22.5, 0.477), sgs('PJG80', 80, 23.5, 0.52), sgs('PBG75', 75, 43.5, 0.527),
    fmg(12, 20, { x: 6, y: 2, pitchX: 30, pitchY: 30 }, 24, 0.985), fmg(3, 50, { x: 3, y: 1, pitchX: 60 }, 28, 0.87), fmg(2, 100, { x: 2, y: 1, pitchX: 120 }, 30, 0.99),
  ]),
})

/** The keys a device's row decides: one it does not state is taken off, not kept from the last device. */
const DECIDED_KEYS = Object.freeze({
  camera: Object.freeze(['fovHalfAngles', 'fovHalfAngle', 'resolution', 'depthRange']),
  [GRIPPER_KIND.PARALLEL_JAW]: Object.freeze(['maxOpening', 'minOpening']),
  [GRIPPER_KIND.SUCTION]: Object.freeze(['cupDiameter', 'cups']),
})

/**
 * @param {string} kind  a `GRIPPER_KIND` value
 */
export function handDevicePresetsFor(kind) {
  const presets = HAND_DEVICE_PRESETS_BY_KIND[kind]
  if (!presets) throw new Error(`DevicePresets: undeclared hand kind "${kind}" — add a row to HAND_DEVICE_PRESETS_BY_KIND`)
  return presets
}

/**
 * The declaration with this device's values. What the device does not decide
 * (finger clearance, the hand's shape) stays as it was; how the last one's tips come out as it closes does not (ADR-266).
 *
 * @param {'camera'|string} subject  'camera', or the hand's `GRIPPER_KIND`
 * @param {object} declaration
 * @param {{facts: object}} preset
 */
export function withDevice(subject, declaration, preset) {
  const next = { ...declaration }
  for (const key of [...DECIDED_KEYS[subject], 'swing']) delete next[key]
  return { ...next, ...JSON.parse(JSON.stringify(preset.facts)) }
}

/**
 * The device whose values the declaration holds now, or null — derived, so an
 * edited field is no longer that device.
 * @param {'camera'|string} subject
 * @param {object} declaration
 * @param {ReadonlyArray<object>} presets
 */
export function matchingDevice(subject, declaration, presets) {
  const same = (a, b) => a === b || (!!a && !!b && typeof a === 'object' && typeof b === 'object'
    && Object.keys({ ...a, ...b }).every(k => a[k] === b[k]))
  return presets.find(p => DECIDED_KEYS[subject].every(k => same(declaration?.[k], p.facts[k]))) ?? null
}
