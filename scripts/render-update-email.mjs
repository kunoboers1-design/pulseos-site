// MARK: - Losse lokale e-mailvoorbeelden
// Comment NL: Bestaande JSON-voorbeelden blijven bruikbaar zonder toegang tot Brevo.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { confirmationEmail, releaseEmail, site } from '../server/email-updates/templates.mjs';

const [source, output, ...topics] = process.argv.slice(2);
if (!source || !output?.endsWith('.html')) throw new Error('Usage: node scripts/render-update-email.mjs release.json output.html');
// Comment NL: Een voorbeeld met bijvoorbeeld --confirm .email-previews/confirm.html pulselift gebruikt geen adres of Brevo-account.
const { html, plain } = source === '--confirm'
  ? { html: confirmationEmail(topics, '0'.repeat(64)).htmlContent.replace(site + '/updates/verify/#' + '0'.repeat(64), '#preview') }
  : releaseEmail(JSON.parse(await readFile(source, 'utf8')));
const images = relative(dirname(resolve(output)), fileURLToPath(new URL('../images/', import.meta.url))) || '.';
await mkdir(dirname(resolve(output)), { recursive: true });
await writeFile(output, html.replaceAll('src="' + site + '/images/', 'src="' + images + '/'));
if (plain) await writeFile(output.slice(0, -5) + '.txt', plain);
console.log('Email preview created. Nothing sent.');
