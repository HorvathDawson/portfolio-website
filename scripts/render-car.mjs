// Renders the Austin A40 from its packed CAD meshes (scripts/car-render/model-current/*.stl, kept out of git).
//   node scripts/render-car.mjs --mode still --shot threequarter --out /tmp/a40-out [--frames 36] [--w 640 --h 400]
// Writes <out>/a40-<mode>-<shot>-{outline,colored}.png (sprite sheets when frames > 1) and a meta JSON.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const config = arg('config', 'scripts/car-render/a40.config.json');
const mode = arg('mode', 'still');
const shot = arg('shot', 'threequarter');
const out = resolve(arg('out', '/tmp/a40-out'));
const query = new URLSearchParams({ config: `/${config}`, mode, shot });
for (const k of ['frames', 'only', 'cols', 'w', 'h', 'variant']) if (arg(k)) query.set(k, arg(k));

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  const path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (relative(root, path).startsWith('..')) return res.writeHead(403).end();
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  let failure;
  page.on('pageerror', (e) => (failure = e));
  page.on('console', (m) => console.log('[page]', m.text()));
  await page.goto(`http://127.0.0.1:${port}/scripts/car-render/render.html?${query}`);
  await page.waitForFunction(() => window.__result, null, { timeout: 1_200_000, polling: 500 }).catch((e) => {
    throw failure ?? e;
  });
  const { outline, colored, meta } = await page.evaluate(() => window.__result);
  await mkdir(out, { recursive: true });
  const name = `a40-${mode}${arg('variant') ? `-${arg('variant')}` : ''}-${shot}`;
  for (const [kind, url] of [['outline', outline], ['colored', colored]]) {
    await writeFile(join(out, `${name}-${kind}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
  await writeFile(join(out, `${name}.json`), `${JSON.stringify({ ...meta, shot }, null, 2)}\n`);
  console.log(`wrote ${out}/${name}-{outline,colored}.png`, meta);
} finally {
  await browser.close();
  server.close();
}
