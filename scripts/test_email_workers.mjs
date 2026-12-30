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
      export default { fetch(request, env) {
        return request.method === 'OPTIONS' ? onRequestOptions() : onRequestPost({ request, env });
      } };` },
    ...['functions/api/subscribe.js', 'server/email-updates/topics.mjs', 'server/email-updates/authorization.mjs'].map(path => ({
      type: 'ESModule', path, contents: readFileSync(new URL('../' + path, import.meta.url), 'utf8')
    }))
  ]
}] };
const runtime = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(config) : config);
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
