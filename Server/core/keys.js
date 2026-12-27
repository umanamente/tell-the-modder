// Signatures and comparison of secrets.

export const hex = bytes => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');

export const random = length => hex(crypto.getRandomValues(new Uint8Array(length)));

export async function hmac(secret, text) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
}

// The server makes its own key on first use, so the author has one secret less to set up.
export async function sign(context, text) {
  context.key ??= context.reports.keep('signing-key', random(32));
  return hmac(await context.key, text);
}

export function same(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}
