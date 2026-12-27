// Puts the report server on Cloudflare: node setup.mjs
// It asks where reports should arrive unless that is in the file .env. --update only sends new code.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { endings, findEndings, kinds, modsName, openChannel } from './core/channels/index.js';
import { GitHubTracker, isChosen, isRepository } from './core/github.js';

const tokenPage = 'https://github.com/settings/personal-access-tokens/new?name=Tell+the+Modder&expires_in=366&issues=write';
const example = 'owner/repository';
const limits = ['PER_SENDER_DAILY', 'TOTAL_DAILY', 'ARCHIVE_BYTES', 'ARCHIVE_DAYS'];
process.chdir(import.meta.dirname);
const update = process.argv.includes('--update');
const known = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {};

try {
  const settings = await findSettings();
  signIn();
  const address = deploy(settings);
  if (!update) run('secret bulk', { input: JSON.stringify(settings.secrets) });
  await waitFor(address);
} catch (error) {
  console.error(`\n${error.message}`);
  process.exitCode = 1;
}

/** { repository, secrets }. Without a repository the server keeps the reports itself. */
async function findSettings() {
  const inFile = { repository: isChosen(known.REPOSITORY) || known.GITHUB_TOKEN, channels: kinds.filter(kind => findEndings(kind, known).length) };
  if (update) return { repository: isRepository(known.REPOSITORY) || inFile.channels.length ? known.REPOSITORY : await askRepository(true) };
  const chosen = inFile.repository || inFile.channels.length ? inFile : await choose();
  const secrets = {};
  let repository = null;
  if (chosen.repository) {
    const github = await findRepository();
    repository = github.repository;
    secrets.GITHUB_TOKEN = github.githubToken;
  }
  for (const kind of chosen.channels) {
    if (chosen === inFile) for (const ending of findEndings(kind, known)) Object.assign(secrets, await findPlace(kind, ending, secrets));
    else await askPlaces(kind, secrets);
  }
  return { repository, secrets };
}

async function choose() {
  const names = ['GitHub: an issue in a private repository', ...kinds.map(kind => `${kind.name}: ${kind.about}`)];
  console.log(`\nWhere should reports arrive?\n\n${names.map((name, index) => `  ${index + 1}  ${name}`).join('\n')}\n`);
  for (;;) {
    const answer = await ask('One or more numbers, for example 1 2: ', 'REPOSITORY and GITHUB_TOKEN, or the settings of a channel,');
    const numbers = new Set(answer.split(/[\s,]+/).filter(Boolean).map(Number));
    if (!numbers.size || [...numbers].some(number => !names[number - 1])) continue;
    return { repository: numbers.has(1), channels: kinds.filter((_kind, index) => numbers.has(index + 2)) };
  }
}

async function askRepository(optional = false) {
  for (;;) {
    const answer = await ask(`Private GitHub repository for the reports, as owner/name${optional ? ', or nothing if you do not use GitHub' : ''}: `, 'REPOSITORY');
    if (isRepository(answer)) return answer;
    if (optional && !answer) return null;
  }
}

async function findRepository() {
  let repository = known.REPOSITORY, githubToken = known.GITHUB_TOKEN;
  for (;;) {
    if (!isRepository(repository)) repository = await askRepository();
    if (!githubToken) {
      console.log(`\nCreate a token for ${repository} only, then paste it here:\n${tokenPage}\n`);
      githubToken = await ask('GitHub token (it stays invisible): ', 'GITHUB_TOKEN', true);
    }
    const { problem } = await new GitHubTracker({ repository, githubToken }).check();
    if (!problem) return { repository, githubToken };
    refuse(problem);
    repository = githubToken = null;
  }
}

async function askPlaces(kind, secrets) {
  Object.assign(secrets, await findPlace(kind, '', secrets));
  for (const ending of endings.slice(1)) {
    if (!/^y/i.test(await ask(`\nAnother place in ${kind.name}, for example for one of your mods? y or nothing: `, modsName(kind)))) return;
    if (ending === endings[1]) await askMods(kind, '', secrets, 'the first place');
    Object.assign(secrets, await findPlace(kind, ending, secrets));
    await askMods(kind, ending, secrets, 'this place');
  }
}

async function askMods(kind, ending, secrets, place) {
  const name = modsName(kind) + ending;
  for (;;) {
    const mods = await ask(`Mods for ${place} as packageId, separated by commas, or nothing for all: `, name);
    const problem = mods && await checkPlace(kind, ending, { ...secrets, [name]: mods });
    if (!problem) {
      if (mods) secrets[name] = mods;
      return;
    }
    refuse(problem);
  }
}

