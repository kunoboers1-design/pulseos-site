// MARK: - Veilige lokale voorvertoning
// Comment NL: Alleen bestanden uit .preview en de aanmeldfunctie met fictieve lijsten.
// Dit proces leest geen sleutels en elk uitgaand verzoek wordt lokaal afgehandeld.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { onRequestPost } from '../functions/api/subscribe.js';
import { apps } from '../server/email-updates/topics.mjs';

const origin = 'http://127.0.0.1:8767';
const env = {
  BREVO_TOPICS_API_KEY: 'offline', BREVO_DOI_TEMPLATE_ID: '99',
  BREVO_TOPIC_LIST_IDS: JSON.stringify(Object.fromEntries(
    [...Object.keys(apps), 'releases', 'blog'].map((topic, index) => [topic, index + 1])
  ))
};
globalThis.fetch = async url => new Response(null, {
  status: url === 'https://api.brevo.com/v3/contacts/doubleOptinConfirmation' ? 201 : 403
});
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };

createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.headers.host !== '127.0.0.1:8767') return res.writeHead(403).end();
    const path = new URL(req.url, origin).pathname;
    if (req.method === 'POST' && path === '/api/subscribe') {
      let body = '';
      for await (const chunk of req.setEncoding('utf8')) {
        body += chunk;
        if (body.length > 4096) return res.writeHead(413).end();
      }
      const request = new Request(origin + path, { method: 'POST', headers: req.headers, body });
      const response = await onRequestPost({ request, env });
      res.writeHead(response.status, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ...await response.json(), simulated: true }));
    }
    if (req.method !== 'GET' || !/^\/[a-zA-Z0-9._/-]*$/.test(path) || path.includes('..')) return res.writeHead(404).end();
    const name = path.endsWith('/') ? path + 'index.html' : path;
    const type = types[extname(name)];
    if (!type) return res.writeHead(404).end();
    const file = await readFile(new URL('../.preview' + name, import.meta.url));
    res.writeHead(200, { 'Content-Type': type });
    res.end(type === 'text/html' ? file.toString().replace('<head>', '<head><meta name="local-preview" content="true">') : file);
  } catch {
    res.writeHead(404).end();
  }
}).listen(8767, '127.0.0.1', () => console.log(origin + '/blog/ · Local preview only. Email delivery disabled.'));
