# Aerial and map survey, Babson College campus

Coordinates are simulator metres (js/config.js: x east, y north of 42.2955, -71.2665).

## Sources and licences
- MassGIS 2025 aerial imagery, 15 cm, flown 18 March to 23 April 2025, leaf-off. Service text: "No restrictions apply to these data"; acknowledgement of MassGIS is appreciated. All 20 crops come from it.
- USGS 3DEP LiDAR MA_CentralEastern_1_2021 (public AWS copy, usgs-lidar-public), about 27 million points over the area. US federal data, public domain (from general knowledge; no licence page was opened).
- OpenStreetMap via Overpass, 26 December 2026, ODbL: attribution and share-alike for derived databases. osm-fresh.json is the raw answer.
- Google Maps was not opened.

## Method
- Image tiles were resampled into simulator metres with the same projection formula as the game.
- Trees: canopy height above LiDAR ground on a 0.5 m grid, local maxima, then crown growing. crownRadius is the radius of a circle of equal area. Conifers are crowns that are green in the leaf-off image. Trees under 3 m are missing, except 23 young ones read by eye from the 2025 image.
- Tree confidence: high = evergreen, or clear crown texture in 2025; medium/low = little texture, so the tree may have been felled since 2021. This is an automatic test, not a check tree by tree.
- Dense wood: canopy cover of 60 % or more in a 25 m window, on a 5 m grid. Edges are good to about 5-10 m and overlap some buildings, lots and paths, so mask those out.
- Parking lines, stairs, seating and "other": read by eye from gridded crops. Most parking lines were redrawn over the image and corrected; lines added or changed after that check were not redrawn.
- Stairs: rise and uphill direction come from LiDAR ground heights 1 m past each end. approxSteps assumes 16 cm risers.

## Accuracy
- Ground level: 15 pedestrian crossings, OSM node against painted crossing: median 1.1 m, mean offset about -0.3 m east, -0.6 m north. 7 further crossings had no OSM node within 5 m and are not in that figure. Tennis court corners agree to about 0.3 m.
- Building corners: 13 roof corners on 5 buildings (Nichols, Recreation Center, Olin Hall, Hollister, Weissman) against the nearest OSM corner: median 3.1 m, RMS 3.5 m, mostly the roof lying west of the footprint. Likely cause: roofs lean in the image. LiDAR building outlines match the OSM footprints of most campus halls within about 1 m (best-fit shift).
- So: positions on the ground about 1 m; anything read from a roof up to 5 m.

## Limits
- LiDAR is from 2021, imagery from 2025. Occupancy is one moment in spring 2025.
- Benches, bins, lamps and railings are too small to identify at 15 cm. OSM has one bench in the area and no trees.
- Parking under the solar canopies cannot be counted.
- The lots named Lot A and Lot B, the oval and the solar canopies belong to neighbouring Olin College (offCampus field).

## Files
layout.json (field definitions in its note), trees-in-woods.json, index.json, osm-fresh.json, footprints.js, HI/LO/UN/BL.bin (LiDAR grids, 0.5 m, 3040 x 2020, origin -900,-450).
