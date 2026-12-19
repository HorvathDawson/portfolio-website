// Tessellates the Buell XB12 STEP (Dawson's SolidWorks export, kept in the project files, 200 MB unzipped)
// into JSON for pack-buell.py. About 4 minutes:  node --max-old-space-size=12000 scripts/engine-run/tessellate-buell.mjs <file.STEP> /tmp/buell.json
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const occt = await require('occt-import-js')();
const res = occt.ReadStepFile(new Uint8Array(await readFile(process.argv[2])), {
  linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.002, angularDeflection: 0.5 });
if (!res.success) throw new Error('fail');
const out = { tree: null, meshes: [] };
const walk = (n) => ({ name: n.name, meshes: n.meshes, children: n.children.map(walk) });
out.tree = walk(res.root);
for (const m of res.meshes) {
  out.meshes.push({ name: m.name, color: m.color, pos: Array.from(m.attributes.position.array, v=>Math.round(v*1000)/1000), idx: Array.from(m.index.array) });
}
await writeFile(process.argv[3], JSON.stringify(out));
console.log('meshes', res.meshes.length);
