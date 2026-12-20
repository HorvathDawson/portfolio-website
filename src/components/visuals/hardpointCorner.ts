/**
 * The Hardpoint card's corner: one front corner of an example car (geometry solved by
 * Hardpoint's engine, see scripts/hardpoint-corner/make-data.ts) moving through heave and
 * steer. `cornerFrame(t)` gives the shapes to draw at time t (seconds), back to front, in a
 * 420 × 330 view box: a line drawing, with `solid` marking the shapes filled on hover,
 * plus a front-view construction (arm lines, instant-centre rays, roll centre) and dimensions.
 */
import data from './hardpoint-corner.json';

type V3 = [number, number, number];
type Sample = Record<'uf' | 'ur' | 'ubj' | 'lf' | 'lr' | 'lbj' | 'tri' | 'tro' | 'sa' | 'sb' | 'wc' | 'wa', V3>;
type V2 = [number, number];
const MM = 25.4;

export interface Shape {
  /** Flat x, y pairs in view-box units. */
  pts: number[];
  closed: boolean;
  width: number;
  /** Filled in the hover colour (outline only at rest). */
  solid: boolean;
  depth: number;
  /** part = the suspension itself; construction = geometry lines; dim = dimensions and readouts. */
  kind: 'part' | 'construction' | 'dim';
  dashed?: boolean;
  /** For a label: its text, drawn at pts[0], pts[1]. */
  text?: string;
  anchor?: 'start' | 'middle' | 'end';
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
    shapes.push({ pts: flat(p), closed, width, solid, kind: 'part', depth: p.reduce((d, q) => d + q[2], 0) / p.length + depthBias });
  };

  // Tire: silhouette (hull of both sidewalls), then the face toward the camera with rim, rotor and caliper
  const axis = unit(s.wa);
  const inner = sub(s.wc, mul(axis, TIRE_W / 2));
  const outer = add(s.wc, mul(axis, TIRE_W / 2));
  const depth = project(s.wc)[2] + R * 0.2;
  const sil = hull([...ring(inner, axis, R, 72), ...ring(outer, axis, R, 72)].map((p) => project(p).slice(0, 2) as [number, number]));
  shapes.push({ pts: flat(sil), closed: true, width: 3.2, solid: true, kind: 'part', depth });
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

  shapes.sort((a, b) => b.depth - a.depth);
  // construction and dimensions go on top of the parts
  return [...shapes, ...frontView(s)];
}

const inter2 = (p1: V2, p2: V2, p3: V2, p4: V2): V2 | null => {
  const d = (p1[0] - p2[0]) * (p3[1] - p4[1]) - (p1[1] - p2[1]) * (p3[0] - p4[0]);
  if (Math.abs(d) < 1e-9) return null;
  const a = p1[0] * p2[1] - p1[1] * p2[0];
  const b = p3[0] * p4[1] - p3[1] * p4[0];
  return [(a * (p3[0] - p4[0]) - (p1[0] - p2[0]) * b) / d, (a * (p3[1] - p4[1]) - (p1[1] - p2[1]) * b) / d];
};
/** Where the arm's pivot axis crosses the front-view plane through its ball joint (x, y). */
const pivotAt = (f: V3, r: V3, z: number): V2 => {
  const k = (z - f[2]) / (r[2] - f[2]);
  return [f[0] + (r[0] - f[0]) * k, f[1] + (r[1] - f[1]) * k];
};
const atX = (a: V2, b: V2, x: number): V2 => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];

/**
 * Front-view construction in the plane through the wheel centre (ground y = 0, car centreline x = 0):
 * upper and lower arm lines run inboard to the centreline, the ray from the contact patch through
 * their instant centre marks the roll centre, plus the kingpin axis and dimensions.
 */
