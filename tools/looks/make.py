"""The looks of the things in a cell, made in SolidCraft (ADR-264). `python tools/looks/make.py` writes public/looks/*.glb.

Every look stands on z = 0 about the middle of the box the checks judge, in mm, and must stay inside that box and reach
each of its sides: `src/domain/bodyLooks.test.js` asks it of the files. A tray's look must leave its cavity empty.
Nothing here is a maker's shape: the numbers are ours. Needs `pip install solidcraft==0.79.0` (it runs without a window).
"""
import json, pathlib, struct, sys, tempfile
import solidcraft as sc

OUT = pathlib.Path(__file__).parents[2] / "public/looks"
# How bright a part is beside the plain body colour (linear). Shades only: colour says a state (ADR-100).
LIGHT, MID, DARK = 1.0, 0.45, 0.13


class Look:
    def __init__(self, d):
        self.d, self.cmd, self.shades = d, d.cmd.solid, {}

    def box(self, name, shade, size, center):
        self.cmd.box(length=size[0], width=size[1], height=size[2], center=center, body_name=name)
        self.shades[name] = shade

    def rod(self, name, shade, d, h, base, axis="Z"):
        self.cmd.cylinder(diameter=d, height=h, base=base, axis=axis, body_name=name)
        self.shades[name] = shade

    def cut(self, name, size, center):
        self.cmd.box(length=size[0], width=size[1], height=size[2], center=center, operation="cut", targets=[name])

    def round(self, edges, r):
        self.cmd.fillet(edges=edges, radius=r)

    def leg(self, name, x, y, top, s=40):
        """A profile rail with a groove on each side, on a foot that can be screwed up and down."""
        low, mid = 26, (26 + top) / 2
        self.box(name, MID, (s, s, top - low), [x, y, mid])
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            self.cut(name, (10 if dx else 8, 10 if dy else 8, top - low), [x + dx * s / 2, y + dy * s / 2, mid])
        self.rod(f"{name} foot", DARK, 34, 8, [x, y, 0])
        self.rod(f"{name} stem", DARK, 12, low - 8, [x, y, 8])


def corners(x, y, z):
    return [[a * x, b * y, z] for a in (1, -1) for b in (1, -1)]


def bench(k):
    L, W, H = 560, 460, 340
    k.box("Top", LIGHT, (L, W, 24), [0, 0, H - 12])
    k.round(corners(L / 2, W / 2, H - 12), 14)
    x, y = L / 2 - 35, W / 2 - 35
    for i, (a, b, _) in enumerate(corners(x, y, 0)):
        k.leg(f"Leg {i}", a, b, H - 24)
    for s in (1, -1):
        for z in (H - 44, 86):
            k.box(f"Long {s} {z}", MID, (L - 110, 30, 40), [0, s * y, z])
            k.box(f"Short {s} {z}", MID, (30, W - 110, 40), [s * x, 0, z])
    k.box("Shelf", LIGHT, (L - 90, W - 90, 6), [0, 0, 109])


def conveyor(k):
    L, W, H, r, belt = 560, 300, 340, 26, 124
    end = L / 2 - r
    k.box("Belt", DARK, (2 * end, belt, 2 * r), [0, 0, H - r])
    for s in (1, -1):
        k.cmd.cylinder(radius=r, height=belt, base=[s * end, -belt / 2, H - r], axis="Y", operation="join", targets=["Belt"])
    wide = W / 2 - 4 - belt / 2 - 1      # what stands beside the belt, and carries the guides
    for s in (1, -1):
        y = s * (belt / 2 + 1 + wide / 2)
        k.box(f"Side {s}", LIGHT, (L, wide, 64), [0, y, H - 32])
        k.round([[a * L / 2, y, z] for a in (1, -1) for z in (H, H - 64)], 14)
        for a in (1, -1):
            k.rod(f"Bearing {s} {a}", DARK, 30, 4, [a * end, W / 2 - 4 if s > 0 else -W / 2, H - 32], "Y")
    x, y = 190, W / 2 - 36
    for i, (a, b, _) in enumerate(corners(x, y, 0)):
        k.leg(f"Leg {i}", a, b, H - 64)
    for s in (1, -1):
        k.box(f"Cross {s}", MID, (30, W - 112, 30), [s * x, 0, 90])
        k.box(f"Long {s}", MID, (2 * x - 40, 24, 30), [0, s * y, 90])
    k.box("Gearbox", MID, (84, 84, 84), [60, 0, H - 2 * r - 44])
    k.rod("Motor", DARK, 76, 130, [-112, 0, H - 2 * r - 44], "X")


def pedestal(k):
    L, H, post = 300, 400, 180
    k.box("Foot", MID, (L, L, 16), [0, 0, 8])
    k.round(corners(L / 2, L / 2, 8), 12)
    k.box("Post", LIGHT, (post, post, H - 36), [0, 0, 16 + (H - 36) / 2])
    k.round(corners(post / 2, post / 2, H / 2), 16)
    k.box("Head", MID, (250, 250, 20), [0, 0, H - 10])
    k.round(corners(125, 125, H - 10), 12)
    for i, (a, b, _) in enumerate(corners(126, 126, 0)):
        k.rod(f"Bolt {i}", DARK, 22, 12, [a, b, 16])
    for i, (a, b) in enumerate(((1, 0), (-1, 0), (0, 1), (0, -1))):
        out, at = 44, post / 2 + 22
        k.box(f"Rib {i}", MID, (out if a else 10, out if b else 10, 90), [a * at, b * at, 61])
        k.cmd.chamfer(edges=[[a * (post / 2 + out), b * (post / 2 + out), 106]], distance=38)


