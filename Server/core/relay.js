import { GitHubTracker } from './github.js';
import { answerBody, issueBody, issueTitle, parseReport } from './report.js';
import { checkSetup, readSetup, setupPage } from './setup.js';
import { statusFile } from './status.js';
import { checkUpdate } from './update.js';
import { version } from './version.js';

const maxReportBytes = 128 * 1024;
// A popular error would otherwise fill its issue with hundreds of equal comments.
const maxCommentsPerIssue = 25;
const maxAnswersPerReport = 20;
const maxAnswerLength = 4000;
// The game forgets its reports after the same time.
const statusDays = 120;

/**
 * The service without any hosting. A backend supplies the storage; cloudflare/storage.js is one.
 * The tracker is the place where the author reads the reports.
 * Requests and responses are the standard Fetch API objects.
 */
export function createRelay({ reports, files, settings, tracker = new GitHubTracker(settings) }) {
  const context = { reports, files, settings, tracker };
  return {
    async handle(request, address) {
      try {
        return await route(request, address, context);
      } catch (error) {
        console.error(error.stack ?? String(error));
        return json(500, { error: 'internal' });
      }
    },
    async hourly() {
      await reports.forgetSenders(today(-1));
      await retryUnsent(context);
      // Publishing needs the tracker, so the author first learns why it refuses.
      await checkSetup(context);
      await checkUpdate(context);
      await publish(context);
    },
  };
}

async function route(request, address, context) {
  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/') return html(setupPage(await readSetup(context, 60), url.origin));
  if (request.method === 'GET' && url.pathname === '/v1/health') return health(address, context);
  if (request.method === 'POST' && url.pathname === '/v1/reports') return createReport(request, address, context, url.origin);
  if (request.method === 'GET' && url.pathname === '/v1/statuses') return getStatuses(context);
  const archive = url.pathname.match(/^\/v1\/reports\/(\d{1,12})\/archive$/);
  if (archive && request.method === 'PUT') return putArchive(request, context, Number(archive[1]));
  if (archive && request.method === 'GET') return getArchive(context, Number(archive[1]), url.searchParams.get('key') ?? '');
  const messages = url.pathname.match(/^\/v1\/reports\/(\d{1,12})\/messages$/);
  if (messages && request.method === 'POST') return postAnswer(request, context, Number(messages[1]));
  return json(404, { error: 'not-found' });
}

// The game asks this before the player writes, so nobody writes a report that is refused.
async function health(address, context) {
  const { reports, settings } = context, day = today();
  const accepts = !(await readSetup(context)).problem
    && await reports.accepts(day, await senderHash(context, day, address), limits(settings));
  return json(200, { ok: true, accepts, archiveBytes: settings.archiveBytes, version });
}

async function createReport(request, address, context, origin) {
  const { reports, settings } = context;
  if (Number(request.headers.get('content-length') ?? 0) > maxReportBytes) return json(413, { error: 'too-large' });
  const raw = await request.arrayBuffer();
  if (raw.byteLength > maxReportBytes) return json(413, { error: 'too-large' });
  let report = null;
  try { report = parseReport(JSON.parse(new TextDecoder().decode(raw))); } catch { /* reported below */ }
  if (!report) return json(400, { error: 'invalid' });

  const day = today();
  const sender = await senderHash(context, day, address);
  const { key, ...text } = report;
  const uploadKey = hex(crypto.getRandomValues(new Uint8Array(16)));
  const id = await reports.add(
    { day, sender, fingerprint: report.fingerprint || null, body: JSON.stringify({ report: text, origin }), uploadKey, key },
    limits(settings));
  if (id === null) return json(429, { error: 'too-many' });

  // The report is already stored. The hourly run repeats a failed delivery.
  try { await deliver(context, id, text, origin); } catch (error) { console.error(`Report ${id}: ${error.message}`); }
  return json(201, { id, uploadKey });
}

async function deliver(context, id, report, origin) {
  const { reports, tracker } = context;
  const archiveUrl = `${origin}/v1/reports/${id}/archive?key=${await sign(context, `archive:${id}`)}`;
  const body = issueBody(id, report, archiveUrl);
  const known = report.fingerprint ? await reports.findIssue(report.fingerprint) : null;
  if (known) {
    if (known.reports < maxCommentsPerIssue) await tracker.comment(known.issue, body);
    return reports.setIssue(id, known.issue);
  }
  return reports.setIssue(id, await tracker.open(issueTitle(id, report), body));
}

async function putArchive(request, { reports, files, settings }, id) {
  const size = Number(request.headers.get('content-length'));
  if (!Number.isInteger(size) || size <= 0) return json(411, { error: 'length-required' });
  if (size > settings.archiveBytes) return json(413, { error: 'too-large' });
  const key = request.headers.get('x-upload-key') ?? '';
  if (!key || !await reports.takeUploadKey(id, key, today(-1))) return json(403, { error: 'forbidden' });
  try {
    await files.put(id, request.body, settings.archiveDays);
  } catch (error) {
    // An interrupted upload may be repeated.
    await reports.returnUploadKey(id, key);
    throw error;
  }
  return json(201, { id });
}

async function getArchive(context, id, key) {
  const file = same(key, await sign(context, `archive:${id}`)) ? await context.files.get(id) : null;
  if (!file) return json(404, { error: 'not-found' });
  return new Response(file, {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="report-${id}.zip"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
}

// The game reads this file. A mod with many players can publish a copy, see <statuses> in the guide.
async function getStatuses({ reports }) {
  const text = await reports.load('statuses');
  if (text === null) return json(404, { error: 'not-found' });
  return new Response(text, { headers: { 'content-type': 'application/json' } });
}

async function publish({ reports, tracker }) {
  const since = today(-statusDays);
  const [recent, issues, comments] = [await reports.recent(since), await tracker.issues(since), await tracker.comments(since)];
  await reports.save('statuses', JSON.stringify(await statusFile(recent, issues, comments)));
}

async function postAnswer(request, context, id) {
  const report = await context.reports.find(id);
  if (!report?.key || !same(request.headers.get('x-reply-key') ?? '', report.key)) return json(403, { error: 'forbidden' });
  const raw = await request.arrayBuffer();
  if (raw.byteLength > maxAnswerLength * 4) return json(413, { error: 'too-large' });
  const text = new TextDecoder().decode(raw).slice(0, maxAnswerLength).trim();
  if (!text) return json(400, { error: 'invalid' });
  if (report.issue === null) return json(409, { error: 'no-issue' });
  if (!await context.reports.countAnswer(id, maxAnswersPerReport)) return json(429, { error: 'too-many' });
  await context.tracker.comment(report.issue, answerBody(id, text));
  return json(201, { id });
}

async function retryUnsent(context) {
  for (const { id, body } of await context.reports.unsent(20)) {
    const { report, origin } = JSON.parse(body);
    try { await deliver(context, id, report, origin); } catch (error) {
      console.error(`Report ${id}: ${error.message}`);
      return;
    }
  }
}

// The address itself is never stored. The hash changes every day.
const senderHash = (context, day, address) => sign(context, `sender:${day}:${address}`);
const limits = settings => ({ perSender: settings.perSenderDaily, total: settings.totalDaily });
const today = (shift = 0) => new Date(Date.now() + shift * 86400000).toISOString().slice(0, 10);
const hex = bytes => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');

// The server makes its own key on first use, so the author has one secret less to set up.
async function sign(context, text) {
  context.key ??= context.reports.keep('signing-key', hex(crypto.getRandomValues(new Uint8Array(32))));
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(await context.key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
}

function same(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

const html = text => new Response(text, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } });

function json(status, data) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}
