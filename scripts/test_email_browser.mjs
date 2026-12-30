// MARK: - Formulier, bevestiging en e-mailweergave
// Comment NL: De browser praat alleen met de lokale site. De echte aanmeldfunctie krijgt een nep-Brevo.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { onRequestPost } from '../functions/api/subscribe.js';
import { confirmationEmail, site, topicRows } from '../server/email-updates/templates.mjs';
import { apps } from '../server/email-updates/topics.mjs';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const engine = process.env.EMAIL_BROWSER === 'webkit' ? webkit : chromium;
const browser = await engine.launch({ headless: true });
const baseURL = 'http://127.0.0.1:8767';
const env = { BREVO_TOPICS_API_KEY: 'test', BREVO_DOI_TEMPLATE_ID: '99',
  BREVO_TOPIC_LIST_IDS: JSON.stringify({ pulsefx: 1, pulsevinyl: 2, releases: 9, blog: 10 }) };
const confirmations = [];
globalThis.fetch = async (url, init) => {
  assert.equal(url, 'https://api.brevo.com/v3/contacts/doubleOptinConfirmation');
  confirmations.push(JSON.parse(init.body));
  return new Response(null, { status: 201 });
};
try {
  const page = await browser.newPage({ baseURL, colorScheme: 'dark', reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const req = route.request();
    if (req.url().startsWith('file:')) return route.continue();
    if (!req.url().startsWith(baseURL + '/')) return route.abort();
    if (req.url() === baseURL + '/api/subscribe') {
      const request = new Request(req.url(), { method: req.method(), body: req.postData(), headers: req.headers() });
      const response = await onRequestPost({ request, env });
      return route.fulfill({ status: response.status, json: await response.json() });
    }
    if (req.url().includes('/api/')) return route.fulfill({ json: {} });
    return route.continue();
  });
  const selected = () => page.locator('.newsletter-form input:checked').evaluateAll(nodes => nodes.map(n => n.value));
  const form = page.locator('.newsletter-form');
  const email = form.locator('input[type=email]');
  const button = form.getByRole('button');
  const message = form.getByRole('status');
  const address = 'dummy@example.invalid';
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/blog/', '/blog/which-pressing-do-you-own/', '/updates/confirmed/', '/privacy/#email-preferences']) {
      await page.goto(path);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path + ' at ' + width);
      if (path === '/updates/confirmed/') {
        assert.match(await page.locator('h1').innerText(), /confirmed/);
        continue;
      }
      assert.equal(await form.locator('input[type=checkbox]').count(), 10);
      assert.deepEqual(await selected(), []);
      assert.ok(await form.evaluate(el => el.scrollWidth <= el.clientWidth), path + ' form ' + width);
    }
    if (width === 320 || width === 768) continue;
    for (const app of Object.keys(apps)) {
      const released = !['pulselift', 'pulsehabits'].includes(app);
      await page.goto('/' + app + '/' + (released ? '#changelog' : ''));
      assert.deepEqual(await selected(), [app]);
      if (released) {
        const card = page.locator('#changelog .fx-changelog-card').first();
        await card.waitFor({ state: 'visible' });
        await page.waitForFunction(() => {
          const y = document.querySelector('#changelog .fx-changelog-card').getBoundingClientRect().top;
          return y > 45 && y < innerHeight;
        });
      }
    }
    await page.goto('/blog/');
    const before = confirmations.length;
    await email.fill(address);
    await button.click();
    assert.match(await message.innerText(), /Choose at least one/);
    assert.equal(confirmations.length, before);
    for (const name of ['pulsefx', 'pulsevinyl']) await form.locator('input[value="' + name + '"]').check();
    await form.locator('input[name=blog]').check();
    await form.locator('input[name=releases]').check();
    await button.click();
    await page.getByText('Check your inbox', { exact: false }).waitFor();
    assert.equal(confirmations.length, before + 1);
    assert.deepEqual(confirmations.at(-1).includeListIds, [1, 2, 9, 10]);
    assert.deepEqual(await selected(), []);
    assert.equal(await email.inputValue(), '');
    await email.fill(address);
    await form.locator('input[value="pulsehabits"]').check();
    await button.click();
    await page.getByText('We couldn’t request', { exact: false }).waitFor();
    assert.equal(await email.inputValue(), address);
    assert.equal(confirmations.length, before + 1);
    await page.locator('.newsletter-manage a').click();
    await page.waitForURL('**/privacy/#email-preferences');
    assert.ok(await page.locator('#email-preferences').isVisible());
    assert.ok(await page.locator('a[href^="mailto:support@pulseos.eu?subject=Email%20preferences"]').isVisible());
  }
  for (const file of ['email-updates/confirm.html', '.email-previews/release-pulsevinyl-1-4.html',
    '.email-previews/launch-pulserecipes.html', '.email-previews/blog-which-pressing-do-you-own.html']) {
    await page.goto(new URL('../' + file, import.meta.url).href);
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), file + ' at ' + width);
      assert.ok(await page.evaluate(() => [...document.images].every(img => img.naturalWidth > 0)));
    }
  }
  // MARK: - Vergelijk de inhoud van de persoonlijke mail met het overzicht en de bevestiging
  const actions = [];
  const dummy = '1'.repeat(64);
  const local = '/updates/verify/#' + dummy;
  let topics;
  await page.route('**/api/confirm', async route => {
    const { action, token } = route.request().postDataJSON();
    assert.equal(token, dummy);
    actions.push(action);
    return route.fulfill({ json: { choices: topicRows(topics), confirmed: action === 'confirm' } });
  });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (topics of [['pulsevinyl'], ['pulselift', 'pulsevinyl'], [...Object.keys(apps), 'blog', 'releases']]) {
      const expected = topicRows(topics).map(row => row.name);
      const html = confirmationEmail(topics, dummy).htmlContent.replaceAll(site + '/images/', baseURL + '/images/');
      await page.goto('/');
      await page.setContent(html);
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Email ' + width);
      assert.deepEqual((await page.locator('strong').allTextContents()).slice(1), expected);
      assert.ok(await page.evaluate(() => [...document.images].every(img => img.naturalWidth > 0)));
      const path = await page.getByText('Confirm subscription', { exact: false }).getAttribute('href');
      assert.equal(path, site + local);
      actions.length = 0;
      await page.goto(local);
      const confirm = page.getByRole('button', { name: 'Confirm subscription' });
      await confirm.waitFor();
      assert.equal(page.url(), baseURL + '/updates/verify/');
      assert.deepEqual(actions, ['review']);
      assert.deepEqual(await page.locator('li strong').allTextContents(), expected);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Review ' + width);
      await confirm.click();
      await page.getByText('Subscription confirmed.').waitFor();
      assert.deepEqual(actions, ['review', 'confirm']);
      assert.deepEqual(await page.locator('li strong').allTextContents(), expected);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Confirmed ' + width);
      assert.equal(await page.locator('script[src*="privacy-settings"]').count(), 0);
    }
    await page.reload();
    await page.getByText('This link is no longer valid.').waitFor();
    assert.equal(await page.getByRole('button').count(), 0);
  }
  assert.deepEqual(errors, []);
  console.log('PASS ' + engine.name() + ': mobile and desktop, 8 app defaults, 6 deep links, double opt-in UI, failed signup, privacy, personalized confirmation and 4 email layouts.');
} finally {
  await browser.close();
}
