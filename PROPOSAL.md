# Babson Simulator — Project Proposal

*Status: Draft v3 for client review · 2026-12-01*

## 1. Summary

**Babson Simulator** is a 3D, open-world browser game with smooth, stylized models and a crisp pixel finish, set on a to-scale recreation of Babson's whole campus. It has **three game modes**, all launched from the homepage (`index.html`) and sharing the same campus, characters, and engine:

- **Explore the World** (built first): a free-roam life sim. You walk around campus, talk to NPCs, play mini-games, earn cash, and level up through class years. You can fly once you're an upperclassman.
- **Founder Mode** (built second): a story campaign. You pick a startup idea and a founder style, then climb from *Freshman With an Idea* to *Graduating CEO* through pitches, co-founders, and funding rounds.
- **Babson Romance** (built third): a dating RPG over one fall semester. Play as a guy or a girl, go to parties and on dates, survive the icks of hookup culture, and reach one of many endings, from making it official to the dreaded situationship.

**Tone:** playful satire with chaotic, absurd moments. It's an affectionate roast of Babson life: buzzword pitches, the group-project ghoster, a squirrel angel investor.

**Audience:** Babson students. **Platform:** desktop browser first; mobile comes later. **Saves:** fully local (browser localStorage) with no accounts and no server.

**Playable today — Explore the World (M0):** Start from the [homepage](index.html) to explore the 3D campus as a third-person student. You can walk, sprint, and jump, navigate with a minimap and full campus map, and discover named campus locations. The homepage offers a campus flyover, three save slots, and save export/import. NPC quests, mini-games, and class-year progression are planned for the next Explore the World milestones.

---

## 2. Decisions So Far

| Area | Decision |
|---|---|
| Structure | Homepage → Play → **Explore the World**, **Founder Mode**, or **Babson Romance** |
| Build order | Explore the World first, then Founder Mode, then Babson Romance, all on the same engine |
| Babson Romance | Third mode: one fall semester; play as a guy or a girl and pick who you're into; satire with heart; PG-13 (fade to black); multiple endings (see §6) |
| Visual style | Smooth, stylized 3D models made in Blender, shown through a low-resolution pixel filter; third-person camera (details in DESIGN.md) |
| Campus | **Every building on campus**, to scale, built from real building footprints |
| Season | Fixed: early fall (confirmed) |
| NPC dialogue | Scripted dialogue trees with choices that affect stats and relationships |
| Founder Mode setup | Pick a startup idea from a list (see §5) |
| Mini-games (v1) | Pitch Battle, Campus Race, Group Project Wrangler, Pickleball @ LGRAC, Spikeball on the Quad |
| Extras | Character customization, day/night + schedule, shop & upgrades, quest log & achievements |
| Online | Fully local for now; save export/import as backup |
| Art | Our own Blender models: hand-modeled key buildings, plus a shared kit of parts for everything else |
| Devices | Desktop keyboard + mouse; mobile later |
| Priority | Highest quality, as fast as possible |

---

## 3. Homepage (`index.html`)

The homepage is a menu over a slowly orbiting 3D flyover of campus. It's built from the same map, so it doubles as a showcase.

- **Play:** choose a mode
  - **Explore the World:** Continue / New Game
  - **Founder Mode:** Continue / New Game (shows "Coming soon" until that mode ships)
  - **Babson Romance:** Continue / New Game (shows "Coming soon" until that mode ships)
- **Customize character:** create or edit your student; the same character is used in all modes (shows "Coming soon" until it ships)
- **Settings** (also in the pause menu): sound effects on/off, music on/off and volume. Planned: graphics quality, controls, mouse sensitivity
- **Saves:** export / import / delete
- **Credits:** including the OpenStreetMap attribution

---

## 4. Mode 1 — Explore the World

Open-world life sim. There's no single ending; the goal is to grow from freshman to senior and explore everything.

### 4.1 Core loop
```
 Explore campus ──► Talk to NPCs / pick up side quests
       ▲                       │
       │                       ▼
 Unlock areas,          Play mini-games & side hustles
 abilities, items              │
       ▲                       ▼
       └── Spend in shop ◄── Earn Cash · XP · Rep
```

