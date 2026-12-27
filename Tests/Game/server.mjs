// The real service of the report server with storage in memory and a pretended GitHub.
// node server.mjs <folder Server> <log file>
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { appendFileSync } from 'node:fs';
const root = pathToFileURL(process.argv[2] + '/').href, log = process.argv[3];
const { createRelay } = await import(root + 'core/relay.js');
const { MemoryReports, MemoryFiles } = await import(root + 'test/memory.js');
const files = new MemoryFiles();
globalThis.fetch = async (url, options) => {
  appendFileSync(log, `${options.method ?? 'GET'} ${url}\n${options.body ? Object.values(JSON.parse(options.body)).join('\n') : ''}\n\n`);
  if (url.endsWith('/repos/o/r')) return Response.json({ private: true, has_issues: true });
  if (url.includes('/comments?')) return Response.json([{ id: 501, body: '/reply Thank you! Which output cell did you choose?', issue_url: 'issues/7' }]);
  if (!options.method) return Response.json([{ number: 7, state: 'closed', state_reason: 'completed', labels: [], milestone: { title: '1.3.0' } }]);
  return Response.json({ number: 7 });
};
const relay = createRelay({ reports: new MemoryReports(), files, settings: { repository: 'o/r', githubToken: 't', perSenderDaily: 50, totalDaily: 200, archiveBytes: 10485760, archiveDays: 90 } });
createServer(async (req, res) => {
  if (req.url === '/hourly') { await relay.hourly(); return res.end(); }
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const answer = await relay.handle(new Request('http://127.0.0.1:8799' + req.url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), 'local');
  const out = Buffer.from(await answer.arrayBuffer());
  appendFileSync(log, `## ${req.method} ${req.url} ${body.length} bytes -> ${answer.status}\n`);
  res.writeHead(answer.status, Object.fromEntries(answer.headers)); res.end(out);
}).listen(8799, '127.0.0.1');
