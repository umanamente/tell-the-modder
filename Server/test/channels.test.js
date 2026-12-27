// The channels against copies of their services, and the pages of a server without GitHub.
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { afterEach, beforeEach, test } from 'node:test';
import { kinds, openChannels } from '../core/channels/index.js';
import { hmac } from '../core/keys.js';
import { readText } from '../core/issue-pages.js';
import { createRelay } from '../core/relay.js';
import { readSettings } from '../core/settings.js';
import { SqlReports } from '../core/sql.js';
import { openDatabase } from '../node/storage.js';
import { MemoryFiles } from './memory.js';

const telegram = { TELEGRAM_TOKEN: '1:abc', TELEGRAM_CHAT: '42' };
const discord = { DISCORD_WEBHOOK: 'https://discord.com/api/webhooks/1/abc' };
const webhook = { WEBHOOK_URL: 'https://desk.test/new?token=hidden', WEBHOOK_SECRET: 'salt' };
const report = { schema: 1, key: '0f8fad5b-d9cb-469f-a165-70867728950e', text: 'The <b>belt</b> stops @everyone', mod: 'test.farm', modVersion: '2', firstError: 'NullReferenceException' };

let calls, answers, reports, relay;

// `answers` replaces the usual answer of a service, by a part of the address.
beforeEach(() => {
  calls = [];
  answers = {};
  globalThis.fetch = async (url, options = {}) => {
    const call = { url: String(url), headers: options.headers, text: options.body, data: options.body && JSON.parse(options.body) };
    calls.push(call);
    const own = Object.entries(answers).find(([part]) => call.url.includes(part));
    if (own) return own[1](call);
    if (call.url.endsWith('/getChat')) return Response.json({ ok: true, result: { id: 42, type: 'private' } });
    if (call.url.startsWith('https://raw.')) return new Response('');
    if (call.url.includes('api.github.com')) {
      return options.method ? Response.json({ number: 101 }, { status: 201 }) : Response.json(/\/reports$/.test(call.url) ? { private: true, has_issues: true } : []);
    }
    return Response.json({ ok: true, result: [] });
  };
});

const start = env => {
  reports ??= new SqlReports(openDatabase(':memory:'));
  relay = createRelay({ reports, files: new MemoryFiles(), settings: readSettings(env) });
};
afterEach(() => { reports = undefined; });

const ask = (path, options) => relay.handle(new Request(new URL(path, 'https://relay.test'), options), '1.1.1.1');
const send = changes => ask('/v1/reports', { method: 'POST', body: JSON.stringify({ ...report, ...changes }) });
const page = async path => (await ask(path)).text();
const accepts = async () => (await (await ask('/v1/health')).json()).accepts;
const later = async () => { const kept = JSON.parse(await reports.load('setup')); await reports.save('setup', JSON.stringify({ ...kept, time: 0 })); };
const sentTo = part => calls.filter(({ url, data }) => url.includes(part) && data).map(({ data }) => data);
const buttons = message => Object.fromEntries(message.reply_markup.inline_keyboard.map(([{ text, url }]) => [text, url]));