Three resources:
- **Cash ($):** spent in the shop on outfits, scooter, and upgrades.
- **XP:** levels you up through class years.
- **Rep:** per-NPC relationship score. High rep unlocks better quests, partners, and discounts.

### 4.2 Progression — Class Years
| Level | Title | Unlocks |
|---|---|---|
| 1 | Freshman | Walk, sprint, Campus Race, Spikeball |
| 2 | Sophomore | Shop, scooter, Group Project Wrangler, Pickleball |
| 3 | **Junior** | **Flying**, rooftop areas, night events, Pitch Battle |
| 4 | Senior | Flight upgrades, all fast-travel points, senior-only secrets |
| 5 | Alumni | Post-graduation free roam with everything unlocked, prestige cosmetics |

**Flying** works as a glide/hover ability with a stamina meter that you upgrade in the shop. That keeps it fun without breaking the races.

### 4.3 Exploration
- **Collectibles:** hidden golden acorns (the "Squirrel Fund") scattered across campus, including rooftops you can only reach by flying.
- **Landmark discovery:** first visit to each building adds it to your Campus Map journal and gives a small XP bonus. Discovering every building is an achievement.
- **Secrets & Easter eggs:** a hidden room under the library, the Globe spinning if you run into it, and similar.
- **Photo mode:** pause, free camera, hide the HUD.
- **Fast-travel points:** unlocked once you've discovered them, so the real-scale campus never feels like a slog.

---

## 5. Mode 2 — Founder Mode

A story campaign on the same campus with a beginning, a middle, and multiple endings.

### 5.1 Setup: pick your startup and founder style
The player makes two choices from lists at the start:

**A. Startup idea (sets difficulty)**
| Difficulty | Example ideas |
|---|---|
| Easy | Dorm snack delivery · Textbook resale app |
| Medium | AI study buddy · Campus ride-share |
| Hard | Uber for Squirrels · Blockchain for Trim leftovers · A Babson-branded space program |

Harder ideas have tougher judges, smaller payouts, and skeptical NPCs, and the endings are more dramatic if you pull it off.

**B. Founder style (sets playstyle and ending)**
| Style | How it plays |
|---|---|
| Do-Gooder (pacifist) | Social enterprise. You win through rep and honest pitches. No sabotage options. Slower cash, very loyal team. |
| Hustler (neutral) | Balanced. Some shortcuts available. |
| Shark (extreme) | Poach co-founders, sabotage your rival, promise anything in pitches. Fast cash, but rep crashes and the team may mutiny. |

Each combination of idea and style changes dialogue options and leads to one of several endings, for example "Beloved Founder", "Acquired", or "Indicted (satirically)".

### 5.2 Startup stages
Each stage needs **XP + cash + one key story quest**.

| # | Stage | Gate quest (example) | Unlocks |
|---|---|---|---|
| 1 | Freshman With an Idea | Tutorial: pitch your idea to your RA | Campus Race, Spikeball |
| 2 | Co-founder Found | Recruit a co-founder at Trim (3 candidates with different perks) | Group Project Wrangler, Shop |
| 3 | MVP Built | Survive a group project and ship the prototype | Scooter, Pickleball |
| 4 | **Seed Round** | Win your first Pitch Battle | **Flying**, rooftop areas, night events |
| 5 | Series A | Win the final pitch against a rival founder | Flight upgrade, startup office |
| 6 | Graduating CEO | Commencement finale (ending depends on idea and style) | Credits, New Game+ |

---

## 6. Mode 3 — Babson Romance

A dating RPG set over one fall semester. You go to parties, go on dates, text too much, catch icks, give icks, and end up with someone, with no one, or in a situationship nobody can explain. It uses the same campus, engine, and character as the other two modes.

**Tone:** satire with heart. Most of it roasts Babson dating and hookup culture: the guy who pitches his startup at a party, the 2am "u up?", the "let's not put a label on it." A few story beats are honest about mixed signals, being left on read, and the difference between a hookup and a real connection. **Content rating: PG-13.** Flirting and kissing are shown. Hookups are implied, and the scene fades to black.

