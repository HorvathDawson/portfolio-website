// Records the "Can I Fish This?" card's screen recordings from the live site,
// one for the desktop monitor and one for the phone, so they can be refreshed
// whenever canifishthis.ca changes:
//
//   npm install --no-save playwright && npx playwright install chromium
//   node scripts/record-demos.mjs
//
// Needs ffmpeg with libx264 and libwebp. The GitHub Action in .github/workflows/record-demos.yml
// runs this and commits the results. Each run writes, in
// public/assets/projects/bc-fishing-regulations/:
//   desktop-demo.mp4, mobile-demo.mp4                  H.264, silent, played on a loop
//   desktop-demo-half.mp4, mobile-demo-half.mp4        half size, for phones
//   desktop-demo-still.webp, mobile-demo-still.webp    last frame: poster and reduced motion
//
// DEMO_DEBUG=1 logs what the page shows once the water's page opens.
// Environment: DEMO_URL (default https://canifishthis.ca/), DEMO_TABS (tabs of the
// water's page the phone opens after the search, default "Rules,Conditions,Rules"; it also has
// Facts and Map), DEMO_RAIL_TABS (side-rail tabs the desktop opens, default "Conditions,Rules"), DEMO_SEARCH (the
// waterbody to look up, default "Harrison Lake"), and DEMO_HEADER, an optional
// "Name: value" header sent with every request. canifishthis.ca sits behind
// Cloudflare's bot check, which stops browsers on GitHub's servers; a WAF rule
// that skips the check for requests carrying this secret header lets the
// recorder in (see README.md).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const URL = process.env.DEMO_URL ?? 'https://canifishthis.ca/';
const HEADER = process.env.DEMO_HEADER?.match(/^\s*([^:\s]+)\s*:\s*(.+?)\s*$/);
const SEARCH = process.env.DEMO_SEARCH ?? 'Harrison Lake';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'projects', 'bc-fishing-regulations');

// Viewports match the screens the recordings are shown on (the monitor and
// phone in src/components/visuals/DesktopDisplay.tsx): about 1.36:1 and 0.40:1.
const VIEWS = [
  { name: 'desktop', viewport: { width: 1280, height: 940 }, outWidth: 960, touch: false },
  { name: 'mobile', viewport: { width: 390, height: 970 }, outWidth: 300, touch: true },
];

/** A visible cursor (desktop) or tap ripple (phone), since recordings don't show the pointer. */
const POINTER = (touch) => `
  addEventListener('DOMContentLoaded', () => {
    const dot = document.createElement('div');
    Object.assign(dot.style, {
      position: 'fixed', zIndex: 2147483647, pointerEvents: 'none', left: '-100px', top: '-100px',
      width: '${touch ? 44 : 22}px', height: '${touch ? 44 : 22}px', margin: '${touch ? -22 : -11}px 0 0 ${touch ? -22 : -11}px',
      borderRadius: '50%', background: 'rgba(112, 56, 207, 0.35)', border: '2px solid rgba(112, 56, 207, 0.9)',
      transition: 'transform 0.15s, opacity 0.3s', opacity: '${touch ? 0 : 1}',
    });
    document.body.appendChild(dot);
    const move = (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; };
    addEventListener('pointermove', move, true);
    addEventListener('pointerdown', (e) => { move(e); dot.style.opacity = '1'; dot.style.transform = 'scale(0.7)'; }, true);
    addEventListener('pointerup', () => { dot.style.transform = 'scale(1)'; ${touch ? "setTimeout(() => (dot.style.opacity = '0'), 400);" : ''} }, true);
  });`;

const pause = (page, ms) => page.waitForTimeout(ms);

/** Glide the mouse to an element and click it, so the cursor's path shows in the recording. */
async function point(page, locator, touch) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('target not visible');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (touch) return locator.tap();
  // Few steps: on a busy machine each one waits for the map to repaint.
  await page.mouse.move(x, y, { steps: 4 });
  await pause(page, 250);
  await page.mouse.down();
  await page.mouse.up();
}

/** Tabs of a water's page (phone) and of the side rail (desktop) to open in turn. */
const TABS = (process.env.DEMO_TABS ?? 'Rules,Conditions,Rules').split(',').filter((t) => t.trim()).map((t) => new RegExp(`^\\s*${t.trim()}\\s*$`, 'i'));
const RAIL_TABS = (process.env.DEMO_RAIL_TABS ?? 'Conditions,Rules').split(',').filter((t) => t.trim()).map((t) => new RegExp(`^\\s*${t.trim()}\\s*$`, 'i'));

