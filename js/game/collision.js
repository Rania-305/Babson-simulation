// 2D collision world: building walls as segments, round obstacles (tree trunks,
// the Globe) as circles. Everything lives in a uniform grid for fast lookup.
// Heights stored here and passed to the queries are scene y, not meters above the ground.
import { closestOnSegment, pointInPolygon, segmentIntersectT } from '../map/geom.js';

const CELL = 16;

export class CollisionWorld {
  constructor() {
    this.cells = new Map();
    this.polys = [];
    this.ceilings = []; // storeys above an open ground floor: nobody bumps into them, but the camera must not enter
    this.groundAt = () => 0; // scene y of the walkable surface at map (x, y); world.js plugs in the real ground
  }

  key(cx, cy) { return cx * 73856093 ^ cy * 19349663; }

  cellsFor(minX, minY, maxX, maxY, fn) {
    const x0 = Math.floor(minX / CELL), x1 = Math.floor(maxX / CELL);
    const y0 = Math.floor(minY / CELL), y1 = Math.floor(maxY / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) fn(this.key(cx, cy));
  }

  insert(item, minX, minY, maxX, maxY) {
    this.cellsFor(minX, minY, maxX, maxY, (k) => {
      let c = this.cells.get(k);
      if (!c) { c = []; this.cells.set(k, c); }
      c.push(item);
    });
  }

  // height is measured from base, the level the thing stands on
  addPolygon(pts, height, base = this.groundAt(pts[0].x, pts[0].y)) {
    const top = base + height;
    const poly = { type: 'poly', pts, height: top };
    this.polys.push(poly);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const seg = { type: 'seg', ax: a.x, ay: a.y, bx: b.x, by: b.y, height: top, poly };
      this.insert(seg, Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y));
      minX = Math.min(minX, a.x); maxX = Math.max(maxX, a.x); minY = Math.min(minY, a.y); maxY = Math.max(maxY, a.y);
    }
    this.insert(poly, minX, minY, maxX, maxY);
  }

  addCircle(x, y, r, height = 4, base = this.groundAt(x, y)) {
    this.insert({ type: 'circle', x, y, r, height: base + height }, x - r, y - r, x + r, y + r);
  }

  // A block that hangs between two scene heights over an outline
  addCeiling(pts, low, high) { this.ceilings.push({ pts, low, high }); }

  // Underside of the storey above a map position, or Infinity in the open
  ceilingAt(x, y) {
    let low = Infinity;
    for (const c of this.ceilings) if (pointInPolygon(x, y, c.pts)) low = Math.min(low, c.low);
    return low;
  }

  query(minX, minY, maxX, maxY) {
    const out = new Set();
    this.cellsFor(minX, minY, maxX, maxY, (k) => {
      const c = this.cells.get(k);
      if (c) for (const it of c) out.add(it);
    });
    return out;
  }

  // Push a circle (x, y, r) out of everything reaching above footY (default: standing on the ground here).
  // Returns corrected position.
  resolve(x, y, r, footY = this.groundAt(x, y)) {
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (const it of this.query(x - r - 1, y - r - 1, x + r + 1, y + r + 1)) {
        if (it.height <= footY + 0.05) continue;
        if (it.type === 'seg') {
          const c = closestOnSegment(x, y, it.ax, it.ay, it.bx, it.by);
          const dx = x - c.x, dy = y - c.y;
          const d = Math.hypot(dx, dy);
          if (d < r && d > 1e-6) {
            // only push outward (polygons are CCW, outward normal is to the right of a->b)
            const nx = it.by - it.ay, ny = -(it.bx - it.ax);
            const side = dx * nx + dy * ny;
            const push = side >= 0 ? r - d : r + d;
            const ux = side >= 0 ? dx / d : -dx / d, uy = side >= 0 ? dy / d : -dy / d;
            x += ux * push; y += uy * push; moved = true;
          }
        } else if (it.type === 'circle') {
          const dx = x - it.x, dy = y - it.y;
          const d = Math.hypot(dx, dy), min = r + it.r;
          if (d < min) {
            const ux = d > 1e-6 ? dx / d : 1, uy = d > 1e-6 ? dy / d : 0;
            x = it.x + ux * min; y = it.y + uy * min; moved = true;
          }
        } else if (it.type === 'poly' && pointInPolygon(x, y, it.pts)) {
          // tunneled inside (e.g. spawned in or very fast): eject through nearest edge
          let best = null, bd = Infinity;
          for (let i = 0; i < it.pts.length; i++) {
            const a = it.pts[i], b = it.pts[(i + 1) % it.pts.length];
            const c = closestOnSegment(x, y, a.x, a.y, b.x, b.y);
            const d = Math.hypot(x - c.x, y - c.y);
            if (d < bd) { bd = d; best = c; }
          }
          if (best) {
            const dx = best.x - x, dy = best.y - y, d = Math.hypot(dx, dy) || 1;
            x = best.x + (dx / d) * r; y = best.y + (dy / d) * r; moved = true;
          }
        }
      }
      if (!moved) break;
    }
    return { x, y };
  }

  // Highest obstacle top directly under (x, y), used for landing on low things.
  isInsideBuilding(x, y) {
    for (const it of this.query(x, y, x, y)) if (it.type === 'poly' && pointInPolygon(x, y, it.pts)) return it;
    return null;
  }

  // First hit fraction along a 3D line (map x/y + scene y) against walls, for the camera.
  raycast(x0, y0, h0, x1, y1, h1) {
    let best = 1;
    for (const it of this.query(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1))) {
      if (it.type !== 'seg') continue;
      const t = segmentIntersectT(x0, y0, x1, y1, it.ax, it.ay, it.bx, it.by);
      if (t !== null && t < best && h0 + (h1 - h0) * t < it.height + 0.5) best = t;
    }
    for (const { pts, low, high } of this.ceilings) {
      if (h0 < low && h1 > low) { // up through the underside
        const t = (low - h0) / (h1 - h0);
        if (t < best && pointInPolygon(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, pts)) best = t;
      }
      pts.forEach((a, i) => { // or in through a wall above it
        const b = pts[(i + 1) % pts.length], t = segmentIntersectT(x0, y0, x1, y1, a.x, a.y, b.x, b.y), h = t === null ? 0 : h0 + (h1 - h0) * t;
        if (t !== null && t < best && h > low && h < high) best = t;
      });
    }
    return best;
  }
}
