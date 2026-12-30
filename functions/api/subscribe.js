// MARK: - Nieuwsbriefaanmelding
// Comment NL: Alleen Brevo kan een inschrijving bevestigen. We verwijderen geen lijsten en heffen geen blokkades op.
import { apps, isId, listIdsFor } from '../../server/email-updates/topics.mjs';

const origin = 'https://pulseos.eu';
const preferences = new Set(['updates', 'releases', 'blog']);
const reply = (status, body) => Response.json(body, { status, headers: {
  'Access-Control-Allow-Origin': origin, 'Cache-Control': 'no-store'
} });
const unavailable = () => reply(503, { error: 'Subscriptions are temporarily unavailable' });

export async function onRequestPost({ request, env }) {
  if (request.headers.has('Origin') && ![origin, new URL(request.url).origin].includes(request.headers.get('Origin'))) {
    return reply(403, { error: 'Invalid origin' });
  }
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) {
    return reply(415, { error: 'Expected JSON' });
  }
  let body;
  try { body = await request.json(); } catch { return reply(400, { error: 'Invalid request' }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(400, { error: 'Invalid request' });
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: 'Invalid email' });
  const choices = body.preferences === undefined ? [] : body.preferences;
  if (!Array.isArray(choices) || choices.length > preferences.size || choices.some(value => !preferences.has(value))) {
    return reply(400, { error: 'Invalid preferences' });
  }

  const topics = choices.filter(value => value !== 'updates');
  if (Object.hasOwn(body, 'apps')) {
    if (!Array.isArray(body.apps) || body.apps.length > Object.keys(apps).length ||
        body.apps.some(app => typeof app !== 'string' || !Object.hasOwn(apps, app))) {
      return reply(400, { error: 'Invalid apps' });
    }
    topics.unshift(...body.apps);
  } else if (choices.includes('updates')) {
    // Comment NL: Uitsluitend het oude formulier zonder apps-veld kon algemene updates kiezen.
    topics.push('legacy');
  }
  if (!topics.length) return reply(400, { error: 'Choose at least one topic' });
  // Comment NL: Een bevestigingslink hoort bij precies één Brevo-account. Meng nooit een oud
  // lijstnummer of sjabloon met de nieuwe onderwerpen, ook niet als de nummers gelijk zijn.
  const legacy = topics.includes('legacy');
  if (legacy && topics.length !== 1) return reply(400, { error: 'Please reload the signup form' });
  const apiKey = legacy ? env.BREVO_API_KEY : env.BREVO_TOPICS_API_KEY;
  const templateId = legacy ? env.BREVO_LEGACY_DOI_TEMPLATE_ID : env.BREVO_DOI_TEMPLATE_ID;
  if (!apiKey || !isId(templateId) || (legacy && !isId(env.BREVO_LIST_ID))) return unavailable();
  let includeListIds;
  try { includeListIds = legacy ? [Number(env.BREVO_LIST_ID)] : listIdsFor(env, topics); } catch { return unavailable(); }
  try {
    // Comment NL: Pages accepteert 'manual' op onze compatibiliteitsdatum. Volg geen omleiding met de sleutel of het adres.
    const response = await fetch('https://api.brevo.com/v3/contacts/doubleOptinConfirmation', {
      method: 'POST', redirect: 'manual',
      headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
      body: JSON.stringify({
        email, includeListIds, templateId: Number(templateId),
        redirectionUrl: origin + '/updates/confirmed/', contactPixelTrackingConsent: false
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (response.status === 201) return reply(202, { ok: true, pending: true });
  } catch {
    // Comment NL: Geen providerantwoord, adres of foutdetails terugsturen of loggen.
  }
  return reply(502, { error: 'Could not request confirmation. Please try again later.' });
}

export async function onRequestOptions() {
  return new Response(null, { headers: {
    'Allow': 'POST, OPTIONS',
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  } });
}