test('Telegram alone is enough: greeting, report, answer on the page, state', async () => {
  start(telegram);
  assert.match(await page('/'), /The server is ready/);
  assert.equal((await send()).status, 201);
  const [greeting, message] = sentTo('sendMessage');
  assert.match(greeting.text, /^The report server is connected/);
  assert.equal(message.chat_id, '42');
  assert.match(message.text, /belt[^]*Mod: test\.farm 2[^]*First error:\nNullReference/);
  assert.equal(message.parse_mode, undefined);

  const address = buttons(message)['Open and answer'];
  const text = await page(address);
  assert.ok(text.includes('&lt;b&gt;belt&lt;/b&gt;') && !text.includes('<b>'));
  const change = form => ask(address, { method: 'POST', body: new URLSearchParams(form) });
  assert.equal((await change({ action: 'save', text: '3 belts\r\nare fixed', state: 'fixed', version: '2.1' })).status, 303);
  assert.equal((await change({ action: 'save', text: ' ', state: 'fixed', version: '2.1' })).status, 303);
  assert.equal((await page(address)).match(/You to/g).length, 1, 'a state needs no answer');
  assert.match(await page(address), /You to the player[^]*3 belts\nare fixed/);

  await relay.hourly();
  const file = await (await ask('/v1/statuses')).json();
  assert.deepEqual(file.issues, [{ issue: 1, state: 'fixed', version: '2.1' }]);
  assert.ok(Object.values(file.reports)[0].replies);

  const list = buttons(greeting)['All reports'];
  assert.match(await page(list), /Open 0[^]*Closed 1[^]*There are no open reports/);
  const closed = await page(`${list}&show=closed`);
  assert.match(closed, /href="https:\/\/relay\.test\/issues\/1\?key=\w+&amp;all=\w+">\[1\] The b belt[^]*test\.farm[^]*Fixed in 2\.1/);
  assert.equal((await ask('/v1/reports/1/messages', { method: 'POST', body: 'Thanks', headers: { 'x-reply-key': report.key } })).status, 201);
  assert.match(sentTo('sendMessage').at(-1).text, /The player of report 1 answered\n\nThanks/);
  assert.match(await page(address), /Player of report 1 answered[^]*Thanks/);
  assert.ok(!(await page(`${list}&show=closed`)).includes('The player answered'), 'a closed report waits for nobody');
  await change({ action: 'save', state: 'accepted' });
  assert.match(await page(list), /Open 1[^]*Accepted[^]*The player answered/);

  assert.equal((await change({ action: 'delete' })).status, 303);
  assert.ok(!(await page(address)).includes('belt'));
  assert.match(await page(`${list}&show=all`), /There are no reports/);
});

test('a page opens only with its own key, and refuses what it does not know', async () => {
  start(telegram);
  await accepts();
  await send();
  await send({ key: report.key.replace('0f', '1f') });
  const [first] = sentTo('sendMessage').slice(1).map(message => buttons(message)['Open and answer']);
  assert.equal((await ask(first)).status, 200);
  assert.equal((await ask(first.replace('issues/1', 'issues/2'))).status, 404);
  for (const path of ['/issues', '/issues?key=', '/issues/1', '/issues/99?key=x']) assert.equal((await ask(path)).status, 404);
  for (const form of [{}, { action: 'save', text: 'a' }, { action: 'save', state: 'constructor' }, { action: 'save', state: 'fixed', text: 'a', report: 'x' }]) {
    assert.equal((await ask(first, { method: 'POST', body: new URLSearchParams(form) })).status, 400);
  }
});

test('a channel beside GitHub links to the issue, and the server shows no pages', async () => {
  start({ ...telegram, REPOSITORY: 'owner/reports', GITHUB_TOKEN: 'token' });
  assert.equal(await accepts(), true);
  await send();
  const message = sentTo('sendMessage').at(-1);
  assert.equal(buttons(message)['Open the issue'], 'https://github.com/owner/reports/issues/101');
  assert.equal((await ask('/issues')).status, 404);
  assert.ok(calls.some(({ url }) => url.endsWith('owner/reports/issues')));
});

test('a broken channel beside GitHub does not stop reports, but the page names it', async () => {
  start({ ...telegram, REPOSITORY: 'owner/reports', GITHUB_TOKEN: 'token' });
  answers.getChat = () => Response.json({}, { status: 401 });
  assert.equal(await accepts(), true);
  assert.match(await page('/'), /server is ready[^]*Telegram: Telegram refuses the secret TELEGRAM_TOKEN/);
});

test('without GitHub the game learns when no channel works', async () => {
  start({ ...telegram, ...discord });
  answers.getChat = () => Response.json({}, { status: 400 });
  answers['discord.com'] = () => Response.json({}, { status: 404 });
  assert.equal(await accepts(), false);
  assert.match(await page('/'), /One step is missing/);
  delete answers['discord.com'];
  await later();
  assert.equal(await accepts(), true);
});

