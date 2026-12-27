// What is underfoot at a map position, for footstep sounds. Answers from the same data the ground is drawn from
// (ground.js, pavement.js, seating.js, sites.js), going through its layers from top to bottom.
import { bbox, distToSegment, pointInPolygon } from '../map/geom.js';
import { surfaceIndex } from './drape.js';
import { groundField, smoothLine } from './ground.js';
import { COURTS } from './fence-lines.js';
import { ROAD_LIFT, pavement } from './pavement.js';
import { layTerraces } from './seating.js';

const LOOKS = ['concrete', 'brick', 'trail', 'concrete', 'concrete', 'concrete']; // terraces by `look` in seating.js: slabs, pavers, clay infield, flagstone, aggregate, stone border
const HAIR = 1e-3; // less than any two layers are apart, more than rounding

const boxed = (o, grow = 0) => { const b = bbox(o.pts); return { ...o, minX: b.minX - grow, minY: b.minY - grow, maxX: b.maxX + grow, maxY: b.maxY + grow }; };
const near = (o, x, y) => x >= o.minX && x <= o.maxX && y >= o.minY && y <= o.maxY;
const inside = (o, x, y) => near(o, x, y) && pointInPolygon(x, y, o.pts);
const along = (o, x, y) => near(o, x, y) && o.pts.some((p, i) => i && distToSegment(x, y, o.pts[i - 1].x, o.pts[i - 1].y, p.x, p.y) < o.width / 2);

// Returns kindAt(x, y): 'grass', 'woods', 'wetland', 'trail', 'concrete', 'brick', 'asphalt', 'track' or 'water'.
export function surfaceKinds(campus) {
  let kindAt = null;
  return (x, y) => (kindAt ??= survey(campus))(x, y); // on the first step, when the world is complete
}

function survey(campus) {
  const { terrain, globe } = campus, paved = pavement(campus), field = groundField(campus);
  const bricks = surfaceIndex(terrain, [paved.plazas, paved.bricks]);
  const areas = (test) => campus.areas.filter(test).map((a) => boxed(a));
  const ribbon = (o, pts) => boxed({ pts, width: o.width }, o.width / 2);
  const terraces = layTerraces(campus).map((t) => boxed(t)), square = globe && boxed(globe);
  const trails = campus.roads.filter((r) => r.kind === 'path').map((r) => ribbon(r, paved.lines.get(r)));
  const brooks = campus.streams.map((s) => ribbon(s, smoothLine(s.pts, 6)));
  // flat layers, top to bottom
  const flat = [
    ['asphalt', areas((a) => a.kind === 'parking' || (a.kind === 'pitch' && a.sport === 'tennis')).concat([...COURTS.surrounds, COURTS.strip].map((pts) => boxed({ pts })))],
    ['grass', areas((a) => a.kind === 'pitch')], ['track', areas((a) => a.kind === 'track')], ['water', areas((a) => a.kind === 'water')],
  ];
  const land = [['woods', areas((a) => a.kind === 'wood')], ['wetland', areas((a) => a.kind === 'wetland')]];
  const find = (layers, x, y) => layers.find(([, list]) => list.some((o) => inside(o, x, y)))?.[0];

  return (x, y) => {
    // floors laid by sites.js; a `hole` is a lawn in the middle of one
    const floor = field.floors?.find((f) => inside(f, x, y));
    if (floor) return floor.hole && pointInPolygon(x, y, floor.hole) ? 'grass' : 'concrete';
    if (square && inside(square, x, y)) return 'brick';
    const top = paved.surfaceAt(x, y), road = paved.roadDist(x, y) < 0;
    if (top > terrain.heightAt(x, y) + (road ? ROAD_LIFT : 0) + HAIR) return bricks(x, y) > top - HAIR ? 'brick' : 'concrete';
    if (road) return 'asphalt';
    const terrace = terraces.find((t) => inside(t, x, y));
    if (terrace) return LOOKS[terrace.look];
    if (trails.some((t) => along(t, x, y))) return 'trail';
    return find(flat, x, y) ?? (brooks.some((s) => along(s, x, y)) ? 'water' : find(land, x, y) ?? 'grass');
  };
}
