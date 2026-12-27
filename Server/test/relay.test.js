import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { createRelay } from '../core/relay.js';
import { fence, issueTitle, parseReport } from '../core/report.js';
import { reportName } from '../core/status.js';
import { version } from '../core/version.js';
import { MemoryFiles, MemoryReports } from './memory.js';

const keyOf = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
let relay, reports, files, sent, issues, comments, githubDown, repository;

beforeEach(() => {
  sent = [];
  issues = [];
  comments = [];
  githubDown = false;
  repository = () => Response.json({ private: true, has_issues: true });
  reports = new MemoryReports();
  files = new MemoryFiles();
  relay = createRelay({ reports, files, settings: {
    repository: 'owner/reports', githubToken: 'token',
    perSenderDaily: 3, totalDaily: 5, archiveBytes: 1000, archiveDays: 90,
  } });
  globalThis.fetch = async (url, options) => {
    if (githubDown) return new Response('', { status: 503 });
    if (url.endsWith('/repos/owner/reports')) return repository();
    if (!options.method) return Response.json(url.includes('/comments?') ? comments : issues);
    sent.push({ url, data: JSON.parse(options.body) });
    return Response.json({ number: 100 + sent.length }, { status: 201 });
  };
});

const post = (data, address = '1.1.1.1') => relay.handle(new Request('https://relay.test/v1/reports', {
  method: 'POST', body: typeof data === 'string' ? data : JSON.stringify({ schema: 1, key: keyOf(reports.rows.length + 1), ...data }),
}), address);
const put = (id, key, bytes = new Uint8Array([1, 2, 3])) => relay.handle(new Request(`https://relay.test/v1/reports/${id}/archive`, {
  method: 'PUT', body: bytes, headers: { 'x-upload-key': key, 'content-length': String(bytes.length) },
}), '');
const link = () => sent[0].data.body.match(/https:\/\/relay\.test\S+key=\w+/)[0];

test('a report becomes an issue and its files open from the link', async () => {
  const answer = await post({ text: 'Harvest stays under the belt', gameVersion: '1.7.5041' });
  assert.equal(answer.status, 201);
  const { id, uploadKey } = await answer.json();
  assert.equal(sent[0].data.title, `[${id}] Harvest stays under the belt`);
  assert.equal((await put(id, uploadKey)).status, 201);
  assert.equal(files.files.get(id).days, 90);
  const file = await relay.handle(new Request(link()), '');
  assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [1, 2, 3]);
  assert.equal((await relay.handle(new Request(link().slice(0, -1) + 'x'), '')).status, 404);
});

test('an upload key works once, for its own report and within the size limit', async () => {
  const { id, uploadKey } = await (await post({ text: 'a' })).json();
  assert.equal((await put(id + 1, uploadKey)).status, 403);
  assert.equal((await put(id, 'wrong')).status, 403);
  assert.equal((await put(id, uploadKey, new Uint8Array(1001))).status, 413);
  assert.equal((await put(id, uploadKey)).status, 201);
  assert.equal((await put(id, uploadKey)).status, 403);
});

test('an interrupted upload may be repeated', async () => {
  const { id, uploadKey } = await (await post({ text: 'a' })).json();
  files.put = async () => { throw new Error('lost'); };
  assert.equal((await put(id, uploadKey)).status, 500);
  delete files.put;
  assert.equal((await put(id, uploadKey)).status, 201);
});

test('equal errors share one issue', async () => {
  await post({ firstError: 'NullReferenceException', fingerprint: 'ab12' });
  await post({ firstError: 'NullReferenceException', fingerprint: 'ab12', text: 'me too' });
  assert.equal(sent.length, 2);
  assert.match(sent[1].url, /issues\/101\/comments$/);
});

test('a sender above the daily limit is refused', async () => {
  for (let index = 0; index < 3; index++) assert.equal((await post({ text: 'a' })).status, 201);
  assert.equal((await post({ text: 'a' })).status, 429);
  assert.equal((await post({ text: 'a' }, '2.2.2.2')).status, 201);
});

test('a report survives a GitHub failure and is sent once later', async () => {
  githubDown = true;
  assert.equal((await post({ text: 'kept' })).status, 201);
  githubDown = false;
  await relay.hourly();
  await relay.hourly();
  assert.deepEqual(sent.map(({ data }) => /kept/.test(data.title)), [true, false]);
});

test('the address of a player is never stored', async () => {
  await post({ text: 'a' });
  assert.ok(!JSON.stringify(reports.rows).includes('1.1.1.1'));
});

const answer = (id, key, text) => relay.handle(new Request(`https://relay.test/v1/reports/${id}/messages`, {
  method: 'POST', body: text, headers: { 'x-reply-key': key },
}), '');

