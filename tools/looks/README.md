# The looks of the things in a cell

`make.py` makes the shapes that the boxes of the templates wear ([ADR-264](../../docs/adr/ADR-264-a-box-may-wear-a-look-and-stays-in-sight.md)), with [SolidCraft](https://github.com/tangency-labs/solidcraft), which runs without a window.

```bash
pip install solidcraft==0.79.0     # fetches its program (about 200 MB) on the first run
python tools/looks/make.py         # writes public/looks/*.glb, the same bytes each time
```

To add one: write a function in `make.py`, add its name and size to `src/domain/bodyLooks.js`, and name it as `look` on a Solid of that size. `node --test src/domain/bodyLooks.test.js` asks that the shape stays inside its box, reaches each side, leaves a tray's inside empty and has no colour. Use numbers of your own, never a maker's 3D data.
