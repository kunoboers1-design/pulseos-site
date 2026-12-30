// MARK: - Aanmelden onder de Pages-runtime
// Comment NL: Onderschep alle uitgaande verzoeken in de runtime, ook eventuele omleidingen.
import assert from 'node:assert/strict';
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
let status = 201;
const config = { cf: false, workers: [{
  compatibilityDate: '2026-03-11',
  bindings: {
    BREVO_DOI_TEMPLATE_ID: '88', BREVO_TOPICS_API_KEY: 'test-topics', BREVO_TOPIC_LIST_IDS: JSON.stringify(mapping)
  },
  async outboundService(request) {
    requests.push({ url: request.url, method: request.method, body: await request.text() });
    if (request.url !== endpoint) return new Response(null, { status: 500 });
    if (status === 307) return Response.redirect('https://example.invalid/unexpected', 307);
    return new Response(null, { status });
  },
  modules: [
    { type: 'ESModule', path: 'mock.mjs', contents: `
      import { onRequestPost, onRequestOptions } from './functions/api/subscribe.js';
      export default { fetch(request, env) {
        return request.method === 'OPTIONS' ? onRequestOptions() : onRequestPost({ request, env });
      } };` },
    ...['functions/api/subscribe.js', 'server/email-updates/topics.mjs'].map(path => ({
      type: 'ESModule', path, contents: readFileSync(new URL('../' + path, import.meta.url), 'utf8')
    }))
  ]
}] };
const runtime = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(config) : config);
const submit = () => runtime.dispatchFetch(url, {
  method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(selection)
});
try {
  const options = await runtime.dispatchFetch(url, { method: 'OPTIONS' });
  assert.equal(options.headers.get('Allow'), 'POST, OPTIONS');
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
    assert.deepEqual(requests.map(request => request.url), [endpoint]);
  }
  console.log('PASS: Pages signup, all topics, no redirects and no retries.');
} finally {
  await runtime.dispose();
}
