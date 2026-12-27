// Tells the author what is missing. The page of the server is public, so it names no repository, no address and shows no answer of a service.
import { listLink } from './desk.js';
import { sign } from './keys.js';
import { tell } from './notify.js';

const warnDays = 14;

/** Asks the tracker and the channels whether reports can be delivered, and keeps the answer. */
export async function checkSetup(context, origin) {
  const { reports, tracker } = context;
  const before = JSON.parse(await reports.load('setup') ?? 'null');
  const setup = {
    time: Date.now(), problem: null, warned: before?.warned ?? null, welcomed: before?.welcomed ?? null,
    // The hourly run has no request that shows the address of the server.
    origin: origin ?? before?.origin ?? null,
  };
  setup.channels = Object.fromEntries(await Promise.all(context.channels.map(async channel =>
    [channel.name, await checkChannel(context, channel, before?.channels?.[channel.name], setup.origin)])));
  let answer = null;
  // Without an answer the last known state counts. Reports wait in the database until the tracker is back.
  try { answer = await tracker.check(); } catch { setup.problem = before?.problem ?? null; }
  if (answer) {
    setup.problem = answer.problem;
    if (!setup.problem && !tracker.pages && setup.welcomed !== tracker.place) await greet(tracker, setup);
    if (!setup.problem) setup.warned = await warn(context, answer.expires, setup.warned);
  }
  // Without another tracker the author hears of a report only through a channel.
  if (tracker.pages) {
    const problems = Object.values(setup.channels).map(channel => channel.problem);
    if (problems.every(Boolean)) setup.problem = problems[0];
  }
  await reports.save('setup', JSON.stringify(setup));
  return setup;
}

/** The kept answer. It is asked again when it is older than `seconds`. */
export async function readSetup(context, origin, seconds = 2 * 3600) {
  const kept = JSON.parse(await context.reports.load('setup') ?? 'null');
  // A problem is asked again soon, so a repaired server works without waiting.
  const wrong = kept?.problem || Object.values(kept?.channels ?? {}).some(channel => channel.problem);
  const limit = wrong ? Math.min(seconds, 60) : seconds;
  return kept && Date.now() - kept.time < limit * 1000 ? kept : checkSetup(context, origin);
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

// The first message is the test here too, and shows the author that the channel works.
async function checkChannel(context, channel, before, origin) {
  const state = { problem: null, welcomed: before?.welcomed ?? null };
  try {
    state.problem = await channel.check();
    if (state.problem || !origin) return state;
    // The place can hold a secret, so only its signature is kept.
    const place = await sign(context, `place:${[channel.place, ...channel.mods ?? []].join(' ')}`);
    if (state.welcomed === place) return state;
    await channel.send(await welcome(context, channel, origin));
    state.welcomed = place;
  } catch (error) {
    console.error(`${channel.name}: ${error.message}`);
    // A channel that worked before is only away for a moment.
    if (error.status || !state.welcomed) state.problem = `${error.message}.`;
  }
  return state;
}

async function welcome(context, { mods }, origin) {
  // The page with all reports is not for the readers of one mod.
  const all = context.tracker.pages && !mods?.length;
  return {
    kind: 'notice', title: 'The report server is connected',
    text: `Reports of players arrive here${mods?.length ? ` for ${mods.join(', ')}` : ''}.${context.tracker.pages ? ' The button under a report opens the page where you answer the player.' : ''} Keep this place private: reports hold data of players.`,
    links: all ? [{ title: 'All reports', url: await listLink(context, origin) }] : [],
  };
}

// Without this the reports would stop one day and nobody would know why.
async function warn(context, expires, warned) {
  if (!expires || warned === expires) return warned;
  const left = (Date.parse(expires) - Date.now()) / 86400000;
  if (!(left < warnDays)) return warned;
  try {
    await tell(context, `The access of the report server expires on ${expires.slice(0, 10)}`, `After that day no reports arrive. ${context.tracker.renew}`);
    return expires;
  } catch { return warned; }
}