/**
 * Get through the first-visit screens: on the phone layout a "Before you fish"
 * disclaimer and a units choice, then (both layouts) a guided tour, "Find a
 * water · 1 of 5". Each is closed by its own button; they can open a few
 * seconds after the map, so the first one is given time to appear.
 */
const ONBOARDING = /^\s*(i understand|continue|skip|got it)\s*$/i;
async function dismissTour(page, touch, wait = 12_000) {
  for (let step = 0; step < 8; step++) {
    const next = page.getByRole('button', { name: ONBOARDING }).or(page.getByText(ONBOARDING)).first();
    if (!(await next.waitFor({ state: 'visible', timeout: step ? 2500 : wait }).then(() => true, () => false))) return;
    const label = (await next.textContent().catch(() => ''))?.trim();
    await (touch ? next.tap() : next.click()).catch(() => next.click({ force: true }).catch(() => {}));
    await pause(page, 600);
    if (await next.isVisible().catch(() => false)) {
      await page.keyboard.press('Escape').catch(() => {});
      await pause(page, 400);
    }
    console.log(`  closed a first-visit screen (${label})`);
  }
}

/** The search's suggestion for SEARCH: an option of the combobox's list, or failing that any matching row. */
function searchResult(page) {
  const name = new RegExp(SEARCH, 'i');
  return page
    .getByRole('option', { name })
    .or(page.locator('[role="listbox"] *, ul li, button, a').filter({ hasText: name }))
    .first();
}

/** The scripted visit. Returns seconds from the start of the video where the recording should begin. */
async function visit(page, touch, started) {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  // Cloudflare's bot check ("Just a moment...") never lets an automated browser through on its own.
  await page.waitForTimeout(3000);
  if (/just a moment/i.test(await page.title())) {
    throw new Error(
      `${URL} answered with Cloudflare's bot check. Add a WAF rule that skips it for requests with a secret header, ` +
        'and set that header as DEMO_HEADER ("Name: value"; in GitHub, the DEMO_HEADER repository secret). Or run this script on your own computer.',
    );
  }
  // Wait out the loading screen: it may take a moment to appear, then a while to go.
  const loading = page.getByText(/loading waterbody data/i);
  await loading.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  await loading.waitFor({ state: 'hidden', timeout: 120_000 });
  // First visits get a short guided tour ("Find a water · 1 of 5"); skip it.
  await dismissTour(page, touch);
  const box = page
    .locator('[role="combobox"], input[type="search"], input[placeholder*="search" i], [role="searchbox"], input[aria-label*="search" i]')
    .first();
  await box.waitFor({ state: 'visible', timeout: 30_000 });
  // Rest the cursor just below the search box, so getting there takes a moment,
  // not half the recording (each mouse step waits for the map to repaint).
  const boxAt = !touch && (await box.boundingBox());
  if (boxAt) await page.mouse.move(boxAt.x + boxAt.width * 0.7, boxAt.y + boxAt.height + 140);
  await pause(page, 2500); // let the first map tiles draw
  // Start the recording on the loaded map, a moment before the search.
  const begin = (Date.now() - started) / 1000 - 1.2;

  // Look the waterbody up and open it.
  await dismissTour(page, touch, 500); // in case it came back
  await point(page, box, touch);
  await box.pressSequentially(SEARCH, { delay: 90 });
  // If the typing went elsewhere (a late overlay took focus), put the name in directly.
  if (!(await box.inputValue().catch(() => '')).toLowerCase().includes(SEARCH.toLowerCase())) {
    await dismissTour(page, touch, 500);
    await box.fill(SEARCH);
  }
  await pause(page, 900);
  const result = searchResult(page);
  await result.waitFor({ state: 'visible', timeout: 15_000 });
  await point(page, result, touch);
  await pause(page, 1500);
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await pause(page, 2500);

  if (!touch) {
    // Desktop: the water's own page is mostly white space at this size, so stay
    // on the map, with the lake drawn and the search list beside it, and switch
    // the side rail's layers (Conditions colours the rivers by flow).
    for (const tab of RAIL_TABS) {
      const target = page.getByRole('tab', { name: tab }).first();
      if (!(await target.isVisible({ timeout: 1000 }).catch(() => false))) continue;
      await point(page, target, touch).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      await pause(page, 3500);
    }
    if (process.env.DEMO_DEBUG) await describe(page, 'desktop-end');
    return begin;
  }

  // Phone: selecting a row shows the water on the map; its arrow button opens the water's page.
  // (The row is a "Show … on the map" button; the arrow is its sibling.)
  const open = result.locator('xpath=..').locator('button, [role="button"]').last();
  if (await open.isVisible().catch(() => false)) {
    await point(page, open, touch).catch(() => {});
  } else {
    await box.press('Enter').catch(() => {});
  }
  await pause(page, 3500);
  if (process.env.DEMO_DEBUG) await describe(page, 'mobile-opened');

  // The water's page opens on its map; walk through its tabs, scrolling the rules a little so they read as live.
  for (const tab of TABS) {
    // The app's side rail has tabs of the same names; the water page's come after it.
    const target = page.getByRole('tab', { name: tab }).last();
    if (!(await target.isVisible({ timeout: 1000 }).catch(() => false))) continue;
    await point(page, target, touch).catch(() => {});
    // Let the tab's data arrive before lingering on it.
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await pause(page, 1500);
    if (/rules/i.test(String(tab))) {
      const b = await target.boundingBox();
      if (b) {
        await page.mouse.move(b.x + 40, b.y + 300);
        for (let i = 0; i < 5; i++) {
          await page.mouse.wheel(0, 80);
          await pause(page, 150);
        }
        await pause(page, 800);
        await page.mouse.wheel(0, -400);
      }
    }
    await pause(page, 1200);
  }
  await pause(page, 2500);
  return begin;
}

