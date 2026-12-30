// MARK: - Beveiligde e-mailfuncties
// Comment NL: De geheime toegangscode blijft lokaal. Cloudflare vergelijkt alleen de controlewaarde.
export async function authorized(request, expected, site) {
  if (!/^[a-f0-9]{64}$/.test(expected || '') || new URL(request.url).origin !== site) return false;
  const header = request.headers.get('Authorization') || '';
  if (!/^Bearer [a-zA-Z0-9_-]{32,128}$/.test(header)) return false;
  const bytes = new TextEncoder().encode(header.slice(7));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  let difference = 0;
  for (let i = 0; i < hash.length; i++) difference |= hash[i] ^ parseInt(expected.slice(i * 2, i * 2 + 2), 16);
  return difference === 0;
}