function frontView(s: Sample): Shape[] {
  const out: Shape[] = [];
  const zf = 0;
  const P = (q: V2): number[] => project([q[0], q[1], zf]).slice(0, 2);
  const line = (pts: V2[], kind: Shape['kind'], width: number, dashed = false) =>
    out.push({ pts: pts.flatMap(P), closed: false, width, solid: false, kind, dashed, depth: 0 });
  const label = (q: V2, text: string, anchor: Shape['anchor'] = 'start') =>
    out.push({ pts: P(q), closed: false, width: 0, solid: false, kind: 'dim', text, anchor, depth: 0 });

  const ubj: V2 = [s.ubj[0], s.ubj[1]];
  const lbj: V2 = [s.lbj[0], s.lbj[1]];
  const up = pivotAt(s.uf, s.ur, s.ubj[2]);
  const lp = pivotAt(s.lf, s.lr, s.lbj[2]);
  const cp: V2 = [s.wc[0], 0];
  const ic = inter2(ubj, up, lbj, lp);
  const ray = ic ?? [cp[0] - 1, 0];
  const rc = atX(cp, ray as V2, 0);

  // ground and centreline
  line([[-3, 0], [cp[0] + 9, 0]], 'construction', 1);
  line([[0, -4], [0, 20]], 'construction', 1, true);
  // arm lines, extended inboard to the centreline
  line([ubj, atX(ubj, up, 0)], 'construction', 1, true);
  line([lbj, atX(lbj, lp, 0)], 'construction', 1, true);
  // contact patch to the roll centre
  line([cp, rc], 'construction', 1.2);
  // kingpin axis, down to the ground
  const kp = atX([lbj[1], lbj[0]], [ubj[1], ubj[0]], 0);
  const kpTop: V2 = [ubj[0] + (ubj[0] - lbj[0]) * 0.35, ubj[1] + (ubj[1] - lbj[1]) * 0.35];
  line([[kp[1], 0], kpTop], 'construction', 1, true);
  // roll centre marker
  const r = 0.9;
  line([[rc[0] - r * 1.8, rc[1]], [rc[0] + r * 1.8, rc[1]]], 'construction', 1.2);
  line([[rc[0], rc[1] - r * 1.8], [rc[0], rc[1] + r * 1.8]], 'construction', 1.2);
  const circ: V2[] = [];
  for (let i = 0; i <= 20; i++) circ.push([rc[0] + r * Math.cos((i / 20) * 2 * Math.PI), rc[1] + r * Math.sin((i / 20) * 2 * Math.PI)]);
  line(circ, 'construction', 1.2);

  // dimensions: roll-centre height (left of the centreline) and half track (under the ground line)
  const dx = -2;
  line([[dx, 0], [dx, rc[1]]], 'dim', 0.9);
  line([[dx - 0.8, 0], [dx + 0.8, 0]], 'dim', 0.9);
  line([[dx - 0.8, rc[1]], [dx + 0.8, rc[1]]], 'dim', 0.9);
  label([2.2, rc[1] + 1.6], `RC ${Math.round(rc[1] * MM)}`, 'end');
  label([0, 21], 'CL', 'middle');
  const dy = -3;
  line([[0, dy], [cp[0], dy]], 'dim', 0.9);
  line([[0, dy - 0.8], [0, dy + 0.8]], 'dim', 0.9);
  line([[cp[0], dy - 0.8], [cp[0], dy + 0.8]], 'dim', 0.9);
  line([[cp[0], 0], [cp[0], dy - 0.8]], 'dim', 0.6);
  label([cp[0] / 2, dy - 2.2], `½ TRACK ${Math.round(cp[0] * MM)}`, 'middle');
  return out;
}

/** Live readouts at time t: bump travel (mm) and camber (degrees). */
export function readouts(t: number): { bump: number; camber: number } {
  const s = sampleAt(t);
  const bump = (SAMPLES[0].uf[1] - s.uf[1]) * MM;
  const a = unit(s.wa);
  // the outboard end of the axle rises when the top of the wheel leans in (negative camber)
  const camber = (-Math.atan2(a[1] * Math.sign(a[0]), Math.abs(a[0])) * 180) / Math.PI;
  return { bump, camber };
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
