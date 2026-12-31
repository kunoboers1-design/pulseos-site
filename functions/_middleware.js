import { canonicalPath, friendsAccess, needsAccess } from '../server/pulsefx-access/gate.mjs';

// MARK: - Openbare voorkeursadressen
// Comment NL: Beperk oude adressen tot de hoofdpagina's. Subpaden, API's en andere
// campagnes houden hun eigen bestemming en parameters.
function publicRedirect(url) {
  const path = url.pathname;
  let target = path;
  if (/^\/pulseos\/?$/i.test(path)) target = '/';
  if (/^\/pulsewiish\/?$/i.test(path)) target = '/pulsewiish/';

  // Comment NL: Alleen de twee volledig herkende AppAgg-links uit Search Console.
  if ((path === '/pulsefx/' || path === '/pulsesidequest/') && url.search) {
    const params = url.searchParams;
    if ([...params].length === 4 && params.get('from') === 'AppAgg.com'
      && params.get('utm_source') === 'AppAgg.com' && params.get('utm_campaign') === 'AppAgg.com'
      && params.get('utm_medium') === 'referral') return path;
  }
  return target === path ? null : target + url.search;
}

// MARK: - Centrale toegangscontrole vóór statische webapp en API-routes
export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (context.request.method === 'GET' || context.request.method === 'HEAD') {
    const location = publicRedirect(url);
    if (location) return new Response(null, { status: 301, headers: { Location: location } });
  }
  const response = await friendsAccess(context);
  if (!response.headers.get('Content-Type')?.toLowerCase().startsWith('text/html')) return response;

  // Comment NL: De toegangspagina en iCloud behouden hun eigen strengere regels.
  const page = new Response(response.body, response);
  page.headers.append('Cache-Control', 'no-transform');
  if (needsAccess(url.pathname) || canonicalPath(url.pathname)?.startsWith('/pulsefx/access')) {
    const cloud = /^\/pulsefx\/icloud(?:\/|$)/.test(canonicalPath(url.pathname) || '');
    page.headers.append('Content-Security-Policy', cloud ? "script-src 'self' https://cdn.apple-cloudkit.com" : "script-src 'self'");
    return page;
  }
  if (typeof HTMLRewriter === 'undefined') {
    // Comment NL: De statische meta-tag beperkt ingebouwde scripts verder tot hun hashes.
    page.headers.append('Content-Security-Policy', "script-src 'self' 'unsafe-inline'");
    return page;
  }

  // MARK: - Toestemming per HTML-antwoord
  // Comment NL: De header blokkeert ook scripts die Pages pas ná de middleware invoegt.
  // Geef het meetdomein zelf nooit vrije toegang en hergebruik geen nonce via de cache.
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
  page.headers.append('Content-Security-Policy', "script-src 'self' 'nonce-" + nonce + "'");
  page.headers.set('Cache-Control', 'private, no-store, no-transform');
  for (const header of ['ETag', 'Last-Modified', 'Content-Length']) page.headers.delete(header);
  return new HTMLRewriter()
    .on('meta[data-pulseos-guard]', { element(tag) { tag.remove(); } })
    .on('script', {
      element(tag) {
        const src = tag.getAttribute('src');
        if (tag.hasAttribute('data-cf-beacon') || src?.startsWith('https://static.cloudflareinsights.com/')) {
          tag.remove();
          return;
        }
        const inline = !tag.hasAttribute('src') && tag.hasAttribute('data-pulseos-inline');
        const consent = url.origin === 'https://pulseos.eu' && src === '/privacy-settings.js'
          && /^[a-f0-9]{32}$/.test(tag.getAttribute('data-site-id') || '');
        if (inline || consent) tag.setAttribute('nonce', nonce);
      }
    })
    .transform(page);
}
