// Auto-records a silent product demo of the app — no manual clicking, no
// voiceover, and the login screen never appears on camera.
//
// How it stays off-camera: we log in on a first browser context that is NOT
// recorded, save the authenticated session (cookies + localStorage), then open
// a SECOND context — the recorded one — that is already signed in and lands
// straight on the projects page.
//
// Because the demo autoplays muted on the landing page, the script paints its
// own caption chips + a soft cursor so it's watchable without sound.
//
// Run:
//   bun add -d playwright && bunx playwright install chromium
//   DEMO_USER=you DEMO_PASS=secret bun run scripts/record-demo.mjs
//
// Config via env:
//   BASE_URL    default http://localhost:5173
//   DEMO_USER / DEMO_PASS   (required) an account that already has a project
//                           with a completed deck/report/graph
//   SEND_CHAT=1 actually send the chat prompt (triggers real AI). Default: just
//               types it, so the recording stays fast + free + deterministic.

import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE_URL = process.env.BASE_URL || 'http://localhost:5173';
const USER = process.env.DEMO_USER;
const PASS = process.env.DEMO_PASS;
const SEND_CHAT = process.env.SEND_CHAT === '1';
const SIZE = { width: 1280, height: 720 }; // 16:9 — matches the landing frame

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'public');
const tmpDir = join(here, 'demo-recording');

if (!USER || !PASS) {
  console.error('Set DEMO_USER and DEMO_PASS env vars (an account with a seeded project).');
  process.exit(1);
}

