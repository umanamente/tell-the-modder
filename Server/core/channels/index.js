// The ways to tell the author about a report. A new one is a file here and a line in this list,
// see "Add a channel" in Docs/Protocol.md. A channel is on when its first setting is filled in.
import { discord } from './discord.js';
import { mail } from './mail.js';
import { telegram } from './telegram.js';
import { webhook } from './webhook.js';

export const kinds = [telegram, discord, mail, webhook];

export const openChannels = env => kinds.filter(kind => env[kind.settings[0].name]).map(kind => Object.assign(kind.open(env), { name: kind.name }));
