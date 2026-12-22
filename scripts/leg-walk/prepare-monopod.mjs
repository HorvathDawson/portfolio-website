// Splits Dawson's planar-monopod STEP (Onshape export) into one STL per moving
// link for render.js:  node scripts/leg-walk/prepare-monopod.mjs <path/to/planar-monopod-assembly.step>
// Writes scripts/leg-walk/model/<link>.stl (git-ignored; ~3 minutes to tessellate). The hip and
// thigh are each split into -cover (printed housings), -belt and -drive (motors, pulleys, shafts),
// so the renderer can draw the covers see-through.
//
// The export carries no body names, so the split is by position (CAD mm, z up,
// boom along +y, leg moving in the x-z plane):
//   - the two top-level sub-assemblies are the central pivot (near y = 0) and the leg (y ~ 1.9 m);
//   - pivot: anything reaching past y = 300 is the boom (with its end clamp); parts no higher
//     than 17 mm are the floor-fixed base (plate and lower yaw bearing); the rest is the post;
//   - leg: the lower-leg solid hangs past the knee; parts centred above z = 425 are the
//     static hip (housing, hip motor and belt); everything else rides on the thigh.
// Parts under 8 mm across (20 mm inside the leg: screws, washers, pins, small bearings) are
// dropped: they only add noise to the line art.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const occtimportjs = require('occt-import-js');
const here = dirname(fileURLToPath(import.meta.url));

const KNEE = [91.5, 287.5]; // knee axis (x, z), from the knee pulley
const HIP = [-4, 454]; // hip axis (x, z), from the hip bearing

const stepPath = process.argv[2];
if (!stepPath) throw new Error('usage: prepare-monopod.mjs <assembly.step>');
const occt = await occtimportjs();
const res = occt.ReadStepFile(new Uint8Array(await readFile(stepPath)), {
  linearUnit: 'millimeter',
  linearDeflectionType: 'bounding_box_ratio',
  linearDeflection: 0.001,
  angularDeflection: 0.5,
});
if (!res.success) throw new Error('Could not read the STEP file');

function bounds(m) {
  const a = m.attributes.position.array;
  const mn = [Infinity, Infinity, Infinity];
  const mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) {
    mn[k] = Math.min(mn[k], a[i + k]);
    mx[k] = Math.max(mx[k], a[i + k]);
  }
  return { mn, mx, c: mn.map((v, k) => (v + mx[k]) / 2), diag: Math.hypot(...mx.map((v, k) => v - mn[k])) };
}

const all = (n) => [...n.meshes, ...n.children.flatMap(all)];
const top = res.root.children.length === 1 ? res.root.children[0] : res.root;
const groups = top.children.map((g) => ({ ids: all(g) }));
for (const g of groups) g.minY = Math.min(...g.ids.map((i) => bounds(res.meshes[i]).mn[1]));
const [pivot, leg] = groups.sort((a, b) => a.minY - b.minY);

const links = { shin: [], boom: [], post: [], floor: [] };
for (const l of ['base', 'thigh']) for (const kind of ['cover', 'belt', 'drive']) links[`${l}-${kind}`] = [];
// Covers are by far the biggest parts; belts are long but have very few triangles.
const kindOf = (i, b) => (b.diag > 130 ? 'cover' : b.diag > 60 && res.meshes[i].index.array.length < 1200 ? 'belt' : 'drive');
const thighDir = [KNEE[0] - HIP[0], KNEE[1] - HIP[1]];
const thighLen = Math.hypot(...thighDir);
for (const i of pivot.ids) {
  const b = bounds(res.meshes[i]);
  if (b.diag < 8) continue;
  links[b.mx[1] > 300 ? 'boom' : b.mx[2] <= 17 ? 'floor' : 'post'].push(i);
}
for (const i of leg.ids) {
  const b = bounds(res.meshes[i]);
  if (b.diag < 8) continue;
  const along = ((b.c[0] - HIP[0]) * thighDir[0] + (b.c[2] - HIP[1]) * thighDir[1]) / thighLen;
  if (along > thighLen + 20) links.shin.push(i);
  else if (b.diag >= 20) links[`${b.c[2] > 425 ? 'base' : 'thigh'}-${kindOf(i, b)}`].push(i);
}

// render.js (the walking version) still wants each of these links in one file.
for (const l of ['base', 'thigh']) links[l] = ['cover', 'belt', 'drive'].flatMap((kind) => links[`${l}-${kind}`]);

function stl(ids) {
  const tris = ids.reduce((s, i) => s + res.meshes[i].index.array.length / 3, 0);
  const buf = Buffer.alloc(84 + tris * 50);
  buf.writeUInt32LE(tris, 80);
  let o = 84;
  for (const i of ids) {
    const p = res.meshes[i].attributes.position.array;
    const idx = res.meshes[i].index.array;
    for (let t = 0; t < idx.length; t += 3) {
      const v = [idx[t], idx[t + 1], idx[t + 2]].map((j) => [p[3 * j], p[3 * j + 1], p[3 * j + 2]]);
      const e1 = v[1].map((x, k) => x - v[0][k]);
      const e2 = v[2].map((x, k) => x - v[0][k]);
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const l = Math.hypot(...n) || 1;
      for (const x of n) { buf.writeFloatLE(x / l, o); o += 4; }
      for (const vert of v) for (const x of vert) { buf.writeFloatLE(x, o); o += 4; }
      o += 2;
    }
  }
  return { buf, tris };
}

const outDir = join(here, 'model');
await mkdir(outDir, { recursive: true });
for (const [name, ids] of Object.entries(links)) {
  const { buf, tris } = stl(ids);
  await writeFile(join(outDir, `${name}.stl`), buf);
  console.log(`${name}.stl: ${ids.length} parts, ${tris} triangles`);
}