/** Longest recording kept, in seconds, so the files stay small; a longer visit loses its start. */
const MAX_SECONDS = 32;

function encode(video, start, { name, outWidth }) {
  const out = path.join(OUT, `${name}-demo.mp4`);
  const half = path.join(OUT, `${name}-demo-half.mp4`);
  const still = path.join(OUT, `${name}-demo-still.webp`);
  // Video, not animated WebP: the same frames at a third to a half of the size.
  for (const [file, width] of [[out, outWidth], [half, Math.round(outWidth / 4) * 2]]) {
    const scale = `fps=10,scale=${width}:-2:flags=lanczos`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(start), '-t', String(MAX_SECONDS), '-i', video, '-vf', scale, '-an', '-c:v', 'libx264', '-crf', '26', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file]);
  }
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-0.4', '-i', video, '-vf', `scale=${outWidth}:-2:flags=lanczos`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '85', still]);
  console.log(`  wrote ${path.relative(process.cwd(), out)}, its half-size copy and its still`);
}

/** What the page looks like when a step fails, so the script can be fixed without seeing the site. */
async function describe(page, name) {
  const dir = path.join(process.cwd(), 'record-demos-debug');
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`) }).catch(() => {});
  const info = await page
    .evaluate(() => ({
      url: location.href,
      title: document.title,
      inputs: [...document.querySelectorAll('input, textarea, [role="searchbox"], [role="combobox"], [contenteditable="true"]')].map((e) =>
        [e.tagName, e.getAttribute('type'), e.getAttribute('placeholder'), e.getAttribute('aria-label'), e.getAttribute('role')].join(' | '),
      ),
      text: document.body?.innerText.slice(0, 1500),
      options: [...document.querySelectorAll('[role="option"], [role="listbox"] > *, [role="tab"], li')]
        .slice(0, 40)
        .map((e) => [e.tagName, e.getAttribute('role'), (e.textContent ?? '').trim().slice(0, 60)].join(' | ')),
    }))
    .catch((err) => ({ error: String(err) }));
  console.error(`--- ${name}: what the page shows ---\n${JSON.stringify(info, null, 2)}`);
  // A small picture of the page in the log, for when the artifact can't be downloaded.
  const shot = await page.screenshot({ type: 'jpeg', quality: 40, scale: 'css' }).catch(() => null);
  if (shot) console.error(`--- ${name}: screenshot (base64 JPEG) ---\n${shot.toString('base64')}\n--- end screenshot ---`);
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const tmp = mkdtempSync(path.join(tmpdir(), 'demos-'));
try {
  for (const view of VIEWS) {
    console.log(`${view.name}: recording ${URL}`);
    const context = await browser.newContext({
      viewport: view.viewport,
      isMobile: view.touch,
      hasTouch: view.touch,
      deviceScaleFactor: 1,
      recordVideo: { dir: tmp, size: view.viewport },
      extraHTTPHeaders: HEADER ? { [HEADER[1]]: HEADER[2] } : undefined,
    });
    await context.addInitScript(POINTER(view.touch));
    const page = await context.newPage();
    const started = Date.now();
    let begin;
    let end;
    try {
      begin = await visit(page, view.touch, started);
      end = (Date.now() - started) / 1000;
    } catch (err) {
      await describe(page, view.name);
      throw err;
    }
    const video = await page.video().path();
    await context.close(); // finishes writing the video
    // Keep the end (the lake opening, the regulations) if it all ran long.
    encode(video, Math.max(0, begin, end - MAX_SECONDS), view);
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
