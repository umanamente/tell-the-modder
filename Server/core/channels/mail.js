import { SmtpError, base64, withServer } from './smtp.js';

export const mail = {
  name: 'E-mail',
  about: 'a letter from your own mailbox',
  settings: [
    { name: 'MAIL_SERVER', hidden: true, question: 'Mail server as smtps://name:password@host', help: 'For Gmail create an app password on https://myaccount.google.com/apppasswords and write smtps://name%40gmail.com:password@smtp.gmail.com. "@" in the name becomes %40.' },
    { name: 'MAIL_TO', place: true, question: 'Address that gets the letters' },
    { name: 'MAIL_FROM', optional: true, question: 'Address of the sender, or nothing if it is the name of the mailbox' },
  ],
  open: env => new Mail(env.MAIL_SERVER?.trim() ?? '', env.MAIL_TO?.trim() ?? '', env.MAIL_FROM?.trim()),
};

const isAddress = text => /^[^\s@<>",;]+@[^\s@<>",;]+$/.test(text);

class Mail {
  constructor(server, to, from) {
    Object.assign(this, { to, server: readServer(server) });
    this.from = from || (isAddress(this.server?.user ?? '') ? this.server.user : to);
  }

  get place() { return this.to; }

  async check() {
    if (!this.server) return 'The secret MAIL_SERVER must look like smtps://name:password@host. Write "@" in the name as %40.';
    if (this.server.user && !this.server.secure) return 'MAIL_SERVER must start with smtps://, otherwise the password is sent openly.';
    if (!isAddress(this.to)) return 'MAIL_TO must be one mail address.';
    if (!isAddress(this.from)) return 'MAIL_FROM must be one mail address.';
    try { await withServer(this.server, async () => {}); } catch (error) {
      if (error instanceof SmtpError && error.code === 535) return 'The mail server refuses the name or the password in MAIL_SERVER.';
      throw error;
    }
    return null;
  }

  async send({ title, text, links }) {
    const body = [text, ...links.map(({ title, url }) => `${title}:\n${url}`)].filter(Boolean).join('\n\n');
    await withServer(this.server, ask => deliver(ask, this.from, this.to, letter(this.from, this.to, title, body)));
  }
}

async function deliver(ask, from, to, text) {
  await ask(`MAIL FROM:<${from}>`, 250);
  await ask(`RCPT TO:<${to}>`, 250);
  await ask('DATA', 354);
  await ask(`${text}\r\n.`, 250);
}

function readServer(text) {
  if (!URL.canParse(text)) return null;
  const { protocol, hostname, port, username, password } = new URL(text);
  const secure = protocol === 'smtps:';
  if (!hostname || !secure && protocol !== 'smtp:') return null;
  try {
    return { secure, host: hostname, port: Number(port || (secure ? 465 : 25)), user: decodeURIComponent(username), password: decodeURIComponent(password) };
  } catch { return null; }
}

// Everything is Base64, so no text of a player can end the letter or add a line to its head.
export function letter(from, to, title, body) {
  return [
    `From: Tell the Modder <${from}>`, `To: <${to}>`, `Subject: ${encodeWords(title)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${crypto.randomUUID()}@${from.split('@')[1]}>`,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64',
    '', base64(body.replace(/\r?\n/g, '\r\n')).replace(/.{76}(?=.)/g, '$&\r\n'),
  ].join('\r\n');
}

// A line holds at most 78 characters, and a letter must not be cut in two.
function encodeWords(text) {
  const words = [''];
  for (const letter of text) {
    if (new TextEncoder().encode(words.at(-1) + letter).length > 42) words.push('');
    words[words.length - 1] += letter;
  }
  return words.map(word => `=?utf-8?B?${base64(word)}?=`).join('\r\n ');
}