### 6.1 Setup: who you are and who you're into
- **Play as a guy or a girl** using the shared character creator (§9.3).
- **Pick who you're into:** guys, girls, or everyone. Your dating pool is built from that choice, and everyone in it is open to your character.
- **Pick an opening vibe** that sets your starting stats: *Hopeless Romantic* (high Realness), *Party Animal* (high Social Battery), *Lowkey Mysterious* (high Wit), or *Main Character* (high Confidence).

### 6.2 The semester (core loop)
The story runs for **12 in-game weeks, from move-in to finals**.

```
 Weekdays: class, dates, mini-games, recharge alone
       │                                  ▲
       ▼                                  │
 Phone: texts, DMs, stories ──► Weekend party or event
       ▲                                  │
       └──── Icks, rep, and rumors ◄──────┘
```

- **Weekdays:** each day you pick 2 actions: go to class, take someone on a date, play a mini-game, hang out with your best friend, or recharge.
- **Weekends:** one party or event, the high-stakes nights where most romance progress (and most disasters) happen.
- **Key weeks:**

| Week | Event |
|---|---|
| 1 | Move-in, orientation mixer, meet the cast |
| 3 | First house party |
| 5 | Pre-game in the dorm → themed party ("CEOs & Office Hoes") |
| 8 | Halloween party (costume choice matters) |
| 10 | Formal invite: who you ask, who asks you, and who you turn down |
| 12 | Finals week: the "what are we?" talk, then your ending |

### 6.3 RPG systems

**Player stats.** These go up through choices, dates, and mini-games, and some dialogue options only unlock at a certain stat.

| Stat | What it does |
|---|---|
| Rizz | Opens bolder flirting options |
| Confidence | Lets you approach people, make the first move, and say how you feel |
| Wit | Unlocks jokes and comebacks |
| Realness | Unlocks honest, vulnerable options, which are needed for most relationship endings |
| Social Battery | Your stamina. It drains at parties and recharges when you're alone or with your best friend. At 0 you have to leave the party (an "Irish exit" is an option) |
| Campus Rep | What the group chat thinks of you. It moves with rumors, being seen with people, and how you treat people |

**Ick meter.** Every love interest has hidden **icks** and **green flags**. Triggering an ick fills their meter, and if it fills all the way they ghost you. Green flags lower it. You learn someone's icks by paying attention, asking their friends, or making mistakes. Icks also run the other way: love interests have their own, and you can catch the ick on them.

**Icks vs. red flags.** The game separates the two. **Icks** are petty and funny: Venmo-requesting you for half a drink, saying "let's circle back" on a date, running to catch a shuttle. **Red flags** are real: someone who pressures you, only texts after midnight, or talks badly about everyone they've dated. Noticing red flags and walking away is rewarded, never punished. This is where the "with heart" part of the tone lives.

**Turn-based conversations.** Important conversations play like an RPG battle. You pick a move each turn (**Flirt, Joke, Be Real, Ask a Question, Compliment, Flex, Exit Gracefully**) and try to fill their **Vibe meter** before your Social Battery runs out. Each love interest is strong or weak against different moves: Flex works on one person and is an instant ick for another.

**Items and outfits.** You buy them in the shop or win them in mini-games, and they give buffs before a party or date:
- **Outfits:** the Babson quarter-zip (+Rep with the finance crowd, an ick for the artsy crowd), a going-out top, a formal outfit
- **Cologne / perfume:** +Rizz. Wearing too much is an ick ("I could smell you from Olin")
- **Trim coffee:** +Social Battery for one event
- **Gifts:** each love interest has a favorite and one gift that backfires

### 6.4 Love interests
There are **6 love interests at launch (3 guys, 3 girls)**. Each one is a satirical Babson archetype with a real person underneath, their own story arc, icks, green flags, and an ending. They're all fictional (see Risks).

