/**
 * The Hardpoint card's corner: one front corner of an example car (geometry solved by
 * Hardpoint's engine, see scripts/hardpoint-corner/make-data.ts) driving over a speed bump.
 * `cornerFrame(t)` gives the shapes to draw at time t (seconds), back to front, in a
 * 420 × 330 view box. Shading is a 0..1 light value per filled shape.
 */
import data from './hardpoint-corner.json';

type V3 = [number, number, number];
type Sample = Record<'uf' | 'ur' | 'ubj' | 'lf' | 'lr' | 'lbj' | 'tri' | 'tro' | 'sa' | 'sb' | 'wc' | 'wa', V3>;

export interface Shape {
  /** Flat x, y pairs in view-box units. */
  pts: number[];
  closed: boolean;
  width: number;
  /** Light for a filled shape (0 dark .. 1 lit); null = line only. */
  light: number | null;
  depth: number;
}

export const VIEW_W = 420;
export const VIEW_H = 330;
/** Loop length in seconds: one bump per loop. */
export const LOOP = 3;

const SAMPLES = data.samples as unknown as Sample[];
const R = data.radius;
const TIRE_W = data.width;

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => mul(a, 1 / Math.hypot(...a));

// Camera: in front of the car, a little inboard and above, looking at the corner.
const W0 = SAMPLES[Math.round(-data.min / data.step)].wc;
const TARGET: V3 = add(W0, [-14, -3, 4]);
const EYE: V3 = add(TARGET, [-40, 42, -120]);
const FWD = unit(sub(TARGET, EYE));
const RIGHT = unit(cross(FWD, [0, 1, 0]));
const UP = cross(RIGHT, FWD);
const LIGHT = unit([-0.4, 0.9, -0.5]);
const SCALE = 972;
const OX = 288;
const OY = 157;

function project(p: V3): [number, number, number] {
  const d = sub(p, EYE);
  const z = dot(d, FWD);
  return [OX + (SCALE * dot(d, RIGHT)) / z, OY - (SCALE * dot(d, UP)) / z, z];
}

function sampleAt(travel: number): Sample {
  const f = Math.min(SAMPLES.length - 1.001, Math.max(0, (travel - data.min) / data.step));
  const i = Math.floor(f);
  const k = f - i;
  const a = SAMPLES[i];
  const b = SAMPLES[i + 1];
  const out = {} as Sample;
  for (const key of Object.keys(a) as (keyof Sample)[]) out[key] = add(mul(a[key], 1 - k), mul(b[key], k));
  return out;
}

/** Light of a face with normal n (two-sided). */
function shade(n: V3): number {
  const u = unit(n);
  const towardEye = dot(u, FWD) > 0 ? mul(u, -1) : u;
  return 0.25 + 0.75 * Math.max(0, dot(towardEye, LIGHT));
}

function basis(axis: V3): [V3, V3] {
  const t = unit(cross(axis, [0, 1, 0]));
  return [t, cross(axis, t)];
}

function ring(c: V3, axis: V3, r: number, n: number, a0 = 0, a1 = Math.PI * 2): V3[] {
  const [t, b] = basis(axis);
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push(add(c, add(mul(t, r * Math.cos(a)), mul(b, r * Math.sin(a)))));
  }
  return out;
}

