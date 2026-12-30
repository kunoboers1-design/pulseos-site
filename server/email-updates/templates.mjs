// MARK: - Gedeelde e-mailopmaak
// Comment NL: Alleen de vaste Brevo-velden mogen als sjablooncode in de e-mail belanden.
import { apps } from './topics.mjs';

export const site = 'https://pulseos.eu';
const escape = text => String(text).replace(/[&<>"'{}]/g, c => '&#' + c.charCodeAt(0) + ';');
const link = (url, label) => `<a href="${escape(url)}" style="color:#1854ab;font-weight:600">${escape(label)}</a>`;
const button = (url, label) => `<a href="${escape(url)}" style="display:inline-block;background:#16181d;color:#fff;text-decoration:none;padding:14px 21px;border-radius:26px;font-size:15px;font-weight:bold">${escape(label)} ↗</a>`;
const versionPattern = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))?$/;

// MARK: - Gedeelde inhoud van bevestigingsmail en webpagina
// Comment NL: Gebruik dezelfde logo's als de website. Alleen bekende onderwerpen kunnen in de mail verschijnen.
const iconFiles = {
  pulsefx: 'PulseFX', pulsevinyl: 'PulseVN', pulserecipes: 'PulseRC', pulsesidequest: 'PulseSQ',
  pulsereflect: 'PulseRF', pulsewiish: 'PulseWW', pulselift: 'PulseLF', pulsehabits: 'PulseHB',
  blog: 'updates-blog', releases: 'updates-new'
};
const topicLabels = { ...apps, releases: 'New PulseOS apps', blog: 'Blog posts & tips' };
const topicDetails = {
  pulsefx: 'Updates to trading tools and the journal.', pulsevinyl: 'New features, improvements and bug fixes.',
  pulserecipes: 'Updates to recipe imports and meal planning.', pulsesidequest: 'New ways to discover and complete sidequests.',
  pulsereflect: 'New journaling features and improvements.', pulsewiish: 'Updates to wishlists and sharing.',
  pulselift: 'Development news and workout tracking updates.', pulsehabits: 'Development news and habit tracking updates.',
  releases: 'Announcements when a new app launches.', blog: 'Practical guides for using PulseOS apps.'
};
const icon = app => `<img src="${site}/images/${iconFiles[app]}.png" width="48" height="48" alt="" style="display:block;width:48px;height:48px;border-radius:11px;background:#fff">`;

export function topicRows(topics) {
  if (!Array.isArray(topics) || !topics.length) throw new Error('Missing topics');
  return [...new Set(topics)].map(topic => {
    if (typeof topic !== 'string' || !Object.hasOwn(topicLabels, topic)) throw new Error('Unknown topic');
    return { topic, name: topicLabels[topic], detail: topicDetails[topic], image: '/images/' + iconFiles[topic] + '.png' };
  });
}

export function confirmationPreview(template, topics) {
  const marker = '<!-- selected-topics -->';
  if (!template.includes(marker)) throw new Error('Missing template');
  const rows = topicRows(topics).map(({topic, name, detail}, i) => {
    const border = i ? 'border-top:1px solid #e0e3e8;' : '';
    return `<tr><td width="48" style="${border}padding:15px 0 15px 14px">${icon(topic)}</td>
      <td style="${border}padding:14px;font-size:16px;line-height:1.35;overflow-wrap:anywhere"><strong>${escape(name)}</strong><br>
      <span style="font-size:14px;color:#555964">${escape(detail)}</span></td></tr>`;
  });
  return template.replace(marker, `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6f8;border-radius:16px">${rows.join('')}</table>`);
}

