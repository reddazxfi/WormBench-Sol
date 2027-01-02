/**
 * Headless Microsoft Edge UI regression suite (dev only).
 *
 * Serves the built `dist/` bundle at BOTH `/` and `/repo/` (verifying Vite
 * `base: './'` subpath safety), launches installed Microsoft Edge via
 * `playwright-core` (no Chromium download), and exercises core workbench flows:
 *
 *   1. `/repo/` subpath boot & image/asset integrity (zero 404s, zero errors)
 *   2. Simple Mode <-> Advanced Mode toggle & template switching
 *   3. Quick-Find (`Ctrl+K`), workbench windows (Loadout, Effects, Lua Code)
 *   4. Light <-> Dark theme toggle & `localStorage['wf_theme_v2']` persistence
 *   5. Undo / Redo (`Ctrl+Z` / `Ctrl+Y`) round-trip on bundle weapon count
 *   6. Installed mod import modal (`ModBrowserModal`) open/close smoke test
 *
 * Usage:
 *   bun run build
 *   bun run tools/check_ui_playwright.ts
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';

const DIST_DIR = resolve(process.cwd(), 'dist');
const INDEX_HTML = join(DIST_DIR, 'index.html');

if (!existsSync(INDEX_HTML)) {
  console.error('dist/index.html is missing. Run `bun run build` first.');
  process.exit(1);
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm',
};

function findEdgeExecutable(): string {
  const candidates = [
    process.env.EDGE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/microsoft-edge',
    '/usr/bin/microsoft-edge-stable',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    `Microsoft Edge executable not found. Set EDGE_PATH or install Edge. Checked: ${candidates.join(', ')}`,
  );
}

function handleStatic(req: IncomingMessage, res: ServerResponse): void {
  const rawUrl = req.url ?? '/';
  const pathname = rawUrl.split('?')[0].split('#')[0];

  if (pathname === '/repo') {
    res.writeHead(302, { Location: '/repo/' });
    res.end();
    return;
  }

  let rel = pathname;
  if (pathname === '/repo/' || pathname.startsWith('/repo/')) {
    rel = pathname.slice('/repo'.length);
  }
  if (rel === '' || rel === '/') {
    rel = '/index.html';
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(rel);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const candidate = normalize(join(DIST_DIR, decoded));
  if (candidate !== DIST_DIR && !candidate.startsWith(DIST_DIR + sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const info = statSync(candidate);
    if (!info.isFile()) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = extname(candidate).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
    res.end(readFileSync(candidate));
  } catch {
    res.writeHead(404);
    res.end('Not Found');
  }
}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message);
}

function formatErrorBuckets(
  pageErrors: string[],
  consoleErrors: string[],
  badResponses: string[],
): string {
  const parts: string[] = [];
  if (pageErrors.length > 0) parts.push(`pageerror(${pageErrors.length}): ${pageErrors.join(' | ')}`);
  if (consoleErrors.length > 0) parts.push(`console.error(${consoleErrors.length}): ${consoleErrors.join(' | ')}`);
  if (badResponses.length > 0) parts.push(`http>=400(${badResponses.length}): ${badResponses.join(' | ')}`);
  return parts.join('\n  ');
}

function assertClean(
  label: string,
  pageErrors: string[],
  consoleErrors: string[],
  badResponses: string[],
): void {
  if (pageErrors.length > 0 || consoleErrors.length > 0 || badResponses.length > 0) {
    throw new Error(`${label} emitted errors:\n  ${formatErrorBuckets(pageErrors, consoleErrors, badResponses)}`);
  }
}

async function run(): Promise<void> {
  const edgePath = findEdgeExecutable();
  const server = createServer(handleStatic);
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => resolveListen());
  });

  const addr = server.address();
  assert(addr && typeof addr === 'object', 'Failed to resolve local server port');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  let browser: Browser | undefined;
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const badResponses: string[] = [];

  try {
    browser = await chromium.launch({
      executablePath: edgePath,
      headless: true,
      args: [
        '--disable-gpu',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--disable-background-networking',
      ],
    });

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page: Page = await context.newPage();

    const OPTIONAL_PROBE_SUFFIX = '/assets/stage-themes/lowpoly/theme.json';
    page.on('pageerror', (err) => {
      pageErrors.push(err.stack ?? err.message);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        const locUrl = msg.location().url ?? '';
        if (locUrl.endsWith(OPTIONAL_PROBE_SUFFIX) && text.includes('404')) {
          return;
        }
        consoleErrors.push(text);
      }
    });
    page.on('response', (res) => {
      if (res.status() === 404 && res.url().endsWith(OPTIONAL_PROBE_SUFFIX)) {
        return;
      }
      if (res.status() >= 400) {
        badResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. /repo/ subpath boot & asset integrity
    await page.goto(`${baseUrl}/repo/`, { waitUntil: 'networkidle' });
    await page.getByText('WormBench Sol').first().waitFor({ state: 'visible', timeout: 10_000 });
    await page.waitForTimeout(300);

    const brokenImgs = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return imgs
        .filter((img) => {
          const rect = img.getBoundingClientRect();
          const visible = rect.width > 0 && rect.height > 0 && getComputedStyle(img).visibility !== 'hidden';
          return visible && (!img.complete || img.naturalWidth === 0);
        })
        .map((img) => img.getAttribute('src') ?? '<no src>');
    });
    assert(brokenImgs.length === 0, `Broken visible <img> elements under /repo/: ${brokenImgs.join(', ')}`);
    assertClean('Test 1 (/repo/ boot)', pageErrors, consoleErrors, badResponses);
    console.log('ok    /repo/ subpath boots with zero 404s, zero errors, and all visible images loaded');

    // 2. Simple Mode <-> Advanced Mode toggle & template switching
    await page.getByRole('radio', { name: 'Simple' }).click();
    await page.getByRole('button', { name: /Chargeable launcher/i }).waitFor({ state: 'visible', timeout: 5_000 });
    await page.getByRole('button', { name: /Chargeable launcher/i }).click();
    await page.locator('header').getByText(/bazooka/i).waitFor({ state: 'visible', timeout: 5_000 });
    await page.getByRole('button', { name: /Laser Beam/i }).click();
    await page.locator('header').getByText(/beam/i).waitFor({ state: 'visible', timeout: 5_000 });
    await page.getByRole('button', { name: /Melee Swing/i }).click();
    await page.locator('header').getByText(/melee/i).waitFor({ state: 'visible', timeout: 5_000 });
    await page.getByRole('button', { name: /Bouncy throw/i }).click();
    await page.locator('header').getByText(/Projectile · grenade/i).waitFor({ state: 'visible', timeout: 5_000 });
    await page.getByRole('radio', { name: 'Advanced' }).click();
    await page.getByRole('combobox', { name: /Quick-Find/i }).waitFor({ state: 'visible', timeout: 5_000 });
    assertClean('Test 2 (Simple/Advanced mode)', pageErrors, consoleErrors, badResponses);
    console.log('ok    Simple Mode template switching (Rocket/Beam/Melee/Grenade) and return to Advanced Mode');

    // 3. Quick-Find (Ctrl+K), Loadout, Libraries (Effects), and Lua Code preview
    await page.keyboard.press('Control+k');
    const qfInput = page.getByRole('combobox', { name: /Quick-Find/i });
    await qfInput.waitFor({ state: 'visible', timeout: 5_000 });
    await page.getByRole('listbox', { name: /Quick-Find results/i }).waitFor({ state: 'visible', timeout: 5_000 });
    await qfInput.fill('Loadout');
    await qfInput.press('Enter');
    await page.getByText('Weapon Loadout').first().waitFor({ state: 'visible', timeout: 5_000 });

    await qfInput.click();
    await qfInput.fill('Libraries');
    await page.getByRole('listbox', { name: /Quick-Find results/i }).waitFor({ state: 'visible', timeout: 5_000 });
    await qfInput.press('Enter');
    await page.getByRole('heading', { name: 'Ribbon Trail' }).waitFor({ state: 'visible', timeout: 5_000 });

    await qfInput.click();
    await qfInput.fill('Lua & Bundle Export');
    await page.getByRole('listbox', { name: /Quick-Find results/i }).waitFor({ state: 'visible', timeout: 5_000 });
    await qfInput.press('Enter');
    await page.waitForFunction(
      () => document.body.innerText.includes('wa.weapons.replace'),
      undefined,
      { timeout: 5_000 },
    );
    await page.keyboard.press('Escape');
    assertClean('Test 3 (Quick-Find & panels)', pageErrors, consoleErrors, badResponses);
    console.log('ok    Quick-Find (Ctrl+K) opens Loadout, Libraries (Effects), and Lua Code preview (wa.weapons.replace)');

    // 4. Theme toggle & localStorage['wf_theme_v2'] persistence across reload on root `/`
    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.getByText('WormBench Sol').first().waitFor({ state: 'visible', timeout: 10_000 });
    const beforeDark = await page.evaluate(() => ({
      stored: localStorage.getItem('wf_theme_v2'),
      hasClass: document.documentElement.classList.contains('dark'),
    }));
    const themeBtnSelector = beforeDark.hasClass ? /Switch to light theme/i : /Switch to dark theme/i;
    await page.getByRole('button', { name: themeBtnSelector }).click();
    const afterToggle = await page.evaluate(() => ({
      stored: localStorage.getItem('wf_theme_v2'),
      hasClass: document.documentElement.classList.contains('dark'),
    }));
    const expectedStored = beforeDark.hasClass ? 'light' : 'dark';
    assert(
      afterToggle.stored === expectedStored && afterToggle.hasClass === !beforeDark.hasClass,
      `Theme toggle did not update state: before=${JSON.stringify(beforeDark)}, after=${JSON.stringify(afterToggle)}`,
    );

    await page.reload({ waitUntil: 'networkidle' });
    const afterReload = await page.evaluate(() => ({
      stored: localStorage.getItem('wf_theme_v2'),
      hasClass: document.documentElement.classList.contains('dark'),
    }));
    assert(
      afterReload.stored === expectedStored && afterReload.hasClass === !beforeDark.hasClass,
      `Theme did not persist across reload: expected=${expectedStored}, actual=${JSON.stringify(afterReload)}`,
    );
    // Restore light theme if toggled to dark
    if (afterReload.hasClass) {
      await page.getByRole('button', { name: /Switch to light theme/i }).click();
    }
    assertClean('Test 4 (Theme persistence)', pageErrors, consoleErrors, badResponses);
    console.log('ok    theme toggle persists localStorage[wf_theme_v2] and .dark class across reload');

    // 5. Undo / Redo (Ctrl+Z / Ctrl+Y) round-trip on bundle weapon count
    const sidebar = page.getByRole('complementary', { name: /Bundle and weapon manager/i });
    await sidebar.getByText('1/1').waitFor({ state: 'visible', timeout: 5_000 });
    await sidebar.getByRole('button', { name: /Add/i }).click();
    await sidebar.getByText('2/2').waitFor({ state: 'visible', timeout: 5_000 });
    await page.waitForTimeout(450);

    await page.keyboard.press('Control+z');
    await sidebar.getByText('1/1').waitFor({ state: 'visible', timeout: 5_000 });

    await page.keyboard.press('Control+y');
    await sidebar.getByText('2/2').waitFor({ state: 'visible', timeout: 5_000 });
    assertClean('Test 5 (Undo/Redo)', pageErrors, consoleErrors, badResponses);
    console.log('ok    Undo/Redo (Ctrl+Z / Ctrl+Y) reverts and reapplies added weapon cleanly');

    // 6. ModBrowserModal open/close smoke test
    await sidebar.getByTitle(/Import weapon from installed mod/i).click();
    await page.getByText(/No bundle files|Import|Select/i).first().waitFor({ state: 'visible', timeout: 5_000 });
    const closeBtn = page.getByRole('button', { name: /Close/i }).first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click();
    } else {
      await page.keyboard.press('Escape');
    }
    assertClean('Test 6 (Import modal smoke)', pageErrors, consoleErrors, badResponses);
    console.log('ok    ModBrowserModal opens and closes cleanly with zero errors');

    console.log('\nUI Playwright suite (Edge headless): all 6 checks passed');
  } finally {
    await browser?.close().catch(() => undefined);
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  }
}

run().catch((err) => {
  console.error('\nUI Playwright suite FAILED:');
  console.error(err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
});
