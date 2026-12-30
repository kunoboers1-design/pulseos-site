// MARK: - Lokale integratietest
// Comment NL: Alle HTTP-verzoeken blijven binnen deze test. Er worden geen adressen of accounts opgezocht.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { onRequestPost as subscribe } from '../functions/api/subscribe.js';
import { onRequestPost as draft } from '../functions/api/email-draft.js';
import { fingerprint, prepareCampaign, sourcePath } from '../server/email-updates/campaign.mjs';
import { apps } from '../server/email-updates/topics.mjs';
import { confirmationPreview, launchEmail, releaseEmail } from '../server/email-updates/templates.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const token = 'x'.repeat(40);
const env = {
  BREVO_API_KEY: 'test-legacy', BREVO_LEGACY_DOI_TEMPLATE_ID: '87', BREVO_LIST_ID: '2',
  BREVO_TOPICS_API_KEY: 'test-topics', BREVO_DOI_TEMPLATE_ID: '88',
  BREVO_TOPIC_LIST_IDS: JSON.stringify({ ...Object.fromEntries(Object.keys(apps).map((slug, i) => [slug, i + 1])), releases: 9, blog: 10 }),
  BREVO_DRAFT_TOKEN_SHA256: createHash('sha256').update(token).digest('hex'),
  BREVO_UPDATE_FORM_ID: 'z'.repeat(24), BREVO_SENDER_EMAIL: 'support@pulseos.eu'
};
const request = (path, body, token = '') => new Request('https://pulseos.eu/api/' + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
  body: JSON.stringify(body)
});
const email = 'reader@example.invalid';
const signup = (body, config) => subscribe({ request: request('subscribe', { email, ...body }), env: { ...env, ...config } });
const pending = [];
const drafts = [];
const api = 'https://api.brevo.com/v3/';
let offline = false;
let live = '1.4.0';
let remote = [];
let timeout = false;
const unexpected = [];
globalThis.fetch = async (url, init) => {
  assert.equal(init.redirect, 'manual');
  if (offline) throw new Error('Fake failure ' + env.BREVO_TOPICS_API_KEY);
  if (url.startsWith('https://itunes.apple.com/lookup?') && !init.headers) {
    return Response.json({ results: [{ trackId: Number(new URL(url).searchParams.get('id')), version: live }] });
  }
  if (init.headers['api-key'] === env.BREVO_API_KEY && url === api + 'contacts/doubleOptinConfirmation') {
    const body = JSON.parse(init.body);
    assert.equal(body.templateId, 87);
    assert.deepEqual(body.includeListIds, [2]);
    pending.push(body);
    return new Response(null, { status: 201 });
  }
  if (init.headers['api-key'] === env.BREVO_TOPICS_API_KEY && url.startsWith(api)) {
    if (url === api + 'contacts/doubleOptinConfirmation' && init.method === 'POST') {
      pending.push(JSON.parse(init.body));
      return new Response(null, { status: 201 });
    }
    if (url.startsWith(api + 'emailCampaigns?') && !init.method) {
      const offset = Number(new URL(url).searchParams.get('offset'));
      return Response.json({ count: remote.length, campaigns: remote.slice(offset, offset + 100) });
    }
    if (url === api + 'emailCampaigns' && init.method === 'POST') {
      drafts.push(JSON.parse(init.body));
      if (timeout) throw new Error('Lost response');
      return Response.json({ id: drafts.length + 1000 }, { status: 201 });
    }
  }
  unexpected.push(url);
  throw new Error('Unexpected request');
};

// MARK: - Geen impliciete toestemming en geen verlies van bestaande lijsten
for (const body of [{ apps: [] }, { apps: null }, { apps: ['unknown'] }, { apps: [null] }, { apps: [], preferences: ['updates'] },
  { apps: ['pulsefx'], email: 'invalid' }, { apps: ['pulsefx'], preferences: ['all'] }, {}, { preferences: null }]) {
  assert.equal((await signup(body)).status, 400);
}
const selection = { apps: ['pulsevinyl', 'pulsefx', 'pulsevinyl'], preferences: ['updates', 'blog', 'releases'] };
for (const invalid of [{ BREVO_TOPICS_API_KEY: '' }, { BREVO_TOPICS_API_KEY: env.BREVO_API_KEY }, { BREVO_DOI_TEMPLATE_ID: '0' }, { BREVO_TOPIC_LIST_IDS: '' },
  ...['{', '[]', '{"pulsevinyl":1,"pulsefx":2,"releases":3}', '{"pulsevinyl":1,"pulsefx":2,"releases":3,"blog":2}',
    '{"pulsevinyl":1,"pulsefx":2,"releases":3,"blog":true}', '{"pulsevinyl":1,"pulsefx":2,"releases":3,"blog":"1"}']
    .map(BREVO_TOPIC_LIST_IDS => ({ BREVO_TOPIC_LIST_IDS }))]) {
  assert.equal((await signup(selection, invalid)).status, 503);
}
assert.equal((await signup({ preferences: ['updates'] }, { BREVO_LEGACY_DOI_TEMPLATE_ID: undefined })).status, 503);
assert.equal((await signup({ preferences: ['updates','blog'] })).status, 400);
assert.equal(pending.length, 0);
const accepted = await signup(selection);
assert.equal(accepted.status, 202);
assert.deepEqual(await accepted.json(), { ok: true, pending: true });
assert.deepEqual(pending[0], { email, includeListIds: [2, 1, 10, 9], templateId: 88,
  redirectionUrl: 'https://pulseos.eu/updates/confirmed/', contactPixelTrackingConsent: false });
