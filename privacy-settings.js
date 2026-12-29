// MARK: - Voorkeur per browser
// Comment NL: Toestemming voor statistieken staat los van e-mail, thema en de App Store-regio.
(() => {
  const key = 'pulseos.analytics.v1';
  const lifetime = 180 * 24 * 60 * 60 * 1000;
  const siteId = document.currentScript.dataset.siteId;
  const nonce = document.currentScript.nonce;
  const preview = !!document.querySelector('meta[name="local-preview"]');
  const policy = document.querySelector('[data-privacy-status]');
  const openers = document.querySelectorAll('[data-privacy-open]');
  const gpc = () => navigator.globalPrivacyControl === true;
  let timer, beacon, previousFocus;
  let dismissed = false;
  let stopped = false;

  function read() {
    try {
      const item = JSON.parse(localStorage.getItem(key));
      const age = Date.now() - item?.at;
      if (item && ['allow', 'decline'].includes(item.choice) && Number.isSafeInteger(item.at)
          && age >= 0 && age < lifetime) return item;
      if (item !== null) localStorage.removeItem(key);
    } catch { /* Comment NL: Ontbrekende, beschadigde of geblokkeerde opslag geeft nooit toestemming. */ }
    return null;
  }

  // MARK: - Optionele webstatistieken
  // Comment NL: Een voorvertoning krijgt geen ID. Alleen het echte domein mag de dienst laden.
  function start() {
    if (beacon || stopped || preview || !nonce || location.origin !== 'https://pulseos.eu'
        || !/^[a-f0-9]{32}$/.test(siteId || '') || policy || gpc() || read()?.choice !== 'allow') return;
    beacon = document.createElement('script');
    beacon.nonce = nonce;
    beacon.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    beacon.dataset.cfBeacon = JSON.stringify({ token: siteId });
    beacon.async = true;
    document.head.append(beacon);
  }

  function stop() {
    if (!beacon) return;
    // Comment NL: Een geladen script kan bij het verlaten nog een laatste meting doen.
    // Blokkeer daarom ook uitgaande metingen in dit document, inclusief de eigen /cdn-cgi/rum.
    const block = document.createElement('meta');
    block.httpEquiv = 'Content-Security-Policy';
    block.content = "script-src 'self' 'unsafe-inline'; connect-src https://pulseos.eu/api/ https://pulseos.eu/data/";
    document.head.append(block);
    beacon.remove();
    beacon = null;
    stopped = true;
  }

  // MARK: - Toegankelijke, niet-blokkerende melding
  const panel = document.createElement('aside');
  panel.className = 'privacy-panel';
  panel.id = 'privacy-settings';
  panel.hidden = true;
  panel.setAttribute('aria-labelledby', 'privacy-heading');
  panel.setAttribute('aria-describedby', 'privacy-note');
  panel.innerHTML = `
    <div class="privacy-symbol" aria-hidden="true">
      <svg width="26" height="26" viewBox="0 0 28 28" fill="none" stroke="currentColor"
           stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 2.5c2.6 2 6.1 3.2 9.5 3.8v6.2C23.5 19 19.8 23 14 25.5 8.2 23 4.5 19 4.5 12.5V6.3C7.9 5.7 11.4 4.5 14 2.5Z"/>
        <path d="M8.2 14h3.1l1.9-4.1 2.1 8 1.7-3.9h2.8"/>
      </svg>
    </div>
    <div class="privacy-copy">
      <h2 id="privacy-heading" tabindex="-1">Help improve PulseOS</h2>
      <p id="privacy-note"><span>May we use Cloudflare Web Analytics to see which pages you visit, how you found us and how fast they load? We remember your choice for 180 days.</span> <a href="/privacy/#privacy-topic-4">Privacy details</a></p>
      <p class="privacy-current" hidden></p>
    </div>
    <div class="privacy-actions">
      <button type="button" data-choice="decline">Decline analytics</button>
      <button type="button" data-choice="allow">Allow analytics</button>
    </div>
    <button class="privacy-close" type="button" aria-label="Close privacy settings">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 3 10 10M13 3 3 13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
    </button>`;
  const heading = panel.querySelector('h2');
  const current = panel.querySelector('.privacy-current');
  const actions = panel.querySelector('.privacy-actions');
  const feedback = document.createElement('div');
  feedback.className = 'privacy-feedback';
  feedback.setAttribute('role', 'status');
  document.body.prepend(panel);
  document.body.append(feedback);
  // Comment NL: Houd de footer bereikbaar, ook bij tekstvergroting of een klein scherm.
  if ('ResizeObserver' in window) {
    let frame;
    new ResizeObserver(() => {
      // Comment NL: Pas de paginahoogte pas na de meting aan om een nieuwe meetlus in Safari te voorkomen.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (panel.hidden) return;
        const space = Math.ceil(innerHeight - panel.getBoundingClientRect().top + 12) + 'px';
        const style = document.documentElement.style;
        if (style.getPropertyValue('--privacy-space') !== space) style.setProperty('--privacy-space', space);
      });
    }).observe(panel);
  }

  function show(manual) {
    previousFocus = manual ? document.activeElement : null;
    heading.textContent = manual ? 'Privacy settings' : 'Help improve PulseOS';
    panel.hidden = false;
    for (const opener of openers) opener.setAttribute('aria-expanded', 'true');
    document.documentElement.classList.add('privacy-visible');
    if (manual) heading.focus({ preventScroll: true });
  }

  function hide() {
    panel.hidden = true;
    for (const opener of openers) opener.setAttribute('aria-expanded', 'false');
    dismissed = true;
    document.documentElement.classList.remove('privacy-visible');
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    previousFocus = null;
  }

  function sync() {
    const item = read();
    const allowed = item?.choice === 'allow' && !gpc();
    if (allowed) start();
    else stop();
    clearTimeout(timer);
    // Comment NL: Lange wachttijden in stukken opdelen vanwege de timerlimiet van browsers.
    if (item) timer = setTimeout(sync, Math.min(86400000, Math.max(1, item.at + lifetime - Date.now())));
    const status = gpc() ? 'Analytics are off. Global Privacy Control is on in your browser.'
      : allowed && preview ? 'Analytics allowed. No data is sent in this local preview.'
      : allowed ? 'Analytics are allowed in this browser.' : 'Analytics are off for this browser.';
    current.textContent = status;
    current.hidden = !item && !gpc();
    panel.querySelector('#privacy-note span').hidden = gpc();
    actions.hidden = gpc();
    if (policy) policy.textContent = status;
    if (!item && !gpc() && !dismissed && !policy && panel.hidden) show(false);
  }

  let messageTimer;
  function save(choice) {
    if (gpc()) return sync();
    try {
      localStorage.setItem(key, JSON.stringify({ choice, at: Date.now() }));
      if (read()?.choice !== choice) throw new Error();
    } catch {
      stop();
      current.hidden = false;
      current.textContent = 'Your browser couldn’t save this choice. Analytics are off on this page.';
      if (policy) policy.textContent = current.textContent;
      return;
    }
    hide();
    sync();
    feedback.textContent = choice === 'allow'
      ? (preview ? 'Choice saved. No analytics in this preview.' : stopped ? 'Analytics allowed from the next page.' : 'Analytics allowed.')
      : 'Analytics are off.';
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => { feedback.textContent = ''; }, 2600);
  }

  for (const opener of openers) {
    opener.hidden = false;
    opener.setAttribute('aria-controls', panel.id);
    opener.setAttribute('aria-expanded', 'false');
    opener.addEventListener('click', () => { sync(); show(true); });
  }
  actions.addEventListener('click', event => {
    const button = event.target.closest('button[data-choice]');
    if (button) save(button.dataset.choice);
  });
  panel.querySelector('.privacy-close').addEventListener('click', hide);
  panel.querySelector('a').addEventListener('click', hide);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden && !event.defaultPrevented) hide();
  });
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    if (!panel.hidden && read()) hide();
    sync();
  });
  window.addEventListener('pageshow', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
})();
