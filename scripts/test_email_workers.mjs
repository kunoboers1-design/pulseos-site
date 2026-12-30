// MARK: - Aanmelden onder de Pages-runtime
// Comment NL: Onderschep alle uitgaande verzoeken in de runtime, ook eventuele omleidingen.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { apps } from '../server/email-updates/topics.mjs';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.env.MINIFLARE_PATH || 'miniflare');
const origin = 'https://pulseos.eu';
const url = origin + '/api/subscribe';
const endpoint = 'https://api.brevo.com/v3/contacts/doubleOptinConfirmation';
const selection = { email: 'reader@example.invalid', apps: Object.keys(apps), preferences: ['releases', 'blog', 'updates'] };
const mapping = Object.fromEntries([...selection.apps, 'releases', 'blog'].map((topic, i) => [topic, i + 1]));
const requests = [];
const token = 'dummy'.repeat(8);
const digest = createHash('sha256').update(token).digest('hex');
let status = 201;
const config = { cf: false, workers: [{
  compatibilityDate: '2026-03-11',
  bindings: {
    BREVO_DRAFT_TOKEN_SHA256: digest,
    BREVO_DOI_TEMPLATE_ID: '88', BREVO_TOPICS_API_KEY: 'test-topics', BREVO_TOPIC_LIST_IDS: JSON.stringify(mapping)
  },
  async outboundService(request) {
    requests.push({ url: request.url, method: request.method, body: await request.text() });
    if (request.url === 'https://api.brevo.com/v3/contacts/lists?limit=50') {
      return Response.json({ lists: Object.values(mapping).map(id => ({ id, name: selection.email })) });
    }
    if (request.url === 'https://api.brevo.com/v3/smtp/templates/88') {
      return Response.json({ isActive: true, htmlContent: '<a href="{{ params.DOIurl }}">test-topics</a>' });
    }
    if (request.url !== endpoint) return new Response(null, { status: 500 });
    if (status === 307) return Response.redirect('https://example.invalid/unexpected', 307);
    if (status === 400) return Response.json({
      code: 'invalid_parameter', message: 'Inactive template for ' + selection.email + ' test-topics'
    }, { status });
    if (status === 503) return Response.json({ code: selection.email, message: 'test-topics' }, { status });
    return new Response(null, { status });
  },
  modules: [
    { type: 'ESModule', path: 'mock.mjs', contents: `
      import { onRequestPost, onRequestOptions } from './functions/api/subscribe.js';
      import { onRequest as confirm } from './functions/api/confirm.js';
      export default { fetch(request, env) {
        if (new URL(request.url).search === '?remap') {
          env = { ...env, BREVO_TOPIC_LIST_IDS: JSON.stringify({ ...JSON.parse(env.BREVO_TOPIC_LIST_IDS), pulsevinyl: 99 }) };
        }
        if (new URL(request.url).pathname === '/api/confirm') return confirm({ request, env });
        return request.method === 'OPTIONS' ? onRequestOptions() : onRequestPost({ request, env });
      } };` },
    ...['functions/api/subscribe.js', 'functions/api/confirm.js', 'server/email-updates/confirmation.mjs',
      'server/email-updates/templates.mjs', 'server/email-updates/topics.mjs', 'server/email-updates/authorization.mjs'].map(path => ({
      type: 'ESModule', path, contents: readFileSync(new URL('../' + path, import.meta.url), 'utf8')
    }))
  ]
}] };
let runtime = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(config) : config);
const submit = (bearer, target = url, body = selection) => runtime.dispatchFetch(target, {
  method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...(bearer && { Authorization: 'Bearer ' + bearer }) },
  body: JSON.stringify(body)
});
try {
  const options = await runtime.dispatchFetch(url, { method: 'OPTIONS' });
  assert.equal(options.headers.get('Allow'), 'POST, OPTIONS');
  for (const invalid of ['x'.repeat(40), digest]) assert.equal((await submit(invalid)).status, 403);
  assert.equal((await submit(token, 'https://preview.example.invalid/api/subscribe')).status, 403);
  const check = { check: 'configuration' };
  assert.equal((await submit(null, url, check)).status, 400);
  assert.equal((await submit(token, url, { ...check, email: selection.email })).status, 400);
  assert.equal(requests.length, 0);

  const accepted = await submit();
  assert.equal(accepted.status, 202);
  assert.deepEqual(await accepted.json(), { ok: true, pending: true });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, endpoint);
  assert.deepEqual(JSON.parse(requests[0].body), {
    email: selection.email, templateId: 88, includeListIds: Object.values(mapping),
    redirectionUrl: origin + '/updates/confirmed/', contactPixelTrackingConsent: false
  });

  // Comment NL: Alleen 201 is een geldige bevestiging. Stuur gegevens nooit door naar een tweede URL.
  for (status of [307, 400, 503]) {
    requests.length = 0;
    const failed = await submit();
    assert.equal(failed.status, 502);
    assert.deepEqual(await failed.json(), { error: 'Could not request confirmation. Please try again later.' });
    assert.deepEqual(requests.map(request => request.url), [endpoint]);
  }
  // Comment NL: Zelfs de beheerder ontvangt geen fouttekst of onbekende code van de provider.
  status = 400;
  const rejected = await submit(token);
  assert.equal(rejected.status, 422);
  assert.deepEqual((await rejected.json()).diagnostic,
    { status, code: 'invalid_parameter', categories: ['template', 'inactive'] });
  requests.length = 0;
  assert.deepEqual(await (await submit(token, url, check)).json(), {
    lists: { status: 200, complete: true }, template: { status: 200, active: true, link: true },
    withoutEmail: { status, code: 'invalid_parameter', categories: ['template', 'inactive'] }
  });
  assert.deepEqual(requests.filter(req => req.method === 'POST'), [{ url: endpoint, method: 'POST', body: JSON.stringify({
    includeListIds: Object.values(mapping), templateId: 88,
    redirectionUrl: origin + '/updates/confirmed/', contactPixelTrackingConsent: false
  }) }]);
  assert.equal(requests.length, 3);
  status = 503;
  assert.deepEqual((await (await submit(token)).json()).diagnostic, { status, code: 'other', categories: [] });
  console.log('PASS: Pages signup, all topics, no redirects and no retries.');
} finally {
  await runtime.dispose();
}

