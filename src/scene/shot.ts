import * as THREE from 'three';

/** Where the camera is, what it looks at, how wide it sees, and how far the subject sits from the middle. */
export type Shot = { at: THREE.Vector3; to: THREE.Vector3; fov: number; shift: number };

export const shot = (at: [number, number, number], to: [number, number, number], fov: number, shift = 0): Shot => ({
  at: new THREE.Vector3(...at),
  to: new THREE.Vector3(...to),
  fov,
  shift,
});

export const copyShot = (s: Shot): Shot => ({ at: s.at.clone(), to: s.to.clone(), fov: s.fov, shift: s.shift });

/** Smooth path through shots placed at given times. The camera slows down where shots are far apart in time. */
export function along(keys: { t: number; shot: Shot }[], t: number, out: Shot) {
  const last = keys.length - 1;
  if (t <= keys[0]!.t) return assign(out, keys[0]!.shot);
  if (t >= keys[last]!.t) return assign(out, keys[last]!.shot);
  let i = 0;
  while (t > keys[i + 1]!.t) i += 1;
  const [a, b, c, d] = [keys[Math.max(i - 1, 0)]!, keys[i]!, keys[i + 1]!, keys[Math.min(i + 2, last)]!];
  const span = c.t - b.t;
  const x = (t - b.t) / span;
  const blend = (pa: number, pb: number, pc: number, pd: number) => {
    // no overshoot: a tangent is zero when the path turns around
    const slope = (p: number, q: number, r: number, before: number, after: number) => {
      const s = before > 0 ? (q - p) / before : 0;
      const e = after > 0 ? (r - q) / after : 0;
      return s * e <= 0 ? 0 : (2 * s * e) / (s + e);
    };
    const m0 = slope(pa, pb, pc, b.t - a.t, span) * span;
    const m1 = slope(pb, pc, pd, span, d.t - c.t) * span;
    const x2 = x * x;
    const x3 = x2 * x;
    return (2 * x3 - 3 * x2 + 1) * pb + (x3 - 2 * x2 + x) * m0 + (3 * x2 - 2 * x3) * pc + (x3 - x2) * m1;
  };
  for (const key of ['at', 'to'] as const) {
    for (const axis of ['x', 'y', 'z'] as const) {
      out[key][axis] = blend(a.shot[key][axis], b.shot[key][axis], c.shot[key][axis], d.shot[key][axis]);
    }
  }
  out.fov = blend(a.shot.fov, b.shot.fov, c.shot.fov, d.shot.fov);
  out.shift = blend(a.shot.shift, b.shot.shift, c.shot.shift, d.shot.shift);
  return out;
}

function assign(out: Shot, from: Shot) {
  out.at.copy(from.at);
  out.to.copy(from.to);
  out.fov = from.fov;
  out.shift = from.shift;
  return out;
}

/** Follows a moving goal without a jerk at the start or an overshoot at the end. */
export class Follower {
  readonly now: Shot;
  private readonly speed = new Float64Array(8);

  constructor(start: Shot) {
    this.now = copyShot(start);
  }

  jump(goal: Shot) {
    assign(this.now, goal);
    this.speed.fill(0);
  }

  step(goal: Shot, time: number, dt: number) {
    const omega = 2 / Math.max(time, 0.0001);
    const x = omega * dt;
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const move = (index: number, from: number, to: number) => {
      const change = from - to;
      const temp = (this.speed[index]! + omega * change) * dt;
      this.speed[index] = (this.speed[index]! - omega * temp) * decay;
      return to + (change + temp) * decay;
    };
    const { now } = this;
    now.at.set(move(0, now.at.x, goal.at.x), move(1, now.at.y, goal.at.y), move(2, now.at.z, goal.at.z));
    now.to.set(move(3, now.to.x, goal.to.x), move(4, now.to.y, goal.to.y), move(5, now.to.z, goal.to.z));
    now.fov = move(6, now.fov, goal.fov);
    now.shift = move(7, now.shift, goal.shift);
  }
}