| Archetype | The bit | The person underneath |
|---|---|---|
| The Finance Bro | Patagonia vest, talks about his internship, rates parties on a 1–10 "ROI" | Under pressure from family to "make it" |
| The Founder | Pitches their startup within 30 seconds of meeting you | Secretly terrified it'll fail |
| The D3 Athlete | Always at LGRAC, speaks only in sports metaphors | Wants to be known for more than the sport |
| The Girlboss | Has a 5-year plan and a color-coded calendar, schedules your dates | Has never let herself have fun |
| The Influencer | Every date is content, and "this is going on the story" | Lonely behind the follower count |
| The Chill One | The Spikeball regular, impossible to read, replies "haha" | Actually just shy |

Recurring side characters:
- **Your best friend:** non-romanceable wingperson and voice of reason. They run the Overanalyze mini-game and call you out when you ignore a red flag.
- **The Ex-Situationship:** shows up at the worst possible party.
- **The Campus Squirrel:** cameos throughout. Romanceable only in a chaos ending.

### 6.5 Parties and dates
**Parties** are the semester's set pieces. Each one is a small open area you move around, with people to talk to, mini-events, and a Social Battery clock:
- **Dorm pre-game:** low stakes. You plan the night with your friend and pick an outfit.
- **House party:** crowded, loud, full of chances and chaos. You can get stuck talking to the Founder about their pitch deck.
- **Themed party:** costume and theme choices affect how people react.
- **Formal / semi-formal:** the big week-10 event. Who you bring sets up your ending.

Party events include the dance floor (a rhythm mini-game), a "two truths and a lie" circle, the kitchen, where the real conversations happen, and the classic "do you want to get out of here?" choice. Hookups only happen when both people clearly want to, and they fade to black. The next morning has consequences: texts, rumors, Campus Rep, and whether it turns into something or nothing.

**Daytime dates** let you get to know someone and build Realness: lunch at Trim, a walk around campus, a study date at Horn Library, and (later in the semester) a day trip into Boston.

### 6.6 Phone and social media
A phone UI you can open any time:
- **Texts and DMs:** you pick replies, and *when* you reply matters. Double-texting, leaving someone on read, and the 2am "u up?" all have consequences.
- **Stories:** post from parties and see who viewed. Posting too much is an ick for some people and a green flag for the Influencer.
- **The group chat:** where rumors spread and Campus Rep goes up or down.
- **Overanalyze (mini-game):** send a screenshot to your best friend and work out together what "k." versus "ok!!" really means. Reading the text correctly gives you a bonus on your next reply.

### 6.7 Mini-game crossovers
The shared mini-games (§7) double as dates and ways to impress people:
- **Pickleball date:** a co-op rally challenge. Winning too hard can be an ick.
- **Spikeball on the Quad:** team up with your crush, or show off in front of them.
- **Group Project Wrangler:** your crush is in your group, and the Ghoster is too.
- **Campus Race:** "Late to Our First Date," a timed sprint to Trim.

### 6.8 Endings
Your ending depends on who you've grown closest to, your icks and red-flag choices, your stats, and what you say in the week-12 "what are we?" talk. Every ending closes with a **Romance Résumé**: a satirical summary card of your semester.

| Type | Endings |
|---|---|
| **Real relationship** (good) | You make it official. Each of the 6 love interests has a unique ending, so there are 6 in total |
| **Happily single** (good) | *Main Character Energy:* you choose yourself, your friends, and your GPA. This is a win, not a fail state |
| **Situationship limbo** (bad-ish) | *"What Are We?":* the semester ends and nobody ever answers the question |
| **Chaos** (secret) | *Exposed in the Group Chat* (you got caught talking to three people) · *Ghosted by Everyone* (you maxed out every Ick meter) · *Married to the Grind* (you skipped every party to work on a startup) · *The Squirrel Ending* |

Getting every ending is an achievement. New Game+ keeps your phone contacts and shows which icks you've already found.

---

## 7. Mini-Games

The mini-games are shared by all three modes. They launch from in-world locations, are replayable, and pay out cash, XP, and rep. Each has bronze, silver, and gold targets. In Founder Mode, a few are story versions with higher stakes. In Babson Romance, some double as dates (see §6.7).

