import { hmac } from '../keys.js';
import { post } from './http.js';

export const webhook = {
  name: 'Webhook',
  about: 'JSON to a program of your own',
  settings: [
    { name: 'WEBHOOK_URL', place: true, hidden: true, question: 'Address that takes the reports, with https', help: 'The fields are explained in Docs/Protocol.md.' },
    { name: 'WEBHOOK_SECRET', hidden: true, optional: true, question: 'Secret for the signature, or nothing' },
  ],
  open: env => new Webhook(env.WEBHOOK_URL?.trim() ?? '', env.WEBHOOK_SECRET),
};

class Webhook {
  constructor(address, secret) { Object.assign(this, { address, secret }); }

  get place() { return this.address; }

  // Only a message shows whether the program works, and the first one is the greeting.
  async check() {
    return URL.canParse(this.address) && new URL(this.address).protocol === 'https:' ? null : 'WEBHOOK_URL must be an address with https.';
  }

  async send(message) {
    const body = JSON.stringify({ schema: 1, ...message });
    await post('The program in WEBHOOK_URL', this.address, body, {
      'user-agent': 'tell-the-modder-server',
      ...this.secret && { 'x-signature': `sha256=${await hmac(this.secret, body)}` },
    });
  }
}
