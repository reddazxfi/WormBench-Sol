/**
 * Automated tutorial screenshot capturer for WormForge/site/weapon-editor.html.
 *
 * Captures 6 crisp, uniform 16:9 PNGs (2x DPR, zoomed stage & tight framing)
 * for the 5-slide Weapon Editor carousel:
 *   1. sol_01_workspace_dark.png   (Slide 1 - Dark Mode workspace overview)
 *   2. sol_01_workspace_light.png  (Slide 1 - Light Mode workspace overview)
 *   3. sol_02_stage_controls.png   (Slide 2 - Zoomed 50 Hz live stage mid-fire + HUD)
 *   4. sol_04_physics_payload.png  (Slide 3 - Tight crop: Physics/Payload + live blast)
 *   5. sol_05_hold_flight.png      (Slide 4 - Tight crop: Sprites & FX panel + live stage)
 *   6. sol_08_export_lua.png       (Slide 5 - Tight crop: Clean Lua Check + Export button)
 *
 * Usage on Windows (with `bun run dev` or `npm run dev` running on http://localhost:3000):
 *   node tools/capture_tutorial_shots.mjs
 *
 * Optional env vars:
 *   STUDIO_URL=http://localhost:3000
 *   OUT_DIR="C:\Users\lucia\Documents\GitHub\WormForge\site\assets\screenshots"
 *   EDGE_PATH="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.resolve(ROOT, '..', 'WormForge', 'site', 'assets', 'screenshots');
const OUT_DIR = process.env.OUT_DIR || DEFAULT_OUT;
const STUDIO_URL = process.env.STUDIO_URL || 'http://localhost:3000';
const EDGE_PATH =
  process.env.EDGE_PATH ||
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

// Uniform 16:9 tight crop region (960x540 CSS px -> 1920x1080 at 2x DPR)
const CROP_STAGE = { x: 72, y: 48, width: 960, height: 540 };
const CROP_LEFT_PANEL = { x: 64, y: 48, width: 960, height: 540 };
const CROP_EXPORT = { x: 64, y: 180, width: 960, height: 540 };

async function loadPlaywright() {
  for (const pkg of ['playwright-core', 'playwright']) {
    try {
      return await import(pkg);
    } catch {
      // Try next package name
    }
  }
  console.error(
    'Playwright was not found. Install playwright-core (e.g. `npm i -D playwright-core` or `npx -p playwright-core node tools/capture_tutorial_shots.mjs`).'
  );
  process.exit(1);
}

async function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function clickByText(page, regex, exact = false) {
  const loc = page.getByRole('button', { name: regex, exact }).first();
  if (await loc.count()) {
    await loc.click();
    await wait(350);
    return true;
  }
  return false;
}

async function zoomStageIn(page, steps = 4) {
  // Hover center of live stage and scroll up to zoom in on the action
  await page.mouse.move(540, 360);
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, -180);
    await wait(80);
  }
  await wait(250);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const pw = await loadPlaywright();

  const launchOpts = { headless: true };
  if (fs.existsSync(EDGE_PATH)) {
    launchOpts.executablePath = EDGE_PATH;
  }

  const browser = await pw.chromium.launch(launchOpts);
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();

  console.log(`Opening ${STUDIO_URL} ...`);
  await page.goto(STUDIO_URL, { waitUntil: 'networkidle' });
  await wait(900);

  // Slide 1 (Dark): Full 16:9 workspace overview
  await page.evaluate(() => localStorage.setItem('wf_theme_v2', 'dark'));
  await page.reload({ waitUntil: 'networkidle' });
  await wait(900);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_01_workspace_dark.png') });
  console.log('Saved sol_01_workspace_dark.png');

  // Slide 1 (Light): Full 16:9 workspace overview
  await page.evaluate(() => localStorage.setItem('wf_theme_v2', 'light'));
  await page.reload({ waitUntil: 'networkidle' });
  await wait(900);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_01_workspace_light.png') });
  console.log('Saved sol_01_workspace_light.png');

  // Return to Dark Mode for crisp, high-contrast close-up slides on the dark Jungle soil site
  await page.evaluate(() => localStorage.setItem('wf_theme_v2', 'dark'));
  await page.reload({ waitUntil: 'networkidle' });
  await wait(900);

  // Slide 2: Zoomed 50 Hz stage mid-fire + camera/playback HUD (tight 16:9 crop)
  await clickByText(page, /^Hide$/i);
  await zoomStageIn(page, 4);
  await page.keyboard.press('Space');
  await wait(520);
  await page.keyboard.press('p'); // Pause mid-flight/blast
  await wait(200);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_02_stage_controls.png'), clip: CROP_STAGE });
  console.log('Saved sol_02_stage_controls.png');
  await page.keyboard.press('p'); // Resume

  // Slide 3: Tight crop of Physics & Payload next to zoomed stage
  await clickByText(page, /^Hide$/i);
  await clickByText(page, /Physics/i);
  await clickByText(page, /Payload/i);
  await wait(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_04_physics_payload.png'), clip: CROP_LEFT_PANEL });
  console.log('Saved sol_04_physics_payload.png');

  // Slide 4: Tight crop of Flight Sprites & FX Libraries
  await clickByText(page, /^Hide$/i);
  await clickByText(page, /Flight/i);
  await clickByText(page, /Libs/i);
  await wait(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_05_hold_flight.png'), clip: CROP_LEFT_PANEL });
  console.log('Saved sol_05_hold_flight.png');

  // Slide 5: Tight crop of Lua Check (Clean) + bottom Export Mod (.zip) button
  await clickByText(page, /^Hide$/i);
  await clickByText(page, /^Lua$/i);
  await wait(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_08_export_lua.png'), clip: CROP_EXPORT });
  console.log('Saved sol_08_export_lua.png');

  await browser.close();
  console.log(`\nAll 6 carousel screenshots saved to ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
