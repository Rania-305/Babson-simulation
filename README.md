# Babson Simulator

A 3D, open-world simulator of Babson College's campus, built to scale from real map data. See [PROPOSAL.md](PROPOSAL.md) for the full plan.

**Current milestone: M0.7 — Cinematic Campus (in review)**
- Homepage (`index.html`) with a 3D campus flyover, links to Campus Simulation and Founder Mode (coming soon), save slots, export/import, and credits
- The whole campus generated from OpenStreetMap: 74 campus buildings plus the surrounding neighborhood, paths, roads, fields, parking, wetlands, and Fuller Brook
- Real hills from USGS elevation data (about 50 m from lowest to highest point), with level ground and foundations under buildings
- Grey concrete sidewalks set almost flush with the lawn, low granite curbs that ramp down at crosswalks, dark asphalt roads, tan woodland trails, and outdoor stairways with real steps, only where the map, the aerial survey or photos show them
- About 900 parked cars, pickups, vans and a few campus vehicles, standing in the parking stalls seen in the 2025 aerial photos, with painted stall lines and road markings
- Benches, slab seats, Adirondack chairs, café tables, black litter bins, bike racks, hydrants, the Roger Babson and beaver statues, and a sign with the name and number of every numbered building
- Low granite seat walls at the Globe, fieldstone terrace walls on the quad, and hand-built surroundings for Trim Dining Hall, Glavin Chapel, the Herring Village (HELV) and Park Manor West
- HELV and the conference center entrance follow the 2024 photos: the two-storey hall turned 45°, the named porch and open pavilion you can walk under, the tall glazed front, and the patio with tables, white poles and string lights that glow after dark. The end of the drive has its striped DROP OFF ONLY zone and yellow kerb, with flower beds beside the porch and on the island
- Park Manor West follows photos, aerials and the aerial height survey: two brick storeys under a slate mansard with dormers, the columned entrance you can walk under, the glass-fronted Schlesinger Innovation Center pavilion, and a paved court and quad terrace with timber-topped seat walls
- Reynolds follows photos and the 2025 aerial: the curved patio with its stone border, tables under green umbrellas and glass entry box, the College Drive doors under the same bowed canopy as Sorenson next door, and the doors under the bridge and on the south side
- Canfield and Keith carry their big white wall letters, placed from photos: ΣΦΕ, ΔΤΔ and ΣΚ on Canfield, ΚΚΓ, ONE, GIVE and ΧΩ on Keith. Canfield has its lettered entrances A, B and C and a door at the road end, each with a paved way from the walk
- Official building names and numbers from the Babson campus map, plus the Babson Globe
- Mandell Family Hall's two entrances follow photos and an aerial: steps up to a podium with glass doors under the named white canopy in front, and behind it a paved terrace with round columns, a curved wall and its own doors
- Blender models for every campus building and the Babson Globe, with simplified versions at a distance. Trim, the chapel, Longfellow, Millea, the Post Office, Nichols, the Forest Hall Annex and Woodland Hill 1, 2, 6 and 8 follow new reference photos and aerials. Buildings without reference photos are plain and provisional (see [Building-refs/PHOTOS.md](Building-refs/PHOTOS.md)). Off-campus houses and small sheds are generated in `js/world/houses.js`
- Early-fall trees standing where the aerial survey shows real ones, patchy lawns with grass and fallen leaves, brick plazas, flags of 73 countries, one pole each, around the Globe and along the park walks (USA, Massachusetts and Babson on taller poles at the College Drive entrance), and lamp posts that light the paths after dark
- Day/night cycle (20 minutes in game, 4 on the homepage) with clouds, stars, fog, and windows that light up across campus and nearby houses
- The homepage and game start at up to 900p and adjust between 720p, 900p and 1080p to target 60 FPS. The display height caps the resolution. FXAA smooths edges at every level. At the highest level, a stationary camera also blends subpixel samples over time.
- Blue-grey windows reflect the sky’s moving clouds, with stronger reflections at grazing angles. Pavement has a satin sheen, railings have a clear coat, and sunlight shines through grass and leaves. Soft shadows and atmospheric haze add depth. The two higher settings also darken contact areas using screen-space ambient occlusion.
- Brick and slate have textured relief and roughness. The main pond reflects nearby scenery, fading to sky shimmer between 65 and 100 m from the water. Building windows fade on together before sunset and glow soft amber through sunrise. Sunlight scatters through gaps in the trees.
- The cinematic color grade pairs warm midtones with cool shadows, soft highlights and a subtle vignette. Low sunlight adds amber rim lighting and deeper haze between distant buildings.
- Rigged, animated third-person student: walk, sprint, jump, collision with buildings, trees, and the Globe. The camera avoids walls and fades trees that block the view
- Movement sounds made in the browser (no audio files): walking and running steps, jumps and landings that change with the ground underfoot, the e-scooter's motor, the bike's chain, freewheel and bell, tyres, brakes and wind. Turn them off under Sound in the pause menu
- Cute lo-fi background music, also made in the browser: a music box tune with electric piano, bass and soft drums by day, slower and mellower after dark. It plays softer in the pause menu, where Music turns it off
- Your own green e-scooter waits beside you when the game starts, and about 70 shared e-scooters and bikes stand by the bike racks. Press E to get on or off and hold Shift to speed up. They stay where you leave them until you reload
- HUD: location card, minimap with the current building name underneath (no floating labels in the world), full campus map (M), place discovery (69 places)
- Autosave every 60 s plus on exit, 3 slots per mode, versioned saves

