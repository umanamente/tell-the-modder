import { mkdirSync } from 'node:fs';
import { open, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { schema } from '../core/sql.js';

/** SQLite of Node with the methods of a D1 binding. */
export function openDatabase(path) {
  const db = new DatabaseSync(path);
  for (const statement of schema) db.exec(statement);
  const prepare = (sql, values = []) => ({
    bind: (...next) => prepare(sql, next),
    first: async () => db.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...values) }),
    run: async () => { db.prepare(sql).run(...values); },
  });
  return { prepare, close: () => db.close() };
}

/** Files in a folder. The modification time of a file is the day of its deletion. */
export class DiskFiles {
  constructor(folder) {
    this.folder = folder;
    mkdirSync(folder, { recursive: true });
  }

  async put(id, stream, days) {
    const path = this.#path(id), part = `${path}.part`;
    try {
      await writeFile(part, stream);
      await utimes(part, new Date(), new Date(Date.now() + days * 86400000));
      // An interrupted upload never looks like a complete file.
      await rename(part, path);
    } catch (error) {
      await rm(part, { force: true });
      throw error;
    }
  }

  async get(id) {
    try {
      const file = await open(this.#path(id));
      return Readable.toWeb(file.createReadStream());
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async deleteExpired() {
    for (const name of await readdir(this.folder)) {
      const path = join(this.folder, name);
      if (name.endsWith('.zip') && (await stat(path)).mtimeMs < Date.now()) await rm(path);
    }
  }

  #path(id) { return join(this.folder, `${id}.zip`); }
}
