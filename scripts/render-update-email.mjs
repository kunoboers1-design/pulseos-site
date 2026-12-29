// MARK: - Losse lokale e-mailvoorbeelden
// Comment NL: Bestaande JSON-voorbeelden blijven bruikbaar zonder toegang tot Brevo.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { releaseEmail } from '../server/email-updates/templates.mjs';

const [source, output] = process.argv.slice(2);
if (!source || !output?.endsWith('.html')) throw new Error('Usage: node scripts/render-update-email.mjs release.json output.html');
const { html, plain } = releaseEmail(JSON.parse(await readFile(source, 'utf8')));
await mkdir(dirname(resolve(output)), { recursive: true });
await writeFile(output, html);
await writeFile(output.slice(0, -5) + '.txt', plain);
console.log('Email preview created. Nothing sent.');
