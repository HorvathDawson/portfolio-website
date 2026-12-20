/**
 * The Hardpoint card's corner: one front corner of an example car (geometry solved by
 * Hardpoint's engine, see scripts/hardpoint-corner/make-data.ts) moving through heave and
 * steer. `cornerFrame(t)` gives the shapes to draw at time t (seconds), back to front, in a
 * 420 × 330 view box: a line drawing, with `solid` marking the shapes filled on hover.
 */
import data from './hardpoint-corner.json';

type V3 = [number, number, number];
type Sample = Record<'uf' | 'ur' | 'ubj' | 'lf' | 'lr' | 'lbj' | 'tri' | 'tro' | 'sa' | 'sb' | 'wc' | 'wa', V3>;

export interface Shape {
  /** Flat x, y pairs in view-box units. */
  pts: number[];
  closed: boolean;
  width: number;
  /** Filled in the hover colour (outline only at rest). */
  solid: boolean;
  depth: number;
}

export const VIEW_W = 420;
export const VIEW_H = 330;
/** Loop length in seconds. */
export const LOOP = 4;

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
const TARGET: V3 = add(SAMPLES[0].wc, [-14, -2, 0]);
const EYE: V3 = add(TARGET, [-40, 45, -120]);
const FWD = unit(sub(TARGET, EYE));
const RIGHT = unit(cross(FWD, [0, 1, 0]));
const UP = cross(RIGHT, FWD);
// Fitted to the drawing's bounds over the loop (see fit below).
let SCALE = 1;
let OX = 0;
let OY = 0;

function project(p: V3): [number, number, number] {
  const d = sub(p, EYE);
  const z = dot(d, FWD);
  return [OX + (SCALE * dot(d, RIGHT)) / z, OY - (SCALE * dot(d, UP)) / z, z];
}

function sampleAt(t: number): Sample {
  const f = (((t % LOOP) + LOOP) % LOOP) / LOOP * SAMPLES.length;
  const i = Math.floor(f) % SAMPLES.length;
  const k = f - Math.floor(f);
  const a = SAMPLES[i];
  const b = SAMPLES[(i + 1) % SAMPLES.length];
  const out = {} as Sample;
  for (const key of Object.keys(a) as (keyof Sample)[]) out[key] = add(mul(a[key], 1 - k), mul(b[key], k));
  return out;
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
// Shapes

function draw(s: Sample): Shape[] {
  const shapes: Shape[] = [];
  const flat = (pts: number[][]) => pts.flatMap(([x, y]) => [x, y]);
  const push3 = (pts: V3[], closed: boolean, width: number, solid: boolean, depthBias = 0) => {
    const p = pts.map(project);
    shapes.push({ pts: flat(p), closed, width, solid, depth: p.reduce((d, q) => d + q[2], 0) / p.length + depthBias });
  };

  // Tire: silhouette (hull of both sidewalls), then the face toward the camera with rim, rotor and caliper
  const axis = unit(s.wa);
  const inner = sub(s.wc, mul(axis, TIRE_W / 2));
  const outer = add(s.wc, mul(axis, TIRE_W / 2));
  const depth = project(s.wc)[2] + R * 0.2;
  const sil = hull([...ring(inner, axis, R, 72), ...ring(outer, axis, R, 72)].map((p) => project(p).slice(0, 2) as [number, number]));
  shapes.push({ pts: flat(sil), closed: true, width: 3.2, solid: true, depth });
  const near = project(outer)[2] < project(inner)[2] ? outer : inner;
  const out = near === outer ? 1 : -1;
  // the face's details sit in front of the tire; push3 adds their own mean depth, so cancel it
  const face = (pts: V3[], width: number, solid: boolean, k: number) =>
    push3(pts, true, width, solid, depth - R * (0.4 + k * 0.01) - project(near)[2]);
  face(ring(near, axis, R, 72), 2.4, false, 0);
  face(ring(near, axis, R * 0.66, 56), 1.6, false, 1);
  const rotor = add(near, mul(axis, -out * TIRE_W * 0.15));
  face(ring(rotor, axis, R * 0.5, 56), 2.2, true, 2);
  face(ring(rotor, axis, R * 0.2, 32), 1.8, false, 3);
  const a0 = (200 * Math.PI) / 180;
  const a1 = (250 * Math.PI) / 180;
  face([...ring(rotor, axis, R * 0.5, 10, a0, a1), ...ring(rotor, axis, R * 0.36, 10, a0, a1).reverse()], 2.2, true, 4);

  // Arms as plates, upright and tie rod as lines, coil-over
  push3([s.lf, s.lr, s.lbj], true, 3, true);
  push3([s.uf, s.ur, s.ubj], true, 3, true);
  push3([s.lbj, s.ubj], false, 3, false);
  push3([s.tri, s.tro], false, 3, false);
  const u = unit(sub(s.sb, s.sa));
  const len = Math.hypot(...sub(s.sb, s.sa));
  push3([add(s.sa, mul(u, 1.2)), add(s.sa, mul(u, len * 0.55))], false, 2.2, false); // shaft
  push3([add(s.sa, mul(u, len * 0.5)), sub(s.sb, mul(u, 1))], false, 8, true); // damper body
  const [st, sb2] = basis(u);
  const coil: V3[] = [];
  const turns = 6;
  const c0 = add(s.sa, mul(u, 3));
  const c1 = add(s.sa, mul(u, len * 0.72));
  for (let i = 0; i <= 140; i++) {
    const k = i / 140;
    const a = 2 * Math.PI * turns * k;
    coil.push(add(add(c0, mul(sub(c1, c0), k)), add(mul(st, 1.9 * Math.cos(a)), mul(sb2, 1.9 * Math.sin(a)))));
  }
  push3(coil, false, 2.4, false);
  // joints
  for (const p of [s.uf, s.ur, s.lf, s.lr, s.ubj, s.lbj, s.tri, s.tro, s.sa, s.sb]) push3(ring(p, FWD, 0.7, 14), true, 1.8, true, -0.5);

  return shapes.sort((a, b) => b.depth - a.depth);
}

// Fit the drawing into the view box with a 15-unit margin, using its bounds over the loop.
{
  SCALE = 1;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < SAMPLES.length; i += 4) {
    for (const sh of draw(SAMPLES[i])) {
      for (let k = 0; k < sh.pts.length; k += 2) {
        x0 = Math.min(x0, sh.pts[k]); x1 = Math.max(x1, sh.pts[k]);
        y0 = Math.min(y0, sh.pts[k + 1]); y1 = Math.max(y1, sh.pts[k + 1]);
      }
    }
  }
  const sc = Math.min((VIEW_W - 30) / (x1 - x0), (VIEW_H - 30) / (y1 - y0));
  SCALE = sc;
  OX = (VIEW_W - (x1 - x0) * sc) / 2 - x0 * sc;
  OY = (VIEW_H - (y1 - y0) * sc) / 2 - y0 * sc;
}

export const cornerFrame = (t: number): Shape[] => draw(sampleAt(t));
