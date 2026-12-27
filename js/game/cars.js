// The fancy cars the player can drive: where they stand, how they fill space, and the ground under their wheels.
// How they drive is in Player.driveCar(); the models are in js/world/car-models.js.
import { CARS } from '../config.js';
import { ensureCCW } from '../map/geom.js';
import { createCarModel } from '../world/car-models.js';
import { Ride } from './rides.js';

const CLEAR = 0.6; // from the bodywork to where the driver steps out
const HEAD = 0.5; // from the head of a stall to the bumper
const RANGE = 700; // the others stay this close to it, so they are on campus

// [kind, paint]; the first one waits near the start of a new game
const FLEET = [
  ['supercar', 0xc8201c], ['saloon', 0x16181c], ['spyder', 0xe0a010], ['tourer', 0x123f33], ['crossover', 0x8d949b],
  ['supercar', 0x1f56b0], ['tourer', 0x5a1322], ['spyder', 0xc2c5c4], ['saloon', 0x1b2c4d],
];

export class Car extends Ride {
  constructor(kind, color) {
    super(kind, color, false, CARS[kind], createCarModel(kind, color));
    const { L, W } = this.model.size, r = W / 2 - 0.04;
    this.hull = { r, reach: L / 2 - r }; // driving, it collides as three circles: nose, middle and tail
    this.exits = [[Math.PI / 2, W / 2 + CLEAR], [-Math.PI / 2, W / 2 + CLEAR], [Math.PI, L / 2 + CLEAR], [0, L / 2 + CLEAR]];
    this.range = 350;
    this.solid = null; // its outline in the collision world while parked
  }

  get prompt() { return `Drive ${this.label}`; }

  // How the car sits at map (x, y): { base, pitch, roll } from the ground under its four wheels. Each wheel averages
  // a short stretch, so a kerb becomes a small ramp.
  stance(collision, x, y, yaw) {
    const half = this.model.wheelbase / 2, side = this.model.size.W * 0.42, ux = Math.sin(yaw), uy = -Math.cos(yaw);
    const wheel = (along, left) => [-0.4, 0, 0.4].reduce((sum, d) => sum + collision.groundAt(x + ux * (along + d) - uy * left, y + uy * (along + d) + ux * left), 0) / 3;
    const fl = wheel(half, side), fr = wheel(half, -side), rl = wheel(-half, side), rr = wheel(-half, -side);
    return { base: (fl + fr + rl + rr) / 4, pitch: -Math.atan2((fl + fr - rl - rr) / 2, half * 2), roll: Math.atan2((fl + rl - fr - rr) / 2, side * 2) };
  }

  park(collision, x, y, yaw) {
    Object.assign(this, { x, y, yaw });
    const { base, pitch, roll } = this.stance(collision, x, y, yaw), { group, size } = this.model;
    this.base = base;
    group.position.set(x, base, -y);
    group.rotation.set(pitch, yaw, roll, 'YXZ');
    this.model.turn(0);
    this.model.brake(false);
    this.model.parked(true);
    this.solid = collision.addPolygon(this.outline(), size.H * 0.94, base);
  }

  unpark(collision) {
    super.unpark(collision);
    if (this.solid) collision.remove(this.solid);
    this.solid = null;
  }

  outline() {
    const { L, W } = this.model.size, ux = Math.sin(this.yaw) / 2, uy = -Math.cos(this.yaw) / 2;
    return ensureCCW([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: this.x + ux * L * a - uy * W * b, y: this.y + uy * L * a + ux * W * b })));
  }

  // The point of the bodywork nearest to map (x, y), a touch outside it, so that a line of sight to it is clear of the car itself.
  touch(x, y) {
    const { L, W } = this.model.size, ux = Math.sin(this.yaw), uy = -Math.cos(this.yaw), dx = x - this.x, dy = y - this.y;
    const clamp = (v, m) => Math.min(m, Math.max(-m, v)), a = clamp(dx * ux + dy * uy, L / 2 + 0.03), b = clamp(dy * ux - dx * uy, W / 2 + 0.03);
    return { x: this.x + ux * a - uy * b, y: this.y + uy * a + ux * b };
  }
}

// Parks the fleet in stalls the ordinary cars left empty: one near the start and the rest as far apart as they can be.
// spots: [{ x, y, ux, uy }], the middle of a stall's head and the direction to its mouth.
export function parkCars(rides, spots, start) {
  const { collision } = rides, cars = [];
  // does it stand clear of everything, fairly level, with room to pull out of the stall?
  const place = (car, { x, y, ux, uy }) => {
    const { hull, model: { size: { L } } } = car, off = HEAD + L / 2, px = x + ux * off, py = y + uy * off, yaw = Math.atan2(ux, -uy); // nose out
    for (const d of [-hull.reach, 0, hull.reach, L / 2 + 2, L / 2 + 4]) {
      const cx = px + ux * d, cy = py + uy * d, q = collision.resolve(cx, cy, hull.r);
      if (Math.hypot(q.x - cx, q.y - cy) > 0.01) return false;
    }
    const { base, pitch, roll } = car.stance(collision, px, py, yaw);
    if (Math.abs(pitch) > 0.12 || Math.abs(roll) > 0.12 || Math.abs(base - collision.groundAt(px, py)) > 0.1) return false;
    rides.add(car, px, py, yaw);
    return true;
  };
  const far = (s) => Math.hypot(s.x - start.x, s.y - start.y);
  const open = spots.filter((s) => far(s) < RANGE).sort((a, b) => far(a) - far(b));
  for (const [kind, color] of FLEET) {
    const car = new Car(kind, color), gap = (s) => Math.min(...cars.map((c) => Math.hypot(c.x - s.x, c.y - s.y)));
    const order = cars.length ? open.map((s) => [gap(s), s]).sort((a, b) => b[0] - a[0]).map(([, s]) => s) : open;
    if (order.some((s) => place(car, s))) cars.push(car);
  }
  return cars;
}