### 7.1 Pitch Battle (Arthur M. Blank Center)
- Turn-based card-style pitch. Each round, pick a line for **Problem → Solution → Market → Ask**.
- Three judges with visible personalities (the Numbers Person, the Vibes Person, the Squirrel). Each reacts differently to buzzwords, data, and confidence.
- **Timing meter** on each line for delivery quality. A rival founder heckles you.
- In Founder Mode, this is how you raise funding, and Shark-style pitches can win big but backfire.

### 7.2 Campus Race
- Checkpoint time trials across the real campus. Run courses early, then flying courses later.
- **Ghost replay** of your personal best, with par times for medals.
- Several routes, e.g. "Late to Class" (Horn → Olin in 90s) and "Rooftop Dash" (flying only).

### 7.3 Group Project Wrangler (Horn Library)
- Time-management puzzle. Drag tasks onto teammates before the deadline.
- Teammate traits: *Overachiever* (fast, gets stressed), *Ghoster* (disappears randomly), *Slide Guy* (only does slides), *Chaos Agent* (random double-or-nothing).
- Good management builds rep, and final grade becomes XP.

### 7.4 Pickleball @ LGRAC
- 1v1 arcade pickleball against NPCs. Simple controls: move plus timed swing with direction.
- Ladder of opponents, from a classmate up to a final-boss professor archetype.

### 7.5 Spikeball on the Quad
- 2v2 arcade roundnet with an NPC partner whose skill depends on your rep with them.
- Short, fast rounds; a good early-game cash and XP source.

### Later mini-game ideas (not v1)
- **Coffee Rush** (café shift for steady income), **Case Comp Speedrun**, **Trivia Night**.

---

## 8. NPCs & Dialogue

- **About 15 named NPCs at launch, shared across modes, plus the 6 Babson Romance love interests and their side cast (§6.4).** They're fictional characters built on Babson archetypes, not real professors or students (see Risks).
  - Examples: your RA, 3 co-founder candidates, rival founder, 3 pitch judges, the Ghoster, a career-center coach, a campus squirrel investor, and the dining-hall legend.
- **Branching dialogue trees.** Choices change rep, can start quests, and sometimes cost or earn cash. In Founder Mode, lines also change with your founder style.
- **Schedules.** NPCs move around campus based on the in-game clock (class in the morning, Trim at lunch, the Quad in the afternoon).
- **Ambient students** fill the campus with short one-liners so it feels alive.

---

## 9. World & Systems

### 9.1 The campus map
- **Every building on campus, to scale.** Footprints, paths, roads, parking, and green space come from **OpenStreetMap** data for Babson. The footprints set each building's position, size, and collision. The buildings themselves are Blender models or are assembled from a shared Blender kit (walls, windows, doors, roofs, trim).
- **Three levels of detail:**
  1. **Gameplay buildings** get hand-modeled Blender exteriors and interiors: Arthur M. Blank Center (pitch room), Horn Library, LGRAC (courts), Trim (dining), plus the player's dorm.
  2. **Signature landmarks** get hand-modeled Blender exteriors (real roof shapes, colors, signature features): the Babson Globe, Olin Hall, Tomasso Hall, Reynolds Campus Center, Webster Center, Herring Entrepreneurial Leadership Village, the Quad, and others the client names.
  3. **All other buildings** (residence halls, academic and admin buildings) are assembled from the Blender kit on accurate footprints and heights, with correct materials and colors (brick, glass, and so on). Exteriors only.
- Every building gets a name label and a Campus Map journal entry.

**References needed from client:**
- A current official campus map (PDF or image) to cross-check names and fill any gaps in OpenStreetMap
- Photos of key buildings (front facade plus any signature details), especially the gameplay buildings above
- Names of any new or renamed buildings, and student nicknames for places
- Favorite spots, traditions, and inside jokes to hide around campus

### 9.2 Day/night & schedule
- An in-game day takes about 20 real minutes. The sky, lighting, and street lamps change over the day. The season stays fixed.
- Some events only happen at certain times, e.g. night-time rooftop races or a late-night Trim run.

