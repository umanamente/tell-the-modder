import { ask, cut, post } from './http.js';

const maxText = 4096;

export const telegram = {
  name: 'Telegram',
  about: 'a message from your own bot',
  settings: [
    { name: 'TELEGRAM_TOKEN', hidden: true, question: 'Token of the bot', help: 'Write /newbot to https://t.me/BotFather in Telegram. At the end it gives you a token.' },
    { name: 'TELEGRAM_CHAT', place: true, question: 'Number of the chat', help: 'Write any message to your bot, or add it to a private group and write /start there. It answers with the number of the chat.', prepare: waitForMessage },
  ],
  open: env => new Telegram(env.TELEGRAM_TOKEN?.trim() ?? '', env.TELEGRAM_CHAT?.trim()),
};

// setup.mjs has no server yet that answers, so it answers for the bot.
async function waitForMessage(env) {
  const bot = telegram.open(env);
  for (let second = 0; second < 180; second += 2) {
    const { problem, told } = await bot.answerWithNumber();
    if (problem) throw new Error(problem);
    if (told) return;
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
}

class Telegram {
  constructor(token, chat) { Object.assign(this, { token, chat }); }

  get place() { return this.chat; }

  async check() {
    // Such a token could also change the address of the request.
    if (!/^\d+:[\w-]+$/.test(this.token)) return 'The secret TELEGRAM_TOKEN must look like 123456:ABC-DEF.';
    if (!this.chat) return (await this.answerWithNumber()).problem
      ?? 'TELEGRAM_CHAT is missing. Write any message to your bot and reload this page after a minute. The bot answers with the number for TELEGRAM_CHAT.';
    const response = await this.#ask('getChat', { chat_id: this.chat });
    if (isTokenRefused(response.status)) return tokenRefused;
    if (response.status === 400 || response.status === 403) return 'Telegram does not know the chat in TELEGRAM_CHAT. Write a message to your bot first, or add the bot to the group.';
    if (!response.ok) throw new Error(`Telegram answered ${response.status}`);
    const { result } = await response.json();
    if (result.type !== 'private' && result.username) return 'The chat in TELEGRAM_CHAT is public. Reports hold private data of players, so take a private one.';
    return null;
  }

  async send({ title, text, links }) {
    const heading = cut(title, 200);
    const message = {
      text: cut(text ? `${heading}\n\n${text}` : heading, maxText),
      entities: [{ type: 'bold', offset: 0, length: heading.length }],
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: links.map(({ title, url }) => [{ text: title, url }]) },
    };
    try { await this.#send(this.chat, message); } catch (error) {
      // Telegram gives a group a new number when it grows.
      const moved = error.answer?.parameters?.migrate_to_chat_id;
      if (!moved) throw error;
      await this.#send(moved, message);
    }
  }

  /** Tells every chat its number. Everybody can write to a bot, so each learns only the own one. */
  async answerWithNumber() {
    const response = await this.#ask('getUpdates', { timeout: 0, allowed_updates: ['message', 'channel_post'] });
    if (isTokenRefused(response.status)) return { problem: tokenRefused, told: 0 };
    if (!response.ok) throw new Error(`Telegram answered ${response.status}`);
    const { result } = await response.json();
    const chats = new Set(result.map(update => (update.message ?? update.channel_post)?.chat.id).filter(Boolean));
    for (const chat of [...chats].slice(0, 5)) {
      await this.#send(chat, { text: `The number of this chat is ${chat}. Write it into TELEGRAM_CHAT in the settings of your report server, or into TELEGRAM_CHAT_2 if it is your second chat.` });
    }
    // Telegram forgets what is before the offset, so the bot answers once.
    if (result.length) await this.#ask('getUpdates', { timeout: 0, offset: result.at(-1).update_id + 1 });
    return { problem: null, told: chats.size };
  }

  #send(chat, message) { return post('Telegram', this.#address('sendMessage'), { chat_id: chat, ...message }); }

  #ask(method, data) {
    return ask('Telegram', this.#address(method), { method: 'POST', body: JSON.stringify(data), headers: { 'content-type': 'application/json' } });
  }

  #address(method) { return `https://api.telegram.org/bot${this.token}/${method}`; }
}

const isTokenRefused = status => status === 401 || status === 404;
const tokenRefused = 'Telegram refuses the secret TELEGRAM_TOKEN. Copy it again from BotFather.';
