// MARK: - Gedeelde e-mailopmaak
// Comment NL: Alleen de vaste Brevo-velden mogen als sjablooncode in de e-mail belanden.
import { apps } from './topics.mjs';

export const site = 'https://pulseos.eu';
const escape = text => String(text).replace(/[&<>"'{}]/g, c => '&#' + c.charCodeAt(0) + ';');
const link = (url, label) => `<a href="${escape(url)}" style="color:#1854ab;font-weight:600">${escape(label)}</a>`;
const button = (url, label) => `<a href="${escape(url)}" style="display:inline-block;background:#16181d;color:#fff;text-decoration:none;padding:14px 21px;border-radius:26px;font-size:15px;font-weight:bold">${escape(label)} ↗</a>`;
const versionPattern = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))?$/;

function layout({ subject, label, title, intro, body, text, reason, example = false }) {
  if (/[\r\n{}]/.test(subject)) throw new Error('Invalid subject');
  const notice = example ? 'EXAMPLE · Historical release' : '';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:0;background:#f1f3f6;color:#17181b;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;text-align:left;background:#fff;border-radius:22px">
<tr><td style="padding:32px 6% 20px;font-size:16px;line-height:1.6;overflow-wrap:anywhere">
<strong style="font-size:20px;letter-spacing:-1px">PULSE<span style="color:#2165c9">OS</span></strong>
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
    subject: `What’s new in ${name} ${version}`, label: 'App update', title: `${name} ${version}`,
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
    subject: title + ' from PulseOS', title, label: 'New PulseOS app', intro, reason: 'new PulseOS app announcements',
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
