// D1 is the SQLite database of Cloudflare, KV is its key-value storage.

// The server creates its tables itself, so the setup has no step for the database.
export const schema = [
  `CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    sender TEXT,
    fingerprint TEXT,
    body TEXT,
    issue INTEGER,
    upload_key TEXT,
    key TEXT,
    answers INTEGER NOT NULL DEFAULT 0
  )`,
  'CREATE INDEX IF NOT EXISTS reports_day ON reports (day, sender)',
  'CREATE INDEX IF NOT EXISTS reports_fingerprint ON reports (fingerprint, issue)',
  'CREATE INDEX IF NOT EXISTS reports_unsent ON reports (issue) WHERE issue IS NULL',
  'CREATE TABLE IF NOT EXISTS texts (name TEXT PRIMARY KEY, text TEXT NOT NULL)',
];

export class D1Reports {
  constructor(db) { this.db = db; }

  // Counting and inserting in one statement keeps parallel requests within the limits.
  async add({ day, sender, fingerprint, body, uploadKey, key }, { perSender, total }) {
    const row = await this.db.prepare(
      `INSERT INTO reports (day, sender, fingerprint, body, upload_key, key)
       SELECT ?1, ?2, ?3, ?4, ?5, ?8
       WHERE (SELECT COUNT(*) FROM reports WHERE day = ?1 AND sender = ?2) < ?6
         AND (SELECT COUNT(*) FROM reports WHERE day = ?1) < ?7
       RETURNING id`)
      .bind(day, sender, fingerprint, body, uploadKey, perSender, total, key).first();
    return row?.id ?? null;
  }

  async accepts(day, sender, { perSender, total }) {
    const count = await this.db.prepare(
      'SELECT COUNT(*) AS total, COUNT(CASE WHEN sender = ? THEN 1 END) AS own FROM reports WHERE day = ?').bind(sender, day).first();
    return count.own < perSender && count.total < total;
  }

  find(id) { return this.db.prepare('SELECT issue, key FROM reports WHERE id = ?').bind(id).first(); }

  async countAnswer(id, limit) {
    return await this.db.prepare('UPDATE reports SET answers = answers + 1 WHERE id = ? AND answers < ? RETURNING id')
      .bind(id, limit).first() !== null;
  }

  findIssue(fingerprint) {
    return this.db.prepare(
      `SELECT issue, COUNT(*) AS reports FROM reports WHERE fingerprint = ? AND issue IS NOT NULL
       GROUP BY issue ORDER BY issue DESC LIMIT 1`).bind(fingerprint).first();
  }

  async setIssue(id, issue) {
    await this.db.prepare('UPDATE reports SET issue = ?, body = NULL WHERE id = ?').bind(issue, id).run();
  }

  async unsent(limit) {
    const { results } = await this.db.prepare(
      'SELECT id, body FROM reports WHERE issue IS NULL AND body IS NOT NULL ORDER BY id LIMIT ?').bind(limit).all();
    return results;
  }

  // One statement checks and removes the key, so it works once even for two uploads at the same time.
  async takeUploadKey(id, key, since) {
    return await this.db.prepare(
      'UPDATE reports SET upload_key = NULL WHERE id = ? AND upload_key = ? AND day >= ? RETURNING id')
      .bind(id, key, since).first() !== null;
  }

  async returnUploadKey(id, key) {
    await this.db.prepare('UPDATE reports SET upload_key = ? WHERE id = ?').bind(key, id).run();
  }

  async recent(since) {
    const { results } = await this.db.prepare(
      'SELECT id, issue, key FROM reports WHERE day >= ? AND issue IS NOT NULL ORDER BY id').bind(since).all();
    return results;
  }

  async save(name, text) {
    await this.db.prepare('INSERT INTO texts (name, text) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET text = excluded.text').bind(name, text).run();
  }

  async load(name) {
    return (await this.db.prepare('SELECT text FROM texts WHERE name = ?').bind(name).first())?.text ?? null;
  }

  // Two requests at the same time still agree on one text.
  async keep(name, text) {
    await this.db.prepare('INSERT INTO texts (name, text) VALUES (?, ?) ON CONFLICT (name) DO NOTHING').bind(name, text).run();
    return this.load(name);
  }

  async forgetSenders(before) {
    await this.db.prepare('UPDATE reports SET sender = NULL WHERE sender IS NOT NULL AND day < ?').bind(before).run();
  }
}

// KV and not R2: R2 asks for a payment card even on the free plan.
export class KvFiles {
  constructor(namespace) { this.namespace = namespace; }

  async put(id, stream, days) {
    await this.namespace.put(`${id}.zip`, stream, { expirationTtl: days * 86400 });
  }

  get(id) { return this.namespace.get(`${id}.zip`, 'stream'); }
}
