import { createRelay } from '../core/relay.js';
import { SqlReports, schema } from '../core/sql.js';
import { KvFiles } from './storage.js';

let tables = null;

async function relay(env) {
  tables ??= env.DB.batch(schema.map(statement => env.DB.prepare(statement)));
  try { await tables; } catch (error) {
    // The next request tries again.
    tables = null;
    throw error;
  }
  return createRelay({
    reports: new SqlReports(env.DB),
    files: new KvFiles(env.ARCHIVES),
    settings: {
      repository: env.REPOSITORY,
      githubToken: env.GITHUB_TOKEN,
      perSenderDaily: Number(env.PER_SENDER_DAILY),
      totalDaily: Number(env.TOTAL_DAILY),
      archiveBytes: Number(env.ARCHIVE_BYTES),
      archiveDays: Number(env.ARCHIVE_DAYS),
    },
  });
}

export default {
  fetch: async (request, env) => (await relay(env)).handle(request, request.headers.get('cf-connecting-ip') ?? ''),
  scheduled: async (_event, env) => (await relay(env)).hourly(),
};