## Run it locally

The game is plain JavaScript modules with no build step. It just needs to be served over http, not opened as a file.

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Then open http://localhost:8080/. Any static server also works (for example the VS Code "Live Server" extension).

For a repeatable rendering check, open [the Tomasso benchmark](http://localhost:8080/tests/shots.html?view=ground&x=184&y=494&yaw=226&pitch=7&eye=2.5&hour=15&bench=30). Append `&height=720`, `&height=900` or `&height=1080` to lock a tier. The benchmark waits for GPU readback each frame and omits player movement and the HUD. Gameplay FPS will vary.

## Controls

| Action | Key |
|---|---|
| Move / sprint | WASD / Shift |
| Get on or off an e-scooter or bike | E |
| Speed up while riding | Shift |
| Ring the bell on a bike | B |
| Brake while riding | Steer back (S) |
| Jump | Space |
| Look | Mouse (click to capture, or hold right button) |
| Zoom | Mouse wheel |
| Campus map | M |
| Pause menu (with sound and music on/off) | Esc |

## Project layout

```
index.html, campus.html, founder.html   pages
css/style.css                           all styling
js/config.js                            constants (projection, player tuning, palette)
js/map/                                 map loading, 2D geometry, ground heights (terrain.js), the outdoor survey (survey.js) and stairways (stairs.js)
js/world/                               3D world: ground (ground.js, drape.js, pavement.js, joints.js, steps.js), grass, trees, lamps, benches and signs (furniture.js, seating.js), statues, parked vehicles (vehicles.js), low walls (walls.js), the Trim, chapel, HELV, Park Manor West and Mandell grounds (sites.js), buildings, Blender model loader (models.js), sky and time of day, adaptive rendering, and which surface is underfoot (surfaces.js)
assets/models/                          building and Globe GLBs + textures
assets/blender/                         Blender sources and the scripts that generate the models
assets/nature/                          tree and lamp GLBs + their Blender scripts
assets/survey/campus-survey.json        surveyed trees, parking rows, stairs, seating and other outdoor things
assets/characters/                      student GLB + its Blender source and script
js/game/                                player, camera, input, collision, movement sounds (sound.js, ride-sound.js), background music (music.js), e-scooters and bikes (rides.js; models in js/world/ride-models.js)
js/ui/hud.js                            HUD, minimap, campus map, discovery
js/save.js                              localStorage saves
data/campus-osm.json                    raw OpenStreetMap data (refresh: sh scripts/fetch-map.sh)
data/campus-meta.json                   official names/numbers, heights, styles, labels, spawn
data/campus-elevation.json              ground heights on a 4 m grid (refresh: sh scripts/fetch-elevation.sh)
tests/smoke.html                        in-browser smoke tests (open via the local server)
tests/shots.html                        screenshot camera (view, position, and hour options are in its header)
tests/tomasso.html                      still comparison of original, refined pixel and HD rendering
```

To fix a building name or label, edit `data/campus-meta.json`. Keys are OpenStreetMap way ids.

Building models are generated by scripts in `assets/blender/`, and `assets/models/georgian.json` and `modern.json` list which model each building uses. To change how one looks, edit its entry in `halls.py` (traditional) or `assemble_modern.py` (modern), then rebuild it with Blender (`assemble.py` takes map numbers, `assemble_modern.py` takes way ids):

```
Blender -b --factory-startup -P assets/blender/assemble.py -- 55
Blender -b --factory-startup -P assets/blender/assemble_modern.py -- 42650814
```

Then run `assets/nature/build_openings.py` (command in its header) so hedges stay clear of doors. If a model fails to load, the older voxel version from `js/world/buildings.js` appears instead.

## Credits
Map data © OpenStreetMap contributors (ODbL). Elevation: U.S. Geological Survey 3DEP (public domain). Outdoor survey: MassGIS 2025 aerial imagery and USGS 3DEP LiDAR 2021. Globe coastlines: Natural Earth (public domain). Building numbers follow the Babson College campus map. Built with three.js. Student-made; not an official Babson College product.
