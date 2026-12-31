// MARK: - Openbare routes onder Cloudflare Pages
// Comment NL: Draai tegen een lokale Pages-server of de gepubliceerde site.
// Alleen GET en HEAD, zonder aanmeldingen, cookies of downloadtellingen.
import assert from 'node:assert/strict';

const origin = new URL(process.argv[2] || 'http://127.0.0.1:8884').origin;
const referral = '?from=AppAgg.com&utm_campaign=AppAgg.com&utm_medium=referral&utm_source=AppAgg.com';
const read = (path, method = 'GET') => fetch(origin + path, {
  method, redirect: 'manual', signal: AbortSignal.timeout(15000)
});

for (const [source, target] of [
  ['/PulseOS', '/'], ['/PulseOS/?a=1&b=2', '/?a=1&b=2'],
  ['/PulseWiish', '/pulsewiish/'], ['/PulseWiish/?ref=a%2Bb', '/pulsewiish/?ref=a%2Bb'],
  ['/pulsefx/' + referral, '/pulsefx/'], ['/pulsesidequest/' + referral, '/pulsesidequest/']
]) {
  for (const method of ['GET', 'HEAD']) {
    const response = await read(source, method);
    assert.equal(response.status, 301, method + ' ' + source);
    assert.equal(new URL(response.headers.get('location'), origin).href, origin + target);
  }
  assert.equal((await read(target)).status, 200, target);
}

for (const path of ['/pulsefx/?utm_source=other', '/pulsesidequest/' + referral + '&lang=en',
  '/pulsevinyl/' + referral, '/pulsewiish/', '/blog/', '/privacy/']) {
  const response = await read(path);
  assert.equal(response.status, 200, path);
  const html = await response.text();
  assert.ok(html.includes('rel="canonical" href="https://pulseos.eu' + path.split('?')[0] + '"'), path);
}

for (const path of ['/missing-pulseos-page/', '/blog/missing-pulseos-page', '/PulseWiish/missing']) {
  const response = await read(path);
  assert.equal(response.status, 404, path);
  const html = await response.text();
  assert.match(html, /<h1>Page not found\.<\/h1>/);
  assert.match(html, /name="robots" content="noindex"/);
  assert.doesNotMatch(html, /rel="canonical"|data-site-id=|src="\/privacy-settings.js"/);
}
console.log('PASS: public redirects, parameters, canonical destinations and real 404 responses.');