test('a message waits for its channel and arrives once', async () => {
  start(telegram);
  await accepts();
  answers.sendMessage = () => Response.json({}, { status: 502 });
  assert.equal((await send()).status, 201);
  delete answers.sendMessage;
  calls = [];
  const now = Date.now;
  try {
    await relay.hourly();
    assert.equal(sentTo('sendMessage').length, 0, 'the request may still deliver it');
    Date.now = () => now() + 3600000;
    await relay.hourly();
    await relay.hourly();
  } finally { Date.now = now; }
  assert.equal(sentTo('sendMessage').length, 1);
});

test('the same error does not flood a channel', async () => {
  start({ ...telegram, PER_SENDER_DAILY: '100' });
  await accepts();
  for (let index = 0; index < 12; index++) await send({ fingerprint: 'ab', key: report.key.replace('0f8f', `0${String(index).padStart(3, '0')}`) });
  const told = sentTo('sendMessage').slice(1).map(({ text }) => text.match(/(\d+) reports about the same error/)?.[1]);
  assert.deepEqual(told, [undefined, '2', '5', '10']);
});

test('Telegram: the bot tells the number of the chat once, and only to that chat', async () => {
  start({ TELEGRAM_TOKEN: '1:abc' });
  let updates = [{ update_id: 7, message: { chat: { id: 42 } } }, { update_id: 8, message: { chat: { id: 42 } } }];
  answers.getUpdates = ({ data }) => {
    if (data.offset) updates = [];
    return Response.json({ ok: true, result: updates });
  };
  assert.match(await page('/'), /TELEGRAM_CHAT is missing/);
  assert.equal(sentTo('sendMessage').length, 1);
  assert.match(sentTo('sendMessage')[0].text, /The number of this chat is 42/);
  assert.ok(!(await page('/')).includes('42'));
  await later();
  await page('/');
  assert.equal(sentTo('sendMessage').length, 1);
});

test('Telegram: a public group is refused, a moved group is followed, a long report is cut', async () => {
  const [channel] = openChannels(telegram);
  answers.getChat = () => Response.json({ result: { type: 'supergroup', username: 'farm' } });
  assert.match(await channel.check(), /public/);
  answers.sendMessage = ({ data }) => data.chat_id === '42' ? Response.json({ parameters: { migrate_to_chat_id: -100 } }, { status: 400 }) : Response.json({ ok: true });
  await channel.send({ title: 'a', text: 'b'.repeat(9000), links: [] });
  assert.equal(calls.at(-1).data.chat_id, -100);
  assert.equal(calls.at(-1).data.text.length, 4096);
});

