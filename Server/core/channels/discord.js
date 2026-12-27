import { fence } from '../report.js';
import { ask, cut, post } from './http.js';

const headers = { 'user-agent': 'DiscordBot (https://github.com/umanamente/tell-the-modder, 1)' };
// Discord names this code when the channel is a forum, where every message needs a title.
const forum = 220001;

export const discord = {
  name: 'Discord',
  about: 'a message in a private channel of your Discord server',
  settings: [
    { name: 'DISCORD_WEBHOOK', place: true, hidden: true, question: 'Address of the webhook', help: 'In Discord open the settings of a private channel, then Integrations, Webhooks, New Webhook, Copy Webhook URL.' },
  ],
  open: env => new Discord(env.DISCORD_WEBHOOK?.trim() ?? ''),
};

class Discord {
  constructor(address) { this.address = address; }

  get place() { return this.address; }

  async check() {
    if (!/^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/.test(this.address)) {
      return 'The secret DISCORD_WEBHOOK must look like https://discord.com/api/webhooks/123/abc.';
    }
    const response = await ask('Discord', this.address, { headers });
    if ([401, 403, 404].includes(response.status)) return 'Discord does not know the webhook in DISCORD_WEBHOOK. Copy its address again.';
    if (!response.ok) throw new Error(`Discord answered ${response.status}`);
    return null;
  }

  async send({ title, text, links }) {
    // Players write this text. Inside a fence Discord shows no links and calls nobody.
    const parts = [text && fence(cut(text, 3000)), links.map(({ title, url }) => `[${title}](${url})`).join(' · ')];
    const message = {
      embeds: [{ title: cut(title, 200), description: parts.filter(Boolean).join('\n\n'), color: 0xe8891c }],
      allowed_mentions: { parse: [] },
    };
    try { await this.#send(message); } catch (error) {
      if (error.answer?.code !== forum) throw error;
      await this.#send({ ...message, thread_name: cut(title, 100) });
    }
  }

  // "wait" makes Discord tell about errors.
  #send(message) { return post('Discord', `${this.address}?wait=true`, message, headers); }
}
