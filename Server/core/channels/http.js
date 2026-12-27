// A server that does not answer must not keep the player waiting.
export const patience = 10000;

/** Sends JSON. The error of a refusal carries the status and the answer, and never the address, which can hold a secret. */
export async function post(service, url, data, headers = {}) {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  const response = await ask(service, url, { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers } });
  const text = await response.text();
  if (response.ok) return;
  let answer = null;
  try { answer = JSON.parse(text); } catch { /* not JSON */ }
  throw Object.assign(new Error(`${service} answered ${response.status}`), { status: response.status, answer });
}

export async function ask(service, url, options = {}) {
  try { return await fetch(url, { ...options, signal: AbortSignal.timeout(patience) }); } catch { throw new Error(`${service} does not answer`); }
}

export const cut = (text, limit) => text.length > limit ? `${text.slice(0, limit - 1).replace(/[\ud800-\udbff]$/, '')}…` : text;