/** The settings of one place, from .env or from the author. `ready` holds those of the places before it. */
async function findPlace(kind, ending, ready) {
  let values = findEndings(kind, known).includes(ending) ? pick(kind, ending, known) : null;
  for (;;) {
    values ??= await askPlace(kind, ending, ready);
    const problem = await checkPlace(kind, ending, { ...ready, ...values });
    if (!problem) return values;
    refuse(problem);
    values = null;
  }
}

async function checkPlace(kind, ending, values) {
  if (!ending && !values[kind.settings[0].name]) return `${kind.name} needs ${kind.settings[0].name}.`;
  try { return await openChannel(kind, values, ending).check(); } catch (error) { return `${error.message}.`; }
}

async function askPlace(kind, ending, ready) {
  const values = {};
  console.log(`\n${kind.name}`);
  for (const { name, place, question, help, hidden, prepare } of kind.settings) {
    // The other settings are the same as for the first place.
    if (ending && !place) continue;
    if (help) console.log(`\n${help}`);
    if (prepare) await prepare({ ...ready, ...values, [name]: '' });
    values[name + ending] = await ask(`${question}${hidden ? ' (it stays invisible)' : ''}: `, name + ending, hidden);
  }
  return pick(kind, ending, values);
}

function pick(kind, ending, values) {
  return Object.fromEntries([modsName(kind), ...kind.settings.map(({ name }) => name)].map(name => [name + ending, values[name + ending]]).filter(([, value]) => value));
}

// Without a person at the keyboard asking again makes no sense.
function refuse(problem) {
  if (!process.stdin.isTTY) throw new Error(problem);
  console.log(`\n${problem}\n`);
}

async function ask(question, name, hidden = false) {
  if (!process.stdin.isTTY) throw new Error(`Write ${name} into the file .env, see .env.example.`);
  let muted = false;
  const output = new Writable({ write(chunk, _encoding, done) { if (!muted) process.stdout.write(chunk); done(); } });
  const prompt = createInterface({ input: process.stdin, output, terminal: true });
  const answer = prompt.question(question);
  muted = hidden;
  try { return (await answer).trim(); } finally {
    prompt.close();
    if (hidden) console.log();
  }
}

function signIn() {
  if (/"loggedIn":\s*true/.test(run('whoami --json', { quiet: true }))) return;
  console.log('\nThe browser opens Cloudflare now. Sign in or create a free account, then allow access.\n');
  run('login');
}

function deploy({ repository }) {
  const folder = mkdtempSync(join(tmpdir(), 'tell-the-modder-')), log = join(folder, 'deploy.json');
  try {
    // Without the example of wrangler.toml an update could bring back an old repository.
    const values = { REPOSITORY: repository || example };
    for (const name of limits) if (/^\d+$/.test(known[name] ?? '')) values[name] = known[name];
    run(`deploy ${Object.entries(values).map(([name, value]) => `--var ${name}:${value}`).join(' ')}`, { env: { WRANGLER_OUTPUT_FILE_PATH: log } });
    const done = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line)).find(entry => entry.type === 'deploy');
    const address = done?.targets?.find(target => target.startsWith('https://'));
    if (!address) throw new Error('Cloudflare gave the server no address. Open the Worker "tell-the-modder" on dash.cloudflare.com and switch on its workers.dev address.');
    return address;
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

function run(command, { input, env, quiet } = {}) {
  const wrangler = existsSync('node_modules/wrangler') ? 'node node_modules/wrangler/bin/wrangler.js' : 'npx --yes wrangler@4';
  const { status, stdout } = spawnSync(`${wrangler} ${command}`, {
    shell: true, encoding: 'utf8', input,
    env: { ...process.env, ...env },
    stdio: [input ? 'pipe' : 'inherit', quiet ? 'pipe' : 'inherit', quiet ? 'ignore' : 'inherit'],
  });
  // "whoami" fails without a sign-in, which is an answer too.
  if (status !== 0 && !quiet) throw new Error(`"wrangler ${command.split(' --')[0]}" failed. Its message above names the reason. You can run this script again.`);
  return stdout ?? '';
}

// A new address of Cloudflare needs a few minutes until it works.
async function waitFor(address) {
  console.log('\nWaiting for the server...');
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      if ((await (await fetch(`${address}/v1/health`)).json()).accepts) {
        console.log(`\nThe server is ready. Add this line to About/TellTheModder.xml of your mod:\n\n  <server>${address}</server>`);
        return;
      }
    } catch { /* not there yet */ }
    await sleep(10000);
  }
  throw new Error(`The server does not accept reports yet. Open ${address} to see what is missing.`);
}
