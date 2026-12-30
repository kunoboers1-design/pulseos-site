// MARK: - Nieuwsbriefaanmelding
// Comment NL: Persoonlijke uitnodiging, zonder direct een abonnement toe te voegen. We verwijderen geen lijsten en heffen geen blokkades op.
import { initializeConfirmations, messageFor, postBrevo, requestConfirmation } from '../../server/email-updates/confirmation.mjs';
import { authorized } from '../../server/email-updates/authorization.mjs';
import { apps, isId, listIdsFor } from '../../server/email-updates/topics.mjs';

const origin = 'https://pulseos.eu';
const brevo = 'https://api.brevo.com/v3';
const confirmation = brevo + '/contacts/doubleOptinConfirmation';
const confirmationOptions = (includeListIds, templateId) => ({
  includeListIds, templateId: Number(templateId),
  redirectionUrl: origin + '/updates/confirmed/', contactPixelTrackingConsent: false
});
const preferences = new Set(['updates', 'releases', 'blog']);
const reply = (status, body) => Response.json(body, { status, headers: {
  'Access-Control-Allow-Origin': origin, 'Cache-Control': 'no-store'
} });
const unavailable = () => reply(503, { error: 'Subscriptions are temporarily unavailable' });

// MARK: - Afgeschermde foutcontrole
// Comment NL: Alleen vaste codes en categorieën teruggeven. Een fout van de provider kan persoonsgegevens bevatten.
const codes = new Set([
  'invalid_parameter', 'missing_parameter', 'out_of_range', 'unauthorized', 'document_not_found',
  'method_not_allowed', 'not_enough_credits', 'duplicate_parameter', 'duplicate_request',
  'account_under_validation', 'permission_denied', 'forbidden', 'not_acceptable', 'too_many_requests'
]);
const categories = {
  template: /template/i, sender: /sender|domain/i, link: /url|link|redirect/i, tag: /\btag\b/i,
  list: /list/i, email: /email|e-mail/i, contact: /contact/i, duplicate: /already|exist|duplicate/i,
  permission: /scope|permission|authori[sz]|access|api[ -]?key/i, inactive: /not active|inactive|not activated|disabled/i,
  account: /account|validat|suspend/i, blocked: /block|blacklist/i, rate: /limit|too many|quota/i,
  tracking: /consent|tracking/i, transactional: /transactional|smtp/i, optin: /opt[ -]?in|doi/i
};
async function diagnostic(response) {
  const body = response ? await response.json().catch(() => null) : null;
  const message = typeof body?.message === 'string' ? body.message : '';
  return {
    status: response?.status ?? 0,
    code: response ? (codes.has(body?.code) ? body.code : 'other') : 'network',
    categories: Object.keys(categories).filter(key => categories[key].test(message))
  };
}
async function failure(diagnose, response) {
  const result = { error: 'Could not request confirmation. Please try again later.' };
  if (diagnose) result.diagnostic = await diagnostic(response);
  return reply(diagnose ? 422 : 502, result);
}

// MARK: - Configuratiecontrole zonder ontvanger
// Comment NL: Controleer uitsluitend vaste eindpunten van het onderwerpenaccount. Stuur geen invoervelden mee.
async function checkConfiguration(env) {
  const templateId = Number(env.BREVO_DOI_TEMPLATE_ID);
  if (!isId(env.BREVO_DOI_TEMPLATE_ID)) return unavailable();
  let ids;
  try { ids = listIdsFor(env, [...Object.keys(apps), 'releases', 'blog']); } catch { return unavailable(); }
  const options = { headers: { 'api-key': env.BREVO_TOPICS_API_KEY, 'Content-Type': 'application/json' }, redirect: 'manual' };
  const check = async (target, summarize, optionsForPost) => {
    try {
      const response = await fetch(target, {
        ...options, signal: AbortSignal.timeout(8000),
        ...(optionsForPost && { method: 'POST', body: JSON.stringify(optionsForPost) })
      });
      if (!response.ok) return diagnostic(response);
      return { status: response.status, ...summarize(await response.json().catch(() => null)) };
    } catch { return diagnostic(); }
  };
  // Comment NL: Laat het verplichte adres weg. Zo testen we de echte lijsten en instellingen zonder ontvanger.
  const [lists, template, withoutEmail] = await Promise.all([
    check(brevo + '/contacts/lists?limit=50', data => ({ complete: ids.every(id => data?.lists?.some(item => item.id === id)) })),
    check(brevo + '/smtp/templates/' + templateId, data => ({
      active: data?.isActive === true, link: /{{\s*params\.DOIurl\s*}}/.test(data?.htmlContent || '')
    })),
    check(confirmation, () => ({}), confirmationOptions(ids, templateId))
  ]);
  return reply(200, { lists, template, withoutEmail });
}

