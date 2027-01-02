# Files written by older versions of the app

Each file here was written by the code of its time: that commit's own classes and its own
`exportScene` or `DocBuilder` were run, and the result kept. They are not edited to follow
later changes. That is what makes them different from `examples/`, which moves with the app.

| File | Written by |
|------|------------|
| `scene-1.0.json` | `c0d87de4` (2026-04-01). Its exporter did not write the shape of an imported mesh. |
| `scene-1.1.json` | `2c9f2d3c` (2026-04-10) |
| `scene-1.2.json` | `d30816c6` (2026-05-08). Links say `linkType`; one says the retired `adjacent`. |
| `scene-1.3.json` | `219115bb` (2026-10-25). One link says the retired `above`. |
| `scene-1.4.json` | `b9cc9e15` (2026-12-26). The measurement does not say what it measures. |
| `scene-1.5-first.json` | `ff7efffd` (2026-12-30), the last 1.5 before ADR-242: a mesh is under `geometry`, a box has only `vertices`. |
| `scene-1.5.json` | `392a221c` (2027-01-02), the last 1.5 before ADR-275: its `palletizing_station` example, compiled. The hand hangs under the robot's base and says `mountedOn`; the camera hangs under the hand. |
| `context-0.5.ctx.json` | `ce275480` (2026-10-11), with that commit's `layout/1.0` conveyor template. |
| `context-0.6.ctx.json` | `699b8afb` (2026-10-21), the same. |
| `context-0.7.ctx.json` | `392a221c` (2027-01-02): its example for deciding values together. The robot has no flange, and the camera's height takes the hand's length away again. |

Only `exportedAt` was set to a fixed date. The contents were made for this folder; no file here came
from a person's own project.

`src/OldFiles.test.js` asks that every version the app says it reads has a file (0.1 to 0.4 are in
`examples/`), and `e2e/old-files.spec.js` opens them in the app. When the version goes up, write a file
with the last commit of the old version and put it here.
