// MARK: - Lokale controle zonder externe verbindingen
// Comment NL: Speel de echte HTML onder een onderschepte voorbeeldhost af.
// Geen enkel browserrequest gaat naar de website, Brevo, Apple of Cloudflare.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { onRequest } from '../functions/_middleware.js';

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.env.MINIFLARE_PATH || 'miniflare');
const origin = 'https://pulseos.eu';
const pagesOrigin = 'https://pulseos-site.pages.dev';
const key = 'pulseos.analytics.v1';
const read = path => readFileSync(new URL('../.preview' + path, import.meta.url));
const types = { '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.html':'text/html',
  '.json':'application/json', '.woff2':'font/woff2', '.jpg':'image/jpeg', '.png':'image/png', '.svg':'image/svg+xml' };
const engine = process.env.PRIVACY_BROWSER === 'webkit' ? webkit : chromium;
const browser = await engine.launch();
const errors = [];

// MARK: - Echte Pages-middleware onder de lokale Workers-runtime
// Comment NL: De statische pagina komt uit het testverzoek. Er is geen externe origin.
const config = { cf:false, workers:[{ compatibilityDate:'2026-03-11', modules:[
  { type:'ESModule', path:'mock.mjs', contents:`import { onRequest } from './functions/_middleware.js';
    export default { async fetch(input) {
      const request = new Request(input.url);
      const body = await input.text();
      return onRequest({request, env:{}, next:()=>new Response(body, {
        headers:{'Content-Type':'text/html','ETag':'old','Last-Modified':'Tue, 29 Dec 2026 00:00:00 GMT'}
      })});
    }}` },
  ...['functions/_middleware.js','server/pulsefx-access/gate.mjs'].map(path=>({
    path, type:'ESModule', contents:readFileSync(new URL('../' + path, import.meta.url),'utf8')
  }))
] }] };
const runtime = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(config) : config);
const injected = '<script defer src="https://static.cloudflareinsights.com/beacon.min.js/test" data-cf-beacon="{}"></script>';
const nonces = new Set();
async function setup({ production = false, middleware = true, baseURL = origin, siteId = true, ...options } = {}) {
  const ctx = await browser.newContext({ baseURL, reducedMotion:'reduce', serviceWorkers:'block', ...options });
  const calls = [];
  ctx.on('weberror', err => errors.push(err.error().message));
  ctx.on('console', message => {
    if (/Refused to execute inline script|Executing inline script violates/i.test(message.text())) {
      errors.push('Inline script blocked');
    }
  });
  await ctx.route('**/*', async route => {
    const url = new URL(route.request().url());
    const path = decodeURIComponent(url.pathname);
    if (url.hostname === 'static.cloudflareinsights.com') {
      calls.push(path === '/beacon.min.js' ? 'script' : 'injected');
      return route.fulfill({ contentType:'text/javascript', body:
        "window.simulated = () => navigator.sendBeacon('https://cloudflareinsights.com/cdn-cgi/rum','test'); window.simulated();" });
    }
    if (path === '/cdn-cgi/rum') {
      calls.push('rum');
      return route.fulfill({ status:204 });
    }
    if (url.origin !== baseURL || route.request().method() !== 'GET' || path.includes('..')) {
      errors.push(url.hostname + path);
      return route.abort();
    }
    if (path.startsWith('/api/')) return route.fulfill({ json:{} });
    const file = path.endsWith('/') ? path + 'index.html' : path;
    let body;
    try { body = read(file); } catch { return route.fulfill({ status:404 }); }
    const headers = {};
    if (production && file.endsWith('.html')) {
      body = body.toString();
      if (siteId && path !== '/privacy/') {
        body = body.replace('src="/privacy-settings.js"', 'src="/privacy-settings.js" data-site-id="' + 'a'.repeat(32) + '"');
      }
      if (middleware) {
        const response = await runtime.dispatchFetch(url.href, { method:'POST', body:body.replace('</body>', injected + '</body>') });
        const policy = response.headers.get('Content-Security-Policy');
        const nonce = policy?.match(/'nonce-([^']+)'/)?.[1];
        assert.ok(nonce && !nonces.has(nonce));
        nonces.add(nonce);
        assert.doesNotMatch(policy, /cloudflareinsights|unsafe-inline/);
        assert.match(response.headers.get('Cache-Control'),/no-store.*no-transform/);
        assert.ok(!response.headers.has('ETag') && !response.headers.has('Last-Modified'));
        headers['Content-Security-Policy'] = policy;
        body = await response.text();
        assert.doesNotMatch(body, /data-cf-beacon|data-pulseos-guard/);
      }
      // Comment NL: De tweede injectie gebeurt buiten de middleware om.
      body = body.replace('</body>', injected + '</body>');
    }
    return route.fulfill({ body,headers,contentType:types[extname(file)] });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(4500);
  return { ctx, page, calls };
}

try {
  // MARK: - Lokale preview, navigatie en toegankelijkheid
  const { ctx, page, calls } = await setup();
  const panel = page.locator('#privacy-settings');
  const footer = page.locator('.site-footer [data-privacy-open]');
  const allow = page.getByRole('button', {name:'Allow analytics'});
  const decline = page.getByRole('button', {name:'Decline analytics'});
  for (const [width, height] of [[320,568],[390,844],[768,1024],[900,390],[930,720],[1440,900]]) {
    await page.setViewportSize({width,height});
    await page.goto('/');
    assert.ok(await panel.isVisible());
    const card = await panel.boundingBox();
    assert.ok(card.x >= 0 && card.y >= 0 && card.x + card.width <= width && card.y + card.height <= height);
    assert.ok(await panel.evaluate(n => n.scrollWidth <= n.clientWidth && n.scrollHeight <= n.clientHeight));
    const appearance = node => {
      const css = getComputedStyle(node);
      return [node.offsetWidth,node.offsetHeight,css.font,css.backgroundColor,css.color,css.border];
    };
    assert.deepEqual(await allow.evaluate(appearance),await decline.evaluate(appearance));
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);
  }
  await page.keyboard.press('Escape');
  assert.ok(await panel.isHidden());
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);
  await footer.click();
  await panel.getByRole('link').click();
  await page.waitForURL('**/privacy/#privacy-topic-4');
  assert.ok(await panel.isHidden());
  await page.getByText('Review privacy settings',{exact:true}).click();
  await decline.click();
  await page.goto('/blog/');
  assert.ok(await panel.isHidden());
  await footer.click();
  await allow.click();
  await page.goto('/pulsewiish/');
  assert.ok(await panel.isHidden());
  assert.deepEqual(calls,[]);
  assert.equal((await ctx.cookies()).length,0);
  await ctx.close();

  // MARK: - Alleen na keuze, intrekken in ander tabblad, verlopen toestemmingen
  const live = await setup({ production:true });
  const p = live.page;
  await p.goto('/blog/');
  assert.deepEqual(live.calls,[]);
  await p.locator('[data-choice="decline"]').click();
  await p.reload();
  assert.deepEqual(live.calls,[]);
  await p.locator('.privacy-open').click();
  await p.locator('[data-choice="allow"]').click();
  await p.waitForFunction(()=>window.simulated !== undefined);
  const settings = await live.ctx.newPage();
  await settings.goto('/privacy/');
  assert.deepEqual(live.calls,['script','rum']);
  await settings.locator('.privacy-controls button').click();
  await settings.locator('[data-choice="decline"]').click();
  await p.waitForFunction(()=>!document.querySelector('head [data-cf-beacon]'));
  // Comment NL: Ook een reeds geregistreerde callback mag geen laatste bericht afleveren.
  await p.evaluate(()=>{window.simulated(); navigator.sendBeacon('/cdn-cgi/rum','test');});
  await p.reload();
  assert.deepEqual(live.calls,['script','rum']);
  await p.evaluate(k=>localStorage.setItem(k,JSON.stringify({choice:'allow',at:Date.now()-181*86400000})),key);
  await p.reload();
  assert.ok(await p.locator('#privacy-settings').isVisible());
  assert.deepEqual(live.calls,['script','rum']);
  await live.ctx.close();

  // MARK: - Uitzonderingen en veilige terugval
  for (const options of [{baseURL:pagesOrigin}, {middleware:false}, {siteId:false}, {}]) {
    const test = await setup({ production:true, ...options });
    await test.page.addInitScript(k=>localStorage.setItem(k,JSON.stringify({choice:'allow',at:Date.now()})),key);
    for (const path of ['/privacy/', '/updates/confirmed/']) await test.page.goto(path);
    assert.deepEqual(test.calls,[]);
    await test.page.goto('/', {waitUntil:'networkidle'});
    assert.deepEqual(test.calls, Object.keys(options).length ? [] : ['script','rum']);
    await test.ctx.close();
  }
  const gate = await runtime.dispatchFetch(origin + '/pulsefx/icloud/');
  assert.equal(gate.status,503);
  assert.match(gate.headers.get('Content-Security-Policy'),/script-src 'self';/);
  assert.doesNotMatch(await gate.text(),/data-site-id|data-cf-beacon/);
  // Comment NL: Een lokale nepsessie controleert ook de afgeschermde HTML na inloggen.
  const privatePage = await onRequest({
    request:new Request(origin + '/pulsefx/icloud/', {headers:{Cookie:'__Host-pulsefx-friends=' + 'a'.repeat(64)}}),
    env:{ PULSEFX_FRIENDS_ORIGIN:origin, PULSEFX_FRIENDS_PASSWORD:'x'.repeat(16),
      PULSEFX_FRIENDS_SESSION_SECRET:'y'.repeat(32),
      PULSEFX_ACCESS_DB:{batch:async()=>[],prepare:()=>({bind:()=>({first:async()=>({id:1})})})} },
    next:()=>new Response('workspace',{headers:{'Content-Type':'text/html'}})
  });
  assert.equal(privatePage.status,200);
  assert.match(privatePage.headers.get('Content-Security-Policy'),/https:\/\/cdn\.apple-cloudkit\.com/);
  assert.doesNotMatch(privatePage.headers.get('Content-Security-Policy'),/cloudflareinsights|unsafe-inline/);
  assert.match(privatePage.headers.get('Cache-Control'),/no-store/);
  const asset = new Response('body',{headers:{'Content-Type':'text/css'}});
  assert.equal(await onRequest({request:new Request(origin + '/styles.css'),env:{},next:()=>asset}),asset);

  // MARK: - Privacyvoorkeur van de browser en geblokkeerde opslag
  const gpc = await setup({production:true});
  await gpc.page.addInitScript(k=>{
    Object.defineProperty(navigator,'globalPrivacyControl',{value:true});
    localStorage.setItem(k,JSON.stringify({choice:'allow',at:Date.now()}));
  },key);
  await gpc.page.goto('/pulsefx/');
  await gpc.page.locator('.privacy-open').click();
  assert.match(await gpc.page.locator('.privacy-current').innerText(),/Global Privacy Control/);
  assert.deepEqual(gpc.calls,[]);
  await gpc.ctx.close();
  const blocked = await setup({production:true});
  await blocked.page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new Error('disabled')}}));
  await blocked.page.goto('/blog/');
  await blocked.page.locator('[data-choice="allow"]').click();
  assert.match(await blocked.page.locator('.privacy-current').innerText(),/couldn’t save/);
  assert.deepEqual(blocked.calls,[]);
  await blocked.ctx.close();

  const response = await onRequest({request:new Request(origin), env:{}, next:()=>new Response('page',
    {headers:{'Content-Type':'text/html','Cache-Control':'no-store'}})});
  assert.match(response.headers.get('Cache-Control'),/no-store.*no-transform/);
  assert.deepEqual(errors,[]);
  console.log('PASS ' + engine.name() + ': consent, layout, preview, early and late Pages injection, nonce rotation, private routes, refusal, expiry, withdrawal across tabs, GPC and blocked storage.');
} finally { await runtime.dispose(); await browser.close(); }
