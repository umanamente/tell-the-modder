// Tells the author what is missing. The page is public, so it names no repository and shows no answer of GitHub.
import { inspect, openIssue } from './github.js';

const warnDays = 14;

const welcome = `Reports of players arrive here as issues. Keep this repository private: reports hold data of players.

- Players see only comments that start with \`/reply\`, for example \`/reply Fixed in the next version\`.
- The labels \`accepted\` and \`question\`, and closing the issue, change the state that players see.

You can close this issue.`;

export const isRepository = text => /^[\w-]+\/[\w.-]+$/.test(text ?? '');

/** Asks GitHub whether reports can be delivered, and keeps the answer. */
export async function checkSetup({ reports, settings }) {
  const before = JSON.parse(await reports.load('setup') ?? 'null');
  const setup = { time: Date.now(), problem: null, warned: before?.warned ?? null, welcomed: before?.welcomed ?? null };
  if (!isRepository(settings.repository)) setup.problem = 'The variable REPOSITORY must look like owner/repository.';
  else if (!settings.githubToken) setup.problem = 'The secret GITHUB_TOKEN is missing.';
  else {
    let answer = null;
    // Without an answer the last known state counts. Reports wait in the database until GitHub is back.
    try { answer = await inspect(settings); } catch { setup.problem = before?.problem ?? null; }
    if (answer) {
      setup.problem = findProblem(answer);
      if (!setup.problem && setup.welcomed !== settings.repository) await greet(settings, setup);
      if (!setup.problem) setup.warned = await warn(settings, answer.expires, setup.warned);
    }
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
async function greet(settings, setup) {
  try {
    await openIssue(settings, 'The report server is connected', welcome);
    setup.welcomed = settings.repository;
  } catch (error) {
    // Any other error is a fault of GitHub and passes.
    if (error.status === 403 || error.status === 404) setup.problem = 'GITHUB_TOKEN may not write issues. Give it the permission "Issues: read and write".';
  }
}

/** The first thing that keeps reports from arriving, in words for the author. */
export function findProblem({ status, repository }) {
  if (status === 401) return 'GitHub refuses the secret GITHUB_TOKEN. It is wrong or has expired.';
  if (!repository) return 'GITHUB_TOKEN gives no access to the repository in the variable REPOSITORY.';
  if (!repository.private) return 'The repository in the variable REPOSITORY is public. Reports hold private data of players, so make it private.';
  if (!repository.has_issues) return 'Issues are switched off in the settings of the repository.';
  return null;
}

// Without this the reports would stop one day and nobody would know why.
async function warn(settings, expires, warned) {
  if (!expires || warned === expires) return warned;
  const left = (Date.parse(expires) - Date.now()) / 86400000;
  if (!(left < warnDays)) return warned;
  try {
    await openIssue(settings, `The GitHub token expires on ${expires.slice(0, 10)}`,
      'After that day no reports arrive. Regenerate the token on GitHub and replace the secret `GITHUB_TOKEN` of the server.');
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
