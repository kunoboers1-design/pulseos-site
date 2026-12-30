// MARK: - Aanmelden voor appupdates
// Comment NL: Een vast formulier vervangt de automatische pop-up; aanmelden gebeurt alleen op verzoek.
(() => {
  const apps = [
    ['pulsefx', 'PulseFX'], ['pulsevinyl', 'PulseVinyl'], ['pulserecipes', 'PulseRecipes'],
    ['pulsesidequest', 'PulseSideQuest'], ['pulsereflect', 'PulseReflect'],
    ['pulsewiish', 'PulseWiish'], ['pulselift', 'PulseLift'], ['pulsehabits', 'PulseHabits']
  ];

  function start() {
    const footer = document.querySelector('.site-footer');
    if (!footer || document.getElementById('email-updates')) return;
    const slug = window.location.pathname.split('/').filter(Boolean)[0] || '';
    const current = apps.find(([id]) => id === slug);
    const style = document.createElement('link');
    style.rel = 'stylesheet'; style.href = '/newsletter.css';
    document.head.appendChild(style);

    const section = document.createElement('section');
    section.id = 'email-updates'; section.className = 'newsletter-section';
    section.setAttribute('aria-labelledby', 'newsletter-title');
    section.innerHTML = `
      <div class="newsletter-inner">
        <div class="newsletter-copy">
          <span class="newsletter-label">Keep in the loop</span>
          <h2 id="newsletter-title">${current ? `${current[1]} updates.<br>In your inbox.` : 'Get PulseOS emails.'}</h2>
          <p>Pick the updates you want. We’ll send you a link to confirm your choices.</p>
          <p class="newsletter-manage">Already subscribed? Use <strong>Manage preferences</strong> in a topic email to change your choices or unsubscribe. <a href="/privacy/#email-preferences">Need help?</a></p>
        </div>
        <form class="newsletter-form">
          <fieldset class="newsletter-apps"><legend>App updates</legend>
            ${apps.map(([id, name]) => `<label><input type="checkbox" name="app" value="${id}" ${current?.[0] === id ? 'checked' : ''}> ${name}</label>`).join('')}
          </fieldset>
          <fieldset class="newsletter-extra"><legend>More from PulseOS</legend>
            <label><input type="checkbox" name="releases"> New PulseOS apps</label>
            <label><input type="checkbox" name="blog"> Blog posts &amp; tips</label>
          </fieldset>
          <label class="newsletter-email-label" for="newsletter-email">Email address</label>
          <div class="newsletter-email-row">
            <input id="newsletter-email" name="email" type="email" placeholder="you@example.com" autocomplete="email" required maxlength="254">
            <button type="submit">Get updates <span aria-hidden="true">↗</span></button>
          </div>
          <p class="newsletter-note">By signing up, you agree to receive the selected emails via Brevo. You can unsubscribe at any time. <a href="/privacy/#email-preferences">Privacy</a></p>
          <p class="newsletter-message" role="status" aria-live="polite"></p>
        </form>
      </div>`;
    footer.before(section);
    if (document.querySelector('meta[name="local-preview"]')) {
      section.querySelector('.newsletter-label').textContent = 'Local preview · No emails sent';
    }

    const form = section.querySelector('form');
    const message = section.querySelector('.newsletter-message');
    const button = form.querySelector('button');
    form.addEventListener('input', () => {
      if (!button.disabled) message.textContent = '';
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!form.reportValidity() || button.disabled) return;
      const data = new FormData(form);
      const selectedApps = data.getAll('app');
      const preferences = ['releases', 'blog'].filter(topic => data.has(topic));
      if (selectedApps.length) preferences.push('updates');
      if (!preferences.length) {
        message.textContent = 'Choose at least one app or topic.';
        return;
      }
      button.disabled = true;
      message.textContent = 'Requesting your confirmation link…';
      try {
        const response = await fetch('/api/subscribe', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: data.get('email'), apps: selectedApps, preferences })
        });
        if (response.status === 429) {
          message.textContent = 'Please check your inbox for a recent link or wait a little before trying again.';
          return;
        }
        const result = await response.json();
        if (!response.ok || !result.ok || !result.pending) throw new Error('subscribe-failed');
        message.textContent = result.personalized
          ? 'Check your inbox. Open the link and confirm your topics on PulseOS within 24 hours. If it’s missing, check your spam folder.'
          : 'Check your inbox and click the confirmation link to finish signing up. If it’s missing, check your spam folder.';
        if (result.simulated) {
          const link = document.createElement('a');
          link.href = '/updates/confirmed/';
          link.textContent = 'Preview the confirmation page';
          message.textContent = 'Local test complete. No email was sent. ';
          message.append(link);
        }
        form.reset();
      } catch {
        message.textContent = 'We couldn’t request your confirmation email. Please try again later or contact support.';
      } finally {
        button.disabled = false;
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
