// The few words of SMTP that one letter needs. Cloudflare has the modules "node:tls" and "node:net" too.
import { patience } from './http.js';

export class SmtpError extends Error {
  constructor(code) {
    super(`The mail server answered ${code}`);
    this.code = this.status = code;
  }
}

/** Signs in and runs `work(ask)`. `ask(line, expected)` sends a line and returns the answer. */
export async function withServer({ secure, host, port, user, password }, work) {
  const socket = await open(secure, host, port);
  const read = reader(socket);
  const ask = async (line, expected) => {
    socket.write(`${line}\r\n`);
    return answer(await read(), expected);
  };
  try {
    answer(await read(), 220);
    const abilities = await ask('EHLO tell-the-modder', 250);
    if (user) await signIn(ask, abilities, user, password);
    await work(ask);
    socket.write('QUIT\r\n');
  } finally { socket.destroy(); }
}

async function signIn(ask, abilities, user, password) {
  if (/^AUTH\b.*\bPLAIN\b/mi.test(abilities)) return ask(`AUTH PLAIN ${base64(`\0${user}\0${password}`)}`, 235);
  await ask('AUTH LOGIN', 334);
  await ask(base64(user), 334);
  await ask(base64(password), 235);
}

export function base64(text) {
  let bytes = '';
  for (const byte of new TextEncoder().encode(text)) bytes += String.fromCharCode(byte);
  return btoa(bytes);
}

function answer({ code, text }, expected) {
  if (code !== expected) throw new SmtpError(code);
  return text;
}

async function open(secure, host, port) {
  const { connect } = secure ? await import('node:tls') : await import('node:net');
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port, ...secure && { servername: host } });
    const timer = setTimeout(() => socket.destroy(new Error('late')), patience);
    socket.once(secure ? 'secureConnect' : 'connect', () => resolve(socket));
    socket.once('close', () => clearTimeout(timer));
    // The error itself can name the server.
    socket.on('error', () => reject(new Error('The mail server does not answer')));
    socket.once('close', () => reject(new Error('The mail server does not answer')));
  });
}

// An answer is one or more lines "250-text" and a last line "250 text".
function reader(socket) {
  let text = '', waiting = null, closed = false;
  const decoder = new TextDecoder();
  const next = () => {
    if (!waiting) return;
    const [whole, code] = text.match(/^(?:\d{3}-.*\r?\n)*(\d{3})(?: .*)?\r?\n/) ?? [];
    if (whole) {
      text = text.slice(whole.length);
      waiting.resolve({ code: Number(code), text: whole.replace(/^\d{3}[- ]/gm, '') });
    } else if (closed) waiting.reject(new Error('The mail server ended the connection'));
    else return;
    waiting = null;
  };
  socket.on('data', part => { text += decoder.decode(part, { stream: true }); next(); });
  socket.once('close', () => { closed = true; next(); });
  return () => new Promise((resolve, reject) => { waiting = { resolve, reject }; next(); });
}
