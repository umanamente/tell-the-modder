// What published versions of the mod send and read. Players and authors update at different times, so these tests
// are never changed to fit the server. A new version of the mod only adds a test. The rules are in Docs/Protocol.md.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { createRelay } from '../core/relay.js';
import { MemoryFiles, MemoryReports } from './memory.js';

let relay, sent;

beforeEach(() => {
  sent = [];
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/repos/owner/reports')) return Response.json({ private: true, has_issues: true });
    if (!options.method) return Response.json([]);
    sent.push(JSON.parse(options.body));
    return Response.json({ number: 100 + sent.length }, { status: 201 });
  };
  relay = createRelay({ reports: new MemoryReports(), files: new MemoryFiles(), settings: {
    repository: 'owner/reports', githubToken: 'token', perSenderDaily: 5, totalDaily: 200, archiveBytes: 1000, archiveDays: 90 } });
});

const ask = (path, options) => relay.handle(new Request('https://relay.test' + path, options), '1.1.1.1');

const first = {
  schema: 1, key: '0f8fad5b-d9cb-469f-a165-70867728950e', text: 'The machine stopped.', contact: '', steam: '', mod: 'test.farm', modVersion: '2.3.4',
  gameVersion: '1.7.5041 rev1', system: 'Windows 11', language: 'English', selected: 'TestFarm_Machine (125, 0, 125)',
  firstError: 'Test Farm: System.InvalidOperationException', fingerprint: '00112233aabbccdd', summary: '== Game ==',
};

test('version 1 of the mod: the whole way of a report', async () => {
  const health = await (await ask('/v1/health')).json();
  assert.equal(health.accepts, true);
  const answer = await ask('/v1/reports', { method: 'POST', body: JSON.stringify(first) });
  assert.equal(answer.status, 201);
  const { id, uploadKey } = await answer.json();
  assert.ok(Number.isInteger(id) && typeof uploadKey === 'string');
  const file = await ask(`/v1/reports/${id}/archive`, { method: 'PUT', body: new Uint8Array([1]), headers: { 'x-upload-key': uploadKey, 'content-length': '1' } });
  assert.equal(file.status, 201);
  assert.equal((await ask(`/v1/reports/${id}/messages`, { method: 'POST', body: 'Left', headers: { 'x-reply-key': first.key } })).status, 201);
  await relay.hourly();
  const statuses = await (await ask('/v1/statuses')).json();
  assert.ok(Array.isArray(statuses.issues) && typeof statuses.reports === 'object');
});

test('a later version of the mod: unknown fields do no harm, and "more" is shown', async () => {
  const answer = await ask('/v1/reports', { method: 'POST', body: JSON.stringify({ ...first, future: { a: [1] },
    more: [{ title: 'Loaded <b>layout', text: 'grid ``` @someone' }, { title: 'x' }, 5, null, { title: '!', text: 'a' }] }) });
  assert.equal(answer.status, 201);
  const { body } = sent.at(-1);
  assert.match(body, /### Loaded {2}b layout\n\n````text\ngrid ``` @someone\n````/);
  assert.ok(!body.includes('undefined') && !body.includes('[object'));
  assert.equal((await ask('/v1/reports', { method: 'POST', body: JSON.stringify({ ...first, more: 'text' }) })).status, 201);
});
