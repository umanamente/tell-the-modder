// Every backend must pass these tests. Add a new one to the list.
import assert from 'node:assert/strict';
import { mkdtempSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { KvFiles } from '../cloudflare/storage.js';
import { SqlReports } from '../core/sql.js';
import { DiskFiles, openDatabase } from '../node/storage.js';
import { MemoryFiles, MemoryReports } from './memory.js';

function kv() {
  const values = new Map();
  return {
    async put(key, stream, { expirationTtl }) {
      assert.equal(expirationTtl, 90 * 86400);
      values.set(key, new Uint8Array(await new Response(stream).arrayBuffer()));
    },
    async get(key) { return values.get(key) ?? null; },
  };
}

const folder = () => mkdtempSync(join(tmpdir(), 'tell-the-modder-'));

const backends = {
  memory: () => ({ reports: new MemoryReports(), files: new MemoryFiles() }),
  // D1 is SQLite, so its queries run on the SQLite of Node.
  cloudflare: () => ({ reports: new SqlReports(openDatabase(':memory:')), files: new KvFiles(kv()) }),
  node: () => ({ reports: new SqlReports(openDatabase(':memory:')), files: new DiskFiles(folder()) }),
};

const limits = { perSender: 2, total: 3 };
const report = (changes = {}) => ({ day: '2026-12-26', sender: 'a', fingerprint: null, body: 'text', uploadKey: 'key', key: 'secret', ...changes });

for (const [name, create] of Object.entries(backends)) {
  test(`${name}: limits hold for one sender, for all senders and for one day`, async () => {
    const { reports } = create();
    assert.equal(await reports.add(report(), limits), 1);
    assert.equal(await reports.add(report(), limits), 2);
    assert.equal(await reports.add(report(), limits), null);
    assert.equal(await reports.add(report({ sender: 'b' }), limits), 3);
    assert.equal(await reports.add(report({ sender: 'c' }), limits), null);
    assert.equal(await reports.add(report({ day: '2026-12-27' }), limits), 4);
  });

  test(`${name}: a delivered report leaves the queue and its issue is found by the error`, async () => {
    const { reports } = create();
    const id = await reports.add(report({ fingerprint: 'ab' }), limits);
    assert.equal(await reports.findIssue('ab'), null);
    assert.deepEqual((await reports.unsent(5)).map(row => ({ ...row })), [{ id, body: 'text' }]);
    await reports.setIssue(id, 7);
    assert.deepEqual(await reports.unsent(5), []);
    assert.deepEqual({ ...await reports.findIssue('ab') }, { issue: 7, reports: 1 });
    assert.equal(await reports.findIssue('ab', 'other.mod'), null);
  });

  test(`${name}: an upload key works once and only for recent reports`, async () => {
    const { reports } = create();
    const id = await reports.add(report(), limits);
    assert.equal(await reports.takeUploadKey(id, 'wrong', '2026-12-25'), false);
    assert.equal(await reports.takeUploadKey(id, 'key', '2026-12-27'), false);
    assert.equal(await reports.takeUploadKey(id, 'key', '2026-12-25'), true);
    assert.equal(await reports.takeUploadKey(id, 'key', '2026-12-25'), false);
    await reports.returnUploadKey(id, 'key');
    assert.equal(await reports.takeUploadKey(id, 'key', '2026-12-25'), true);
  });

  test(`${name}: forgotten senders no longer count`, async () => {
    const { reports } = create();
    await reports.add(report(), limits);
    await reports.add(report(), limits);
    await reports.forgetSenders('2026-12-26');
    assert.equal(await reports.add(report(), limits), null);
    await reports.forgetSenders('2026-12-27');
    assert.equal(await reports.add(report(), limits), 3);
  });

  test(`${name}: the check before a report agrees with the limits`, async () => {
    const { reports } = create();
    assert.equal(await reports.accepts('2026-12-26', 'a', limits), true);
    await reports.add(report(), limits);
    await reports.add(report(), limits);
    assert.equal(await reports.accepts('2026-12-26', 'a', limits), false);
    assert.equal(await reports.accepts('2026-12-26', 'b', limits), true);
    await reports.add(report({ sender: 'b' }), limits);
    assert.equal(await reports.accepts('2026-12-26', 'c', limits), false);
    assert.equal(await reports.accepts('2026-12-27', 'c', limits), true);
  });

  test(`${name}: answers are counted and a report is found by its number`, async () => {
    const { reports } = create();
    const id = await reports.add(report(), limits);
    assert.deepEqual({ issue: null, key: 'secret' }, (({ issue, key }) => ({ issue, key }))(await reports.find(id)));
    assert.equal(await reports.find(id + 1), null);
    assert.equal(await reports.countAnswer(id, 2), true);
    assert.equal(await reports.countAnswer(id, 2), true);
    assert.equal(await reports.countAnswer(id, 2), false);
  });

  test(`${name}: recent reports have an issue, and named texts are kept`, async () => {
    const { reports } = create();
    await reports.add(report({ day: '2026-12-25' }), limits);
    const id = await reports.add(report(), limits);
    await reports.add(report(), limits);
    await reports.setIssue(1, 7);
    await reports.setIssue(id, 7);
    assert.deepEqual((await reports.recent('2026-12-26')).map(row => ({ ...row })), [{ id, issue: 7, key: 'secret' }]);
    assert.equal(await reports.load('a'), null);
    await reports.save('a', 'old');
    await reports.save('a', 'new');
    assert.equal(await reports.load('a'), 'new');
    assert.equal(await reports.keep('a', 'later'), 'new');
    assert.equal(await reports.keep('b', 'first'), 'first');
  });

  test(`${name}: the list of the author has the mod, the players and who wrote last`, async () => {
    const { reports } = create(), limits = { perSender: 9, total: 9 };
    for (const mod of ['test.farm', 'test.farm', 'test.rail']) await reports.add({ day: '2026-12-26', sender: 'a', fingerprint: null, mod, body: '{}', uploadKey: 'k', key: 'secret' }, limits);
    const [farm, rail, gone] = [await reports.addIssue('2026-12-26', 'Belt', 'a'), await reports.addIssue('2026-12-26', 'Rail', 'b'), await reports.addIssue('2026-12-26', 'Gone', 'c')];
    await reports.setIssue(1, farm, 'server');
    await reports.setIssue(2, farm, 'server');
    await reports.setIssue(3, rail, 'server');
    await reports.clearIssue(gone);
    await reports.addComment('2026-12-27', farm, 'Answer from the player of report 1\n\nRed');
    await reports.addComment('2026-12-27', farm, 'Report 2\n\nText');
    await reports.setState('2026-12-27', rail, 'fixed', '1.2');
    const list = async states => (await reports.listIssues(states, 'server', 9)).map(row => ({ ...row }));
    assert.deepEqual(await list(['received', 'accepted']), [
      { id: farm, day: '2026-12-27', title: 'Belt', state: 'received', version: null, mod: 'test.farm', reports: 2, answered: true }]);
    assert.deepEqual((await list(['received', 'fixed'])).map(({ id }) => id), [rail, farm]);
    assert.deepEqual({ ...await reports.countIssues() }, { received: 1, fixed: 1 });
    await reports.addComment('2026-12-27', farm, '/reply 1\nThanks');
    assert.equal((await list(['received']))[0].answered, false);
    const { created, mod, comments } = await reports.readIssue(farm, 'server');
    assert.deepEqual([created, mod, comments.length], ['2026-12-26', 'test.farm', 3]);
  });

  test(`${name}: files are returned unchanged`, async () => {
    const { files } = create();
    await files.put(1, new Response(new Uint8Array([1, 2, 3])).body, 90);
    assert.deepEqual([...new Uint8Array(await new Response(await files.get(1)).arrayBuffer())], [1, 2, 3]);
    assert.equal(await files.get(2), null);
  });
}

test('node: files are deleted when their time is over', async () => {
  const path = folder(), files = new DiskFiles(path);
  const stream = () => new Response(new Uint8Array([1])).body;
  await files.put(1, stream(), 90);
  await files.put(2, stream(), 90);
  utimesSync(join(path, '1.zip'), new Date(), new Date(Date.now() - 1000));
  await files.deleteExpired();
  assert.equal(await files.get(1), null);
  assert.notEqual(await files.get(2), null);
});
