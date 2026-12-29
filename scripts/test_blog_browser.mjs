import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// MARK: - Blog en paginanavigatie
// Comment NL: Controleer de lokale build zonder externe diensten of werkelijke e-mailberichten.
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const baseURL = process.env.BLOG_TEST_URL || 'http://127.0.0.1:8767';
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ baseURL, colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.route(/^https:\/\//, route => route.abort());
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.locator('nav a[href="/blog/"]').press('Enter');
  await page.waitForURL('**/blog/');
  const stories = page.locator('.story');
  const posts = await stories.evaluateAll(nodes => nodes.map(node => ({
    app: node.dataset.app, path: node.querySelector('a').pathname, title: node.querySelector('h2').textContent
  })));
  assert.ok(posts.length);
  const filter = page.getByLabel('Filter articles by app');
  const visible = page.locator('.story:visible');

  // MARK: - Filter, herladen en de terugknop
  for (const app of new Set(posts.map(post => post.app))) {
    await filter.selectOption(app);
    assert.equal(new URL(page.url()).searchParams.get('app'), app);
    await page.reload();
    const matches = posts.filter(post => post.app === app);
    assert.deepEqual(await visible.locator('h2').allTextContents(), matches.map(post => post.title));
    assert.equal(await page.locator('.featured:visible').count(), 1);
    assert.equal(await page.locator('.more-title').isVisible(), matches.length > 1);
    await page.locator('.featured a').press('Enter');
    await page.waitForURL(new URL(matches[0].path, baseURL).href);
    assert.equal(await page.locator('h1').innerText(), matches[0].title);
    await page.goBack();
    assert.equal(await filter.inputValue(), app);
  }
  await filter.selectOption('');
  assert.equal(await visible.count(), posts.length);
  await page.goto('/blog/?app=unknown');
  assert.equal(await visible.count(), posts.length);
  await page.locator('#themeToggle').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');

  // MARK: - Artikelen en kleine schermen
  for (const path of ['/blog/', ...posts.map(post => post.path)]) {
    await page.goto(path);
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://pulseos.eu' + path);
    if (path !== '/blog/') {
      assert.ok(await page.locator('.article-cover').evaluate(image => image.naturalWidth > 0));
      const app = posts.find(post => post.path === path).app;
      if (!['pulseos', 'pulselift', 'pulsehabits'].includes(app)) {
        assert.ok(await page.locator('.article-store[href^="https://apps.apple.com/"]').isVisible());
      }
      assert.ok(await page.locator('.article-links a[href^="mailto:support@pulseos.eu?subject="]').isVisible());
      if (posts.length > 1) assert.ok(await page.locator('.next-post').isVisible());
    }
    for (const width of [320, 375, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path + ' ' + width);
      assert.ok(await page.locator('.nav-inner').evaluate(nav =>
        nav.querySelector('.wordmark').getBoundingClientRect().right < nav.querySelector('.nav-links').getBoundingClientRect().left
      ), 'Header ' + width);
    }
  }
  assert.deepEqual(errors, []);

  // MARK: - Lezen zonder JavaScript
  const plain = await browser.newPage({ baseURL, javaScriptEnabled: false });
  await plain.route(/^https:\/\//, route => route.abort());
  await plain.goto('/blog/');
  assert.equal(await plain.locator('.story:visible').count(), posts.length);
  assert.ok(await plain.locator('.app-filter').isHidden());
  await plain.locator('.story a').first().click();
  assert.equal(await plain.locator('h1').innerText(), posts[0].title);
  for (const { app, path, title } of posts) {
    if (app === 'pulseos') continue;
    await plain.goto('/' + app + '/');
    await plain.locator(`.app-guides a[href="${path}"]`).click();
    assert.equal(await plain.locator('h1').innerText(), title);
    assert.equal(await plain.locator('.byline a[rel="author"]').innerText(), 'PulseOS');
    for (const image of await plain.locator('article figure img').all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(element => element.decode());
    }
    await plain.locator(`.article-links a[href="/${app}/"]`).click();
    assert.equal(new URL(plain.url()).pathname, '/' + app + '/');
  }
  console.log(`PASS: ${posts.length} blog posts, navigation, app filters, themes, mobile layout and reading without JavaScript.`);
} finally {
  await browser.close();
}