test('Discord: the text of a player stays in a fence, and a forum gets a title', async () => {
  start(discord);
  await send({ text: '``` @everyone [a](https://bad.test)' });
  const { embeds: [embed], allowed_mentions: mentions } = sentTo('discord.com').at(-1);
  assert.match(embed.description, /^````text\n[^]*\n````\n\n\[Open and answer\]\(https:\/\/relay\.test/);
  assert.deepEqual(mentions, { parse: [] });
  answers['discord.com'] = ({ data }) => data.thread_name ? Response.json({}) : Response.json({ code: 220001 }, { status: 400 });
  await openChannels(discord)[0].send({ title: 'Belt', text: '', links: [] });
  assert.equal(sentTo('discord.com').at(-1).thread_name, 'Belt');
});

test('Webhook: the program gets the whole report with a signature, and no key of the player', async () => {
  start(webhook);
  await send({ contact: 'me@home.test' });
  const { data, text, headers } = calls.findLast(({ url }) => url.startsWith('https://desk.test'));
  assert.equal(headers['x-signature'], `sha256=${await hmac('salt', text)}`);
  assert.deepEqual([data.schema, data.kind, data.issue, data.report.id, data.report.contact], [1, 'report', 1, 1, 'me@home.test']);
  assert.ok(!text.includes(report.key));
});

test('no secret of a channel is on the public page or in the kept state', async () => {
  start({ ...webhook, ...discord, TELEGRAM_TOKEN: 'wrong/../token' });
  answers['desk.test'] = () => new Response('', { status: 500 });
  const text = await page('/') + await reports.load('setup');
  for (const secret of ['hidden', 'webhooks/1', 'salt', 'wrong/']) assert.ok(!text.includes(secret), secret);
});

test('every channel names its settings and explains a wrong value', async () => {
  for (const kind of kinds) {
    assert.ok(kind.name && kind.about && kind.settings.length);
    for (const { name, question } of kind.settings) assert.ok(/^[A-Z_]+$/.test(name) && question);
    const [channel] = openChannels({ [kind.settings[0].name]: 'x' });
    assert.match(await channel.check(), new RegExp(kind.settings[0].name));
  }
});

// A mail server with the answers of a real one. It keeps the letters.
async function mailServer(handle = () => null) {
  const letters = [], lines = [];
  const server = createServer(socket => {
    let data = null, rest = '';
    socket.on('error', () => {});
    socket.write('220 mail.test\r\n');
    socket.on('data', part => {
      rest += part;
      for (let end; (end = rest.indexOf('\r\n')) >= 0;) {
        const line = rest.slice(0, end);
        rest = rest.slice(end + 2);
        if (data) {
          if (line !== '.') { data.push(line); continue; }
          letters.push(data);
          data = null;
          socket.write('250 taken\r\n');
          continue;
        }
        lines.push(line);
        if (line === 'DATA') data = [];
        socket.write(handle(line) ?? (line === 'DATA' ? '354 go\r\n' : line.startsWith('EHLO') ? '250-mail.test\r\n250 AUTH LOGIN\r\n' : '250 ok\r\n'));
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { letters, lines, close: () => server.close(), address: `smtp://127.0.0.1:${server.address().port}` };
}

const decode = text => Buffer.from(text, 'base64').toString();

test('E-mail: a letter arrives whole, and a player cannot add a line to its head', async () => {
  const server = await mailServer();
  try {
    start({ MAIL_SERVER: server.address, MAIL_TO: 'author@farm.test' });
    assert.equal(await accepts(), true);
    await send({ text: 'Лента стоит 🐞 '.repeat(8) + '\n.\r\nBcc: all@bad.test' });
    const letter = server.letters.at(-1), body = letter.indexOf('');
    assert.ok(letter.every(line => line.length <= 78 && line !== '.'));
    assert.ok(!letter.some(line => line.startsWith('Bcc')));
    const subject = letter.slice(0, body).join('\n').match(/Subject: ([^]*?)\n(?! )/)[1];
    assert.match([...subject.matchAll(/\?B\?(.*?)\?=/g)].map(([, word]) => decode(word)).join(''), /^\[1\] Лента стоит 🐞 Лента/);
    assert.match(decode(letter.slice(body).join('')), /\r\n\.\r\nBcc[^]*Open and answer:\r\nhttps:\/\/relay\.test\/issues\/1\?key=/);
    assert.ok(server.lines.includes('RCPT TO:<author@farm.test>'));
  } finally { server.close(); }
});

test('E-mail: wrong settings and a dead server are explained', async () => {
  const check = env => openChannels({ MAIL_TO: 'a@b.test', ...env })[0].check();
  assert.match(await check({ MAIL_SERVER: 'smtp://user:word@mail.test' }), /smtps/);
  assert.match(await check({ MAIL_SERVER: 'smtp://mail.test', MAIL_TO: 'a@b.test>\r\nDATA' }), /MAIL_TO/);
  const server = await mailServer(line => line.startsWith('EHLO') ? '535 no\r\n' : null);
  assert.match(await check({ MAIL_SERVER: server.address }), /refuses the name or the password/);
  server.close();
  await assert.rejects(check({ MAIL_SERVER: server.address }), /does not answer/);
  start({ MAIL_SERVER: server.address, MAIL_TO: 'a@b.test' });
  assert.match(await page('/'), /The mail server does not answer/);
});

test('an issue number of another repository is not mixed up', async () => {
  start({ REPOSITORY: 'owner/reports', GITHUB_TOKEN: 'token' });
  await send({ fingerprint: 'ab' });
  start(telegram);
  await send({ fingerprint: 'ab', key: report.key.replace('0f', '1f') });
  await relay.hourly();
  const file = await (await ask('/v1/statuses')).json();
  assert.deepEqual([file.issues.length, Object.keys(file.reports).length], [1, 1]);
});

test('a text of a player stays in its own part', () => {
  assert.deepEqual(readText('Report 1\n\n### A\n\n````text\n### x\n```\n[a](https://bad.test)\n</details>\n````\n\n[Files](https://a.test/b?c=1&d=2). Text'), {
    parts: [{ title: 'A', text: '### x\n```\n[a](https://bad.test)\n</details>' }], links: [{ title: 'Files', url: 'https://a.test/b?c=1&d=2' }],
  });
});

test('with several players the page offers whom to answer, first the one who answered', async () => {
  start({ ...telegram, PER_SENDER_DAILY: '100' });
  await accepts();
  await send({ fingerprint: 'ab' });
  await send({ fingerprint: 'ab', key: report.key.replace('0f', '1f'), text: 'Me too' });
  const address = buttons(sentTo('sendMessage')[1])['Open and answer'];
  assert.match(await page(address), /Report 2, the same error from another player[^]*Me too[^]*<option value="" selected>All players/);
  await ask('/v1/reports/2/messages', { method: 'POST', body: 'The red one', headers: { 'x-reply-key': report.key.replace('0f', '1f') } });
  assert.match(await page(address), /<option value="2" selected>Only the player of report 2/);
});

test('one report goes to GitHub and to every channel at once, and a dead one stops no other', async () => {
  const server = await mailServer();
  try {
    start({ ...telegram, ...discord, ...webhook, MAIL_SERVER: server.address, MAIL_TO: 'author@farm.test', REPOSITORY: 'owner/reports', GITHUB_TOKEN: 'token' });
    assert.equal(await accepts(), true);
    calls = [];
    const letters = server.letters.length;
    answers['discord.com'] = () => Response.json({}, { status: 500 });
    assert.ok((await send()).ok);
    assert.equal(calls.filter(({ url, data }) => url.endsWith('owner/reports/issues') && data).length, 1);
    assert.equal(sentTo('sendMessage').length, 1);
    assert.equal(sentTo('desk.test').length, 1);
    assert.equal(server.letters.length, letters + 1);
  } finally { server.close(); }
});

test('several places of one kind share the token, and each hears only of its mods', async () => {
  start({ ...telegram, TELEGRAM_MODS: 'Test.Farm, test.mill', TELEGRAM_CHAT_2: '43', TELEGRAM_MODS_2: 'test.rail', DISCORD_WEBHOOK_3: discord.DISCORD_WEBHOOK });
  assert.equal(await accepts(), true);
  // The channels work at the same time, so either may be first.
  const greetings = sentTo('sendMessage').sort((a, b) => a.chat_id - b.chat_id);
  assert.deepEqual(greetings.map(({ chat_id: chat }) => chat), ['42', '43']);
  assert.match(greetings[1].text, /for test\.rail/);
  assert.deepEqual(buttons(greetings[1]), {}, 'the page with all reports is not for one mod');
  const chats = async changes => {
    calls = [];
    await send(changes);
    return [...sentTo('sendMessage').map(({ chat_id: chat }) => chat), ...sentTo('discord.com').map(() => 'discord')];
  };
  assert.deepEqual(await chats({ mod: 'TEST.farm' }), ['42', 'discord']);
  assert.deepEqual(await chats({ mod: 'test.rail' }), ['43', 'discord']);
  assert.deepEqual(await chats({ mod: 'test.other' }), ['discord']);
  await chats({ mod: 'test.rail' });
  const narrow = buttons(sentTo('sendMessage')[0])['Open and answer'], wide = sentTo('discord.com')[0].embeds[0].description.match(/\]\((https:[^)]*issues[^)]*)\)/)[1];
  assert.ok(!narrow.includes('all=') && !(await page(narrow)).includes('All reports'), 'who reads one mod does not get the list');
  assert.match(await page(wide), /<a href="https:\/\/relay\.test\/issues\?key=\w+">All reports/);
  assert.ok(!(await page(`${narrow}&all=x`)).includes('All reports'));
});

test('the answer of a player goes to the readers of the mod', async () => {
  start({ ...telegram, TELEGRAM_MODS: 'test.farm', TELEGRAM_CHAT_2: '43', TELEGRAM_MODS_2: 'test.rail' });
  await accepts();
  const { id } = await (await send({ mod: 'test.rail' })).json();
  calls = [];
  await ask(`/v1/reports/${id}/messages`, { method: 'POST', body: 'It is the red one', headers: { 'x-reply-key': report.key } });
  assert.deepEqual(sentTo('sendMessage').map(({ chat_id: chat }) => chat), ['43']);
});

test('a mod without a reader reaches everybody, and the same error of two mods makes two issues', async () => {
  start({ ...telegram, TELEGRAM_MODS: 'test.farm', TELEGRAM_CHAT_2: '43', TELEGRAM_MODS_2: 'test.rail', PER_SENDER_DAILY: '100' });
  await accepts();
  calls = [];
  await send({ mod: 'test.other' });
  assert.equal(sentTo('sendMessage').length, 2);
  calls = [];
  await send({ mod: 'test.farm', fingerprint: 'ab' });
  await send({ mod: 'test.rail', fingerprint: 'ab' });
  assert.deepEqual(sentTo('sendMessage').map(({ chat_id: chat }) => chat), ['42', '43']);
});

test('a problem names the setting with its number', async () => {
  const problem = env => openChannels(env).at(-1).check();
  assert.equal(openChannels({ ...telegram, TELEGRAM_CHAT_2: '43' })[1].name, 'Telegram 2');
  assert.equal(await problem({ ...telegram, TELEGRAM_MODS_2: 'My Mod' }), 'TELEGRAM_MODS_2 must hold the packageId of each mod, such as author.mod, separated by commas.');
  assert.match(await problem({ ...telegram, TELEGRAM_MODS_2: 'test.rail' }), /TELEGRAM_CHAT_2 is missing/);
  assert.match(await problem({ TELEGRAM_CHAT_2: '43' }), /TELEGRAM_TOKEN_2 must look like/);
  assert.match(await problem({ ...discord, DISCORD_MODS_2: 'test.rail' }), /DISCORD_WEBHOOK_2 must look like/);
  assert.match(await problem({ MAIL_SERVER: 'smtps://mail.test', MAIL_TO: 'a@farm.test', MAIL_SERVER_2: 'x', MAIL_TO_2: 'b@farm.test' }), /MAIL_SERVER_2 must look like/);
});

test('a message for the second chat waits for that chat', async () => {
  start({ ...telegram, TELEGRAM_CHAT_2: '43' });
  await accepts();
  answers.sendMessage = ({ data }) => data.chat_id === '43' ? Response.json({}, { status: 502 }) : Response.json({ ok: true });
  await send();
  delete answers.sendMessage;
  calls = [];
  const now = Date.now;
  try {
    Date.now = () => now() + 3600000;
    await relay.hourly();
  } finally { Date.now = now; }
  assert.deepEqual(sentTo('sendMessage').map(({ chat_id: chat }) => chat), ['43']);
});
