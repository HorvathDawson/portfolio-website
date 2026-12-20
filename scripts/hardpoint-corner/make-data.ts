/**
 * Geometry for the Hardpoint card's animated corner: one front corner of an example car,
 * solved by Hardpoint's engine at wheel travels from -1 to +3.5 in, in a frame fixed to the
 * chassis (x outboard, y up, z rearward, inches). The card interpolates between samples.
 *
 * Run from a checkout of the Hardpoint repo (github.com/HorvathDawson/suspension-analyzer):
 *   cd <hardpoint>/packages/core && npx tsx <portfolio>/scripts/hardpoint-corner/make-data.ts <portfolio>/src/components/visuals/hardpoint-corner.json
 */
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
const MIN = -1, MAX = 3.5, STEP = 0.125;
for (let travel = MIN; travel <= MAX + 1e-9; travel += STEP) {
  // dive moves the chassis down by `travel`; shift back up so the chassis stays put
  const m = updateMotion(ZERO_MOTION, { dive: travel }, false);
  const a = analyze(file, m, DEFAULT_PREFS);
  const s = buildScene({ file, front: a.front, rear: a.rear, motion: m, ends: ['front'] });
  const up = (p: number[]) => r1([p[0], p[1] + travel, p[2]]);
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
writeFileSync(out, JSON.stringify({ source: 'Hardpoint engine, Lefthander 2002 example, front right corner', min: MIN, step: STEP, radius: ww.radius, width: ww.width, samples }) + '\n');
console.log(`wrote ${samples.length} samples to ${out}`);