// MARK: - Transactionele e-mail
// Comment NL: De URL en de volledige mail komen van de server. Het adres staat alleen in het ontvangersveld.
export function confirmationEmail(topics, token) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid link');
  const url = site + '/updates/verify/#' + token;
  const privacy = site + '/privacy/#email-preferences';
  const subject = 'Confirm your PulseOS email choices';
  const intro = 'Here’s what you selected on pulseos.eu.';
  const note = 'Open the link and confirm your choices on PulseOS within 24 hours. If you didn’t sign up, you can ignore this email.';
  const footer = 'You can change your preferences or unsubscribe in any PulseOS update.';
  const htmlContent = confirmationPreview(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;background:#f1f3f6;color:#17181b;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:570px;text-align:left;background:#fff;border-radius:22px">
<tr><td style="padding:32px 6% 26px;font-size:16px;line-height:1.48">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td><strong style="font-size:20px;letter-spacing:-1px">PULSE<span style="color:#2165c9">OS</span></strong></td><td align="right"><img alt="" width="26" height="26" src="${site}/images/updates-mail.png"></td></tr></table>
<h1 style="font-size:30px;line-height:1.13;letter-spacing:-1px;margin:29px 0 11px">Confirm your email choices</h1>
<p style="color:#515660;margin:0 0 22px">${intro}</p>
<!-- selected-topics -->
<p style="margin:24px 0 20px"><a href="${url}" style="display:inline-block;background:#16181d;color:white;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 21px;border-radius:26px">Confirm subscription →</a></p>
<p style="font-size:14px;color:#4e535e">${note}</p>
<p style="margin:22px 0 0;border-top:1px solid #e7e9ed;padding-top:17px;font-size:13px;color:#626775">${footer}<br>${link(privacy, 'Email privacy')}</p>
</td></tr></table></td></tr></table></body></html>`, topics);
  const items = topicRows(topics).map(row => '• ' + row.name + ' — ' + row.detail).join('\n');
  const textContent = [subject, intro, items, 'Confirm subscription\n' + url, note, footer, 'Email privacy ' + privacy].join('\n\n');
  return { subject, htmlContent, textContent };
}

// MARK: - Campagneopmaak
function layout({ app, subject, label, title, intro, body, text, reason, example = false }) {
  if (/[\r\n{}]/.test(subject)) throw new Error('Invalid subject');
  const notice = example ? 'EXAMPLE · Historical release' : '';
  const brand = '<strong style="font-size:20px;letter-spacing:-1px">PULSE<span style="color:#2165c9">OS</span></strong>';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:0;background:#f1f3f6;color:#17181b;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;text-align:left;background:#fff;border-radius:22px">
<tr><td style="padding:32px 6% 20px;font-size:16px;line-height:1.6;overflow-wrap:anywhere">
${app === 'pulselift' ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td>${brand}</td><td width="48">${icon(app)}</td></tr></table>` : brand}
${notice ? '<p>' + notice + '</p>' : ''}
<p style="color:#1854ab;margin:32px 0 8px;letter-spacing:1px;text-transform:uppercase;font-size:12px;font-weight:bold">${escape(label)}</p>
<h1 style="font-size:32px;line-height:1.12;letter-spacing:-1px;margin:0 0 16px">${escape(title)}</h1>
<p style="color:#424650;margin:0 0 22px">${escape(intro)}</p>
${body}
</td></tr>
<tr><td style="padding:22px 6% 28px;border-top:1px solid #e6e8ed;font-size:13px;line-height:1.8;color:#555964">
You signed up for ${escape(reason)}.<br>
<a href="{{ update_profile }}" style="color:#414752">Manage preferences</a> · <a href="{{ unsubscribe }}" style="color:#414752">Unsubscribe</a> · ${link(site + '/privacy/#email-preferences', 'Privacy')}
</td></tr></table></td></tr></table>
</body></html>`;
  const plain = [notice, subject, intro, text, 'You signed up for ' + reason + '.',
    'Manage preferences {{ update_profile }}\nUnsubscribe {{ unsubscribe }}\nPrivacy ' + site + '/privacy/#email-preferences']
    .filter(Boolean).join('\n\n') + '\n';
  return { subject, html, plain };
}

// MARK: - Release, introductie en blog
function checkProduct(app, version, url) {
  if (!Object.hasOwn(apps, app) || typeof version !== 'string' || !versionPattern.test(version)) throw new Error('Invalid app or version');
  if (!/^https:\/\/apps\.apple\.com\/[a-z]{2}\/app\/[a-zA-Z0-9%-]+\/id\d+$/.test(url)) throw new Error('Missing official App Store URL');
}

export function releaseEmail({ app, version, changes, appStoreUrl, intro, example }) {
  checkProduct(app, version, appStoreUrl);
  if (!Array.isArray(changes) || !changes.length || changes.some(line => typeof line !== 'string' || !line.trim())) {
    throw new Error('Provide at least one highlight');
  }
  const name = apps[app];
  const changelog = site + '/' + app + '/#changelog';
  return layout({
    app, subject: `What’s new in ${name} ${version}`, label: 'App update', title: `${name} ${version}`,
    intro: intro || 'Here’s what changed in this version.', reason: name + ' updates', example,
    body: `<ul style="padding-left:20px;margin:0 0 22px">${changes.map(line => `<li style="margin-bottom:10px">${escape(line)}</li>`).join('')}</ul>
    <p>${link(changelog, 'Read the full changelog')}</p>
    <p style="margin:26px 0 12px">${button(appStoreUrl, 'View on the App Store')}</p>`,
    text: changes.map(line => '• ' + line).join('\n') + '\n\nFull changelog ' + changelog + '\nApp Store ' + appStoreUrl
  });
}

export function launchEmail({ app, version, intro, appStoreUrl }) {
  checkProduct(app, version, appStoreUrl);
  const title = 'Meet ' + apps[app];
  const url = site + '/' + app + '/';
  return layout({
    app, subject: title + ' from PulseOS', title, label: 'New PulseOS app', intro, reason: 'new PulseOS app announcements',
    body: `<p>${link(url, 'Explore ' + apps[app])}</p><p>${button(appStoreUrl, 'View on the App Store')}</p>`,
    text: 'Explore ' + apps[app] + ' ' + url + '\nApp Store ' + appStoreUrl
  });
}

export function blogEmail({ title, intro, url, image }) {
  return layout({
    subject: title, label: 'PulseOS Blog', title, intro, reason: 'PulseOS blog posts and tips',
    body: `<img src="${escape(image)}" width="510" alt="" style="display:block;width:100%;height:auto;border-radius:14px">
    <p style="margin-top:24px">${button(url, 'Read the article')}</p>`,
    text: 'Read the article ' + url
  });
}
