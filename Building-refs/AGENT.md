# Instructions for campus reconstruction

Use the supplied official map as the canonical identity and relative-layout reference, not as survey-grade geometry. Use OSM for footprint and path geometry only after spatial alignment and identity review. Do not overwrite names merely because an OSM label differs. `buildings.json` IDs are internal keys; map_number is the official printed number. Optional map_label_uv is a normalized printed label position (top-left origin), not a centroid or geographic coordinate. Woodland Hills is an inset and must not be placed by main-map pixel coordinates. Establish a separate geographic registration for it.

For each record, maintain OSM feature IDs, aliases, evidence, footprint status, mesh status, and uncertainty separately. Match by position, neighboring structures, footprint shape, and name. One official entry can have multiple footprints and one connected complex can contain multiple official entries. Do not assign one polygon twice without recording a shared complex. Keep unresolved matches unassigned. Do not use current OSM as ground truth for historic photos.

Important distinctions:
- 33a and 33b share map number 33: BECC and HELV. Treat as named parts of a complex pending footprint confirmation, not two arbitrary duplicate buildings. Map announces an executive lodge/conference center opening in 2027; do not assume completed geometry for a 2026 scene. Map marker 32 is not separately identified in the supplied legend.
- 28 is Horn Library/Babson Commons/Cutler Center; 29 is Horn Computer Center. Library imagery before the 2019 expansion cannot define the current entrance.
- 25 Reynolds and 26 Sorenson Center for the Arts are adjacent; 7 includes Sorenson Visual Arts Center, a distinct location.
- 30 covers Len Green Recreation and Athletics Complex/Webster Center; model connected volumes only after checking footprints.
- 16 is the globe park, not a building. Globe moved there in 2019; do not put it at Coleman based on older imagery.
- 46 is Olin graduate business school, not the neighboring Olin College of Engineering.
- 50 is Lunder Undergraduate Admission Center at Mustard Hall. 81 is Mandell Family Hall. 82 includes the Innovation Center. 84 includes The Generator; these names are not separate free-standing structures by default.
- 70–80: 72 is Woodland Hill 2A; 73 is Woodland Hill 3. Do not infer unit number from map number.
- Parking lots and athletic fields are not building meshes. Map label 32 remains unresolved.

Photo workflow: read `download-results.json` for local filenames. Use visually inspected references for facade cues only, not exact measurements or bearings. For candidates, verify actual image contents, date, and subject before use. Capture or source two distinct exterior viewpoints at minimum (ideally four facades and a roof view) for each record; never claim a missing view was observed. Preserve proportions, roof form, materials, glazing rhythm, and relation to terrain. Use provisional neutral blockouts for unknown sides and clearly mark them. Avoid invented doors or interior layouts. Build exterior walkable world first; defer interior models.
