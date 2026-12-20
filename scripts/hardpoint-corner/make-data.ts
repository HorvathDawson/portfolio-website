/**
 * Geometry for the Hardpoint card's animated corner: one front corner of an example car,
 * solved by Hardpoint's engine over one loop of heave and steer (x outboard, y up, z rearward,
 * inches). The card interpolates between the samples.
 *
 * Run from a checkout of the Hardpoint repo (github.com/HorvathDawson/suspension-analyzer):
 *   cd <hardpoint>/packages/core && npx tsx <portfolio>/scripts/hardpoint-corner/make-data.ts <portfolio>/src/components/visuals/hardpoint-corner.json
 */
// The engine is imported at run time from another repo, so its results are untyped here.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// Resolved from the working directory: <hardpoint>/packages/core.
const core = await import(join(process.cwd(), 'src/index.ts'));
const { parseSuspensionFile, analyze, buildScene, updateMotion, ZERO_MOTION, DEFAULT_PREFS } = core;

const out = process.argv[2];
const file = parseSuspensionFile(readFileSync(join(process.cwd(), 'src/__fixtures__/examples/Lefthander 2002.sa'), 'latin1'));
const SIDE = 'R';
const r1 = (v: number[]) => v.map((c) => Math.round(c * 1000) / 1000);
const samples: Record<string, number[]>[] = [];
// One loop: the body heaves ±2.2 in while the wheel steers a little, a quarter cycle out of phase.
const N = 48;
for (let i = 0; i < N; i++) {
  const ph = (i / N) * 2 * Math.PI;
  const m = updateMotion(ZERO_MOTION, { dive: 2.2 * Math.sin(ph), steer: 0.5 * Math.cos(ph) }, false);
  const a = analyze(file, m, DEFAULT_PREFS);
  const s = buildScene({ file, front: a.front, rear: a.rear, motion: m, ends: ['front'] });
  const up = r1;
  const link = (k: string, i = 0) => s.links.filter((l: any) => l.side === SIDE && l.kind === k)[i];
  const w = s.wheels.find((x: any) => x.side === SIDE);
  const ua0 = link('upperArm', 0), ua1 = link('upperArm', 1), la0 = link('lowerArm', 0), la1 = link('lowerArm', 1);
  const tr = link('tieRod'), sp = link('spring');
  samples.push({
    uf: up(ua0.a), ur: up(ua1.a), ubj: up(ua0.b), lf: up(la0.a), lr: up(la1.a), lbj: up(la0.b),
    tri: up(tr.a), tro: up(tr.b), sa: up(sp.a), sb: up(sp.b), wc: up(w.center), wa: r1(w.axis),
  });
}
const wheel = analyze(file, ZERO_MOTION, DEFAULT_PREFS);
const sc = buildScene({ file, front: wheel.front, rear: wheel.rear, motion: ZERO_MOTION, ends: ['front'] });
const ww = sc.wheels.find((x: any) => x.side === SIDE);
writeFileSync(out, JSON.stringify({ source: 'Hardpoint engine, Lefthander 2002 example, front right corner', radius: ww.radius, width: ww.width, samples }) + '\n');
console.log(`wrote ${samples.length} samples to ${out}`);
