// The smallest complete backend. The tests of the service run on it.

export class MemoryReports {
  rows = [];

  async add(report, { perSender, total }) {
    const today = this.rows.filter(row => row.day === report.day);
    if (today.length >= total || today.filter(row => row.sender === report.sender).length >= perSender) return null;
    this.rows.push({ id: this.rows.length + 1, issue: null, ...report });
    return this.rows.length;
  }

  async accepts(day, sender, { perSender, total }) {
    const today = this.rows.filter(row => row.day === day);
    return today.length < total && today.filter(row => row.sender === sender).length < perSender;
  }

  async find(id) { return this.rows[id - 1] ?? null; }

  async countAnswer(id, limit) {
    const row = this.rows[id - 1];
    if ((row.answers ?? 0) >= limit) return false;
    row.answers = (row.answers ?? 0) + 1;
    return true;
  }

  async findIssue(fingerprint) {
    const same = this.rows.filter(row => row.fingerprint === fingerprint && row.issue !== null);
    if (!same.length) return null;
    const issue = Math.max(...same.map(row => row.issue));
    return { issue, reports: same.filter(row => row.issue === issue).length };
  }

  async setIssue(id, issue) { Object.assign(this.rows[id - 1], { issue, body: null }); }

  async unsent(limit) {
    return this.rows.filter(row => row.issue === null && row.body).slice(0, limit).map(({ id, body }) => ({ id, body }));
  }

  async takeUploadKey(id, key, since) {
    const row = this.rows[id - 1];
    if (!row || row.uploadKey !== key || row.day < since) return false;
    row.uploadKey = null;
    return true;
  }

  async returnUploadKey(id, key) { this.rows[id - 1].uploadKey = key; }

  async recent(since) {
    return this.rows.filter(row => row.day >= since && row.issue !== null).map(({ id, issue, key }) => ({ id, issue, key }));
  }

  texts = new Map();

  async save(name, text) { this.texts.set(name, text); }

  async load(name) { return this.texts.get(name) ?? null; }

  async keep(name, text) {
    if (!this.texts.has(name)) this.texts.set(name, text);
    return this.texts.get(name);
  }

  async forgetSenders(before) {
    for (const row of this.rows) if (row.day < before) row.sender = null;
  }
}

export class MemoryFiles {
  files = new Map();

  async put(id, stream, days) {
    this.files.set(id, { data: new Uint8Array(await new Response(stream).arrayBuffer()), days });
  }

  async get(id) { return this.files.get(id)?.data ?? null; }
}
