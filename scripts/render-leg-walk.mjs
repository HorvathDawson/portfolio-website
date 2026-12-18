// Renders the walking-leg sprite strips for the OpenSim2Real card.
//   npm install --no-save playwright && npx playwright install chromium   (once)
//   node scripts/render-leg-walk.mjs [--config scripts/leg-walk/leg.config.json] [--frames-dir /tmp/leg-frames]
// Serves the repo over a local HTTP server, runs scripts/leg-walk/render.html in
// headless Chromium (three.js, plus occt-import-js for STEP files), and writes
// <name>-outline-spritesheet.webp and <name>-colored-spritesheet.webp.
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
const configPath = arg('config', 'scripts/leg-walk/leg.config.json');
const config = JSON.parse(await readFile(join(root, configPath), 'utf8'));

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm' };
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
  page.on('console', (m) => m.type() === 'error' && console.error('[page]', m.text()));
  await page.goto(`http://127.0.0.1:${port}/scripts/leg-walk/render.html?config=/${configPath}`);
  await page.waitForFunction(() => window.__result, null, { timeout: 600_000, polling: 500 }).catch((e) => {
    throw failure ?? e;
  });
  const { outline, colored, meta, info } = await page.evaluate(() => window.__result);
  const outDir = join(root, config.output.dir);
  await mkdir(outDir, { recursive: true });
  const decode = (url) => Buffer.from(url.split(',')[1], 'base64');
  for (const [kind, url] of [['outline', outline], ['colored', colored]]) {
    const file = join(outDir, `${config.output.name}-${kind}-spritesheet.webp`);
    await writeFile(file, decode(url));
    console.log(`wrote ${relative(root, file)} (${(decode(url).length / 1024).toFixed(0)} KB)`);
  }
  if (config.output.meta) {
    await writeFile(join(root, config.output.meta), `${JSON.stringify(meta, null, 2)}\n`);
    console.log(`wrote ${config.output.meta}`, meta);
  }
  console.log(info.placeholder ? 'Rendered the PLACEHOLDER leg (no parts in the config yet).' : 'Rendered the leg model.', info);

  const framesDir = arg('frames-dir');
  if (framesDir) {
    // Contact sheets (every few frames) on the site background, for checking the motion by eye.
    await mkdir(framesDir, { recursive: true });
    for (const [kind, url] of [['outline', outline], ['colored', colored]]) {
      const shot = await page.evaluate(async ({ url, m }) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        const every = Math.max(1, Math.ceil(m.frames / 48));
        const picks = [];
        for (let i = 0; i < m.frames; i += every) picks.push(i);
        const cols = 8;
        const w = m.frameWidth / 2;
        const h = m.frameHeight / 2;
        const c = document.createElement('canvas');
        c.width = w * cols;
        c.height = h * Math.ceil(picks.length / cols);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, c.width, c.height);
        picks.forEach((i, k) => {
          const sx = (i % m.cols) * m.frameWidth;
          const sy = Math.floor(i / m.cols) * m.frameHeight;
          ctx.drawImage(img, sx, sy, m.frameWidth, m.frameHeight, (k % cols) * w, Math.floor(k / cols) * h, w, h);
          ctx.fillStyle = '#888';
          ctx.font = '11px monospace';
          ctx.fillText(String(i), (k % cols) * w + 4, Math.floor(k / cols) * h + 12);
        });
        return c.toDataURL('image/png');
      }, { url, m: meta });
      await writeFile(join(framesDir, `${kind}-contact.png`), decode(shot));
    }
    console.log(`contact sheets in ${framesDir}`);
  }
} finally {
  await browser.close();
  server.close();
}