### 9.3 Character customization
- **Play as a guy or a girl**, plus name, body and face options, outfit colors, and **major**. Shared across all modes. Each major gives a perk:
  - Entrepreneurship: better pitch odds · Finance: more cash from rewards · Marketing: rep gains up · Business Analytics: see judges' preferences.

### 9.4 Shop & upgrades
- **Cosmetics:** outfits, hats, the Babson-green hoodie. Cosmetics are shared across modes.
- **Mobility:** scooter, flight-stamina upgrades, and a later jetpack trail.
- **Founder Mode only:** rent an office, hire an intern NPC (passive income), and decorate.

### 9.5 Quest log & achievements
- Main quests, side quests from NPCs, and repeatable daily tasks.
- About 40 achievements across all modes, e.g. *"Synergy"* (use 10 buzzwords in one pitch), *"Tour Guide"* (discover every building), or *"Never Been Ghosted"* (fitting for both Group Project Wrangler and Babson Romance).

### 9.6 Controls (desktop)
| Action | Key |
|---|---|
| Move / sprint | WASD / Shift |
| Jump / fly (hold) | Space |
| Interact / talk | E |
| Map / quests / inventory | M / J / I |
| Camera | Mouse |

### 9.7 Saving
- Autosaves to **localStorage** on key events and every 60 seconds.
- Your character and cosmetics are shared. Each mode keeps its own progress, with 3 save slots per mode.
- **Export/import save file** (JSON) so progress survives clearing the browser or switching laptops.
- Saves carry a version number so updates don't break existing saves.

---

## 10. Technical Approach

| Layer | Choice | Why |
|---|---|---|
| Language / build | Plain JavaScript modules, no build step (multi-page: homepage, Explore the World, Founder Mode) | Runs anywhere, including machines without Node. TypeScript + Vite can be added later if the codebase needs it. |
| 3D engine | Three.js (0.170, from CDN) | Mature, lightweight, huge ecosystem, runs in any browser |
| Physics / collision | Custom 2D collision for walking (M0); Rapier (WASM) when ball physics arrive (M1/M2) | The campus is flat, so walking collision is simple and fast; real physics is only needed for pickleball and Spikeball |
| UI / HUD / menus | HTML/CSS overlay (Preact) | Dialogue, shop, and menus are faster to build in DOM than in 3D |
| Map data | OpenStreetMap → baked JSON at build time | Real-scale footprints for every building without hand-modeling |
| Assets | Blender models exported as GLB, loaded with Three.js's own GLTFLoader | One consistent look that we own; no new library or build step |
| Audio | Howler.js + CC0 music/SFX | Simple and reliable cross-browser audio |
| Dialogue / quests | Data files (JSON/YAML), not code | Easy to add NPCs and mode-specific content without touching the engine |
| Hosting | Static site (GitHub Pages) | Free and zero-maintenance; works because there's no backend |

**Architecture note:** all three modes run on one shared engine (world, player, NPCs, mini-games, saves). Each mode is a thin layer of rules and content on top, so Founder Mode and Babson Romance reuse almost everything built for Explore the World. Babson Romance adds a phone UI and turn-based conversations, both built as HTML overlays like the rest of the UI, and stores its love-interest scripts, icks, and endings in data files.

**Performance target:** 60 fps on a typical student laptop with integrated graphics, and under 10 seconds to first playable on campus Wi-Fi. The full campus uses distance-based detail levels (LOD) to keep this target.

---

## 11. Delivery Plan

Approach: **vertical slice first.** We get one complete, polished loop playable early, then add content in passes. Each milestone ends with something you can play.