test('a player can answer only for the own report', async () => {
  await post({ text: 'a' });
  await post({ text: 'b' });
  assert.equal((await answer(1, keyOf(2), 'x')).status, 403);
  assert.equal((await answer(99, keyOf(1), 'x')).status, 403);
  assert.equal((await answer(1, keyOf(1), '/reply @someone the left one')).status, 201);
  assert.match(sent.at(-1).url, /issues\/101\/comments$/);
  assert.match(sent.at(-1).data.body, /^Answer from the player of report 1\n\n```text\n/);
  assert.equal((await answer(1, keyOf(1), ' ')).status, 400);
  for (let index = 0; index < 19; index++) await answer(1, keyOf(1), 'more');
  assert.equal((await answer(1, keyOf(1), 'more')).status, 429);
});

const issue = (number, changes) => ({ number, title: 'secret title', state: 'open', state_reason: null, labels: [{ name: 'player-report' }], milestone: null, ...changes });
const comment = (id, number, body) => ({ id, body, issue_url: `https://api.github.com/repos/owner/reports/issues/${number}` });
const statuses = async () => {
  await relay.hourly();
  return (await relay.handle(new Request('https://relay.test/v1/statuses'), '')).json();
};

// The same steps as in the game.
async function decrypt(key, text) {
  const data = Uint8Array.from(atob(text), letter => letter.charCodeAt(0));
  const secret = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`text:${key}`)), 'AES-GCM', false, ['decrypt']);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, secret, data.subarray(12))));
}

test('a player reads the replies to the own report only, and the file shows no text', async () => {
  await post({ text: 'player text' });
  await post({ text: 'player text' });
  issues = [issue(101), issue(102)];
  comments = ['internal note', '/reply Fixed', '/reply 1\nWhich arm?', '/reply 2 Other player', '/reply', '/replying']
    .map((body, index) => comment(index, 101, body)).reverse();
  const file = await statuses();
  const own = file.reports[await reportName(keyOf(1))];
  assert.deepEqual((await decrypt(keyOf(1), own.replies)).map(message => message.text), ['Fixed', 'Which arm?']);
  await assert.rejects(decrypt(keyOf(2), own.replies));
  assert.deepEqual(file.reports[await reportName(keyOf(2))], { issue: 102 });
  for (const text of ['player text', 'secret title', 'Fixed', 'internal', keyOf(1)]) assert.ok(!JSON.stringify(file).includes(text), text);
  assert.deepEqual(await statuses(), file);
});

test('the state follows from the issue, and only a public comment gives a title', async () => {
  const closed = (reason, changes) => ({ state: 'closed', state_reason: reason, ...changes });
  issues = [issue(1), issue(2, { labels: [{ name: 'accepted' }] }), issue(3, { labels: [{ name: 'accepted' }, { name: 'question' }] }),
    issue(4, closed('completed', { milestone: { title: '1.3.0' } })), issue(5, closed('completed')),
    issue(6, closed('not_planned')), issue(7, closed('duplicate'))];
  comments = [comment(1, 1, '/public Old'), comment(2, 1, '/public Arms skip a cell https://github.com/o/r/issues/9'), comment(3, 2, '/public Belt stops')];
  assert.deepEqual((await statuses()).issues.reverse(), [
    { issue: 1, state: 'received', title: 'Arms skip a cell', link: 'https://github.com/o/r/issues/9' },
    { issue: 2, state: 'accepted', title: 'Belt stops' }, { issue: 3, state: 'question' },
    { issue: 4, state: 'fixed', version: '1.3.0' }, { issue: 5, state: 'fixed' }, { issue: 6, state: 'declined' }, { issue: 7, state: 'duplicate' }]);
});

test('the last file stays when GitHub is unavailable', async () => {
  assert.equal((await relay.handle(new Request('https://relay.test/v1/statuses'), '')).status, 404);
  issues = [issue(1)];
  const file = await statuses();
  githubDown = true;
  await assert.rejects(relay.hourly());
  assert.deepEqual(await (await relay.handle(new Request('https://relay.test/v1/statuses'), '')).json(), file);
});

test('the health check tells whether a report would be accepted', async () => {
  const accepts = async address => (await (await relay.handle(new Request('https://relay.test/v1/health'), address)).json()).accepts;
  assert.equal(await accepts('1.1.1.1'), true);
  for (let index = 0; index < 3; index++) await post({ text: 'a' });
  assert.equal(await accepts('1.1.1.1'), false);
  assert.equal(await accepts('2.2.2.2'), true);
  for (let index = 0; index < 2; index++) await post({ text: 'a' }, '2.2.2.2');
  assert.equal(await accepts('3.3.3.3'), false);
});

test('invalid reports are refused', async () => {
  assert.equal((await post('not json')).status, 400);
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ schema: 2, text: 'a' })).status, 400);
  assert.equal((await post({ text: 5 })).status, 400);
  assert.equal((await post({ text: 'a', key: 'short' })).status, 400);
  assert.equal((await post({ text: 'a'.repeat(200000) })).status, 413);
  assert.equal(sent.length, 0);
});

