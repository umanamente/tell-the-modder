// Tells the author what is missing. The page is public, so it names no repository and shows no answer of the tracker.
const warnDays = 14;

/** Asks the tracker whether reports can be delivered, and keeps the answer. */
export async function checkSetup({ reports, tracker }) {
  const before = JSON.parse(await reports.load('setup') ?? 'null');
  const setup = { time: Date.now(), problem: null, warned: before?.warned ?? null, welcomed: before?.welcomed ?? null };
  let answer = null;
  // Without an answer the last known state counts. Reports wait in the database until the tracker is back.
  try { answer = await tracker.check(); } catch { setup.problem = before?.problem ?? null; }
  if (answer) {
    setup.problem = answer.problem;
    if (!setup.problem && setup.welcomed !== tracker.place) await greet(tracker, setup);
    if (!setup.problem) setup.warned = await warn(tracker, answer.expires, setup.warned);
  }
  await reports.save('setup', JSON.stringify(setup));
  return setup;
}

/** The kept answer. It is asked again when it is older than `seconds`. */
export async function readSetup(context, seconds = 2 * 3600) {
  const kept = JSON.parse(await context.reports.load('setup') ?? 'null');
  // A problem is asked again soon, so a repaired server works without waiting.
  const limit = kept?.problem ? Math.min(seconds, 60) : seconds;
  return kept && Date.now() - kept.time < limit * 1000 ? kept : checkSetup(context);
}

// GitHub does not tell whether a token may write, so the first issue is the test.
async function greet(tracker, setup) {
  try {
    await tracker.open('The report server is connected', tracker.welcome);
    setup.welcomed = tracker.place;
  } catch (error) {
    // An error without a known cause passes.
    if (error.problem) setup.problem = error.problem;
  }
}

// Without this the reports would stop one day and nobody would know why.
async function warn(tracker, expires, warned) {
  if (!expires || warned === expires) return warned;
  const left = (Date.parse(expires) - Date.now()) / 86400000;
  if (!(left < warnDays)) return warned;
  try {
    await tracker.open(`The access of the report server expires on ${expires.slice(0, 10)}`,
      `After that day no reports arrive. ${tracker.renew}`);
    return expires;
  } catch { return warned; }
}

const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function setupPage({ problem }, origin) {
  const text = problem
    ? `<h1>One step is missing</h1><p>${escape(problem)}</p><p>Change it in the settings of the server and reload this page after a minute.</p>`
    : `<h1>The server is ready</h1><p>Add this line to <code>About/TellTheModder.xml</code> of your mod:</p><pre>${escape(`<server>${origin}</server>`)}</pre>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Tell the Modder server</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:40rem;margin:3rem auto;padding:0 1rem}pre{padding:1rem;border:1px solid #8886;overflow:auto}</style>${text}</html>`;
}