| Milestone | What you can play |
|---|---|
| **M0 — Foundations** ✅ | Playable Explore the World mode with a full campus generated from map data, third-person movement, collision, a minimap, a full campus map, and place discovery. The homepage includes a campus flyover, save slots, save export/import, and a Founder Mode preview. |
| **M0.5 — Art Slice** | The Globe and one brick hall rebuilt from Blender models, with new trees, evening lighting, the pixel filter, and one rigged student. The rest of campus keeps its current look until this is approved and holds 60 fps on a typical student laptop. |
| **M0.6 — Campus Art Rollout** | The Blender kit applied to every building, plus new trees, paths, and props across campus. Hand-modeled landmarks continue through M3. |
| **M1 — Explore the World Slice** | Character creator, 3 NPCs with dialogue, Campus Race, Spikeball, HUD with cash/XP/level |
| **M2 — Mini-Game Pass** | Pitch Battle, Group Project Wrangler, Pickleball |
| **M3 — Explore the World Complete** | Class-year progression, flying, shop, quest log, achievements, day/night, NPC schedules, collectibles, fast travel, remaining hand-modeled landmarks, audio |
| **M4 — Explore the World Launch** | Playtest with Babson students, balancing, bug fixing, deploy to the web |
| **M5 — Founder Mode** | Idea and founder-style picker, 6-stage story campaign, multiple endings, Founder-only content |
| **M6 — Babson Romance** | Who-you're-into setup, 12-week semester, stats and Ick meters, turn-based conversations, phone UI, 4 party scenes plus dates, 6 love interests, all endings |
| *Later* | Mobile touch controls, online leaderboard, more mini-games |

---

## 12. Out of Scope for v1
- Mobile/touch support (planned later)
- Online leaderboards, accounts, multiplayer
- AI-generated (LLM) NPC conversations
- Interiors for non-gameplay buildings
- Changing seasons (Babson Romance runs to finals but keeps the early-fall look)
- Explicit sexual content (Babson Romance is PG-13 and fades to black)

---

## 13. Risks & Considerations
- **Real-scale campus can feel slow.** Sprint, scooter, fast travel, and flying address this. We'll tune distances in playtests.
- **Every building means many buildings.** Only the gameplay buildings and landmarks are modeled by hand. The shared kit covers the rest, and three levels of detail keep performance manageable.
- **Reference photos.** The photo pack in `Building-refs/` has no photo for 31 of its 60 entries. Hand-modeled buildings need photos first, ideally our own.
- **AI 3D tools (such as World Labs Atlas).** Used only for reference and mood tests, not for shipped models. Check who owns the output on the plan being used, and use only photos we took.
- **Babson name, logos, and real people.** Using the Babson name and well-known landmarks for a student project is generally fine. Official logos, and anything that looks like an official college product, should be cleared with the college before wide public release. NPCs will be fictional to avoid portraying real faculty or students.
- **Romance and hookup content.** The topic is sensitive, so the rules are fixed: PG-13 with fades to black; consent is clear on screen; pressuring someone is always a red flag, never a winning strategy; drinking is never a stat buff; and love interests are fictional archetypes, not real people or groups. A content review with student playtesters before release is recommended.
- **OpenStreetMap license.** It's free to use but requires credit ("© OpenStreetMap contributors") on the credits screen.
- **localStorage can be wiped.** Clearing browser data deletes saves. Export/import save files mitigate this.
- **Scope.** This is a large feature list. Shipping each mode as a complete game before starting the next (Explore the World, then Founder Mode, then Babson Romance) keeps a great, shippable game available at every stage.

---

## 14. Open Questions for the Client
1. **Founder Mode choices:** keep both pickers (startup idea for difficulty plus founder style for playstyle), or use only one?
2. **References:** can you share the official campus map and photos of the key buildings (see §9.1)?
3. **Season:** is early fall right, or would you prefer winter (snow) or spring?
4. **Class-year progression:** is Freshman → Senior → Alumni the right leveling for Explore the World?
5. **Playtesters:** do you have a group of Babson students who can playtest at M1, M4, and M6?
6. **Babson Romance cast:** are the 6 archetypes (Finance Bro, Founder, D3 Athlete, Girlboss, Influencer, Chill One) right, or are there Babson types we're missing?
7. **Babson Romance timing:** the semester runs past Halloween to finals. Is it okay that the campus keeps its early-fall look, or should Romance mode get late-fall visuals?
8. **Babson Romance parties:** any real Babson traditions or events (themed parties, formals, campus events) the parties should be based on?
