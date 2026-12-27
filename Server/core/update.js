// Nobody updates a server that works, unless it says so itself.
import { version } from './version.js';

const source = 'https://raw.githubusercontent.com/umanamente/tell-the-modder/main/Server/core/version.js';
const guide = 'https://github.com/umanamente/tell-the-modder/blob/main/Docs/Server.md#update';

/** Once a day looks for a newer version of the server, and tells the author once about each. */
export async function checkUpdate({ reports, tracker }) {
  const day = new Date().toISOString().slice(0, 10);
  const kept = JSON.parse(await reports.load('update') ?? '{}');
  if (kept.day === day) return;
  let told = kept.told ?? version;
  try {
    const response = await fetch(source, { signal: AbortSignal.timeout(10000) });
    const latest = Number(response.ok && (await response.text()).match(/version = (\d+)/)?.[1]);
    if (latest > version && latest > told) {
      await tracker.open('A new version of the report server is available',
        `This server has version ${version}, the newest is ${latest}. [How to update](${guide}). Reports, settings and the token stay. The old version keeps working.`);
      told = latest;
    }
  } catch { /* tomorrow again */ }
  await reports.save('update', JSON.stringify({ day, told }));
}
