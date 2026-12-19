// Renders the Buell card's running-engine section (scripts/engine-run/) to PNG frames.
//   node scripts/render-engine-run.mjs --frames-dir /tmp/engine-frames [--only 0,9,18] [--no-gas] [--full] [--explode]
// Writes static.png (the engine parts that never move, drawn once) and frame-NNN.png (the moving
// parts and gas only); --full instead renders whole frames, for checking. Then
// scripts/engine-run/encode.py turns them into the card's two layers (and a GIF).
// Needs Playwright (with its Chromium; CHROMIUM_PATH=/path/to/chrome picks another build) and the packed model in scripts/engine-run/model/.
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
const framesDir = resolve(arg('frames-dir', '/tmp/engine-frames'));
const config = JSON.parse(await readFile(join(root, 'scripts/engine-run/engine.config.json'), 'utf8'));
const only = arg('only')?.split(',').map(Number);
const full = args.includes('--full');
const explode = args.includes('--explode');
const opts = { noGas: args.includes('--no-gas'), noLift: args.includes('--no-lift'), layer: full ? 'full' : 'moving' };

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

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  let failure;
  page.on('pageerror', (e) => (failure = e));
  page.on('console', (m) => m.type() === 'error' && console.error('[page]', m.text()));
  await page.goto(`http://127.0.0.1:${port}/scripts/engine-run/render.html`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 300_000, polling: 500 }).catch((e) => {
    throw failure ?? e;
  });
  await mkdir(framesDir, { recursive: true });
  if (explode) {
    // coming apart, apart (i = 0) to assembled (i = n - 1), eased, with the camera easing back in
    const { frames: n, zoomApart } = config.explode;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const e = 1 - t * t * (3 - 2 * t);
      const url = await page.evaluate(([o]) => window.renderFrame(0, o), [{ layer: 'full', noGas: true, noLift: true, explode: e, zoom: zoomApart + (1 - zoomApart) * (1 - e) }]);
      await writeFile(join(framesDir, `explode-${String(i).padStart(3, '0')}.png`), Buffer.from(url.split(',')[1], 'base64'));
      process.stdout.write(`${i} `);
    }
    console.log(`\n${n} coming-apart frames in ${framesDir}`);
  }
  if (!full && !explode) {
    const url = await page.evaluate((o) => window.renderFrame(0, o), { ...opts, layer: 'static' });
    await writeFile(join(framesDir, 'static.png'), Buffer.from(url.split(',')[1], 'base64'));
  }
  const frames = explode ? [] : only ?? Array.from({ length: config.output.frames }, (_, i) => i);
  for (const i of frames) {
    const url = await page.evaluate(([i, o]) => window.renderFrame(i, o), [i, opts]);
    await writeFile(join(framesDir, `frame-${String(i).padStart(3, '0')}.png`), Buffer.from(url.split(',')[1], 'base64'));
    process.stdout.write(`${i} `);
  }
  if (frames.length) console.log(`\n${frames.length} frames in ${framesDir}`);
} finally {
  await browser.close();
  server.close();
}