for (const [body, ids] of [[{ apps: [], preferences: ['blog'] }, [10]], [{ apps: [], preferences: ['releases'] }, [9]],
  [{ apps: ['pulsevinyl'] }, [2]], [{ preferences: ['updates'] }, [2]]]) {
  assert.equal((await signup(body)).status, 202);
  assert.deepEqual(pending.at(-1).includeListIds, ids);
  assert.equal(pending.at(-1).templateId, body.apps ? 88 : 87);
}
offline = true;
const failed = await signup(selection);
assert.equal(failed.status, 502);
assert.ok(!(await failed.text()).includes(env.BREVO_TOPICS_API_KEY));
offline = false;
assert.ok(read('email-updates/confirm.html').includes('href="{{ params.DOIurl }}"'));
assert.ok(read('dist/updates/confirmed/index.html').includes('Subscription confirmed'));

// MARK: - Logo's van de gekozen onderwerpen
const confirmation = read('email-updates/confirm.html');
const liftIcon = 'https://pulseos.eu/images/PulseLF.png';
const single = confirmationPreview(confirmation, ['pulselift']);
assert.ok(single.includes(liftIcon) && single.includes('{{ params.DOIurl }}'));
assert.ok(!single.includes('PulseVinyl') && !confirmation.includes(liftIcon));
assert.ok(!confirmationPreview(confirmation, ['pulsevinyl', 'blog']).includes(liftIcon));
const combined = confirmationPreview(confirmation, ['pulselift', 'pulsevinyl', 'pulselift', 'blog']);
assert.equal(combined.split(liftIcon).length, 2);
assert.ok(combined.includes('PulseVinyl') && combined.includes('Blog posts &#38; tips'));
assert.throws(() => confirmationPreview(confirmation, ['unknown']));
const all = confirmationPreview(confirmation, [...Object.keys(apps), 'blog', 'releases']);
const paths = [...all.matchAll(/src="https:\/\/pulseos\.eu\/(images\/Pulse\w+\.png)"/g)].map(m => m[1]);
assert.equal(new Set(paths).size, Object.keys(apps).length);
for (const path of paths) assert.ok(existsSync(new URL('../dist/' + path, import.meta.url)), path);
const sample = { app: 'pulselift', version: '0.1', appStoreUrl: 'https://apps.apple.com/nl/app/example/id123', intro: 'Example' };
assert.ok(launchEmail(sample).html.includes(liftIcon));
assert.ok(releaseEmail({ ...sample, changes: ['Example'] }).html.includes(liftIcon));
assert.ok(!launchEmail({ ...sample, app: 'pulsevinyl' }).html.includes(liftIcon));

