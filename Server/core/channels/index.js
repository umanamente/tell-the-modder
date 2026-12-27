// The ways to tell the author about a report. A new one is a file here and a line in this list,
// see "Add a channel" in Docs/Protocol.md. A channel is on when its first setting is filled in.
import { discord } from './discord.js';
import { mail } from './mail.js';
import { telegram } from './telegram.js';
import { webhook } from './webhook.js';

export const kinds = [telegram, discord, mail, webhook];

// More places of one kind have the same settings with a number at the end: TELEGRAM_CHAT_2 to TELEGRAM_CHAT_9.
export const endings = ['', ...Array.from({ length: 8 }, (_, index) => `_${index + 2}`)];

/** The setting with the mods whose reports go to a place, for example TELEGRAM_MODS. */
export const modsName = kind => `${kind.settings[0].name.split('_')[0]}_MODS`;

/** The endings of the places that the author has filled in. */
export const findEndings = (kind, env) => endings.filter(ending => ending
  ? [modsName(kind), ...kind.settings.map(({ name }) => name)].some(name => env[name + ending])
  : env[kind.settings[0].name]);

export const openChannels = env => kinds.flatMap(kind => findEndings(kind, env).map(ending => openChannel(kind, env, ending)));

export function openChannel(kind, env, ending = '') {
  const names = findNames(kind, env, ending);
  const channel = kind.open(Object.fromEntries(Object.entries(names).map(([name, source]) => [name, env[source]])));
  const setting = modsName(kind) + ending;
  const mods = (env[setting] ?? '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
  const check = channel.check.bind(channel);
  return Object.assign(channel, {
    name: kind.name + ending.replace('_', ' '),
    mods,
    async check() {
      if (!mods.every(mod => /^[\w-]+(\.[\w-]+)+$/.test(mod))) return `${setting} must hold the packageId of each mod, such as author.mod, separated by commas.`;
      return (await check())?.replace(/\b[A-Z]+(?:_[A-Z]+)+\b/g, name => names[name] ?? name) ?? null;
    },
  });
}

/** Where each setting of a place comes from. Only the place itself must be new, the rest it can share with the first one. */
function findNames(kind, env, ending) {
  const [first] = kind.settings;
  // A second mail server has another sender too.
  const alone = !first.place && env[first.name + ending];
  return Object.fromEntries(kind.settings.map(({ name, place }) =>
    [name, env[name + ending] || place || alone || !env[name] ? name + ending : name]));
}

/** The channels that hear of a mod. What no channel is chosen for goes to all of them, so no report is lost. */
export function channelsFor(channels, mod) {
  const chosen = channels.filter(({ mods }) => !mods?.length || mod && mods.includes(mod.toLowerCase()));
  return chosen.length ? chosen : channels;
}
