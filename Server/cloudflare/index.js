import { createRelay } from '../core/relay.js';
import { readSettings } from '../core/settings.js';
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
    settings: readSettings(env),
  });
}

export default {
  fetch: async (request, env, run) => (await relay(env)).handle(request, request.headers.get('cf-connecting-ip') ?? '', work => run.waitUntil(work)),
  scheduled: async (_event, env) => (await relay(env)).hourly(),
};