// MARK: - Echte SQL-reservering in het geheugen, met een kleine D1-adapter
const db = new DatabaseSync(':memory:');
db.exec(read('server/email-updates/drafts.sql'));
env.BREVO_DRAFTS = { prepare: sql => ({ bind: (...params) => ({
  run: () => ({ meta: db.prepare(sql).run(...params) })
}) }) };
const article = 'which-pressing-do-you-own';
const previewPage = read('.preview/blog/' + article + '/index.html');
const approvedPage = previewPage.replace(/<span class="draft">.*?<\/span>/, '').replace(/<meta name="robots"[^>]+>/, '');
let articlePage = approvedPage;
const source = path => path.startsWith('/blog/') ? articlePage : read('dist' + path + 'index.html');
env.ASSETS = { fetch: url => new Response(source(new URL(url).pathname)) };
async function payload(kind, slug, version) {
  const input = { kind, slug, version, verifiedLive: true };
  const mail = prepareCampaign(input, source(sourcePath(input)));
  return { ...input, fingerprint: await fingerprint(mail) };
}
const create = (input, config = {}, bearer = token) => draft({
  request: request('email-draft', input, bearer), env: { ...env, ...config }
});
const vinyl = await payload('release', 'pulsevinyl', '1.4.0');
const launch = await payload('launch', 'pulserecipes', '1.1.0');
const blog = await payload('blog', article);
assert.equal((await create(vinyl, {}, 'incorrect')).status, 404);
assert.equal((await create(vinyl, {}, env.BREVO_DRAFT_TOKEN_SHA256)).status, 404);
assert.equal((await create(vinyl, { BREVO_DRAFT_TOKEN_SHA256: undefined })).status, 404);
assert.equal((await create(vinyl, { BREVO_TOPICS_API_KEY: env.BREVO_API_KEY })).status, 503);
for (const key of ['BREVO_TOPICS_API_KEY', 'BREVO_TOPIC_LIST_IDS', 'BREVO_DRAFTS', 'BREVO_UPDATE_FORM_ID', 'BREVO_SENDER_EMAIL']) {
  assert.equal((await create(vinyl, { [key]: undefined })).status, 503);
}
for (const extra of [{ scheduledAt: 'tomorrow' }, { recipients: [1] }, { verifiedLive: false }, { slug: '../' }]) {
  assert.equal((await create({ ...vinyl, ...extra })).status, 400);
}
assert.equal((await create({ ...vinyl, version: '1.3.0' })).status, 422);
assert.equal((await create({ ...vinyl, fingerprint: '0'.repeat(64) })).status, 422);
articlePage = previewPage;
assert.equal((await create(blog)).status, 422);
articlePage = approvedPage;
live = '1.3.0';
assert.equal((await create(vinyl)).status, 422);
live = '1.4.0';
remote = [...Array(100).fill({ name: 'another campaign' }), { tag: 'pulseos-release-pulsevinyl-1-4', status: 'sent' }];
assert.equal((await create(vinyl)).status, 409);
remote = [];
assert.equal(drafts.length, 0);
const pair = await Promise.all([create(vinyl), create(vinyl)]);
assert.deepEqual(pair.map(response => response.status).sort(), [201, 409]);
assert.equal((await create(vinyl)).status, 409);
assert.ok(drafts[0].htmlContent.includes('Preview your Discogs collection'));
assert.ok(drafts[0].htmlContent.includes('pulsevinyl/#changelog'));
assert.ok(drafts[0].htmlContent.includes('id6772808092'));
live = '1.1.0';
assert.equal((await create(launch)).status, 201);
assert.equal((await create(blog)).status, 201);
assert.deepEqual(drafts.map(campaign => campaign.recipients), [{ listIds: [2] }, { listIds: [9] }, { listIds: [10] }]);
for (const campaign of drafts) {
  assert.deepEqual(Object.keys(campaign).sort(), ['htmlContent', 'name', 'recipients', 'sender', 'subject', 'tag', 'updateFormId']);
  assert.equal(campaign.updateFormId, env.BREVO_UPDATE_FORM_ID);
  assert.deepEqual(campaign.sender, { email: 'support@pulseos.eu', name: 'PulseOS' });
  assert.match(campaign.htmlContent, /href="{{ update_profile }}"/);
  assert.match(campaign.htmlContent, /href="{{ unsubscribe }}"/);
  assert.ok(!campaign.htmlContent.includes(env.BREVO_API_KEY));
}
// Comment NL: Simuleer de persoonlijke Brevo-links en een bestaande inschrijving op een andere lijst.
const memberships = new Set([5]);
pending[0].includeListIds.forEach(id => memberships.add(id));
const resolved = drafts[0].htmlContent.replace('{{ update_profile }}', '/profile/reader').replace('{{ unsubscribe }}', '/optout/reader');
const actions = { '/profile/reader': () => memberships.delete(10), '/optout/reader': () => memberships.clear() };
for (const [label, expected] of [['Manage preferences', [5, 2, 1, 9]], ['Unsubscribe', []]]) {
  const path = [...resolved.matchAll(/<a href="([^"]+)"[^>]*>([^<]*)<\/a>/g)].find(match => match[2] === label)[1];
  actions[path]();
  assert.deepEqual([...memberships], expected);
}

timeout = true;
const recipes = await payload('release', 'pulserecipes', '1.1.0');
assert.equal((await create(recipes)).status, 502);
assert.equal((await create(recipes)).status, 409);
assert.equal(drafts.length, 4);
assert.equal(db.prepare('SELECT count(*) AS n FROM email_drafts WHERE brevo_id IS NULL').get().n, 1);
assert.deepEqual(unexpected, []);
db.close();
console.log('PASS: offline DOI, topics, configuration, simulated preferences, live checks, draft-only recipients, pagination, concurrent duplicates and timeout.');
