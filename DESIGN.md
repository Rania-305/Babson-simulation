# Babson Simulator — Design

*Status: v1 · 2026-12-01 · Companion to [PROPOSAL.md](PROPOSAL.md)*

This doc defines how Babson Simulator **looks and feels**: the campus, the characters, the homepage, and the UI. Use it as the reference for every visual decision. When this doc and the proposal disagree on visuals, this doc wins (the art direction is now **smooth models with a pixel filter**).

---

## 1. North Star

> **A cozy, pixel-crisp model of Babson, seen at the best moment of the day.**

Reference: the look of stanfordsimulator.com. That means a real campus built from smooth, simplified models, rendered at low resolution with crisp pixels, soft atmospheric haze, warm lights against cool skies, and a quiet, elegant menu floating over a living flyover.

We match the **genre and mood**, not their assets. Everything (models, palette values, fonts, layout details) is our own and is built around Babson's buildings, colors, and humor.

## Stanford Example
Ex. 1: ![alt text](image.png)
Ex. 2: ![alt text](image-1.png)

### Pillars
1. **Recognizable at a glance.** A Babson student should name a building from its silhouette and color. Accuracy of footprint, height, roof, and material matters more than surface detail.
2. **Pixel-crisp, never blurry.** Every pixel on screen is a deliberate pixel. No smooth upscaling and no anti-aliasing smear.
3. **Atmosphere does the heavy lifting.** Lighting, fog, sky gradients, and lit windows make simple models beautiful. Spend effort there before adding geometry.
4. **Calm frame, playful content.** The menus and world are serene and polished. The jokes live in dialogue, NPCs, and mini-games, not in a cluttered UI.

---

## 2. Rendering Style

### 2.1 Models and scale
- **Models are smooth and simplified**, made in Blender at real scale: 1 Blender unit = 1 m. Curves, arches, and sloped roofs are real curves and slopes, not steps.
- Building footprints from OpenStreetMap stay the source of truth for position, size, and collision. Heights come from `data/campus-meta.json`. Models must fit their footprint.
- A person is about 1.75 m tall, a door is about 1 × 2.4 m, and a typical floor is 3.5 m.
- **Model for the filter.** Give window frames, trim, and railings enough thickness to survive at low resolution (start at about 10 cm and tune in the art slice). Skip detail too small to see.

### 2.2 Mesh & material rules
- **Export as GLB** from Blender. Use vertex colors plus a small set of shared, simple textures (brick courses, roof slate, paving). Repeated parts such as windows, trees, and lamps are instanced.
- Large walls get subtle color variation (±3% lightness) so they don't look like flat planes.
- **Smooth shading** on curved surfaces, with crisp edges where walls and roofs meet. Bake soft ambient occlusion into vertex colors in Blender.
- Materials: `MeshLambertMaterial` or a small custom shader. No PBR metalness or roughness. The look is painterly, not realistic.

### 2.3 Pixel filter (post-process)
- Render the 3D scene to a **low-resolution target** and upscale it with **nearest-neighbor** sampling.
- Target: the internal height is about **540 px** at the default quality setting (half of a 1080p screen), so windows, trim, and lettering stay readable. Always scale by a whole number: pick the one that lands closest to the target on the player's screen.
- Order: scene → fog/haze → light bloom on emissive pixels (windows, lamps, stars) → upscale. Bloom is computed at low resolution so it stays chunky.
- Optional (Settings → Graphics): a **color quantize** step that snaps output colors to the world palette with light ordered dithering. It's off by default and can be tuned later.
- **UI is never pixel-filtered by this pass.** Menus and the HUD render at full resolution on top of it (see §7).

### 2.4 Camera
- Third-person follow camera with a slight downward angle and a moderate FOV (around 50°), so the campus reads like a diorama.
- Use a smooth follow with gentle lag. The camera itself never snaps.
- Homepage flyover: slow orbit or dolly paths around landmarks (see §6.2).

---

## 3. Light, Sky & Time of Day

