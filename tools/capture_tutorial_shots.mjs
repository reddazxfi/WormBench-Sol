/**
 * Automated tutorial screenshot capturer for site/weapon-editor.html.
 *
 * Usage on Windows (with `bun run dev` running on http://localhost:3000):
 *   node tools/capture_tutorial_shots.mjs
 *
 * Optional env vars:
 *   STUDIO_URL=http://localhost:3000
 *   EDGE_PATH="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
 *
 * Requires Playwright installed globally or in the project (`npm i -D playwright-core`).
 * Outputs 9 PNGs straight into site/assets/screenshots/, where weapon-editor.html
 * automatically replaces every placeholder square once the files exist.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'site', 'assets', 'screenshots');
const STUDIO_URL = process.env.STUDIO_URL || 'http://localhost:3000';
const EDGE_PATH =
  process.env.EDGE_PATH ||
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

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
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  console.log(`Opening ${STUDIO_URL} ...`);
  await page.goto(STUDIO_URL, { waitUntil: 'networkidle' });
  await wait(800);

  // Ensure Light Mode first (Sol Daylight)
  await page.evaluate(() => {
    localStorage.setItem('wf_theme_v2', 'light');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(800);

  // Shot 01 (Light): Full workspace overview
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_01_workspace_light.png') });
  console.log('Saved sol_01_workspace_light.png');

  // Shot 01 (Dark): Toggle to Dark Mode and capture
  await page.evaluate(() => {
    localStorage.setItem('wf_theme_v2', 'dark');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(800);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_01_workspace_dark.png') });
  console.log('Saved sol_01_workspace_dark.png');

  // Return to Light Mode for consistent step-by-step tutorial shots
  await page.evaluate(() => {
    localStorage.setItem('wf_theme_v2', 'light');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(800);

  // Shot 02: Clean live stage mid-fire (hide windows + press Space)
  await clickByText(page, /^Hide$/i);
  await page.keyboard.press('Space');
  await wait(450);
  await page.keyboard.press('p'); // Pause mid-flight for a crisp frame
  await wait(200);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_02_stage_controls.png') });
  console.log('Saved sol_02_stage_controls.png');
  await page.keyboard.press('p'); // Resume

  // Shot 03: Weapon Loadout panel open
  await clickByText(page, /Loadout/i);
  await wait(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_03_loadout.png') });
  console.log('Saved sol_03_loadout.png');

  // Shot 04: Physics & Payload windows open
  await clickByText(page, /^Hide$/i);
  await clickByText(page, /Physics/i);
  await clickByText(page, /Payload/i);
  await wait(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_04_physics_payload.png') });
  console.log('Saved sol_04_physics_payload.png');

  // Shot 05: Flight Sprites & Trail panel open
  await clickByText(page, /^Hide$/i);
  await clickByText(page, /Flight/i);
  await wait(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_05_hold_flight.png') });
  console.log('Saved sol_05_hold_flight.png');

  // Shot 06: Libraries FX panel open
  await clickByText(page, /^Hide$/i);
  await clickByText(page, /Libs/i);
  await wait(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_06_libraries_fx.png') });
  console.log('Saved sol_06_libraries_fx.png');

  // Shot 07: Right Sidebar (Bundle & Weapons) with clean stage
  await clickByText(page, /^Hide$/i);
  await clickByText(page, /^Add$/i); // Add a 2nd weapon so multi-weapon pack UI shows
  await wait(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_07_bundle_sidebar.png') });
  console.log('Saved sol_07_bundle_sidebar.png');

  // Shot 08: Lua & Bundle Export panel + Bottom Export button
  await clickByText(page, /^Hide$/i);
  await clickByText(page, /^Lua$/i);
  await wait(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'sol_08_export_lua.png') });
  console.log('Saved sol_08_export_lua.png');

  await browser.close();
  console.log(`\nAll 9 tutorial screenshots saved to ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
