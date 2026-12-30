// MARK: - Persoonlijke dubbele bevestiging
// Comment NL: De willekeurige sleutel blijft in het fragment van de e-maillink.
// D1 krijgt alleen een zoekwaarde en de met die sleutel versleutelde aanvraag.
import { confirmationEmail, topicRows } from './templates.mjs';
import { listIdsFor } from './topics.mjs';

const encode = value => new TextEncoder().encode(value);
const hex = data => Array.from(new Uint8Array(data), byte => byte.toString(16).padStart(2, '0')).join('');
const bytes = value => Uint8Array.from(value.match(/../g), part => parseInt(part, 16));
const lookup = async key => hex(await crypto.subtle.digest('SHA-256', key));
const aes = key => crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);
const day = 86400;
const now = () => Math.floor(Date.now() / 1000);

async function pseudonym(secret, purpose, value) {
  const key = await crypto.subtle.importKey('raw', encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encode('pulseos-signup-v1:' + purpose + ':' + value)));
}

// MARK: - Gescheiden van de tabel met conceptcampagnes
export async function initializeConfirmations(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS email_confirmations (
    id TEXT PRIMARY KEY, payload TEXT, recipient TEXT NOT NULL, network TEXT NOT NULL, created INTEGER NOT NULL
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS email_confirmations_log (
    id TEXT PRIMARY KEY, recipient TEXT NOT NULL, topics TEXT NOT NULL, confirmed INTEGER NOT NULL
  )`).run();
}

async function clean(db) {
  await db.batch([
    db.prepare('DELETE FROM email_confirmations WHERE created <= ?').bind(now() - day),
    db.prepare('DELETE FROM email_confirmations_log WHERE confirmed <= ?').bind(now() - 730 * day)
  ]);
}

// MARK: - Vast adres en beperkte inhoud per Brevo-verzoek
export function postBrevo(env, resource, body) {
  return fetch('https://api.brevo.com/v3/' + resource, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', 'api-key': env.BREVO_TOPICS_API_KEY },
    body: JSON.stringify(body)
  });
}

export function messageFor(env, topics, token) {
  if (env.BREVO_SENDER_EMAIL !== 'support@pulseos.eu') throw new Error('Invalid sender');
  return { sender: { email: env.BREVO_SENDER_EMAIL, name: 'PulseOS' }, ...confirmationEmail(topics, token) };
}

export async function requestConfirmation(env, email, topics, listIds, ip) {
  const db = env.BREVO_DRAFTS;
  const secret = env.BREVO_TOPICS_API_KEY;
  const key = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const id = await lookup(key);
  const created = now();
  const data = encode(JSON.stringify({ email, topics, listIds, created }));
  const payload = hex(iv) + hex(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(key), data));
  const recipient = await pseudonym(secret, 'recipient', email);
  const network = await pseudonym(secret, 'network', ip);
  const message = messageFor(env, topics, hex(key));
  await initializeConfirmations(db);
  await clean(db);
  // Comment NL: Eén atomaire reservering voorkomt dubbele verzending door gelijktijdige verzoeken.
  const result = await db.prepare(`INSERT INTO email_confirmations (id, payload, recipient, network, created)
    SELECT ?, ?, ?, ?, ? WHERE
      NOT EXISTS (SELECT 1 FROM email_confirmations WHERE recipient = ? AND created > ?)
      AND (SELECT count(*) FROM email_confirmations WHERE recipient = ? AND created > ?) < 4
      AND (SELECT count(*) FROM email_confirmations WHERE network = ? AND created > ?) < 25`)
    .bind(id, payload, recipient, network, created, recipient, created - 60,
      recipient, created - 3600, network, created - 3600).run();
  if (result.meta.changes !== 1) return null;
  // Comment NL: Geen tweede verzending bij een time-out. De eerste mail kan al zijn geaccepteerd.
  const response = await postBrevo(env, 'smtp/email', {
    ...message, to: [{ email, contactPixelTrackingConsent: false }]
  });
  if (response.status !== 201 && response.status < 500) {
    await db.prepare('UPDATE email_confirmations SET payload = NULL WHERE id = ?').bind(id).run();
  }
  return response;
}

// MARK: - Inzien en uitdrukkelijk bevestigen
export async function verifyConfirmation(env, token, action) {
  const db = env.BREVO_DRAFTS;
  const key = bytes(token);
  const id = await lookup(key);
  await clean(db);
  const row = await db.prepare('SELECT * FROM email_confirmations WHERE id = ? AND payload IS NOT NULL').bind(id).first();
  if (!row || row.created <= now() - day) return null;
  const iv = bytes(row.payload.slice(0, 24));
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aes(key), bytes(row.payload.slice(24)));
  const { email, topics, listIds, created } = JSON.parse(new TextDecoder().decode(plaintext));
  if (created !== row.created || row.recipient !== await pseudonym(env.BREVO_TOPICS_API_KEY, 'recipient', email)
      || JSON.stringify(listIdsFor(env, topics)) !== JSON.stringify(listIds)) return null;
  const choices = topicRows(topics);
  if (action === 'review') return { choices };
  if (action !== 'confirm') return null;

  // Comment NL: Haal de versleutelde gegevens atomair weg vóór de enige schrijfactie naar Brevo.
  const taken = await db.prepare(`UPDATE email_confirmations SET payload = NULL
    WHERE id = ? AND payload IS NOT NULL AND created > ?`).bind(id, now() - day).run();
  if (taken.meta.changes !== 1) return null;
  // Comment NL: Voeg alleen bevestigde lijsten toe. Laat afmeldingen en andere lijsten ongemoeid.
  const response = await postBrevo(env, 'contacts', { email, listIds, updateEnabled: true });
  if (![201, 204].includes(response.status)) throw new Error('Subscription unavailable');
  await db.batch([
    db.prepare('INSERT INTO email_confirmations_log (id, recipient, topics, confirmed) VALUES (?, ?, ?, ?)')
      .bind(id, row.recipient, JSON.stringify(topics), now()),
    db.prepare('UPDATE email_confirmations SET payload = NULL WHERE recipient = ? AND created <= ?')
      .bind(row.recipient, created)
  ]);
  return { choices, confirmed: true };
}
