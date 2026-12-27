// E-scooters and bikes the player can ride: the player's own scooter plus shared ones beside the campus bike racks.
// How they drive is in Player.steer(); this file parks them, finds the nearest one and handles getting on and off.
// The cars (cars.js) are rides too.
import * as THREE from 'three';
import { PALETTE, PLAYER, RIDES } from '../config.js';
import { distToSegment } from '../map/geom.js';
import { createRideModel } from '../world/ride-models.js';

const REACH = 2.2; // how close the player must stand to get on
const HIDE = 180; // parked ones vanish beyond this distance
export const STOPPED = 3; // a car must be slower than this (m/s) to get out
const KICKSTAND = 0.09; // how far a parked one leans over
const SHARED = { scooter: [PALETTE.gold, PALETTE.white], bike: [0x2f5f8f, 0xa63a2c, 0x3d4247] };

export class Ride {
  constructor(kind, color, own = false, spec = RIDES[kind], model = createRideModel(kind, color)) {
    this.kind = kind;
    this.own = own;
    this.spec = spec;
    this.model = model;
    this.range = HIDE;
    this.exits = [[Math.PI / 2, 0.75], [-Math.PI / 2, 0.75], [Math.PI, 1.3]]; // where to step off, best first: angle from the heading, distance
    this.x = this.y = this.yaw = 0; // map position; yaw as in Player
    this.base = 0;
    this.phase = 0; // of the pedals
  }

  get label() { return this.own ? `your ${this.spec.name}` : `this ${this.spec.name}`; }
  get prompt() { return `Ride ${this.label}`; }

  // The point of it nearest to map (x, y).
  touch() { return this; }

  unpark() { this.model.parked(false); }

  park(collision, x, y, yaw) {
    Object.assign(this, { x, y, yaw });
    const half = this.model.wheelbase / 2, ux = Math.sin(yaw), uy = -Math.cos(yaw);
    const front = collision.groundAt(x + ux * half, y + uy * half), rear = collision.groundAt(x - ux * half, y - uy * half);
    this.base = (front + rear) / 2;
    const g = this.model.group;
    g.position.set(x, this.base, -y);
    g.rotation.set(-Math.atan2(front - rear, half * 2), yaw, -KICKSTAND, 'YXZ'); // onto the stand, which is on the left
    this.model.turn(0.25);
    this.model.parked(true);
  }
}

export class Rides {
  constructor(campus, collision, racks = []) {
    this.campus = campus;
    this.collision = collision;
    this.group = new THREE.Group();
    this.group.name = 'rides';
    this.list = [];
    this.roads = campus.roads.filter((r) => r.kind === 'road');
    this.placeShared(racks);
  }

  add(ride, x, y, yaw) {
    ride.park(this.collision, x, y, yaw);
    this.list.push(ride);
    this.group.add(ride.model.group);
    return ride;
  }

  // Free, fairly level ground for a parked vehicle, off the road and apart from the others?
  free(x, y, yaw) {
    const { collision } = this, b = this.campus.bounds, ux = Math.sin(yaw), uy = -Math.cos(yaw), heights = [];
    if (x < b.minX + 2 || x > b.maxX - 2 || y < b.minY + 2 || y > b.maxY - 2 || collision.isInsideBuilding(x, y)) return false;
    if (this.list.some((r) => Math.hypot(r.x - x, r.y - y) < 1)) return false;
    for (const s of [-0.6, 0, 0.6]) {
      const px = x + ux * s, py = y + uy * s, q = collision.resolve(px, py, 0.3);
      if (Math.hypot(q.x - px, q.y - py) > 0.01) return false;
      heights.push(collision.groundAt(px, py));
    }
    if (Math.max(...heights) - Math.min(...heights) > 0.3) return false;
    return !this.roads.some((r) => r.pts.some((p, i) => i && distToSegment(x, y, r.pts[i - 1].x, r.pts[i - 1].y, p.x, p.y) < r.width / 2 + 1));
  }

