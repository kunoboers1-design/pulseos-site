// MARK: - Toestemming voor de aangevraagde onderwerpen
// Comment NL: Openen van de URL schrijft nooit een contact in. Alleen een bewuste POST vanaf PulseOS kan bevestigen.
import { verifyConfirmation } from '../../server/email-updates/confirmation.mjs';
import { site } from '../../server/email-updates/templates.mjs';

const reply = (status, data) => Response.json(data, { status, headers: {
  'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex'
} });

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return reply(405, { error: 'method' });
  if (new URL(request.url).origin !== site || request.headers.get('Origin') !== site) return reply(403, { error: 'origin' });
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) return reply(415, { error: 'type' });
  const body = await request.json().catch(() => null);
  if (!['review', 'confirm'].includes(body?.action) || typeof body.token !== 'string'
      || !/^[0-9a-f]{64}$/.test(body.token) || Object.keys(body).length !== 2) return reply(400, { error: 'invalid' });
  try {
    const result = await verifyConfirmation(env, body.token, body.action);
    return result ? reply(200, result) : reply(410, { error: 'expired' });
  } catch {
    return reply(503, { error: 'unavailable' });
  }
}
