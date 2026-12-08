#!/usr/bin/env sh
# Re-downloads Babson campus map data from OpenStreetMap (Overpass API) into data/campus-osm.json.
# Run from the repo root:  sh scripts/fetch-map.sh
# Map data © OpenStreetMap contributors, ODbL.
set -e
B='42.2890,-71.2785,42.3010,-71.2570'
Q="[out:json][timeout:90];(way(588785843);way[\"building\"]($B);relation[\"building\"]($B);way[\"highway\"]($B);way[\"leisure\"]($B);way[\"landuse\"]($B);way[\"natural\"]($B);way[\"amenity\"]($B);way[\"man_made\"]($B);way[\"waterway\"]($B);way[\"sport\"]($B);node[\"natural\"=\"tree\"]($B););out geom;"
for url in https://overpass-api.de/api/interpreter https://overpass.kumi.systems/api/interpreter; do
  code=$(curl -s -m 150 -A "campus-sim-map-fetch/0.1" --data-urlencode "data=$Q" "$url" -o data/campus-osm.tmp.json -w "%{http_code}")
  if [ "$code" = 200 ]; then mv data/campus-osm.tmp.json data/campus-osm.json; echo "Updated data/campus-osm.json from $url"; exit 0; fi
  echo "$url returned $code, trying next mirror…"
done
rm -f data/campus-osm.tmp.json
echo "All Overpass mirrors failed; kept the existing data/campus-osm.json" >&2
exit 1