The homepage and the game share one **time-of-day system**. The world is defined by five keyframes, and the system blends between them.

| Keyframe | Sky (top → horizon) | Sun / Key light | Fog | Lamps & windows | Mood |
|---|---|---|---|---|---|
| **Dawn** | `#3b4a7a` → `#e8a98c` | low, peach `#ffc49a` | pink-grey, medium | fading out | quiet, fresh |
| **Day** | `#5b9fd8` → `#cfe4ef` | high, warm white `#fff3dc` | light blue, thin | off | bright, clean |
| **Golden hour** | `#5a6fb0` → `#f6b26b` | low, amber `#ffb35c`, long shadows | warm gold, medium | some windows on | warm, nostalgic |
| **Dusk** | `#161a49` → `#b0629a` | gone; rim light from sky | violet, thick | lamps on, most windows on | the "hero" look |
| **Night** | `#14163a` → `#3d3270` | moonlight, cool `#9fb2ff` (dim) | indigo, thick | full: amber `#ffc46b` pools | cozy, starry |

- **Stars:** single bright pixels with slow twinkle that fade in from dusk to night.
- **Clouds:** soft, simplified cloud shapes drifting slowly at altitude. They take on the sky's colors and catch the warm light at the horizon during dawn and dusk.
- **Lit windows:** each window has a seeded random chance to glow at night, warmer in residence halls and cooler (blue-white) in academic buildings and Horn Library.
- **Streetlights** cast soft amber pools on paths (a cheap light texture or vertex-light decal, not real dynamic lights).
- **Early fall** is fixed (see the proposal): the sky colors above are tuned for a crisp September–October evening.

**Cycle timing:**
- In game: a full day takes about 20 real minutes (per the proposal).
- On the homepage: the cycle **runs live but compressed**, about 4 minutes per full day. It starts at **dusk** on each load, so the first impression is always the hero look.

---

## 4. Campus Design

### 4.1 Building treatments
Each building style in `data/campus-meta.json` maps to a set of Blender kit parts:

| Style | Walls | Windows | Roof | Notes |
|---|---|---|---|---|
| `brick` (Georgian) | Red brick `#a4513c` with subtle darker variation, white trim course at floors | Tall white-framed sash windows, regular rhythm | **Hip roof** in slate `#565b63`, with white cupolas and dormers on landmarks | The classic Babson look |
| `brickModern` | Same brick, fewer trim lines | Wide window bands, aluminum frames `#c9ced3` | Flat white roof behind a low brick parapet | Olin, Blank, Horn |
| `glass` | Blue-grey glass panels `#7f9fb3` with regular mullions | The wall *is* the window | Flat white | Reynolds, Weissman Foundry. Strongly lit at night |
| `white` | Clapboard white `#ece6da` | Small black-shuttered windows | Gable roof in grey shingle | Smaller, older buildings |
| `stone` | Warm stone `#b9ab95` | Small, sparse | Flat | Service buildings |

**Roofs:** hip and gable roofs are true slopes with a small overhang at the eaves and a simple ridge cap. Dormers, chimneys, and cupolas are kit parts.

