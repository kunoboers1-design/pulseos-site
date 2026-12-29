// MARK: - Inhoud uit de site
// Comment NL: Lokale voorbeelden en de Pages-functie lezen dezelfde vaste HTML-velden.
// Een gewijzigde structuur of ontbrekende livepagina blokkeert de aanmaak.
import { apps } from './topics.mjs';
import { blogEmail, launchEmail, releaseEmail, site } from './templates.mjs';

export function sourcePath({ kind, slug, version }) {
  if (typeof slug !== 'string' || slug.length > 100) throw new Error('Invalid slug');
  if (kind === 'blog' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && version === undefined) return '/blog/' + slug + '/';
  if (['release', 'launch'].includes(kind) && Object.hasOwn(apps, slug) && typeof version === 'string') return '/' + slug + '/';
  throw new Error('Use release APP VERSION, launch APP VERSION or blog SLUG');
}

function content(value) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  const clean = value?.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (_, code) =>
    entities[code] ?? String.fromCodePoint(Number(code.slice(1).replace(/^x/i, '0x')))).replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('Missing page content');
  return clean;
}

export function prepareCampaign(input, html, preview = false) {
  const { kind, slug, version } = input;
  const url = site + sourcePath(input);
  if (kind === 'blog') {
    const draft = html.includes('class="draft"');
    if (!html.includes(`<link rel="canonical" href="${url}">`) ||
        !html.includes('<meta property="og:type" content="article">') ||
        (!preview && (draft || html.includes('noindex')))) throw new Error('Blog post not published');
    const title = content(html.match(/<h1>([\s\S]+?)<\/h1>/)?.[1]);
    const intro = content(html.match(/<p class="intro">([\s\S]+?)<\/p>/)?.[1]);
    const image = html.match(/<meta property="og:image" content="(https:\/\/pulseos\.eu\/images\/blog\/[a-z0-9-]+\.\w+)"/)?.[1];
    if (!image) throw new Error('Missing cover');
    return { key: 'blog-' + slug, topic: 'blog', draft, ...blogEmail({ title, intro, url, image }) };
  }

  const appStoreUrl = html.match(/<a class="hero-button" href="(https:\/\/apps\.apple\.com\/[^"]+)"/)?.[1];
  const trackId = appStoreUrl?.match(/\/id(\d+)$/)?.[1];
  if (!trackId || !html.includes(`content="${url}"`)) throw new Error('Missing product page or App Store link');
  if (kind === 'launch') {
    const intro = content(html.match(/<meta property="og:description" content="([^"]+)"/)?.[1]);
    return { key: 'launch-' + slug, topic: 'releases', trackId, ...launchEmail({ app: slug, version, intro, appStoreUrl }) };
  }

  const latest = html.match(/<article class="fx-changelog-card">([\s\S]+?)<\/article>/)?.[1];
  const current = latest?.match(/class="fx-changelog-version">Version ([\d.]+)(?=\s|<)/)?.[1];
  if (!current || version !== current || !html.includes('id="changelog"')) throw new Error('Use the exact latest changelog version');
  const changes = [...latest.matchAll(/<li>([\s\S]*?)<\/li>/g)].slice(0, 4).map(match => content(match[1]));
  // Comment NL: Een andere schrijfwijze van dezelfde versie mag geen tweede campagne opleveren.
  const key = 'release-' + slug + '-' + version.replace(/^(\d+\.\d+)\.0$/, '$1').replaceAll('.', '-');
  return { key, topic: slug, trackId, ...releaseEmail({ app: slug, version, changes, appStoreUrl }) };
}

export async function fingerprint({ subject, html, topic }) {
  const bytes = new TextEncoder().encode(JSON.stringify([subject, html, topic]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
