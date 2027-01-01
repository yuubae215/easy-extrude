<div align="center">

# Tutti Cell

Robot, gripper and camera, settled together.

**Move the robot, and the camera loses sight of the part. Fix the camera, and the arm hits the tray. Change the gripper, and the part slips on the way.**

Decide them together instead: change one value, see every requirement answer at once, and get a change that makes them all pass. In your browser.

[![Live Demo](https://img.shields.io/badge/demo-live-brightgreen?style=for-the-badge&logo=githubpages)](https://yuubae215.github.io/easy-extrude/)
[![License](https://img.shields.io/github/license/yuubae215/easy-extrude?style=for-the-badge)](LICENSE)

<img src="docs/media/hero-together.gif" alt="Open a robot cell → 5 of 11 requirements say yes → change the 2 values the app found → all 11 say yes → watch the arm run one cycle" width="880">

<sub>Recorded from the real app with <a href="tools/screencast/README.md"><code>pnpm screencast</code></a>.</sub>

</div>

---

## What it's for

Lay out a robot work cell in 3D, check what the robot can reach, the gripper can hold and the camera can see, and decide the values together until every requirement passes.

For people planning a robot work cell — where the robot, the parts and the stations go, and whether that layout does what the cell needs.

```mermaid
flowchart LR
  A["Lay out the cell in 3D<br/>boxes, robot, zones"] --> B["Write down the requirements<br/>a requirements file"]
  B --> C["Check the layout<br/>conflicts, reach, open questions"]
  C -- adjust --> A
```

You can start from either end: model first and add requirements later, or pick a requirements template and lay the cell out to meet it. Until a requirements file is open, the app shows **Not checked yet** — that is the normal starting state, not an error.

---

## Getting Started

### 0 commands — just open it

**[yuubae215.github.io/easy-extrude →](https://yuubae215.github.io/easy-extrude/)**

Do what the film above does:

1. Close the Home screen, then **Start ▾ → From a requirements template (New Project) → Robot Cell — Decide Together**.
2. Read the answers for the camera, the hand and the arm. 5 of 11 say yes.
3. Press **Try these**. The app found the fewest values to change, and now all 11 say yes.
4. Press **Cycle** and watch the arm pick the part and carry it across. Then move any slider and see which answers change.

To draw a shape of your own, press `Shift+A` → Sketch, drag on the ground, `Enter`, drag up, `Enter`. That's a solid.

Works on desktop and mobile — nothing to install.

### 2 commands — run it locally

```bash
git clone https://github.com/yuubae215/easy-extrude.git && cd easy-extrude
pnpm install && pnpm dev     # → http://localhost:5173/easy-extrude/
```

Needs Node.js ≥ 20 and pnpm ≥ 10. No backend, no GPU drivers, no build step.

<details>
<summary><b>Want the full stack?</b> (scene persistence, grasp search)</summary>

```bash
cd core && uv sync --extra dev --extra serve && cd ..   # once — needs uv
pnpm dev:stack                                          # core API + BFF + Vite
```

`pnpm dev:stub` tries the grasp-search screens with no backend at all (the live demo runs this way).

</details>

---

## What you can do

- **Model** — sketch → extrude, push faces (`E`), grab (`G`), duplicate, full undo/redo
- **Bring in a part** — open a STEP file from your CAD tool (`Shift+A` → Import STEP); it is read on your device and never uploaded
- **Measure** — a distance, an edge, a gap between faces, a diameter (`M`); a kept measurement follows what it measures
- **Lay out a work cell** — start from process-layout templates; place zones, routes and frames; declare how things relate to each other
- **Ask a robot** — declare a part, a gripper and a camera, and the grasp-search backend answers where and how the robot can pick it — and *why not* when it can't, with a 3D replay
- **Decide values by trying them** — move one value or several, see at once which checks say yes, then approve; who approved, when and on what condition stays in the file
- **Let an AI look for values** — connect Claude to the [MCP server](mcp/README.md); it tries values, the hands, cameras and arms of the equipment list, and other places for the things you allow to move, against every check and leaves proposals in a copy of your file, and you compare and decide in the app
- **Save and hand on** — keep the project as a file, or export the shapes as STEP and the flow of parts as a diagram
- **Generate scenes from a file** — a declarative Layout DSL with a CLI, a REST API and an optional natural-language front end ([ADR-045](docs/adr/ADR-045-external-layout-api.md))

Coordinates follow ROS ([REP-103](https://www.ros.org/reps/rep-0103.html)): +X forward, +Y left, +Z up, in millimetres.

---

## How do I …?

<table>
<tr>
<td align="center"><a href="docs/HELP.md#turn-move-and-zoom-the-view"><img src="docs/help/view-finger-1.svg" width="200" alt="A finger turns the view of a box"></a><br><a href="docs/HELP.md#turn-move-and-zoom-the-view">Turn, move and zoom the view</a></td>
<td align="center"><a href="docs/HELP.md#change-the-shape-of-a-box"><img src="docs/help/pull-finger-2.svg" width="200" alt="The top face of a box is pulled up"></a><br><a href="docs/HELP.md#change-the-shape-of-a-box">Change the shape of a box</a></td>
<td align="center"><a href="docs/HELP.md#hand-things-on-to-the-next-robot-or-person"><img src="docs/help/flow-next-finger-1.svg" width="280" alt="A robot puts things on a pallet and a person takes them from it"></a><br><a href="docs/HELP.md#hand-things-on-to-the-next-robot-or-person">Hand things on to the next robot or person</a></td>
</tr>
</table>

**[All of the help, with a mouse and on a phone →](docs/HELP.md)** · **[日本語](docs/HELP.ja.md)** It is in the app too: press **Help**, or `?`.

---

## Learn more

| | |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How it's built — frontend → contract → backend |
| [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) | What the data is and what points at what, as diagrams (in Japanese) |
| [`docs/HELP.md`](docs/HELP.md) | How to do things in the app, with pictures |
| [`docs/EVENTS.md`](docs/EVENTS.md) | All keyboard shortcuts and gestures |
| [`docs/adr/`](docs/adr/) | Why it's built that way (Architecture Decision Records) |
| [`core/README.md`](core/README.md) | The Python grasp-search engine |
| [`CLAUDE.md`](CLAUDE.md) | Rules to read before contributing |

## License

[MIT](LICENSE) — © yuubae215
