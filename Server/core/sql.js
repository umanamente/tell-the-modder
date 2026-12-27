// The reports in SQLite. The database is a D1 binding of Cloudflare or anything with the same three methods.

// The server creates its tables itself, so the setup has no step for the database.
export const schema = [
  `CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    sender TEXT,
    fingerprint TEXT,
    mod TEXT NOT NULL DEFAULT '',
    body TEXT,
    issue INTEGER,
    place TEXT,
    upload_key TEXT,
    key TEXT,
    answers INTEGER NOT NULL DEFAULT 0
  )`,
  'CREATE INDEX IF NOT EXISTS reports_day ON reports (day, sender)',
  'CREATE INDEX IF NOT EXISTS reports_fingerprint ON reports (fingerprint, issue)',
  'CREATE INDEX IF NOT EXISTS reports_issue ON reports (issue)',
  'CREATE INDEX IF NOT EXISTS reports_unsent ON reports (issue) WHERE issue IS NULL',
  'CREATE TABLE IF NOT EXISTS texts (name TEXT PRIMARY KEY, text TEXT NOT NULL)',
  // Only for an author without another tracker, see desk.js.
  `CREATE TABLE IF NOT EXISTS issues (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'received',
    version TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS issues_day ON issues (day)',
  'CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, issue INTEGER NOT NULL, day TEXT NOT NULL, body TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS comments_issue ON comments (issue)',
  'CREATE INDEX IF NOT EXISTS comments_day ON comments (day)',
  // Messages for the channels that are not delivered yet.
  'CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, time INTEGER NOT NULL, channel TEXT NOT NULL, body TEXT NOT NULL)',
];

export class SqlReports {
  constructor(db) { this.db = db; }

  // Counting and inserting in one statement keeps parallel requests within the limits.
  async add({ day, sender, fingerprint, mod = '', body, uploadKey, key }, { perSender, total }) {
    const row = await this.db.prepare(
      `INSERT INTO reports (day, sender, fingerprint, body, upload_key, key, mod)
       SELECT ?1, ?2, ?3, ?4, ?5, ?8, ?9
       WHERE (SELECT COUNT(*) FROM reports WHERE day = ?1 AND sender = ?2) < ?6
         AND (SELECT COUNT(*) FROM reports WHERE day = ?1) < ?7
       RETURNING id`)
      .bind(day, sender, fingerprint, body, uploadKey, perSender, total, key, mod).first();
    return row?.id ?? null;
  }

  async accepts(day, sender, { perSender, total }) {
    const count = await this.db.prepare(
      'SELECT COUNT(*) AS total, COUNT(CASE WHEN sender = ? THEN 1 END) AS own FROM reports WHERE day = ?').bind(sender, day).first();
    return count.own < perSender && count.total < total;
  }

  find(id) { return this.db.prepare('SELECT issue, place, key, mod FROM reports WHERE id = ?').bind(id).first(); }

  async countAnswer(id, limit) {
    return await this.db.prepare('UPDATE reports SET answers = answers + 1 WHERE id = ? AND answers < ? RETURNING id')
      .bind(id, limit).first() !== null;
  }

  // Two trackers can have the same number, so an issue belongs to a place. Two mods can have different readers.
  findIssue(fingerprint, mod = '', place = null) {
    return this.db.prepare(
      `SELECT issue, COUNT(*) AS reports FROM reports WHERE fingerprint = ? AND mod = ? AND issue IS NOT NULL AND place IS ?
       GROUP BY issue ORDER BY issue DESC LIMIT 1`).bind(fingerprint, mod, place).first();
  }

  async setIssue(id, issue, place = null) {
    await this.db.prepare('UPDATE reports SET issue = ?, place = ?, body = NULL WHERE id = ?').bind(issue, place, id).run();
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

  async recent(since, place = null) {
    const { results } = await this.db.prepare(
      'SELECT id, issue, key FROM reports WHERE day >= ? AND issue IS NOT NULL AND place IS ? ORDER BY id').bind(since, place).all();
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

  async addMessage(channel, body, time) {
    return (await this.db.prepare('INSERT INTO messages (time, channel, body) VALUES (?, ?, ?) RETURNING id').bind(time, channel, body).first()).id;
  }

  async messages(before, limit) {
    const { results } = await this.db.prepare('SELECT id, time, channel, body FROM messages WHERE time < ? ORDER BY id LIMIT ?').bind(before, limit).all();
    return results;
  }

  async removeMessage(id) { await this.db.prepare('DELETE FROM messages WHERE id = ?').bind(id).run(); }

  async addIssue(day, title, body) {
    return (await this.db.prepare('INSERT INTO issues (day, title, body) VALUES (?, ?, ?) RETURNING id').bind(day, title, body).first()).id;
  }

  async addComment(day, issue, body) {
    await this.db.prepare('INSERT INTO comments (issue, day, body) VALUES (?, ?, ?)').bind(issue, day, body).run();
    await this.db.prepare('UPDATE issues SET day = ? WHERE id = ?').bind(day, issue).run();
  }

  async setState(day, issue, state, version) {
    await this.db.prepare('UPDATE issues SET day = ?, state = ?, version = ? WHERE id = ?').bind(day, state, version, issue).run();
  }

  async readIssue(issue, place = null) {
    const row = await this.db.prepare(
      `SELECT id, day, title, body, state, version,
         (SELECT day FROM reports WHERE issue = issues.id AND place IS ?2 ORDER BY id LIMIT 1) AS created,
         (SELECT mod FROM reports WHERE issue = issues.id AND place IS ?2 ORDER BY id LIMIT 1) AS mod
       FROM issues WHERE id = ?1`).bind(issue, place).first();
    if (!row) return null;
    const { results } = await this.db.prepare('SELECT id, day, body FROM comments WHERE issue = ? ORDER BY id').bind(issue).all();
    return { ...row, comments: results };
  }

  // The page of the author: without the deleted ones, and whether a player had the last word.
  async listIssues(states, place, limit) {
    const { results } = await this.db.prepare(
      `SELECT id, day, title, state, version,
         (SELECT mod FROM reports WHERE issue = issues.id AND place IS ?1 ORDER BY id LIMIT 1) AS mod,
         (SELECT COUNT(*) FROM reports WHERE issue = issues.id AND place IS ?1) AS reports,
         (SELECT body LIKE 'Answer %' FROM comments WHERE issue = issues.id AND body NOT LIKE 'Report %' ORDER BY id DESC LIMIT 1) AS answered
       FROM issues WHERE body <> '' AND state IN (${states.map((_, index) => `?${index + 3}`).join(', ')})
       ORDER BY day DESC, id DESC LIMIT ?2`).bind(place, limit, ...states).all();
    return results.map(row => ({ ...row, answered: Boolean(row.answered) }));
  }

  async countIssues() {
    const { results } = await this.db.prepare("SELECT state, COUNT(*) AS count FROM issues WHERE body <> '' GROUP BY state").all();
    return Object.fromEntries(results.map(({ state, count }) => [state, count]));
  }

  async issues(since, limit) {
    const { results } = await this.db.prepare('SELECT id, day, title, state, version FROM issues WHERE day >= ? ORDER BY id DESC LIMIT ?').bind(since, limit).all();
    return results;
  }

  async comments(since) {
    const { results } = await this.db.prepare('SELECT id, issue, body FROM comments WHERE day >= ? ORDER BY id').bind(since).all();
    return results;
  }

  // The number and the state stay, because players ask for them.
  async clearIssue(issue) {
    await this.db.prepare('DELETE FROM comments WHERE issue = ?').bind(issue).run();
    await this.db.prepare("UPDATE issues SET title = '', body = '' WHERE id = ?").bind(issue).run();
  }

  async clearIssues(before) {
    await this.db.prepare('DELETE FROM comments WHERE issue IN (SELECT id FROM issues WHERE day < ?)').bind(before).run();
    await this.db.prepare("UPDATE issues SET title = '', body = '' WHERE day < ? AND body <> ''").bind(before).run();
  }
}