### 4.2 Detail tiers (from the proposal, restated as art)
1. **Gameplay buildings** (Blank Center, Horn, LGRAC, Trim, the player's dorm): hand-modeled in Blender with entrances, signage, awnings, and bike racks, plus modeled interiors.
2. **Signature landmarks** (Globe, Olin, Tomasso, Reynolds, Webster, HELV, the Quad): hand-modeled in Blender, with details such as cupolas, columns, distinctive rooflines, and lighting that makes them pop at dusk.
3. **Everything else:** assembled automatically from the Blender kit using footprint + style + height, with regular window spacing. No interiors.

### 4.3 The Babson Globe
The campus mascot landmark. Model it as a smooth sphere with clean, readable continents on ocean blue, and an accurate stand and ring. Give it a subtle rim light at night and its own spotlight. It's the default focus of the first homepage camera shot.

### 4.4 Ground, nature & props
- **Grass:** a base green `#77984f` with soft patchy variation and short grass tufts near the camera. The Quad and lawns are slightly brighter and better kept than the fields at the edge of campus.
- **Paths:** every paved walkway is light grey concrete `#aaa9a4` in finely jointed slabs, about 5 cm above the lawn (`WALK_TOP` in `js/config.js`), with grass growing up to the edge. Warm tan `#b59d77` is only for woodland trails, and brick paver `#9c5a46` is for plazas.
- **Roads & parking:** asphalt greys with simple lane markings. Streets have raised granite curbs `#9b9a97` that open at crosswalks, driveways, and junctions.
- **Relief:** the ground follows real USGS elevation and is leveled under buildings and graded along roads and walks, so paving never ripples. Stairways have real treads and stand only where the map, the aerial survey or photos show them; every other walk is a ramp, however steep; longer flights get iron handrails.
- **Furniture:** benches that face the walk, stone slab seats, Adirondack chairs and terrace tables, black litter bins in pairs, bike racks near larger halls, and a black sign with white lettering for every numbered building. Signs glow faintly after dark. Positions come from the aerial survey (`assets/survey/campus-survey.json`) and photos; rules fill in only where neither shows anything.
- **Vehicles:** smooth, simple cars, pickups and vans in everyday colors, parked in the surveyed stalls about as full as in the 2025 aerials. A few campus vehicles stand at hand-picked places. Nine fancy cars (supercars, grand tourers, luxury sedans, a crossover; original designs without brands) stand in empty stalls and can be driven by the player; no cars drive by themselves. E-scooters and bikes beside the bike racks can be ridden.
- **Walls:** granite seat walls at the Globe; fieldstone terrace walls with flat stone caps on the quad.
- **Landmark grounds:** the surroundings of Trim and Glavin Chapel are placed by hand from photos (`js/world/sites.js`).
- **Trees (early fall):** modeled trunks and branches with leafy, clustered canopies in 3–4 species shapes (round maple, tall oak, conical pine). Canopy colors are mixed per tree: greens with **scattered red `#b8432f`, orange `#d9822b`, and gold `#e0b040` clusters**. This is the signature seasonal detail. Pines stay green. On campus, trees stand where the aerial survey found them.
- **Water** (Fuller Brook, ponds): a smooth surface with a slow color shimmer, reflecting the sky color.
- **Props:** the lamp posts and trees are Blender models. Furniture, vehicles, walls and statues are built in code and share instanced materials.

### 4.5 Off-campus neighborhood
The surrounding houses and roads are **simplified and slightly desaturated**, with lower detail and more fog. This keeps the eye on campus and sets a natural visual boundary.

---

## 5. Character Design

### 5.1 Style
**Smooth, stylized people** modeled in Blender: simple rounded forms, natural proportions, and readable clothing shapes. One shared rigged body is used for the player and all NPCs. A **slightly oversized head** keeps faces expressive at a distance.

### 5.2 Proportions

- Total height is about **1.75 m**, with small variations between characters.
- The head is about 10–15% larger than life, and hands and shoes are slightly simplified.
- Clothing, hair, and accessories are separate meshes on the same rig, so they can be swapped.
- Use one small color texture per character. Customization changes colors and swaps meshes.

### 5.3 Faces
- Simple, high-contrast eyes and optional brows, sized to stay readable through the pixel filter.
- 3–4 mouth shapes for expressions (neutral, smile, shock, smug), used in dialogue.
- **Blink**: eyes close briefly every 3–6 seconds.

### 5.4 Customization (shared across both modes)
| Slot | Options at launch |
|---|---|
| Skin tone | 10 swatches covering a broad, inclusive range |
| Hair style | 12 styles modeled as swappable meshes (short, long, curly, braids, bun, buzz, hijab, etc.) |
| Hair color | 12 swatches, including fun colors |
| Eyes | 6 colors |
| Top | tee, hoodie, quarter-zip, blazer, flannel, puffer vest |
| Bottom | jeans, chinos, joggers, skirt, shorts |
| Shoes | 6 colors and 3 styles |
| Headwear | none, cap, beanie, headphones (more from the shop) |
| Accessory | backpack, tote, laptop, coffee cup |
| Major | colored **pin** on the chest plus a perk (see the proposal, §8.3) |

The signature unlockable is the **Babson-green hoodie** (`#006a4d`) with a pixel "B" detail.

### 5.5 NPCs
- **Named NPCs** use the same rig with **one silhouette-defining item** each, so players recognize them from far away (the Ghoster's translucent hoodie that flickers, the Slide Guy's clicker, the Squirrel investor's tiny briefcase).
- **The Squirrel** is a small Blender model with its own rig and expressive eyes. It's our mascot-level character and appears on loading screens.
- **Ambient students** are randomized from the customization pool with a slightly muted palette so the named NPCs stand out.
- An NPC's name tag appears in a HUD panel (§7.1) when the player is near.

### 5.6 Animation (rigged in Blender)

Animation clips are made in Blender and exported with the character. The game blends between them.
- **Walk / sprint:** full walk and sprint cycles with natural arm swing. Sprint has a longer stride and a slight forward lean.
- **Idle:** gentle breathing bob, looking around, occasional phone check.
- **Jump:** squash before takeoff, stretch in the air, squash on landing.
- **Fly / glide (Junior+):** arms out, legs trailing, and a soft particle trail of pixel sparkles.
- **Talk:** head nod and mouth-shape swaps.

---

## 6. Homepage (`index.html`)

### 6.1 Layout
```
┌─────────────────────────────────────────────────────────────┐
│                                Settings   Saves   Credits   │  ← plain text links
│                                                             │
│   (live pixel-filtered campus flyover fills the background) │
│                                                             │
│  BABSON SIMULATOR                                           │  ← pixel title, lower left
│                                                             │
│  ─ Play                                                     │  ← amber dash marks the current item
│    Customize character  Coming soon                         │
│                                          © OpenStreetMap…   │  ← tiny attribution
└─────────────────────────────────────────────────────────────┘
```

- **One composition for every full-screen page.** The homepage, loading screen, pause menu, and Founder Mode page all put the title in the same lower-left spot, with content in the 272 px below it. Moving between them should feel like one screen changing.
- **Title:** Geist Pixel, uppercase, `#f3f0ff`. Size it in whole screen pixels per font pixel (`--cell`: 3 by default, 4 on large screens, 2 on small ones) so every edge stays sharp.
- **Menu items:** plain Geist text at 24 px, with no pills, boxes, or button fills. Unavailable items are dimmed with a small "Coming soon".
- **Amber dash:** an 18 × 3 px `#ffc46b` dash marks the current item. It rests on the first item until another is hovered or focused. This is our signature mark, and it is reused for loading steps and XP.
- **Keyboard focus:** a 2 px `#2f8f6b` outline with a soft Babson-green glow.
- **Corner links:** Settings, Saves and Credits as text, top right.
- **Back arrow:** a pixel-art arrow in a 48 px square indigo button with a hairline border, fixed in the top-left corner of every sub-page: the homepage panels, the Founder Mode page, and Settings in the pause menu. Esc does the same. The main menu has none, and Back is never a menu item.
- **Scrim:** night-sky indigo (`#14163a`), heaviest behind the menu and corner links, so text stays legible at every keyframe of the day cycle, including bright daytime.

### 6.2 Flyover
- It's the real game world with the same renderer and pixel filter.
- A sequence of **slow cinematic camera paths** (about 20–30 s each) cross-fades in a loop: the Globe → the Quad → Horn → Olin → Blank Center → a high wide shot over campus.
- The time of day runs live (§3), starting at dusk.
- No HUD and no player character. Ambient students walk the paths.

### 6.3 Menu flows
- **Play** → the menu items slide and swap to: **Explore the World** (§6.5) · **Founder Mode** · **Babson Romance** (the last two dimmed with "Coming soon"). Choosing a mode shows **Continue** (with the save's class year and playtime) · **New Game** · **Load Slot**.
- **Customize Character** → the character screen (§6.4).
- **Settings** → **Sound effects** on/off, and **Music** on/off with a volume slider. The pause menu has the same Settings, and each browser remembers one set of choices for both. Graphics (§10) and accessibility (§11) settings are planned.
- Transitions: 300–400 ms fades and slides, with a faint camera push-in when you enter the game.

### 6.4 Character screen
- Your character stands on a slowly rotating turntable in the foreground. The campus is behind them, blurred, at **golden hour**.
- The left side has flat indigo panels (§7.1) with tabs: **Body · Hair · Face · Outfit · Accessories · Major**. Swatch grids are pixel squares.
- Drag to rotate. Buttons below: **Randomize** · **Done**.
- Locked shop items show as silhouettes with a small lock.

### 6.5 Explore the World: possible later additions
Explore the World is the main game mode: third person, with save slots, first under Play. The ideas below could be added inside it later, not as a separate menu item:
- A **free camera** that can **fly anywhere**, with every building labeled. It wouldn't affect progression, quests, or the save.
- A **time-of-day slider**, a **photo mode** (hide UI, pick from a few framing presets), and a building index you can click to fly to.
- These would also make it our showcase and recruiting tool for playtesters.

### 6.6 Loading screen
- The dusk gradient (`#161a49` → `#b0629a`) with the homepage scrim and the title in its usual spot.
- **Progress:** a row of eight amber dashes, one per real loading step, with the current step's name below. The current dash pulses.
- **Planned:** a **pixel Squirrel** running along the dashes, and rotating one-line tips in a satirical voice ("Tip: synergy is not a business model.").

### 6.7 Pause menu
- The homepage layout over the paused game, with a heavier indigo scrim and the HUD hidden. No blur, so the world stays pixel-crisp.
- The menu is on the left and the controls are beside it in a ruled list with outlined keys. They stack on narrow windows.
- **Settings** opens the same sound and music controls as the homepage (§6.3). The back arrow or Esc returns to the pause menu.

---

## 7. In-Game UI

The game uses the **same visual language as the homepage**: the same fonts, indigo, and amber. The only difference is that in-game text sits on flat panels, because it has to stay readable over a moving, sunlit world.

### 7.1 Visual language
- **Fonts:** *Geist Pixel* for screen titles and the cash number, always at whole multiples of its pixel grid. *Geist* (400 and 500) for everything else. No other fonts.
- **Panels:** flat indigo `#14163a` at 84% with a 1 px `--glass-border` edge and **square corners**. No shadows, blur, gradients, or rounded cards.
- **Text:** `#f3f0ff`. Secondary text is the same color at 76%. Use sentence case; only pixel titles are uppercase.
- **Amber `#ffc46b`** is the one accent: current item, progress, discoveries, and warnings. Warnings also get an amber panel edge and say what went wrong.
- **Babson green** is for keyboard focus and the world itself (hoodies, signs), not for panels or fills.
- **Building numbers and keys** share one outlined box style.
- **Icons** (when needed): 16×16 pixel icons, drawn at 2× or 3×.

### 7.2 HUD layout
- **Top left:** the location card ("You are at", building number, and name).
- **Top center:** discovery toasts. When the window is too narrow to fit them beside the location card, they drop directly below it. HUD panels must never cover each other.
- **Top right:** the round minimap with an orbiting N, and a Teleport button (M) below it. Both open the campus map. A clock is planned.
- **Bottom right:** the save message.
- **Cash, level and XP** are not shown in Explore the World. They return with Founder Mode: cash in the pixel font, XP as ten amber dashes, and Rep.
- **Bottom left:** the controls hint, which fades after a few seconds.
- **Bottom center:** an interaction prompt (`[E] Ride your e-scooter`, `[E] Drive this supercar`) that appears only near interactables. Talking to people is planned.
- **Flight stamina (planned):** a vertical row of amber dashes beside the player when flying.

### 7.2.1 Campus map
- Titled "Where to?", with one line saying to click anywhere to teleport. Full screen on the indigo scrim, with the HUD hidden. The minimap uses the same artwork.
- **Little to read:** only about a dozen landmarks are named. Every other place is a dot that shows its name on hover. Search results appear only while typing.
- **Teleport where you click:** a pick drops an amber pin with the place name and one Teleport button beside it. Enter and double-click work too. Esc clears the pick, then closes the map.
- **Early fall at dusk:** the world's own `PALETTE` colors, grayed a little and mixed toward the UI indigo in `js/ui/map-art.js`: moss lawns, brick halls, warm-grey walks and the surveyed trees with a few in autumn color. Land off campus sinks into indigo haze behind a thin amber boundary.
- **Dots:** amber once visited, off-white until then. The player is a white arrow.
- **Names never overlap.** One that doesn't fit is left out, and its place stays a dot.

### 7.3 Dialogue
- A bottom-of-screen panel (§7.1) with the speaker's **pixel portrait** (head-and-shoulders, rendered from their character skin) on the left.
- A **typewriter** text reveal with a soft blip sound per character. Each NPC has a different blip pitch.
- Choices are a numbered list. The selected choice gets the amber dash. Choices that affect stats show a small icon preview (+Rep, -$).

### 7.4 Mini-game screens
Each mini-game keeps the same panels but has its own accent color and title card (Pitch Battle: gold spotlight; Spikeball: grass green; Pickleball: court teal). Medal results show **bronze, silver, and gold** pixel medals with a short sparkle animation.

---

## 8. Color Tokens

Put these in `:root` (`css/style.css`) and in `PALETTE` (`js/config.js`). World colors come from this palette. **Don't introduce new hex values ad hoc.** Add them here first.

```
/* Brand */
--babson-green:      #006a4d;   --babson-green-lt: #2f8f6b;

/* UI (homepage, menus, and in game) */
--scrim:             20 22 58;  /* #14163a, used as rgb(var(--scrim) / alpha) */
--title:             #f3f0ff;   --title-dim:       rgba(243,240,255,.76);
--glass-border:      rgba(255,255,255,.30);
--lamp-glow:         #ffc46b;   /* the one accent */
dusk sky gradient    #161a49 → #b0629a

/* World */
brick #a4513c · brickDark #8a3f2e · slate #565b63 · trim #f2efe8 · white #ece6da
stone #b9ab95 · glass #7f9fb3 · grass #77984f · grassField #5e7a3f · path #b59d77 (trails) · concrete #aaa9a4 · kerb #9b9a97
paver #9c5a46 · asphalt #45484d · water #4f8fb0 · lampGlow #ffc46b
fallRed #b8432f · fallOrange #d9822b · fallGold #e0b040 · pine #2f5a3a

/* World: building details */
window #3a4656 · door #2f3b33 · granite #8f8b84 · coping #d9d4c8 · aluminum #c9ced3
shutter #2b2f2e · hvac #b4b7ba · shingle #6b6e72 · cupola #4f6b5e · roofFlat #e2e2dc
```

The sky, fog, and light values come from the time-of-day keyframes in §3.

---

## 9. Motion & Sound Mood

- **Motion:** slow and smooth in menus (eased fades, gentle drifts). Quick in game: short fades and slides of about 0.3 s, and stepped pulses for the amber dashes.
- **Music:** lo-fi and soft synth for the homepage and free roam. It changes with the time of day (warmer by day, mellow at night). Mini-games use upbeat chiptune-leaning tracks.
- **SFX:** soft footsteps that change with the surface (grass, path, brick), UI blips, a coin "ding" for cash, and an acorn chime for collectibles.

---

## 10. Performance & Quality Settings

| Setting | Low | Medium (default) | High |
|---|---|---|---|
| Internal render height (target) | 360 px | 540 px | 720 px |
| View distance | 400 m | 700 m | full campus |
| Bloom | off | on | on |
| Lit-window density | 50% | 100% | 100% |
| Ambient students | 10 | 25 | 50 |
| Model detail (LOD) | simplified models past 60 m | simplified models past 120 m | simplified models past 250 m |

Target (from the proposal): 60 fps on integrated graphics at Medium. The low internal resolution of the pixel filter helps a lot here, so spend that headroom on view distance and lighting first.

---

## 11. Accessibility

- All homepage and menu text meets **4.5:1 contrast** against the scrim at every time-of-day keyframe. Test at Day, which is the brightest.
- **Reduce motion** setting: stops the flyover camera drift (it becomes slow crossfades between still shots), disables screen shake, and makes the typewriter text instant.
- **UI scale** setting for the HUD. Pixel-font text only scales in whole steps.
- Never use color alone to convey information. Pair color with icons and labels, especially for rep gains and losses and for medal tiers.
- Full keyboard navigation of menus, with a visible focus ring (the green outline and glow), plus the amber dash on menu items.

---

## 12. Do / Don't

| Do | Don't |
|---|---|
| Keep shapes smooth, simple, and readable at low resolution | Mix voxel blocks or faceted low-poly shapes into the world |
| Upscale the finished frame with nearest-neighbor | Blur the upscaled frame or use fractional UI scales |
| Let lighting and fog sell the mood | Add detail geometry to fix a flat-looking scene |
| Use Babson green as an accent | Paint the whole UI green |
| Write jokes into NPCs and dialogue | Put jokes and clutter into the menu chrome |
| Make our own models, palette, and font choices | Copy Stanford Simulator's assets, layouts pixel-for-pixel, or name |
| Use the official building names | Use official Babson logos without clearance (see the proposal, §12) |

---

## 13. Migration From the Current M0

What changes in the existing code to reach this look:

1. **`js/world/buildings.js`:** replace the voxelizer with a loader for hand-modeled GLB buildings and an assembler that places Blender kit parts along each footprint. Keep the footprint data and collision as they are.
2. **`js/world/trees.js`:** keep the placement logic, and swap the low-poly shapes for instanced Blender trees in fall colors.
3. **`js/world/props.js`:** move the sky and lights onto the time-of-day keyframe system, and add clouds and stars. Replace the Globe with the Blender model.
4. **New: a pixel post-process pass** (a low-res render target and a nearest-neighbor upscale, with bloom).
5. **`css/style.css`:** *done:* the green and gold card styles are replaced by the UI tokens in §8. Still to do: move `PALETTE` in `js/config.js` to the tokens in §8.
6. **`index.html` / `js/home.js`:** *done:* the pixel title and the Play / Customize Character menu, with Explore the World first under Play.
7. **Player:** replace the current figure with the rigged Blender character (§5) and its animation clips.
8. **New: an `assets/` folder** for GLB files, with the Blender source files kept alongside them.

Suggested order: one art slice first (the Globe, one brick hall, new trees, one rigged student, evening lighting, and the pixel filter). Once that is approved and runs well, roll out the kit to all buildings, then the remaining landmarks and characters, then the UI restyle.

---

## 14. Open Questions

1. **Free camera in Explore the World (§6.5):** if we add it, should it be available from the start, or unlock after the tutorial?
2. ~~**Title font**~~ Decided: Geist Pixel for titles, Geist for everything else.
3. **Signature landmarks:** confirm the tier-2 list (Globe, Olin, Tomasso, Reynolds, Webster, HELV, the Quad) and add any spots students care about most.
4. **Babson "B" mark:** can we use a pixel "B" on the hoodie and in the UI, or should we avoid anything logo-like until it's cleared?
5. **Music:** commission or source CC0 lo-fi tracks? Any vibe references?
6. **Squirrel:** the Squirrel is our unofficial mascot in loading screens, a pitch judge, and an investor. Should it get a name?