def tray(k):
    L, W, H, inner = 420, 320, 140, (400, 300)
    k.box("Tray", LIGHT, (inner[0] + 8, inner[1] + 8, H - 2), [0, 0, H / 2 + 1])
    k.box("Rim", LIGHT, (L, W, 16), [0, 0, H - 8])
    k.round(corners(L / 2, W / 2, H - 8), 10)
    k.box("Skirt", MID, (L - 6, W - 6, 9), [0, 0, 4.5])
    k.round(corners(L / 2 - 3, W / 2 - 3, 4.5), 8)
    for name in ("Tray", "Rim"):
        k.cut(name, (*inner, 200), [0, 0, 110])
    for s in (1, -1):
        k.cut("Tray", (30, 110, 24), [s * inner[0] / 2, 0, 104])      # where a hand takes it
        for i, x in enumerate((-160, -80, 0, 80, 160)):
            k.box(f"Rib {s} {i}", MID, (6, 4, H - 25), [x, s * (inner[1] / 2 + 6), 9 + (H - 25) / 2])
        for i, y in enumerate((-110, 110)):
            k.box(f"End rib {s} {i}", MID, (4, 6, H - 25), [s * (inner[0] / 2 + 6), y, 9 + (H - 25) / 2])


def guide(k):
    L, W, H = 560, 10, 40
    k.box("Rail", LIGHT, (L, W, 24), [0, 0, H - 12])
    k.round([[a * L / 2, 0, z] for a in (1, -1) for z in (H, H - 24)], 8)
    for i, x in enumerate((-220, 0, 220)):
        k.box(f"Post {i}", DARK, (26, 8, H - 24), [x, 0, (H - 24) / 2])


def read_obj(path, shades):
    """Corners with a direction and a shade each, and the triangles between them."""
    at, to, seen, corners_, faces, shade = [], [], {}, [], [], None
    for line in path.read_text().splitlines():
        key, _, rest = line.partition(" ")
        if key == "v": at.append(tuple(round(float(x), 3) + 0.0 for x in rest.split()))
        elif key == "vn": to.append(tuple(float(x) for x in rest.split()))
        elif key == "o": shade = shades[rest]
        elif key == "f":
            face = []
            for word in rest.split():
                v, _, n = word.split("/")
                corner = (at[int(v) - 1], tuple(round(x * 127) for x in to[int(n) - 1]), round(shade * 255))
                if corner not in seen:
                    seen[corner] = len(corners_)
                    corners_.append(corner)
                face.append(seen[corner])
            faces.append(face)
    return corners_, faces


def write_glb(path, corners_, faces):
    """One mesh, in mm with z up as the app has it; the node turns it to what other viewers expect."""
    wide = len(corners_) > 65535
    parts = [b"".join(struct.pack("<3f", *p) for p, _, _ in corners_), b"".join(struct.pack("<3bx", *n) for _, n, _ in corners_),
             b"".join(struct.pack("<4B", s, s, s, 255) for _, _, s in corners_), b"".join(struct.pack("<3I" if wide else "<3H", *f) for f in faces)]
    views, offset = [], 0
    for i, b in enumerate(parts):
        views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(b), "target": 34963 if i == 3 else 34962, **({"byteStride": [12, 4, 4][i]} if i < 3 else {})})
        offset += len(b)
    n, axis = len(corners_), list(zip(*(p for p, _, _ in corners_)))
    doc = {"asset": {"version": "2.0", "generator": "easy-extrude tools/looks"}, "scene": 0, "scenes": [{"nodes": [0]}],
           "nodes": [{"mesh": 0, "name": path.stem, "rotation": [-0.7071068, 0, 0, 0.7071068], "scale": [0.001] * 3}],
           "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "COLOR_0": 2}, "indices": 3}]}],
           "accessors": [{"bufferView": 0, "componentType": 5126, "count": n, "type": "VEC3", "min": [min(a) for a in axis], "max": [max(a) for a in axis]},
                         {"bufferView": 1, "componentType": 5120, "normalized": True, "count": n, "type": "VEC3"},
                         {"bufferView": 2, "componentType": 5121, "normalized": True, "count": n, "type": "VEC4"},
                         {"bufferView": 3, "componentType": 5125 if wide else 5123, "count": 3 * len(faces), "type": "SCALAR"}],
           "bufferViews": views, "buffers": [{"byteLength": offset + -offset % 4}]}
    head, body = json.dumps(doc, separators=(",", ":")).encode(), b"".join(parts)
    head, body = head + b" " * (-len(head) % 4), body + b"\0" * (-len(body) % 4)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(head) + len(body)) + struct.pack("<I4s", len(head), b"JSON") + head + struct.pack("<I4s", len(body), b"BIN\0") + body)


for make in (bench, conveyor, pedestal, tray, guide):
    with sc.session() as d, tempfile.TemporaryDirectory(dir=pathlib.Path(__file__).parent) as tmp:
        look, obj = Look(d), pathlib.Path(tmp) / "look.obj"
        make(look)
        d.cmd.file.export(path=str(obj), flat_faces="compact", curved_faces="chord", chord=0.2)   # the session writes only under the folder it was started in
        corners_, faces = read_obj(obj, look.shades)
    write_glb(OUT / f"{make.__name__}.glb", corners_, faces)
    print(f"{make.__name__}: {len(faces)} triangles, {(OUT / f'{make.__name__}.glb').stat().st_size / 1000:.0f} kB", file=sys.stderr)
