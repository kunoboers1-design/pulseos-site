import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// MARK: - Claimweergave en lokale navigatie
// Comment NL: Controleert de bestaande vormgeving en uitklapbare functies na de tekstcorrecties.
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const base = process.env.PRICE_TEST_URL || 'http://127.0.0.1:8765';
const apps = ['pulsefx', 'pulsevinyl', 'pulserecipes', 'pulsereflect', 'pulsewiish', 'pulsesidequest', 'pulselift', 'pulsehabits'];
const releaseDates = {
  pulsefx: { '1.0.1': 'October 12, 2025', '1.0': 'October 2, 2025' },
  pulsereflect: { '1.1.0': '1 October 2026', '1.0.0': '30 April 2026' },
  pulsewiish: { '1.1.0': '19 May 2026', '1.0.0': '30 April 2026' },
  pulsesidequest: { '1.1': '8 September 2026', '1.0': '31 August 2026' },
};
const screenshots = join(tmpdir(), 'pulseos-claims-checks');
mkdirSync(screenshots, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark' });
  await context.route(/^https:\/\//, route => route.abort());
  await context.route('**/api/**', route => route.fulfill({ json: {} }));
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const app of apps) {
      await page.goto(`${base}/${app}/#features`);
      const rows = page.locator('#features .feature-row');
      assert.ok(await rows.count() >= 4, app);
      for (const row of await rows.all()) {
        if (await row.getAttribute('open') === null) await row.locator('summary').press('Enter');
        assert.ok(await row.locator('.feature-row-body').isVisible());
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${app}: overflow at ${width}`);
      for (const link of await page.locator('.product-sidebar a[href^="#"]').all()) {
        const id = (await link.getAttribute('href')).slice(1);
        assert.equal(await page.locator(`[id="${id}"]`).count(), 1, `${app}: missing target ${id}`);
      }
      if (app === 'pulselift') assert.ok(await page.locator('.product-unreleased').getByText('Paused', { exact: true }).isVisible());
      if (app === 'pulsehabits') assert.ok(await page.locator('.product-unreleased').getByText('In development', { exact: true }).isVisible());
      await page.evaluate(() => document.activeElement?.blur());
      // Comment NL: Bij een lange sectie-opname verbergen we alleen de vaste header in de opname.
      await page.locator('#features').screenshot({ path: join(screenshots, `${app}-${width}.png`), animations: 'disabled', style: '.site-header { visibility: hidden; }' });
      if (app === 'pulsefx') {
        await page.locator('#features').evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
        await page.screenshot({ path: join(screenshots, `viewport-${width}.png`), animations: 'disabled' });
      }
      await page.locator('.product-sidebar a[href="#product-details"]').click();
      if (app !== 'pulsesidequest') {
        await page.goto(`${base}/${app}/#how-it-works`);
        assert.ok(await page.locator('#how-it-works').isVisible(), `${app}: hidden deep link`);
      }
      // MARK: - Versiegeschiedenis
      // Comment NL: Controleer de gedateerde kaarten en beide manieren om de sectie te openen.
      if (releaseDates[app]) {
        const history = page.locator('.product-disclosure:has(.fx-changelog)');
        const summary = history.locator('summary');
        if (app === 'pulsesidequest') {
          await page.locator('.product-sidebar a[href="#changelog"]').click();
          await page.waitForURL('**/pulsesidequest/#changelog');
          await history.locator('.fx-changelog').waitFor();
          await page.reload();
        } else {
          await summary.press('Enter');
        }
        await history.locator('.fx-changelog').waitFor();
        const cards = history.locator('.fx-changelog-card');
        const versions = await cards.locator('.fx-changelog-version').allTextContents();
        assert.equal(new Set(versions).size, versions.length, app);
        for (const [version, date] of Object.entries(releaseDates[app])) {
          const index = versions.indexOf('Version ' + version);
          assert.ok(index >= 0, `${app}: missing ${version}`);
          assert.equal(await cards.nth(index).locator('h3').innerText(), date);
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), app);
        await summary.press('Enter');
        assert.ok(await history.locator('.fx-changelog').isHidden());
      }
    }
    for (const path of ['/#apps', '/about/#work-title']) {
      await page.goto(base + path);
      const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(pageWidth <= width, `${path}: overflow at ${width}`);
    }
  }
  const known = errors.filter(error => error.message.includes("Failed to execute 'insertBefore'") && error.stack?.includes('/also-by.js:'));
  assert.deepEqual(errors.filter(error => !known.includes(error)).map(error => error.stack), []);
  if (known.length) console.log(`EXISTING ISSUE: ${known.length} related-app insertions failed in unchanged also-by.js insertion logic.`);
  console.log(`PASS: eight app pages at 1440px and 390px; keyboard disclosures, navigation anchors, deep links, development status and overflow. Screenshots: ${screenshots}`);
} finally {
  await browser.close();
}