test('player text cannot leave its fence or mention people', () => {
  assert.equal(fence('a ``` b'), '````text\na ``` b\n````');
  assert.ok(!issueTitle(1, parseReport({ schema: 1, text: '@someone #1 broken', key: keyOf(1) })).includes('@'));
});

const page = async () => (await relay.handle(new Request('https://relay.test/'), '')).text();
const accepts = async () => (await (await relay.handle(new Request('https://relay.test/v1/health'), '9.9.9.9')).json()).accepts;

test('the setup page says that the server is ready and shows the line for the mod', async () => {
  const text = await page();
  assert.match(text, /The server is ready/);
  assert.match(text, /&lt;server&gt;https:\/\/relay\.test&lt;\/server&gt;/);
  assert.ok(!text.includes('owner/reports') && !text.includes('token'));
});

for (const [name, answer, expected] of [
  ['a public repository', () => Response.json({ private: false, has_issues: true }), /is public/],
  ['switched off issues', () => Response.json({ private: true, has_issues: false }), /Issues/],
  ['a wrong token', () => new Response('', { status: 401 }), /GITHUB_TOKEN/],
  ['a wrong repository', () => new Response('', { status: 404 }), /REPOSITORY/],
]) test(`${name} is explained, and the game learns that reports are refused`, async () => {
  repository = answer;
  assert.match(await page(), expected);
  assert.equal(await accepts(), false);
});

test('a short failure of GitHub does not refuse reports', async () => {
  repository = () => new Response('', { status: 503 });
  assert.equal(await accepts(), true);
});

test('the first issue explains the server and shows that the token may write', async () => {
  let writable = false;
  const { fetch } = globalThis;
  globalThis.fetch = async (url, options) => options.method && !writable ? new Response('', { status: 403 }) : fetch(url, options);
  assert.match(await page(), /may not write issues/);
  writable = true;
  await reports.save('setup', JSON.stringify({ ...JSON.parse(await reports.load('setup')), time: 0 }));
  assert.match(await page(), /ready/);
  await relay.hourly();
  assert.equal(sent.length, 1);
  assert.match(sent[0].data.body, /\/reply/);
});

test('the author is warned once before the token expires', async () => {
  const inDays = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
  let expires = inDays(30);
  repository = () => Response.json({ private: true, has_issues: true }, { headers: { 'github-authentication-token-expiration': expires } });
  await relay.hourly();
  sent = [];
  expires = inDays(10);
  await relay.hourly();
  await relay.hourly();
  assert.equal(sent.length, 1);
  assert.match(sent[0].data.title, /expires on/);
});

test('the author hears once about a new version of the server', async () => {
  let latest = version + 1;
  const { fetch } = globalThis;
  globalThis.fetch = async (url, options) => url.startsWith('https://raw.githubusercontent.com/') ? new Response(`export const version = ${latest};`) : fetch(url, options);
  const tomorrow = async () => { const kept = JSON.parse(await reports.load('update')); await reports.save('update', JSON.stringify({ ...kept, day: '' })); };
  const told = () => sent.filter(({ data }) => /new version/.test(data.title)).length;
  await relay.hourly();
  await relay.hourly();
  await tomorrow();
  await relay.hourly();
  assert.equal(told(), 1);
  latest++;
  await tomorrow();
  await relay.hourly();
  assert.equal(told(), 2);
});

test('another tracker needs no GitHub', async () => {
  const opened = [], written = [];
  const tracker = {
    place: 'desk', welcome: 'Hello', renew: '',
    check: async () => ({ problem: null }),
    open: async (title, body) => opened.push({ title, body }),
    comment: async (issue, body) => { written.push({ issue, body }); },
    issues: async () => [{ issue: 2, state: 'fixed', version: '3' }],
    comments: async () => [{ id: 9, issue: 2, body: '/reply Thanks' }],
  };
  relay = createRelay({ reports, files, tracker, settings: { perSenderDaily: 3, totalDaily: 5, archiveBytes: 1000, archiveDays: 90 } });
  globalThis.fetch = async () => { throw new Error('no network'); };
  assert.equal(await accepts(), true);
  assert.equal((await post({ text: 'broken' })).status, 201);
  assert.deepEqual(opened.map(({ title }) => title), ['The report server is connected', '[1] broken']);
  assert.equal((await answer(1, keyOf(1), 'more')).status, 201);
  assert.equal(written[0].issue, 2);
  const file = await statuses();
  assert.deepEqual(file.issues, [{ issue: 2, state: 'fixed', version: '3' }]);
  assert.equal((await decrypt(keyOf(1), file.reports[await reportName(keyOf(1))].replies))[0].text, 'Thanks');
});

test('the issue names the mod, so one server can serve several mods', async () => {
  await post({ text: 'a', mod: 'owner.farm', modVersion: '1.2' });
  assert.match(sent[0].data.body, /Mod: owner\.farm 1\.2/);
});