  // A bike on one side of every rack and an e-scooter on the other, nose toward the walk.
  placeShared(racks) {
    racks.forEach((rack, i) => {
      const yaw = Math.atan2(rack.dy * rack.side, rack.dx * rack.side); // (sin yaw, -cos yaw) points to the walk
      for (const [kind, side] of [['bike', i % 2 ? 1 : -1], ['scooter', i % 2 ? -1 : 1]]) {
        for (const off of [1.6, 2.1, 2.7]) {
          const x = rack.x + rack.dx * side * off, y = rack.y + rack.dy * side * off;
          if (!this.free(x, y, yaw)) continue;
          const colors = SHARED[kind];
          this.add(new Ride(kind, colors[i % colors.length]), x, y, yaw);
          break;
        }
      }
    });
  }

  // The player's own e-scooter, waiting ahead of them on the right (or wherever there is room close by).
  giveScooter(player) {
    const ride = new Ride('scooter', PALETTE.babsonGreen, true);
    const at = (angle, d) => [player.mapX + Math.sin(player.yaw + angle) * d, player.mapY - Math.cos(player.yaw + angle) * d];
    for (const d of [1.7, 2.1, 1.3, 3, 4]) for (const angle of [-0.9, 0.9, -1.6, 1.6, 0, -2.4, 2.4, Math.PI]) {
      const [x, y] = at(angle, d);
      if (this.free(x, y, player.yaw) && this.collision.raycast(player.mapX, player.mapY, player.pos.y + 1, x, y, player.pos.y + 1) === 1) return this.add(ride, x, y, player.yaw);
    }
    return this.add(ride, player.mapX, player.mapY, player.yaw); // hemmed in: right where they stand
  }

  // The ride the player could get on now, or null.
  nearest(player) {
    if (player.ride || !player.grounded) return null;
    let best = null, bestDist = REACH;
    for (const r of this.list) {
      const at = r.touch(player.mapX, player.mapY), d = Math.hypot(at.x - player.mapX, at.y - player.mapY);
      if (d >= bestDist || Math.abs(r.base - player.pos.y) > 1.2) continue;
      if (this.collision.raycast(player.mapX, player.mapY, player.pos.y + 0.5, at.x, at.y, r.base + 0.5) < 1) continue; // behind a wall
      best = r; bestDist = d;
    }
    return best;
  }

  // The E key: get on the nearest ride, or off the current one. Returns true if something happened.
  interact(player) {
    if (player.ride) return this.getOff(player);
    const ride = this.nearest(player);
    if (!ride) return false;
    ride.unpark(this.collision);
    player.mount(ride);
    return true;
  }

  getOff(player) {
    if (!player.grounded) return false;
    const { collision } = this, { ride, yaw, mapX: x, mapY: y } = player, h = player.pos.y;
    if (ride.spec.car && player.moved > STOPPED) return false;
    // to the left, else to the right or behind
    let spot = null;
    for (const [angle, d] of ride.exits) {
      const px = x + Math.sin(yaw + angle) * d, py = y - Math.cos(yaw + angle) * d;
      const q = collision.resolve(px, py, PLAYER.radius, h);
      if (Math.hypot(q.x - px, q.y - py) > 0.05 || Math.abs(collision.groundAt(px, py) - h) > 0.5) continue;
      if (collision.raycast(x, y, h + 0.5, px, py, h + 0.5) < 1) continue;
      spot = [px, py];
      break;
    }
    if (!spot && ride.spec.car) return false; // walled in: no door opens
    player.dismount();
    this.group.add(ride.model.group);
    ride.park(collision, x, y, yaw);
    if (spot) player.stepTo(...spot); // with no room at all the player stays put
    return true;
  }

  update(dt, focus) {
    for (const r of this.list) if (r.model.group.parent === this.group) r.model.group.visible = Math.hypot(r.x - focus.x, -r.y - focus.z) < r.range;
  }
}