// Injected into every page: a caption chip + a soft cursor that follows the mouse.
const overlayInit = () => {
  const ready = (fn) =>
    document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn();
  ready(() => {
    if (window.__demoOverlay) return;
    window.__demoOverlay = true;
    const cap = document.createElement('div');
    Object.assign(cap.style, {
      position: 'fixed', left: '50%', bottom: '34px', transform: 'translateX(-50%)',
      maxWidth: '80vw', padding: '10px 20px', borderRadius: '9999px',
      background: 'rgba(26,24,21,0.88)', color: '#FAF8F3',
      font: '600 15px/1.25 Inter, system-ui, sans-serif', letterSpacing: '.01em',
      zIndex: 2147483647, opacity: '0', transition: 'opacity .3s ease', pointerEvents: 'none',
      boxShadow: '0 8px 24px rgba(0,0,0,.28)', whiteSpace: 'nowrap',
    });
    document.body.appendChild(cap);
    window.__cap = (t) => {
      if (!t) { cap.style.opacity = '0'; return; }
      cap.textContent = t; cap.style.opacity = '1';
    };
    const cur = document.createElement('div');
    Object.assign(cur.style, {
      position: 'fixed', width: '20px', height: '20px', borderRadius: '50%',
      background: 'rgba(31,95,91,0.30)', border: '2px solid #1F5F5B',
      zIndex: 2147483647, pointerEvents: 'none', left: '-60px', top: '-60px',
      transform: 'translate(-50%,-50%)', transition: 'left .06s linear, top .06s linear',
    });
    document.body.appendChild(cur);
    addEventListener('mousemove', (e) => { cur.style.left = e.clientX + 'px'; cur.style.top = e.clientY + 'px'; });
  });
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });

  const browser = await chromium.launch();

  // --- Context 1: log in OFF-CAMERA, capture the session. ---
  const authCtx = await browser.newContext({ viewport: SIZE });
  const authPage = await authCtx.newPage();
  await authPage.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await authPage.fill('input[autocomplete="username"]', USER);
  await authPage.fill('input[autocomplete="current-password"]', PASS);
  await authPage.getByRole('button', { name: /log in/i }).click();
  await authPage.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 15000 });
  const storageState = await authCtx.storageState();
  await authCtx.close();

  // --- Context 2: RECORDED, already authenticated. ---
  const ctx = await browser.newContext({
    viewport: SIZE,
    storageState,
    recordVideo: { dir: tmpDir, size: SIZE },
  });
  await ctx.addInitScript(overlayInit);
  const page = await ctx.newPage();

  const cap = (t) => page.evaluate((x) => window.__cap && window.__cap(x), t).catch(() => {});
  async function glideClick(locator) {
    const box = await locator.boundingBox();
    if (!box) return false;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 22 });
    await sleep(400);
    await locator.click();
    return true;
  }

  const scene = async (caption, ms = 3200) => { await cap(caption); await sleep(ms); };

  // 1) Projects — the starting point (and where we'll loop back to).
  await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  await scene('Start a project — and drop in any spreadsheet', 3600);

  // 2) Open the first project.
  const projectLink = page.locator('a[href^="/projects/"]').first();
  await cap('Open your project');
  await glideClick(projectLink);
  await page.waitForLoadState('networkidle');
  await scene('Upload an Excel or CSV — a new version each time', 3800);

  // 3) Open the first file.
  const fileLink = page.locator('a[href*="/files/"]').first();
  if (await fileLink.count()) {
    await cap('Every file keeps its full version history');
    await glideClick(fileLink);
    await page.waitForLoadState('networkidle');
    await scene('Change tracking + variance analysis, automatically', 3800);
  }

  // 4) Open the newest completed version workspace. Match the link by its
  // accessible name — NOT href, because the "Download .pptx" anchor's URL
  // also contains "/versions/" and would get clicked first.
  const versionLink = page.getByRole('link', { name: /view deck/i }).first();
  if (await versionLink.count()) {
    await cap('Open the version workspace');
    await glideClick(versionLink);
    await page.waitForLoadState('networkidle');
    await scene('An AI-designed slide deck — ready to present', 4200);

    // 5) Tour the tabs.
    for (const [name, caption] of [
      ['Report', 'A full PDF analysis report'],
      ['Spreadsheet', 'Your source data, right alongside'],
      ['Knowledge Graph', 'Every insight, connected'],
    ]) {
      const tab = page.getByRole('button', { name });
      if (await tab.count()) {
        await glideClick(tab.first());
        await page.waitForLoadState('networkidle').catch(() => {});
        await scene(caption, 3600);
      }
    }

    // 6) Show the chat editing (deck tab).
    const deckTab = page.getByRole('button', { name: 'Deck' });
    if (await deckTab.count()) await glideClick(deckTab.first());
    await sleep(600);
    const chat = page.getByPlaceholder(/Ask for a change/);
    if (await chat.count()) {
      await cap('Need a change? Just ask.');
      await glideClick(chat.first());
      await chat.first().type("Make slide 2's title bigger and bold", { delay: 55 });
      await sleep(1200);
      if (SEND_CHAT) {
        await page.keyboard.press('Enter');
        await scene('The assistant restyles it live', 6000);
      } else {
        await scene('Restyle slides or reword the report — in plain English', 3800);
      }
    }
  }

  // 7) Loop back to the start so the muted loop is seamless.
  await cap('From spreadsheet to boardroom — in minutes');
  await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  await sleep(2600);
  await cap('');
  await sleep(300);

  await ctx.close(); // finalizes the .webm
  await browser.close();

  // --- Convert to mp4 for the landing page (needs ffmpeg on PATH). ---
  const webm = readdirSync(tmpDir).find((f) => f.endsWith('.webm'));
  if (!webm) { console.error('No video produced.'); process.exit(1); }
  const src = join(tmpDir, webm);
  const dest = join(outDir, 'demo.mp4');

  const ff = spawnSync('ffmpeg', ['-y', '-i', src, '-an', '-vcodec', 'h264', '-crf', '26', '-pix_fmt', 'yuv420p', dest], {
    stdio: 'inherit',
  });
  if (ff.status === 0) {
    console.log(`\n✅ Demo written to public/demo.mp4 — refresh the login page.`);
  } else {
    console.log(`\n⚠️  ffmpeg not found. Raw recording is here:\n   ${src}\nConvert it with:\n   ffmpeg -i "${src}" -an -vcodec h264 -crf 26 -pix_fmt yuv420p public/demo.mp4`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