function hull(points: [number, number][]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [];
  const up: [number, number][] = [];
  for (const q of p) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  for (const q of p.reverse()) {
    while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

// ---------------------------------------------------------------------------------------------
// Road and motion

const SPEED = 45; // in/s
const LAP = SPEED * LOOP; // road length per loop
const BUMP_LEN = 20;
const BUMP_H = 3.4;
const DASH = 15;
const ROAD_Z0 = -24;
const ROAD_Z1 = 30;

/** Road height at z (car frame, + rearward) when the car has driven `s` inches. One bump per lap. */
function road(z: number, s: number): number {
  // the bump crosses the axle (z = 0) at s = LAP * 0.25 (mod LAP)
  let u = (((z - s + LAP * 0.25) % LAP) + LAP) % LAP;
  if (u > LAP / 2) u -= LAP;
  if (Math.abs(u) > BUMP_LEN / 2) return 0;
  return (BUMP_H * (1 + Math.cos((2 * Math.PI * u) / BUMP_LEN))) / 2;
}

/** Wheel travel over one loop: a damped spring following the road under the tire (precomputed, periodic). */
const TRAVEL: number[] = (() => {
  const n = 240;
  const dt = LOOP / n;
  const wn = 2 * Math.PI * 2.2;
  const zeta = 0.32;
  let x = 0;
  let v = 0;
  const out: number[] = [];
  for (let lap = 0; lap < 3; lap++) {
    for (let i = 0; i < n; i++) {
      // the tire's footprint rides the bump: average the road over the contact length
      let r = 0;
      for (let k = -2; k <= 2; k++) r += road(k * 1.5, (i * dt) * SPEED) / 5;
      for (let sub = 0; sub < 8; sub++) {
        const a = -wn * wn * (x - r) - 2 * zeta * wn * v;
        v += (a * dt) / 8;
        x += (v * dt) / 8;
      }
      if (lap === 2) out.push(x);
    }
  }
  return out;
})();

const travelAt = (t: number) => {
  const f = ((t % LOOP) / LOOP) * TRAVEL.length;
  const i = Math.floor(f) % TRAVEL.length;
  const k = f - Math.floor(f);
  return TRAVEL[i] * (1 - k) + TRAVEL[(i + 1) % TRAVEL.length] * k;
};

// ---------------------------------------------------------------------------------------------
// Shapes

export function cornerFrame(t: number): Shape[] {
  const s = sampleAt(travelAt(t));
  const dist = (t % LOOP) * SPEED;
  const spin = dist / R;
  const shapes: Shape[] = [];
  const flat = (pts: [number, number][]) => pts.flatMap(([x, y]) => [x, y]);
  const push3 = (pts: V3[], closed: boolean, width: number, light: number | null, depthBias = 0) => {
    const p = pts.map(project);
    shapes.push({ pts: flat(p.map(([x, y]) => [x, y])), closed, width, light, depth: p.reduce((d, q) => d + q[2], 0) / p.length + depthBias });
  };

  // Road: a patch of ground under the wheel, with lane dashes and the bump moving past
  const xi = s.wc[0] - 13;
  const xo = s.wc[0] + 9;
  const edge = (x: number) => {
    const pts: V3[] = [];
    for (let z = ROAD_Z0; z <= ROAD_Z1 + 1e-9; z += 1) pts.push([x, road(z, dist), z]);
    return pts;
  };
  const roadDepth = 1e4; // always behind the car
  push3([...edge(xi), ...edge(xo).reverse()], true, 2.2, 0.12, roadDepth);
  // the car drives towards -z, so the road moves towards +z
  for (let z = ROAD_Z0 + 5 + (dist % DASH); z < ROAD_Z1; z += DASH) {
    if (road(z, dist) > 0.01) continue;
    push3([[xi + 3, 0, z], [xi + 3, 0, z - 5]], false, 2, null, roadDepth - 1);
  }
  // bump: shaded faces between cross lines
  const bz: number[] = [];
  for (let z = ROAD_Z0; z <= ROAD_Z1; z += 1) if (road(z, dist) > 0.02) bz.push(z);
  if (bz.length > 1) {
    const zs = [bz[0] - 1, ...bz, bz[bz.length - 1] + 1];
    for (let k = 0; k < zs.length - 1; k++) {
      const z0 = zs[k], z1 = zs[k + 1];
      const h0 = road(z0, dist), h1 = road(z1, dist);
      const n = cross([1, 0, 0], [0, h1 - h0, z1 - z0]);
      push3([[xi, h0, z0], [xo, h0, z0], [xo, h1, z1], [xi, h1, z1]], true, 0, 0.15 + 0.6 * shade(n), roadDepth - 2);
    }
    push3(edge(xi).filter((p) => p[1] > 0.02), false, 2.2, null, roadDepth - 3);
    push3(edge(xo).filter((p) => p[1] > 0.02), false, 2.2, null, roadDepth - 3);
  }

  // Tire: silhouette (hull of both sidewalls), then the face toward the camera with brake and hub
  const axis = unit(s.wa);
  const inner = sub(s.wc, mul(axis, TIRE_W / 2));
  const outer = add(s.wc, mul(axis, TIRE_W / 2));
  const tireDepth = project(s.wc)[2] + R * 0.3;
  const sil = hull([...ring(inner, axis, R, 64), ...ring(outer, axis, R, 64)].map((p) => project(p).slice(0, 2) as [number, number]));
  shapes.push({ pts: flat(sil), closed: true, width: 3.2, light: 0.3, depth: tireDepth });
  const near = project(outer)[2] < project(inner)[2] ? outer : inner;
  const out = near === outer ? 1 : -1;
  // the face's details sit just in front of it; push3 adds their own mean depth, so cancel it
  const nearDepth = 0;
  push3(ring(near, axis, R, 64), true, 2.4, 0.55, nearDepth);
  push3(ring(near, axis, R * 0.66, 48), true, 1.6, 0.4, nearDepth - 1);
  const rotor = add(near, mul(axis, -out * TIRE_W * 0.18));
  push3(ring(rotor, axis, R * 0.5, 48), true, 2.2, 0.7, nearDepth - 2);
  push3(ring(rotor, axis, R * 0.2, 24), true, 1.8, 0.5, nearDepth - 3);
  // lug nuts turn with the wheel
  const [bt, bb] = basis(axis);
  for (let i = 0; i < 5; i++) {
    const a = spin * out + (i * 2 * Math.PI) / 5;
    const c = add(rotor, add(mul(bt, R * 0.12 * Math.cos(a)), mul(bb, R * 0.12 * Math.sin(a))));
    push3(ring(c, axis, 0.35, 8), true, 1.2, null, nearDepth - 4);
  }
  // rotor vents turn too
  for (let i = 0; i < 12; i++) {
    const a = spin * out + (i * 2 * Math.PI) / 12;
    const d = add(mul(bt, Math.cos(a)), mul(bb, Math.sin(a)));
    push3([add(rotor, mul(d, R * 0.27)), add(rotor, mul(d, R * 0.44))], false, 1, null, nearDepth - 4);
  }
  // caliper, fixed at the rotor's rear
  const cal = [...ring(rotor, axis, R * 0.52, 8, 3.6, 4.4), ...ring(rotor, axis, R * 0.34, 8, 3.6, 4.4).reverse()];
  push3(cal, true, 2.2, 0.85, nearDepth - 5);

  // Arms (shaded A-arm plates), upright, tie rod, coil-over
  const tri = (a: V3, b: V3, c: V3) => push3([a, b, c], true, 3, shade(cross(sub(b, a), sub(c, a))));
  tri(s.lf, s.lr, s.lbj);
  tri(s.uf, s.ur, s.ubj);
  tri(s.lbj, s.ubj, s.tro);
  push3([s.tri, s.tro], false, 3, null);
  const u = unit(sub(s.sb, s.sa));
  const len = Math.hypot(...sub(s.sb, s.sa));
  push3([add(s.sa, mul(u, 1)), add(s.sa, mul(u, len * 0.55))], false, 2.2, null); // shaft
  push3([add(s.sa, mul(u, len * 0.5)), sub(s.sb, mul(u, 1))], false, 8, null); // damper body
  const [st, sb2] = basis(u);
  const coil: V3[] = [];
  const turns = 6;
  const c0 = add(s.sa, mul(u, 3));
  const c1 = add(s.sa, mul(u, len * 0.72));
  for (let i = 0; i <= 120; i++) {
    const k = i / 120;
    const a = 2 * Math.PI * turns * k;
    coil.push(add(add(c0, mul(sub(c1, c0), k)), add(mul(st, 1.9 * Math.cos(a)), mul(sb2, 1.9 * Math.sin(a)))));
  }
  push3(coil, false, 2.4, null);
  // joints
  for (const p of [s.uf, s.ur, s.lf, s.lr, s.ubj, s.lbj, s.tri, s.tro, s.sa, s.sb]) {
    const ring2 = ring(p, FWD, 0.7, 14);
    push3(ring2, true, 1.8, 0.9, -0.5);
  }

  return shapes.sort((a, b) => b.depth - a.depth);
}
