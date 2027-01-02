# MCP server: an AI looks for values, you decide

Connect an AI app on your computer (Claude Code, Claude Desktop) to your work cells. The AI tries values, asks every requirement and check at once, and leaves the sets worth comparing in **a copy** of your file. You open the copy in easy-extrude, also on a phone, and decide. Your own file is never changed. Design: [ADR-263](../docs/adr/ADR-263-an-ai-tries-values-and-a-person-decides.md).

## Set up

Needs Node.js ≥ 20, pnpm ≥ 10 and this repository (`git clone`, then `pnpm install`).

Put the files the AI may read in one folder. In the app, **Save → Save project** makes such a file. To try it first, copy `examples/cell_together_context.json` there.

**Claude Code**

```bash
claude mcp add easy-extrude -- node /path/to/easy-extrude/mcp/index.js --dir /path/to/cells
```

**Claude Desktop** — Settings → Developer → Edit Config, then restart the app:

```json
{
  "mcpServers": {
    "easy-extrude": {
      "command": "node",
      "args": ["/path/to/easy-extrude/mcp/index.js", "--dir", "/path/to/cells"]
    }
  }
}
```

`--dir` may be given more than once. Nothing outside these folders can be read or written.

## Ask

> In cell_together_context.json, find two sets of values where every answer is yes, or as many as possible. Keep the opening at 130 mm or less. Leave both for me to compare.

Then open the new file (`cell_together_context.ai-1.json`) in the app with **Open → Open project** and press **Try values together**. The sets stand there as A, B, …, each with a note that begins with `AI:`.

## Try another hand

> Which hands of the list can take the part in cell_together_context.json? Try them all, look for values for the best ones, and leave me one copy for each.

`try_equipment` goes from close up to far off: the part and the hand first, then what the camera sees, what the arm can do, what stands around. A hand that cannot hold the part is not helped by anything farther out, so the AI leaves it and searches on with the others. The length, the opening and the cups are then the hand's own numbers and do not move.

**Your own list counts too**: in the app, **Equipment → Save the list**, and put the file in the folder. An air gripper of the built-in list has no fingers of its own; a version with your fingers is what you want to be tried.

With a hand or a camera, `keep_values` writes one copy for each hand. In the copy the cell has that hand, the values that stand for its numbers have them, and a decision on them is open again. Design: [ADR-267](../docs/adr/ADR-267-a-device-of-the-list-is-tried-from-close-up.md).

**Then the camera.** Ask for the cameras with the hand that was found. A resolution or a width of view is worked out again for each camera. That needs the requirement to say which picture it counts (`kpi.shows`, as in the examples); without it the answer is "cannot tell", never a yes that was meant for the camera before. Design: [ADR-268](../docs/adr/ADR-268-a-camera-is-tried-with-its-own-picture.md).

## The arm, or what stands around it

> The arm stays a UR5e where it is. The conveyor may come up to 300 mm nearer or go 100 mm away, and the tray may slide on the bench. Everything else stays. Find a layout where every answer is yes.

Say **which things may move and how far**: only those are searched, and other values stay unless you name them. Each way becomes a value that is 0 where the thing stands now, so you can slide it in the copy too. Things keep 10 mm of room, stay on what they stand on, and nothing is turned. One or two things at a time: with more, 45 s is often too short.

When the arm is still to be chosen, ask to compare the arms. There are two, UR5e and UR20. Design: [ADR-269](../docs/adr/ADR-269-the-arm-or-what-stands-around-it.md).

The list states no greatest grip force and no payload, and nothing checks them. Compare with the data sheet.

## Tools

| Tool | What it does | Writes |
|---|---|---|
| `list_cells` | The files in the folders | – |
| `read_cell` | The values, their ranges, every answer now, what nobody has measured | – |
| `try_values` | Every answer with other values | – |
| `find_values` | The fewest changes that make every answer yes; up to 45 s | – |
| `try_equipment` | Puts the hands, the cameras or the arms of the equipment list into the cell in turn, and says how far each one gets | – |
| `keep_values` | Leaves sets of values, each with a note | a new copy |

`try_values`, `find_values` and `keep_values` take `equipment`, such as `{"hand": "Robotiq 2F-140"}`, to ask the same with that hand, with `camera` and `arm` beside it for more than one. They also take `move`, the things that may go to another place.
A range drawn in the app (`Draw where it may stand`, ADR-270) is the range of those values, so nothing outside it is tried or proposed.

There is no tool that decides or approves.

## What it does not do

- It does not run on a phone or from claude.ai in a browser: the server runs on your computer.
- It moves values, exchanges the hand, the camera or the arm, and moves the things you allow. It does not add things to the cell or turn them.
