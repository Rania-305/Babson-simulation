# Babson Simulator

A 3D, low-poly, open-world simulator of Babson College's campus, built to scale from real map data. See [PROPOSAL.md](PROPOSAL.md) for the full plan.

**Current milestone: M0 — Foundations**
- Homepage (`index.html`) with a 3D campus flyover, links to Campus Simulation and Founder Mode (coming soon), save slots, export/import, and credits
- The whole campus generated from OpenStreetMap: 74 campus buildings plus the surrounding neighborhood, paths, roads, fields, parking, wetlands, and Fuller Brook
- Official building names and numbers from the Babson campus map, plus the Babson Globe
- Voxel buildings (0.5 m blocks, see [DESIGN.md](DESIGN.md) §2 and §4.1): footprints rasterized on a per-building grid, style-based facades (Georgian brick with white-framed windows and belt courses, modern brick window bands, glass curtain walls, clapboard with shutters), stepped hip and gable roofs with eave slabs, parapets with rooftop units, a front door per campus building, Tomasso's cupola, and the chapel steeple. Off-campus houses use simplified 1 m blocks
- Third-person student: walk, sprint, jump, collision with buildings, trees, and the Globe
- HUD: location card, minimap with the current building name underneath (no floating labels in the world), full campus map (M), place discovery (69 places)
- Autosave every 60 s plus on exit, 3 slots per mode, versioned saves

## Run it locally

The game is plain JavaScript modules with no build step. It just needs to be served over http, not opened as a file.

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Then open http://localhost:8080/. Any static server also works (for example the VS Code "Live Server" extension).

## Controls

| Action | Key |
|---|---|
| Move / sprint | WASD / Shift |
| Jump | Space |
| Look | Mouse (click to capture, or hold right button) |
| Zoom | Mouse wheel |
| Campus map | M |
| Pause menu | Esc |

## Project layout

```
index.html, campus.html, founder.html   pages
css/style.css                           all styling
js/config.js                            constants (projection, player tuning, palette)
js/map/                                 map loading + 2D geometry
js/world/                               3D generation: ground, buildings, trees, globe, sky, labels
js/game/                                player, camera, input, collision
js/ui/hud.js                            HUD, minimap, campus map, discovery
js/save.js                              localStorage saves
data/campus-osm.json                    raw OpenStreetMap data (refresh: sh scripts/fetch-map.sh)
data/campus-meta.json                   official names/numbers, heights, styles, labels, spawn
tests/smoke.html                        in-browser smoke tests (open via the local server)
```

To fix a building name, height, or style, edit `data/campus-meta.json`. Keys are OpenStreetMap way ids. Facade rules (window sizes and spacing per style) live in `FACADES` in `js/world/buildings.js`. Block size and roof limits live in `VOXEL` in `js/config.js`.

## Credits
Map data © OpenStreetMap contributors (ODbL). Building numbers follow the Babson College campus map. Built with three.js. Fan-made; not an official Babson College product.
