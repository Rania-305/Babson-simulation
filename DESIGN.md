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
- **UI is never pixel-filtered by this pass.** The homepage glass UI renders at full resolution. The in-game pixel HUD is drawn natively in pixel style (see §7).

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
- **Paths:** warm tan `#b59d77` for walkways and brick paver `#9c5a46` for plazas, with smooth curved edges and a slight raised lip.
- **Roads & parking:** asphalt greys with simple lane markings.
- **Trees (early fall):** modeled trunks and branches with leafy, clustered canopies in 3–4 species shapes (round maple, tall oak, conical pine). Canopy colors are mixed per tree: greens with **scattered red `#b8432f`, orange `#d9822b`, and gold `#e0b040` clusters**. This is the signature seasonal detail. Pines stay green.
- **Water** (Fuller Brook, ponds): a smooth surface with a slow color shimmer, reflecting the sky color.
- **Props:** lamp posts (with a glowing lantern), benches, bike racks, trash cans, Adirondack chairs on the Quad, Babson-green banners on lamp posts. All are Blender models from one shared prop kit.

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
- An NPC's name tag appears in the pixel HUD font when the player is near.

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
│                                         [⚙] [💾] [♪] [ⓘ]    │  ← small glass icon buttons
│                                                             │
│          B A B S O N    S I M U L A T O R                   │  ← thin, wide-tracked, centered
│                                                             │
│                   ╭────────────────────╮                    │
│                   │        PLAY        │                    │  ← primary pill (slightly brighter)
│                   ╰────────────────────╯                    │
│                   ╭────────────────────╮                    │
│                   │ CUSTOMIZE CHARACTER│                    │
│                   ╰────────────────────╯                    │
│                   ╭────────────────────╮                    │
│                   │  EXPLORE THE WORLD │                    │
│                   ╰────────────────────╯                    │
│                                                             │
│   (live pixel-filtered campus flyover fills the background) │
│                                          © OpenStreetMap…   │  ← tiny attribution
└─────────────────────────────────────────────────────────────┘
```

- **Title:** `BABSON SIMULATOR`, uppercase, **thin weight** (Jost 300 or similar), letter-spacing about `0.35em`, near-white with a faint glow. Size `clamp(28px, 6vw, 84px)`. On phones, tracking drops to about `0.2em` so it fits on one or two lines.
- **Pills:** about 450 px wide (100% on phones, with a 16 px gutter), 72 px tall, fully rounded. Fill is white at 8% with `backdrop-filter: blur(6px)`, and a 1 px border of white at 30%. Labels are uppercase, 15 px, tracking `0.25em`.
- **Primary (Play):** a little more fill (white at 14%) and a stronger border.
- **Hover/focus:** the fill brightens, and a **Babson-green glow** (`0 0 0 1px #2f8f6b, 0 0 24px rgba(0,106,77,.45)`) appears. A gold `#f2c14e` dot marks new items, such as "NEW GAME+" later.
- **Corner icons:** Settings, Saves (export/import/delete), Sound on/off, and Credits, as 40 px glass circles.
- Background scrim: a soft radial darkening behind the title and menu so the text stays legible in every keyframe of the day cycle, including bright daytime.

### 6.2 Flyover
- It's the real game world with the same renderer and pixel filter.
- A sequence of **slow cinematic camera paths** (about 20–30 s each) cross-fades in a loop: the Globe → the Quad → Horn → Olin → Blank Center → a high wide shot over campus.
- The time of day runs live (§3), starting at dusk.
- No HUD and no player character. Ambient students walk the paths.

