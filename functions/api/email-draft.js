// MARK: - Beveiligde concepten
// Comment NL: De aanroeper kiest geen ontvangers, HTML, afzender of verzendtijd.
// Alleen de productiehost mag van een gecontroleerde pagina een Brevo-concept maken.
import { fingerprint, prepareCampaign, sourcePath } from '../../server/email-updates/campaign.mjs';
import { isId, listIdsFor } from '../../server/email-updates/topics.mjs';
import { site } from '../../server/email-updates/templates.mjs';

const endpoint = 'https://api.brevo.com/v3/emailCampaigns';
const reply = (status, result) => Response.json(result, { status, headers: { 'Cache-Control': 'no-store' } });
const duplicate = () => reply(409, { error: 'already_reserved_or_created' });
const unavailable = () => reply(503, { error: 'configuration_unavailable' });

// Comment NL: De geheime toegangscode blijft lokaal. Cloudflare vergelijkt alleen de controlewaarde.
async function authorized(request, expected) {
  if (!/^[a-f0-9]{64}$/.test(expected || '') || new URL(request.url).origin !== site) return false;
  const header = request.headers.get('Authorization') || '';
  if (!/^Bearer [a-zA-Z0-9_-]{32,128}$/.test(header)) return false;
  const bytes = new TextEncoder().encode(header.slice(7));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  let difference = 0;
  for (let i = 0; i < hash.length; i++) difference |= hash[i] ^ parseInt(expected.slice(i * 2, i * 2 + 2), 16);
  return difference === 0;
}

// MARK: - Livecontrole en bestaande campagnes
// Comment NL: Pages ondersteunt 'manual' op onze compatibiliteitsdatum. De statuscontroles wijzen omleidingen af.
async function isLive(trackId, version) {
  const response = await fetch(`https://itunes.apple.com/lookup?id=${trackId}&country=nl`,
    { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (!response.ok) return false;
  const { results } = await response.json();
  return results?.length === 1 && String(results[0].trackId) === trackId && results[0].version === version;
}

async function exists(headers, tag, name) {
  for (let offset = 0; ; offset += 100) {
    const response = await fetch(`${endpoint}?limit=100&offset=${offset}&excludeHtmlContent=true`,
      { headers, redirect: 'manual', signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('Campaign lookup failed');
    const { campaigns = [], count } = await response.json();
    if (!Number.isSafeInteger(count) || count < 0 || !Array.isArray(campaigns)) throw new Error('Invalid list');
    if (campaigns.some(campaign => campaign.tag === tag || campaign.name === name)) return true;
    if (offset + campaigns.length >= count) return false;
    if (campaigns.length !== 100) throw new Error('Incomplete list');
  }
}

export async function onRequestPost({ request, env }) {
  if (!await authorized(request, env.BREVO_DRAFT_TOKEN_SHA256)) return reply(404, { error: 'not_found' });
  const sender = isId(env.BREVO_SENDER_ID) ? { id: Number(env.BREVO_SENDER_ID) }
    : env.BREVO_SENDER_EMAIL === 'support@pulseos.eu' ? { email: env.BREVO_SENDER_EMAIL, name: 'PulseOS' } : null;
  if (!env.BREVO_TOPICS_API_KEY || !sender || !/^[a-zA-Z0-9]{24}$/.test(env.BREVO_UPDATE_FORM_ID || '') ||
      !env.BREVO_DRAFTS?.prepare || !env.ASSETS?.fetch) return unavailable();

  let input, path;
  try {
    input = await request.json();
    const allowed = ['kind', 'slug', 'version', 'verifiedLive', 'fingerprint'];
    if (input.verifiedLive !== true || Object.keys(input).some(key => !allowed.includes(key)) ||
        !/^[0-9a-f]{64}$/.test(input.fingerprint)) throw new Error('Invalid input');
    path = sourcePath(input);
  } catch {
    return reply(400, { error: 'invalid_draft_request' });
  }

  let mail;
  try {
    const asset = await env.ASSETS.fetch(site + path);
    if (!asset.ok) throw new Error('Missing content');
    mail = prepareCampaign(input, await asset.text());
    if (await fingerprint(mail) !== input.fingerprint) throw new Error('Changed content');
  } catch {
    return reply(422, { error: 'check_live_content_and_preview' });
  }
  let listIds;
  try { listIds = listIdsFor(env, [mail.topic]); } catch { return unavailable(); }
  const headers = { 'api-key': env.BREVO_TOPICS_API_KEY, 'Content-Type': 'application/json' };
  const tag = 'pulseos-' + mail.key;
  const name = 'PulseOS | ' + mail.key;
  const db = env.BREVO_DRAFTS;
  try {
    if (mail.trackId && !await isLive(mail.trackId, input.version)) return reply(422, { error: 'version_not_live' });
    if (await exists(headers, tag, name)) return duplicate();
    const result = await db.prepare('INSERT OR IGNORE INTO email_drafts (campaign_key) VALUES (?)').bind(mail.key).run();
    if (result.meta.changes === 0) return duplicate();
    if (result.meta.changes !== 1) return unavailable();
  } catch {
    return reply(503, { error: 'verification_unavailable' });
  }

  // MARK: - Uitsluitend een concept aanmaken
  // Comment NL: Na een time-out blijft de reservering staan tot handmatige controle in Brevo.
  try {
    const created = await fetch(endpoint, {
      method: 'POST', headers, redirect: 'manual', signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        name, tag, sender, subject: mail.subject,
        htmlContent: mail.html, recipients: { listIds }, updateFormId: env.BREVO_UPDATE_FORM_ID
      })
    });
    if (created.status !== 201) throw new Error('Draft not confirmed');
    const { id } = await created.json();
    if (!isId(id)) throw new Error('Missing draft ID');
    await db.prepare('UPDATE email_drafts SET brevo_id = ? WHERE campaign_key = ?').bind(id, mail.key).run();
    return reply(201, { draftId: id, topic: mail.topic });
  } catch {
    return reply(502, { error: 'reserved_check_brevo_before_retry' });
  }
}