// MARK: - Afgeschermde controle zonder ontvanger of geldige link
async function checkPersonalized(env) {
  try {
    const topics = [...Object.keys(apps), 'releases', 'blog'];
    listIdsFor(env, topics);
    const mail = messageFor(env, topics, '0'.repeat(64));
    await initializeConfirmations(env.BREVO_DRAFTS);
    const response = await postBrevo(env, 'smtp/email', mail);
    return reply(200, { storage: true, withoutRecipient: await diagnostic(response) });
  } catch { return unavailable(); }
}

// MARK: - Aanvraag bevestigingsmail
export async function onRequestPost({ request, env }) {
  if (request.headers.has('Origin') && ![origin, new URL(request.url).origin].includes(request.headers.get('Origin'))) {
    return reply(403, { error: 'Invalid origin' });
  }
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) {
    return reply(415, { error: 'Expected JSON' });
  }
  const diagnose = request.headers.has('Authorization');
  if (diagnose && !await authorized(request, env.BREVO_DRAFT_TOKEN_SHA256, origin)) {
    return reply(403, { error: 'Forbidden' });
  }
  let body;
  try { body = await request.json(); } catch { return reply(400, { error: 'Invalid request' }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(400, { error: 'Invalid request' });
  if (diagnose && body.check === 'configuration' && Object.keys(body).length === 1) return checkConfiguration(env);
  if (diagnose && body.check === 'personalized' && Object.keys(body).length === 1) return checkPersonalized(env);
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
  if (!apiKey || (legacy && !isId(env.BREVO_LIST_ID))) return unavailable();
  let includeListIds;
  try { includeListIds = legacy ? [Number(env.BREVO_LIST_ID)] : listIdsFor(env, topics); } catch { return unavailable(); }
  try {
    if (!legacy && env.BREVO_DRAFTS?.prepare) {
      if (new URL(request.url).origin !== origin || env.BREVO_SENDER_EMAIL !== 'support@pulseos.eu') return unavailable();
      const response = await requestConfirmation(env, email, [...new Set(topics)], includeListIds,
        request.headers.get('CF-Connecting-IP') || 'unknown');
      if (!response) return reply(429, { error: 'Please wait before requesting another email.' });
      if (response.status !== 201) return failure(diagnose, response);
      return reply(202, { ok: true, pending: true, personalized: true });
    }
    // Comment NL: Oud formulier en installaties zonder D1 behouden de bestaande dubbele bevestiging.
    if (!isId(templateId)) return unavailable();
    // Comment NL: Pages accepteert 'manual' op onze compatibiliteitsdatum. Volg geen omleiding met de sleutel of het adres.
    const response = await fetch(confirmation, {
      method: 'POST', redirect: 'manual',
      headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
      body: JSON.stringify({ email, ...confirmationOptions(includeListIds, templateId) }),
      signal: AbortSignal.timeout(10000)
    });
    if (response.status === 201) return reply(202, { ok: true, pending: true });
    return failure(diagnose, response);
  } catch {
    return failure(diagnose);
  }
}

export async function onRequestOptions() {
  return new Response(null, { headers: {
    'Allow': 'POST, OPTIONS',
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  } });
}
