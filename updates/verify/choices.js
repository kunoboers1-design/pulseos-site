// MARK: - Gekozen onderwerpen
// Comment NL: Bewaar de sleutel alleen in het geheugen. Een linkscanner kan hooguit het overzicht ophalen.
(() => {
  const token = location.hash.slice(1);
  if (location.hash) history.replaceState(null, '', location.pathname);
  const el = selector => document.querySelector(selector);
  const list = el('ul');
  const button = el('button');
  const lead = el('#lead');
  const note = el('#note');
  const title = el('h1');

  function render(rows) {
    list.replaceChildren();
    for (const { name, detail, image } of rows) {
      const row = document.createElement('li');
      const logo = document.createElement('img');
      logo.alt = '';
      logo.src = image;
      const text = document.createElement('div');
      const heading = document.createElement('strong');
      heading.textContent = name;
      const description = document.createElement('p');
      description.textContent = detail;
      text.append(heading, description);
      row.append(logo, text);
      list.append(row);
    }
    list.hidden = false;
  }

  function unavailable(expired) {
    title.textContent = expired ? 'This link is no longer valid.' : 'We couldn’t verify your choices.';
    lead.textContent = expired ? 'The link may have expired or already been used. Each link works once for 24 hours.'
      : 'Please request a new link or contact PulseOS support if you still need help.';
    button.hidden = note.hidden = list.hidden = true;
    el('#restart').hidden = false;
  }

  async function submit(action) {
    if (!/^[a-f0-9]{64}$/.test(token)) return unavailable(true);
    button.disabled = true;
    lead.textContent = action === 'review' ? 'Checking your link…' : 'Confirming your choices…';
    try {
      const result = await fetch('/api/confirm', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
        credentials: 'omit', cache: 'no-store', body: JSON.stringify({ token, action })
      });
      if (!result.ok) return unavailable([400, 410].includes(result.status));
      const { choices, confirmed } = await result.json();
      if (!choices?.length || (action === 'confirm' && confirmed !== true)) return unavailable(false);
      render(choices);
      note.hidden = false;
      if (action === 'review') {
        lead.textContent = 'Check your selection below. Confirm to add these updates to your email preferences.';
        note.textContent = 'Your existing subscriptions stay the same. If you didn’t sign up, close this page.';
        button.hidden = button.disabled = false;
        return;
      }
      button.hidden = el('#mail').hidden = true;
      el('#check').removeAttribute('hidden');
      title.textContent = 'Subscription confirmed.';
      document.title = 'Subscription confirmed — PulseOS';
      lead.textContent = choices.length === 1 ? 'You confirmed this topic.' : 'You confirmed these topics.';
      note.textContent = 'To change your choices, select Manage preferences in any PulseOS update. A previous unsubscribe still applies.';
      window.scrollTo(0, 0);
    } catch { unavailable(false); }
  }

  button.addEventListener('click', () => {
    if (!button.disabled && !button.hidden) submit('confirm');
  });
  submit('review');
})();