// MARK: - Persoonlijke aanmelding met lokale D1 en onderschepte Brevo-verzoeken
const smtp = 'https://api.brevo.com/v3/smtp/email';
const contacts = 'https://api.brevo.com/v3/contacts';
const confirm = origin + '/api/confirm';
const worker = config.workers[0];
worker.d1Databases = ['BREVO_DRAFTS'];
worker.bindings.BREVO_SENDER_EMAIL = 'support@pulseos.eu';
worker.outboundService = async request => {
  const body = await request.json();
  requests.push({ url: request.url, body });
  if (request.url === smtp && !body.to) return Response.json({ code: 'missing_parameter' }, { status: 400 });
  if (status === 307) return Response.redirect('https://example.invalid/unexpected', 307);
  if (request.url !== smtp && request.url !== contacts) return new Response(null, { status: 500 });
  return new Response(null, { status });
};
runtime = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(config) : config);
try {
  requests.length = 0;
  status = 201;
  const db = await runtime.getD1Database('BREVO_DRAFTS');
  const check = { check: 'personalized' };
  assert.equal((await submit(null, url, check)).status, 400);
  const probe = await submit(token, url, check);
  assert.equal(probe.status, 200);
  assert.equal((await probe.json()).withoutRecipient.code, 'missing_parameter');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].body.to, undefined);
  requests.length = 0;
  const invite = async (index, apps, preferences = []) => {
    const email = 'reader' + index + '@example.invalid';
    const before = requests.length;
    const response = await submit(null, url, { email, apps, preferences });
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), { ok: true, pending: true, personalized: true });
    assert.equal(requests.length, before + 1);
    const mail = requests.at(-1);
    assert.equal(mail.url, smtp);
    assert.deepEqual(mail.body.to, [{ email, contactPixelTrackingConsent: false }]);
    assert.deepEqual(Object.keys(mail.body).sort(), ['htmlContent', 'sender', 'subject', 'textContent', 'to']);
    const { htmlContent, textContent } = mail.body;
    assert.ok(!htmlContent.includes(email) && !htmlContent.includes('{{') && !textContent.includes(email));
    const key = htmlContent.match(/href="https:\/\/pulseos\.eu\/updates\/verify\/#([0-9a-f]{64})"/)[1];
    assert.ok(textContent.includes(key));
    const stored = JSON.stringify(await db.prepare('SELECT * FROM email_confirmations').all());
    assert.ok(!stored.includes(email) && !stored.includes(key) && !stored.includes('pulsevinyl'));
    return { key, email, htmlContent };
  };
  const verify = (key, action = 'review', extra = {}) => submit(null, confirm, { token: key, action, ...extra });
  const first = await invite(1, ['pulselift', 'pulsevinyl', 'pulselift']);
  assert.ok(first.htmlContent.includes('PulseLF.png') && first.htmlContent.includes('PulseVN.png'));
  assert.ok(!first.htmlContent.includes('PulseFX') && !first.htmlContent.includes('Blog posts'));
  assert.equal((await submit(null, url, { email: first.email, apps: ['pulsevinyl'] })).status, 429);
  assert.equal((await runtime.dispatchFetch(confirm)).status, 405);
  assert.equal((await verify(first.key, 'confirm', { topics: ['pulsefx'] })).status, 400);
  assert.equal((await verify('f'.repeat(64), 'confirm')).status, 410);
  assert.equal((await runtime.dispatchFetch(confirm, { method: 'POST', headers: { Origin: 'https://example.invalid',
    'Content-Type': 'application/json' }, body: JSON.stringify({ token: first.key, action: 'confirm' }) })).status, 403);
  assert.equal((await submit(null, confirm + '?remap', { token: first.key, action: 'confirm' })).status, 410);
  for (let i = 0; i < 2; i++) {
    const review = await (await verify(first.key)).json();
    assert.deepEqual(review.choices.map(row => row.name), ['PulseLift', 'PulseVinyl']);
    assert.ok(!JSON.stringify(review).includes(first.email));
  }
  assert.equal(requests.length, 1);
  status = 204;
  const received = await Promise.all([verify(first.key, 'confirm'), verify(first.key, 'confirm')]);
  assert.deepEqual(received.map(response => response.status).sort(), [200, 410]);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1], { url: contacts, body: { email: first.email, listIds: [7, 2], updateEnabled: true } });
  assert.equal((await verify(first.key)).status, 410);
  const log = await db.prepare('SELECT * FROM email_confirmations_log').first();
  assert.ok(!JSON.stringify(log).includes(first.email));
  assert.deepEqual(JSON.parse(log.topics), ['pulselift', 'pulsevinyl']);
  status = 201;
  const solo = await invite(2, ['pulsevinyl']);
  assert.ok(!solo.htmlContent.includes('PulseLift'));
  await db.prepare('UPDATE email_confirmations SET created = 0').run();
  assert.equal((await verify(solo.key, 'confirm')).status, 410);
  const all = await invite(3, selection.apps, selection.preferences);
  assert.equal((await (await verify(all.key)).json()).choices.length, 10);
  assert.equal((await verify(all.key, 'confirm')).status, 200);
  assert.deepEqual(requests.at(-1).body.listIds, Object.values(mapping));
  const blog = await invite(4, [], ['blog']);
  assert.ok(!blog.htmlContent.includes('PulseLift') && blog.htmlContent.includes('updates-blog.png'));
  status = 503;
  assert.equal((await verify(blog.key, 'confirm')).status, 503);
  assert.equal((await verify(blog.key, 'confirm')).status, 410);
  status = 307;
  const count = requests.length;
  assert.equal((await submit()).status, 502);
  assert.equal(requests.length, count + 1);
  assert.equal(requests.at(-1).url, smtp);
  console.log('PASS: personal messages, single, mixed and all topics, encrypted D1, expiry, consent, no replay, no redirect.');
} finally {
  await runtime.dispose();
}
