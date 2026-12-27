import { Desk, issueKey, issueLink, issueLinkInList, listKey, listLink, states } from './desk.js';
import { GitHubTracker, isChosen } from './github.js';
import { random, same, sign } from './keys.js';
import { notify, retryMessages } from './notify.js';
import { setupPage } from './pages.js';
import { issuePage, listPage } from './issue-pages.js';
import { answerBody, issueBody, issueTitle, parseReport, shortText } from './report.js';
import { checkSetup, readSetup } from './setup.js';
import { statusFile } from './status.js';
import { checkUpdate } from './update.js';
import { version } from './version.js';

const maxReportBytes = 128 * 1024;
// A popular error would otherwise fill its issue with hundreds of equal comments.
const maxCommentsPerIssue = 25;
// The channels hear of an error that comes back only at these numbers of reports.
const toldCounts = [2, 5, 10, 25, 100, 1000];
const maxAnswersPerReport = 20;
const maxAnswerLength = 4000;
// The game forgets its reports after the same time.
const statusDays = 120;

/**
 * The service without any hosting. A backend supplies the storage; cloudflare/storage.js is one.
 * The tracker is the place where the reports are kept, the channels tell the author about them.
 * Requests and responses are the standard Fetch API objects.
 */
export function createRelay({ reports, files, settings, channels = settings.channels ?? [], tracker = chooseTracker(settings, reports, channels) }) {
  const context = { reports, files, settings, channels, tracker };
  return {
    /** `later` takes work that the answer need not wait for. */
    async handle(request, address, later) {
      try {
        return await route(request, address, { ...context, later });
      } catch (error) {
        console.error(error.stack ?? String(error));
        return json(500, { error: 'internal' });
      }
    },
    async hourly() {
      await reports.forgetSenders(today(-1));
      await retryUnsent(context);
      await retryMessages(context);
      await tracker.forget?.();
      // Publishing needs the tracker, so the author first learns why it refuses.
      await checkSetup(context);
      await checkUpdate(context);
      await publish(context);
    },
  };
}

// Without a repository the server keeps the reports itself, if a channel can bring them to the author.
function chooseTracker(settings, reports, channels) {
  return isChosen(settings.repository) || !channels.length ? new GitHubTracker(settings) : new Desk(reports);
}

async function route(request, address, context) {
  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/') return setupPage(await readSetup(context, url.origin, 60), url.origin);
  if (request.method === 'GET' && url.pathname === '/v1/health') return health(address, context, url.origin);
  if (request.method === 'POST' && url.pathname === '/v1/reports') return createReport(request, address, context, url.origin);
  if (request.method === 'GET' && url.pathname === '/v1/statuses') return getStatuses(context);
  const archive = url.pathname.match(/^\/v1\/reports\/(\d{1,12})\/archive$/);
  if (archive && request.method === 'PUT') return putArchive(request, context, Number(archive[1]));
  if (archive && request.method === 'GET') return getArchive(context, Number(archive[1]), url.searchParams.get('key') ?? '');
  const messages = url.pathname.match(/^\/v1\/reports\/(\d{1,12})\/messages$/);
  if (messages && request.method === 'POST') return postAnswer(request, context, Number(messages[1]));
  const issue = url.pathname.match(/^\/issues(?:\/(\d{1,12}))?$/);
  if (issue && context.tracker.pages) return showIssues(request, context, url, issue[1] && Number(issue[1]));
  return json(404, { error: 'not-found' });
}

// The game asks this before the player writes, so nobody writes a report that is refused.
async function health(address, context, origin) {
  const { reports, settings } = context, day = today();
  const accepts = !(await readSetup(context, origin)).problem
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
  const uploadKey = random(16);
  const id = await reports.add(
    { day, sender, fingerprint: report.fingerprint || null, mod: report.mod, body: JSON.stringify({ report: text, origin }), uploadKey, key },
    limits(settings));
  if (id === null) return json(429, { error: 'too-many' });

  // The report is already stored. The hourly run repeats a failed delivery.
  try { await deliver(context, id, text, origin); } catch (error) { console.error(`Report ${id}: ${error.message}`); }
  return json(201, { id, uploadKey });
}

async function deliver(context, id, report, origin) {
  const { reports, tracker } = context;
  const archiveUrl = `${origin}/v1/reports/${id}/archive?key=${await sign(context, `archive:${id}`)}`;
  const body = issueBody(id, report, archiveUrl), title = issueTitle(id, report);
  const known = report.fingerprint ? await reports.findIssue(report.fingerprint, report.mod, tracker.place) : null;
  const issue = known?.issue ?? await tracker.open(title, body);
  if (known && known.reports < maxCommentsPerIssue) await tracker.comment(issue, body);
  await reports.setIssue(id, issue, tracker.place);

  const count = (known?.reports ?? 0) + 1;
  if (known && !toldCounts.includes(count)) return;
  await send(context, {
    kind: known ? 'repeat' : 'report', title,
    text: [known && `${count} reports about the same error.`, shortText(report)].filter(Boolean).join('\n\n'),
    links: [...await linkTo(context, origin, issue), { title: 'Files', url: archiveUrl }],
    issue, report: { id, ...report },
  }, report.mod);
}

