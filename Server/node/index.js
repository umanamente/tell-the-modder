// The report server on a computer of your own. It needs nothing but Node.js.
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createRelay } from '../core/relay.js';
import { readSettings } from '../core/settings.js';
import { SqlReports } from '../core/sql.js';
import { DiskFiles, openDatabase } from './storage.js';

const { env } = process;
const folder = env.DATA || 'data';
const port = Number(env.PORT || 8787);
const settings = readSettings(env);

mkdirSync(folder, { recursive: true });
const database = openDatabase(join(folder, 'reports.db'));
const files = new DiskFiles(join(folder, 'files'));
const relay = createRelay({
  reports: new SqlReports(database),
  files,
  settings,
});

const server = createServer(async (incoming, outgoing) => {
  try {
    const response = await answer(incoming);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (!response.body) return outgoing.end();
    Readable.fromWeb(response.body).on('error', () => outgoing.destroy()).pipe(outgoing);
  } catch (error) {
    console.error(error.stack ?? String(error));
    if (!outgoing.headersSent) outgoing.writeHead(500);
    outgoing.end();
  }
});

async function answer(incoming) {
  const hasBody = incoming.method !== 'GET' && incoming.method !== 'HEAD';
  // Cloudflare limits a request itself. Here nobody else keeps a large one out of the memory.
  if (hasBody && !incoming.headers['content-length']) return new Response(null, { status: 411, headers: { connection: 'close' } });
  if (Number(incoming.headers['content-length'] ?? 0) > Math.max(settings.archiveBytes, 1 << 20)) return new Response(null, { status: 413, headers: { connection: 'close' } });
  const origin = env.DOMAIN ? `https://${env.DOMAIN}` : `http://${incoming.headers.host}`;
  const request = new Request(origin + incoming.url, {
    method: incoming.method,
    headers: Object.entries(incoming.headers).map(([name, value]) => [name, String(value)]),
    ...hasBody && { body: Readable.toWeb(incoming), duplex: 'half' },
  });
  return relay.handle(request, addressOf(incoming), () => {});
}

// Behind a web server every connection comes from the same address, and all players would share one daily limit.
function addressOf(incoming) {
  const forwarded = env.DOMAIN && incoming.headers['x-forwarded-for']?.split(',').at(-1).trim();
  return forwarded && isIP(forwarded) ? forwarded : incoming.socket.remoteAddress ?? '';
}

async function hourly() {
  try {
    await files.deleteExpired();
    await relay.hourly();
  } catch (error) { console.error(`Hourly run: ${error.message}`); }
}

server.listen(port, () => console.log(`The report server listens on port ${port}.`));
// The name in a request can be made up by the sender, and the links in messages would lead there.
if (!env.DOMAIN) console.warn('DOMAIN is missing in .env. Without it only use this server for a test.');
hourly();
setInterval(hourly, 3600000);

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => { database.close(); process.exit(); });
    server.closeIdleConnections();
  });
}
