// Puts the report server on Cloudflare: node setup.mjs
// It asks for the repository and the token unless they are in the file .env. --update only sends new code.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { inspect } from './core/github.js';
import { findProblem, isRepository } from './core/setup.js';

const tokenPage = 'https://github.com/settings/personal-access-tokens/new?name=Tell+the+Modder&expires_in=366&issues=write';
const limits = ['PER_SENDER_DAILY', 'TOTAL_DAILY', 'ARCHIVE_BYTES', 'ARCHIVE_DAYS'];
process.chdir(import.meta.dirname);
const update = process.argv.includes('--update');
const known = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {};

try {
  const settings = await findSettings();
  signIn();
  const address = deploy(settings);
  if (!update) run('secret put GITHUB_TOKEN', { input: settings.githubToken });
  await waitFor(address);
} catch (error) {
  console.error(`\n${error.message}`);
  process.exitCode = 1;
}

async function findSettings() {
  let repository = known.REPOSITORY, githubToken = known.GITHUB_TOKEN;
  if (update && isRepository(repository)) return { repository };
  for (;;) {
    if (!isRepository(repository)) repository = await ask('Private GitHub repository for the reports, as owner/name: ', 'REPOSITORY');
    if (!isRepository(repository)) continue;
    if (update) return { repository };
    if (!githubToken) {
      console.log(`\nCreate a token for ${repository} only, then paste it here:\n${tokenPage}\n`);
      githubToken = await ask('GitHub token (it stays invisible): ', 'GITHUB_TOKEN', true);
    }
    const problem = findProblem(await inspect({ repository, githubToken }));
    if (!problem) return { repository, githubToken };
    if (!process.stdin.isTTY) throw new Error(problem);
    console.log(`\n${problem}\n`);
    repository = githubToken = null;
  }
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
    const values = { REPOSITORY: repository };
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