async function linkTo(context, origin, issue) {
  const { tracker } = context;
  if (tracker.pages) return [{
    title: 'Open and answer', url: await issueLink(context, origin, issue), wide: await issueLinkInList(context, origin, issue),
  }];
  return tracker.link ? [{ title: 'Open the issue', url: tracker.link(issue) }] : [];
}

// A slow channel must not keep the player waiting.
async function send(context, message, mod) {
  const work = notify(context, message, mod);
  if (context.later) context.later(work); else await work;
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
  const [recent, issues, comments] = [await reports.recent(since, tracker.place), await tracker.issues(since), await tracker.comments(since)];
  await reports.save('statuses', JSON.stringify(await statusFile(recent, issues, comments)));
}

async function postAnswer(request, context, id) {
  const report = await context.reports.find(id);
  if (!report?.key || !same(request.headers.get('x-reply-key') ?? '', report.key)) return json(403, { error: 'forbidden' });
  const raw = await request.arrayBuffer();
  if (raw.byteLength > maxAnswerLength * 4) return json(413, { error: 'too-large' });
  const text = new TextDecoder().decode(raw).slice(0, maxAnswerLength).trim();
  if (!text) return json(400, { error: 'invalid' });
  if (report.issue === null || report.place !== context.tracker.place) return json(409, { error: 'no-issue' });
  if (!await context.reports.countAnswer(id, maxAnswersPerReport)) return json(429, { error: 'too-many' });
  await context.tracker.comment(report.issue, answerBody(id, text));
  await send(context, {
    kind: 'answer', title: `The player of report ${id} answered`, text,
    links: await linkTo(context, new URL(request.url).origin, report.issue), issue: report.issue, report: { id },
  }, report.mod);
  return json(201, { id });
}

// The pages of the author, for a tracker that has none of its own. The key in the address is the permission.
async function showIssues(request, context, url, issue) {
  const { tracker } = context;
  const allowed = same(url.searchParams.get('key') ?? '', await (issue === undefined ? listKey(context) : issueKey(context, issue)));
  if (!allowed) return json(404, { error: 'not-found' });
  if (issue === undefined) {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const names = ['open', 'closed', 'all'], shown = names.find(name => name === url.searchParams.get('show')) ?? 'open';
    const { issues, counts } = await tracker.list(shown);
    const links = Object.fromEntries(await Promise.all(names.map(async name => [name, await listLink(context, url.origin, name)])));
    return listPage({ issues: await Promise.all(issues.map(async entry => ({ ...entry, link: await issueLinkInList(context, url.origin, entry.id) }))), counts }, links, shown);
  }
  const entry = await tracker.read(issue);
  if (!entry) return json(404, { error: 'not-found' });
  if (request.method === 'GET') {
    const mayList = same(url.searchParams.get('all') ?? '', await listKey(context));
    return issuePage(entry, mayList && await listLink(context, url.origin));
  }
  if (request.method !== 'POST') return json(405, { error: 'method' });
  if (Number(request.headers.get('content-length') ?? 0) > maxReportBytes) return json(413, { error: 'too-large' });
  if (!await change(tracker, issue, new URLSearchParams(await request.text()))) return json(400, { error: 'invalid' });
  // The browser then loads the page itself, so a reload sends nothing twice.
  return new Response(null, { status: 303, headers: { location: `${url.pathname}${url.search}#last` } });
}

async function change(tracker, issue, form) {
  const text = name => (form.get(name) ?? '').replace(/\r\n?/g, '\n').trim();
  switch (form.get('action')) {
    // One button for both, so a written answer is never lost.
    case 'save': {
      const answer = text('text').slice(0, maxAnswerLength), report = text('report'), state = text('state');
      if (!/^\d{0,12}$/.test(report) || !Object.hasOwn(states, state)) return false;
      // The line feed keeps a number at the start of the answer from being read as the number of a report.
      if (answer) await tracker.comment(issue, `/reply${report && ` ${report}`}\n${answer}`);
      await tracker.setState(issue, state, text('version').slice(0, 40));
      return true;
    }
    case 'delete':
      await tracker.clear(issue);
      return true;
    default: return false;
  }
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

function json(status, data) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}