### 6.3 Menu flows
- **Play** → the pills slide and swap to: **Campus Simulation** · **Founder Mode** (dimmed with "COMING SOON") · **← Back**. Choosing a mode shows **Continue** (with the save's class year and playtime) · **New Game** · **Load Slot**.
- **Customize Character** → the character screen (§6.4).
- **Explore the World** → free, no-stakes exploration of the campus (§6.5).
- Transitions: 300–400 ms fades and slides, with a faint camera push-in when you enter the game.

### 6.4 Character screen
- Your character stands on a slowly rotating turntable in the foreground. The campus is behind them, blurred, at **golden hour**.
- The left side has glass panels with tabs: **Body · Hair · Face · Outfit · Accessories · Major**. Swatch grids are pixel squares.
- Drag to rotate. Buttons below: **Randomize** · **Done**.
- Locked shop items show as silhouettes with a small lock.

### 6.5 Explore the World
- A free camera that can **fly anywhere** with no progression, NPC quests, or saves. Every building is labeled.
- A **time-of-day slider**, a **photo mode** (hide UI, pick from a few framing presets), and a building index you can click to fly to.
- This is also our showcase and recruiting tool for playtesters.

### 6.6 Loading screen
- Deep indigo background, the title in the same thin wide-tracked style, and a **pixel Squirrel** running in place as the progress indicator.
- Rotating one-line tips in a satirical voice ("Tip: synergy is not a business model.").

---

## 7. In-Game UI (pixel-art)

Outside the game (homepage, character screen, settings), use the **glass** style. Inside the game (HUD, dialogue, mini-games, shop, map, quest log), use **pixel-art UI**. The handoff happens on the camera push-in when you enter the game.

### 7.1 Visual language
- **Pixel font:** *Pixelify Sans* for body text and headings, and *Silkscreen* for small labels and numbers. Load both from Google Fonts. Render only at integer multiples of each font's pixel size.
- **Panels:** a deep indigo fill `#1c1a33` at 92%, a 2 px light border `#e9e4ff`, and 1 px darker inner and outer lines, with **notched (stepped) corners** instead of rounded corners.
- **Text:** cream `#f4efe1`. Secondary text is `#a9a3c8`.
- **Accents:** Babson green `#2f8f6b` for positive and selected states, gold `#f2c14e` for cash and rewards, coral `#e0674f` for warnings and damage.
- **Icons:** 16×16 pixel icons (cash coin, XP star, rep heart, acorn, map pin), drawn at 2× or 3×.
- **UI scale:** a global integer scale (2× default, 3× on large screens), never fractional.

### 7.2 HUD layout
- **Top left:** class year and level bar (segmented pixel XP bar), with Cash and Rep beneath it.
- **Top right:** the minimap, a square pixel map with a notched frame, plus the clock and a small sun or moon icon.
- **Bottom center:** an interaction prompt (`[E] Talk to Jordan`) that appears only near interactables.
- **Location card:** when you enter a building's area, a pixel banner slides in with the building's name and number and then fades.
- **Flight stamina:** a vertical pixel meter beside the player when flying.

### 7.3 Dialogue
- A bottom-of-screen pixel box with the speaker's **pixel portrait** (head-and-shoulders, rendered from their character skin) on the left.
- A **typewriter** text reveal with a soft blip sound per character. Each NPC has a different blip pitch.
- Choices are a numbered list. The selected choice gets a green ▶ cursor. Choices that affect stats show a small icon preview (+Rep, -$).

### 7.4 Mini-game screens
Each mini-game keeps the pixel UI frame but has its own accent color and title card (Pitch Battle: gold spotlight; Spikeball: grass green; Pickleball: court teal). Medal results show **bronze, silver, and gold** pixel medals with a short sparkle animation.

---

## 8. Color Tokens

Put these in `:root` (`css/style.css`) and in `PALETTE` (`js/config.js`). World colors come from this palette. **Don't introduce new hex values ad hoc.** Add them here first.

```
/* Brand */
--babson-green:      #006a4d;   --babson-green-lt: #2f8f6b;   --gold: #f2c14e;

/* Glass UI (homepage family) */
--glass-fill:        rgba(255,255,255,.08);   --glass-fill-hi: rgba(255,255,255,.14);
--glass-border:      rgba(255,255,255,.30);   --title:         #f3f0ff;

/* Pixel UI (in-game) */
--px-panel:          #1c1a33;   --px-border: #e9e4ff;   --px-text: #f4efe1;
--px-muted:          #a9a3c8;   --px-good:   #2f8f6b;   --px-warn: #e0674f;

/* World */
brick #a4513c · brickDark #8a3f2e · slate #565b63 · trim #f2efe8 · white #ece6da
stone #b9ab95 · glass #7f9fb3 · grass #77984f · grassField #5e7a3f · path #b59d77
paver #9c5a46 · asphalt #45484d · water #4f8fb0 · lampGlow #ffc46b
fallRed #b8432f · fallOrange #d9822b · fallGold #e0b040 · pine #2f5a3a

/* World: building details */
window #3a4656 · door #2f3b33 · granite #8f8b84 · coping #d9d4c8 · aluminum #c9ced3
shutter #2b2f2e · hvac #b4b7ba · shingle #6b6e72 · cupola #4f6b5e · roofFlat #e2e2dc
```

The sky, fog, and light values come from the time-of-day keyframes in §3.

---

## 9. Motion & Sound Mood

- **Motion:** slow and smooth in menus (eased fades, gentle drifts). Snappy in the pixel UI (instant panel pops with a 1-frame flash, stepped animations at 8–12 fps for icons).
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
- **UI scale** setting for the pixel HUD (2×, 3×, 4×).
- Never use color alone to convey information. Pair color with icons and labels, especially for rep gains and losses and for medal tiers.
- Full keyboard navigation of menus, with a visible focus ring (the green glow on glass and the ▶ cursor in pixel UI).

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
5. **`css/style.css`:** replace the green and gold card styles with glass tokens (homepage) and pixel tokens (in game). Move `PALETTE` in `js/config.js` to the tokens in §8.
6. **`index.html` / `js/home.js`:** the new centered title and the Play / Customize Character / Explore the World menu.
7. **Player:** replace the current figure with the rigged Blender character (§5) and its animation clips.
8. **New: an `assets/` folder** for GLB files, with the Blender source files kept alongside them.

Suggested order: one art slice first (the Globe, one brick hall, new trees, one rigged student, evening lighting, and the pixel filter). Once that is approved and runs well, roll out the kit to all buildings, then the remaining landmarks and characters, then the UI restyle.

---

## 14. Open Questions

1. **Explore the World:** should it be available before the player has a save, or unlock after the tutorial?
2. **Title font:** Jost 300 is the default for the thin title. Any preference (for example a slightly more geometric or more humanist thin sans)?
3. **Signature landmarks:** confirm the tier-2 list (Globe, Olin, Tomasso, Reynolds, Webster, HELV, the Quad) and add any spots students care about most.
4. **Babson "B" mark:** can we use a pixel "B" on the hoodie and in the UI, or should we avoid anything logo-like until it's cleared?
5. **Music:** commission or source CC0 lo-fi tracks? Any vibe references?
6. **Squirrel:** the Squirrel is our unofficial mascot in loading screens, a pitch judge, and an investor. Should it get a name?
