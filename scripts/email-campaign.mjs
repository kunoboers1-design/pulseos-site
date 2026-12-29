// MARK: - Lokale controle en expliciet aangemaakt concept
// Comment NL: Standaard wordt alleen lokaal gerenderd. De Brevo-sleutel blijft in Cloudflare.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fingerprint, prepareCampaign, sourcePath } from '../server/email-updates/campaign.mjs';
import { site } from '../server/email-updates/templates.mjs';

const root = new URL('../', import.meta.url);

async function main(args) {
  const [kind, slug, ...options] = args;
  const version = kind === 'blog' ? undefined : options.shift();
  const input = { kind, slug, version };
  const path = sourcePath(input);
  const create = options.includes('--create-draft');
  const required = create ? ['--create-draft', '--verified-live'] : ['--dry-run'];
  if ((create || options.length) && (options.length !== required.length || !required.every(flag => options.includes(flag)))) {
    throw new Error('Use --dry-run or both --create-draft and --verified-live');
  }
  const folder = kind !== 'blog' ? '' : create ? 'dist/' : '.preview/';
  const source = new URL(folder + path.slice(1) + 'index.html', root);
  const html = await readFile(source, 'utf8').catch(() => {
    throw new Error('Page unavailable. Build --preview for blog previews. Only approved articles can become campaigns.');
  });
  const mail = prepareCampaign(input, html, !create);
  const directory = new URL('.email-previews/', root);
  const file = new URL(mail.key + '.html', directory);
  const preview = mail.html.replace('src="' + site + '/images/blog/', 'src="../.preview/images/blog/');
  if (!create) {
    await mkdir(directory, { recursive: true });
    await writeFile(file, preview);
    await writeFile(new URL(mail.key + '.txt', directory), mail.plain);
    console.log(`Dry run only${mail.draft ? ' (unapproved article)' : ''} · ${mail.topic} · ${mail.subject}\n${file.pathname}`);
    return;
  }
  if (await readFile(file, 'utf8').catch(() => '') !== preview) throw new Error('Run and review a fresh dry run first');
  const token = process.env.BREVO_DRAFT_TOKEN || await readFile(
    join(homedir(), '.config', 'pulseos-site', 'draft-token'), 'utf8'
  ).then(text => text.trim()).catch(() => '');
  if (!token || token.length < 32) throw new Error('Missing local draft authorization');
  const response = await fetch(site + '/api/email-draft', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ ...input, verifiedLive: true, fingerprint: await fingerprint(mail) })
  });
  const result = await response.json();
  if (response.status !== 201 || !result.draftId) {
    if (response.status === 409) throw new Error('Already reserved or created. Check Brevo and D1.');
    if (response.status === 422) throw new Error('Verify the live page, App Store version and preview.');
    throw new Error('No draft confirmation. Check configuration, Brevo and D1 before retrying.');
  }
  console.log(`Draft ${result.draftId} created for ${mail.topic}. Review it in Brevo. Nothing scheduled or sent.`);
}

main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof TypeError || error.name !== 'Error' ? 'Check inputs, connection and draft status.' : error.message);
  process.exitCode = 1;
});
